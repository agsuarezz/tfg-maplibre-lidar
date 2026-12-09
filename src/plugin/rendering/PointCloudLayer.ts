import type * as maplibregl from 'maplibre-gl';
import { translateCameraMatrix } from '../core/MercatorCore';
import type {
  LoadedNodeData,
  LocalOrigin,
  PointCloudRenderer,
  PreparedPointCloud,
} from '../core/types';

const VERTEX_SHADER = `#version 300 es
in vec3 a_pos;
uniform mat4 u_matrix;
uniform float u_pointSize, u_minZ, u_maxZ;
out vec3 v_color;
void main() {
  gl_Position = u_matrix * vec4(a_pos, 1.0);
  gl_PointSize = u_pointSize;
  float t = clamp((a_pos.z - u_minZ) / max(u_maxZ - u_minZ, 1e-9), 0.0, 1.0);
  vec3 low = vec3(0.12, 0.50, 0.95), mid = vec3(0.10, 0.80, 0.48), high = vec3(0.96, 0.36, 0.14);
  v_color = t < 0.5 ? mix(low, mid, t * 2.0) : mix(mid, high, (t - 0.5) * 2.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec3 v_color;
out vec4 fragColor;
void main() {
  if (length(gl_PointCoord - 0.5) > 0.5) discard; // Circular points instead of squares
  fragColor = vec4(v_color, 1.0);
}`;

interface GpuNode {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  pointCount: number;
}

/** Custom MapLibre WebGL2 layer for rendering single-buffer or multi-node 3D point clouds on the GPU. */
export class PointCloudLayer implements maplibregl.CustomLayerInterface, PointCloudRenderer {
  readonly id: string;
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  visible = true;
  pointSize: number;

  private map?: maplibregl.Map;
  private program: WebGLProgram | null = null;
  private aPos = -1;
  private uMatrix: WebGLUniformLocation | null = null;
  private uPointSize: WebGLUniformLocation | null = null;
  private uMinZ: WebGLUniformLocation | null = null;
  private uMaxZ: WebGLUniformLocation | null = null;

  private origin: LocalOrigin | null = null;
  private minZ = 0;
  private maxZ = 0;

  private readonly gpuNodes = new Map<string, GpuNode>();
  private readonly pendingUploads = new Map<string, LoadedNodeData>();
  private readonly staleNodes: GpuNode[] = [];
  private activeKeys: string[] = [];

  constructor(id = 'mini-lidar-layer', pointSize = 5) {
    this.id = id;
    this.pointSize = pointSize;
  }

  /** Receives a single cloud already projected by the Core (keeps compatibility with non-LOD loaders). */
  setPreparedCloud(cloud: PreparedPointCloud): void {
    this.clearNodes();
    this.origin = cloud.origin;
    this.minZ = cloud.minZ;
    this.maxZ = cloud.maxZ;
    if (cloud.pointCount > 0 && cloud.origin) {
      this.upsertNode({
        key: '__single__',
        positions: cloud.positions,
        pointCount: cloud.pointCount,
      });
      this.setActiveNodes(['__single__']);
    }
    this.map?.triggerRepaint();
  }

  /** Sets the fixed origin and global elevation range shared by all octree nodes. */
  setCloudMetadata(origin: LocalOrigin, minZ: number, maxZ: number): void {
    this.origin = origin;
    this.minZ = minZ;
    this.maxZ = maxZ;
    this.map?.triggerRepaint();
  }

  /** Queues an octree node for GPU upload on the next render frame. */
  upsertNode(node: LoadedNodeData): void {
    this.pendingUploads.set(node.key, node);
    this.map?.triggerRepaint();
  }

  /** Defines the exact subset of node keys to draw on each frame. */
  setActiveNodes(keys: string[]): void {
    this.activeKeys = [...keys];
    this.map?.triggerRepaint();
  }

  /** Returns true if the node is already uploaded to GPU or queued for upload. */
  hasNode(key: string): boolean {
    return this.gpuNodes.has(key) || this.pendingUploads.has(key);
  }

