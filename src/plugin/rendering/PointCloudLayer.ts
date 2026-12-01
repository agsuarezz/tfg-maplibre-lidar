import type * as maplibregl from 'maplibre-gl';
import { translateCameraMatrix } from '../core/MercatorCore';
import type { LocalOrigin, PointCloudRenderer, PreparedPointCloud } from '../core/types';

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
  if (length(gl_PointCoord - 0.5) > 0.5) discard; // Puntos circulares en vez de cuadrados
  fragColor = vec4(v_color, 1.0);
}`;

/** Capa WebGL2 personalizada de MapLibre para renderizar nubes de puntos 3D en GPU. */
export class PointCloudLayer implements maplibregl.CustomLayerInterface, PointCloudRenderer {
  readonly id: string;
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  visible = true;
  pointSize: number;

  private map?: maplibregl.Map;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buffer: WebGLBuffer | null = null;
  private uMatrix: WebGLUniformLocation | null = null;
  private uPointSize: WebGLUniformLocation | null = null;
  private uMinZ: WebGLUniformLocation | null = null;
  private uMaxZ: WebGLUniformLocation | null = null;
  private origin: LocalOrigin | null = null;
  private pendingData: Float32Array | null = null;
  private needsUpload = false;
  private pointCount = 0;
  private minZ = 0;
  private maxZ = 0;

  constructor(id = 'mini-lidar-layer', pointSize = 5) {
    this.id = id;
    this.pointSize = pointSize;
  }

  /** Recibe una nube ya proyectada por el Core y programa su subida a GPU. */
  setPreparedCloud(cloud: PreparedPointCloud): void {
    this.origin = cloud.origin;
    this.pendingData = cloud.positions;
    this.pointCount = cloud.pointCount;
    this.minZ = cloud.minZ;
    this.maxZ = cloud.maxZ;
    this.needsUpload = true;
    this.map?.triggerRepaint();
  }

  onAdd(map: maplibregl.Map, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.uMatrix = gl.getUniformLocation(this.program, 'u_matrix');
    this.uPointSize = gl.getUniformLocation(this.program, 'u_pointSize');
    this.uMinZ = gl.getUniformLocation(this.program, 'u_minZ');
    this.uMaxZ = gl.getUniformLocation(this.program, 'u_maxZ');

    // VAO propio para no ensuciar el estado WebGL2 interno de MapLibre
    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const aPos = gl.getAttribLocation(this.program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  render(gl: WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    if (!this.visible || !this.program || !this.vao || !this.buffer) return;
    if (this.needsUpload && this.pendingData) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.pendingData, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      this.needsUpload = false;
    }
    if (this.pointCount === 0 || !this.origin) return;

    const m = translateCameraMatrix(options.defaultProjectionData.mainMatrix, this.origin);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uMatrix, false, m);
    gl.uniform1f(this.uPointSize, this.pointSize * window.devicePixelRatio);
    gl.uniform1f(this.uMinZ, this.minZ);
    gl.uniform1f(this.uMaxZ, this.maxZ);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.POINTS, 0, this.pointCount);
    gl.bindVertexArray(null);
  }

  onRemove(_map: maplibregl.Map, gl: WebGL2RenderingContext): void {
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
    this.buffer = null;
    this.vao = null;
    this.program = null;
    this.map = undefined;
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