  /** Clears all active and cached nodes and schedules WebGL cleanup on the next render pass. */
  clearNodes(): void {
    for (const node of this.gpuNodes.values()) {
      this.staleNodes.push(node);
    }
    this.gpuNodes.clear();
    this.pendingUploads.clear();
    this.activeKeys = [];
    this.map?.triggerRepaint();
  }

  /** Returns the total number of points across currently active loaded nodes. */
  getRenderedPointCount(): number {
    let total = 0;
    for (const key of this.activeKeys) {
      const gpuNode = this.gpuNodes.get(key);
      if (gpuNode) {
        total += gpuNode.pointCount;
      } else {
        const pending = this.pendingUploads.get(key);
        if (pending) total += pending.pointCount;
      }
    }
    return total;
  }

  onAdd(map: maplibregl.Map, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.aPos = gl.getAttribLocation(this.program, 'a_pos');
    this.uMatrix = gl.getUniformLocation(this.program, 'u_matrix');
    this.uPointSize = gl.getUniformLocation(this.program, 'u_pointSize');
    this.uMinZ = gl.getUniformLocation(this.program, 'u_minZ');
    this.uMaxZ = gl.getUniformLocation(this.program, 'u_maxZ');
  }

  render(gl: WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    if (!this.program) return;

    // 1. Free GPU resources from previously cleared nodes
    while (this.staleNodes.length > 0) {
      const stale = this.staleNodes.pop()!;
      gl.deleteBuffer(stale.buffer);
      gl.deleteVertexArray(stale.vao);
    }

    // 2. Upload any newly downloaded nodes to GPU
    if (this.pendingUploads.size > 0) {
      for (const node of this.pendingUploads.values()) {
        this.uploadNode(gl, node);
      }
      this.pendingUploads.clear();
    }

    if (!this.visible || !this.origin || this.activeKeys.length === 0) return;

    const m = translateCameraMatrix(options.defaultProjectionData.mainMatrix, this.origin);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uMatrix, false, m);
    gl.uniform1f(this.uPointSize, this.pointSize * window.devicePixelRatio);
    gl.uniform1f(this.uMinZ, this.minZ);
    gl.uniform1f(this.uMaxZ, this.maxZ);

    // 3. Draw only the active nodes selected for the current view
    for (const key of this.activeKeys) {
      const gpuNode = this.gpuNodes.get(key);
      if (!gpuNode || gpuNode.pointCount === 0) continue;
      gl.bindVertexArray(gpuNode.vao);
      gl.drawArrays(gl.POINTS, 0, gpuNode.pointCount);
    }
    gl.bindVertexArray(null);
  }

  onRemove(_map: maplibregl.Map, gl: WebGL2RenderingContext): void {
    for (const node of this.gpuNodes.values()) {
      gl.deleteBuffer(node.buffer);
      gl.deleteVertexArray(node.vao);
    }
    for (const stale of this.staleNodes) {
      gl.deleteBuffer(stale.buffer);
      gl.deleteVertexArray(stale.vao);
    }
    this.gpuNodes.clear();
    this.pendingUploads.clear();
    this.staleNodes.length = 0;
    this.activeKeys = [];

    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
    this.aPos = -1;
    this.map = undefined;
  }

  private uploadNode(gl: WebGL2RenderingContext, data: LoadedNodeData): void {
    if (this.aPos < 0) return;

    const existing = this.gpuNodes.get(data.key);
    if (existing) {
      gl.bindBuffer(gl.ARRAY_BUFFER, existing.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      existing.pointCount = data.pointCount;
      return;
    }

    // Create a dedicated VAO and VBO for this octree node
    const vao = gl.createVertexArray()!;
    const buffer = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.aPos);
    gl.vertexAttribPointer(this.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this.gpuNodes.set(data.key, { vao, buffer, pointCount: data.pointCount });
  }
}

function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'Shader error');
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram()!;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'Link error');
  return p;
}