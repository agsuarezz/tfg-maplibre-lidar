import { Bounds, Copc, Key, type Hierarchy } from 'copc';
import { createLazPerf, type LazPerf } from 'laz-perf';
import lazPerfWasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url';
import proj4 from 'proj4';
import { createLocalOrigin, toRelativeMercator } from '../core/MercatorCore';
import type { LoadedNodeData, LocalOrigin, OctreeNodeMeta } from '../core/types';

let lazPerfPromise: Promise<LazPerf> | null = null;

function getLazPerf(): Promise<LazPerf> {
  return (lazPerfPromise ??= createLazPerf({ locateFile: () => lazPerfWasmUrl }));
}

/** HTTP byte-range reader to fetch only the requested parts of the COPC file. */
function createRangeGetter(url: string) {
  return async (begin: number, end: number): Promise<Uint8Array> => {
    const res = await fetch(url, { headers: { Range: `bytes=${begin}-${end - 1}` } });
    if (!res.ok) throw new Error(`HTTP error ${res.status} while reading ${url}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    return res.status === 206 ? bytes : bytes.subarray(begin, end);
  };
}

/** Recursively traverses COPC hierarchy pages to retrieve all nodes. */
async function loadAllNodes(
  getter: (begin: number, end: number) => Promise<Uint8Array>,
  page: Hierarchy.Page,
  out: Hierarchy.Node.Map = {}
): Promise<Hierarchy.Node.Map> {
  const subtree = await Copc.loadHierarchyPage(getter, page);
  Object.assign(out, subtree.nodes);
  for (const subPage of Object.values(subtree.pages)) {
    if (subPage) await loadAllNodes(getter, subPage, out);
  }
  return out;
}

export interface CopcSessionOptions {
  groundAlign?: boolean;
  zOffset?: number;
}

/**
 * Streaming session over a COPC file:
 * - `CopcSession.open()` downloads only the header and octree hierarchy (no point data).
 * - `loadNode(key)` downloads, decodes, and projects a single octree node on demand.
 */
export class CopcSession {
  readonly origin: LocalOrigin;
  readonly minZ: number;
  readonly maxZ: number;
  readonly rootKey = '0-0-0-0';
  readonly nodes: Map<string, OctreeNodeMeta>;

  private readonly getter: (begin: number, end: number) => Promise<Uint8Array>;
  private readonly copc: Copc;
  private readonly lazPerf: LazPerf;
  private readonly rawNodes: Hierarchy.Node.Map;
  private readonly toWgs84: proj4.Converter | null;
  private readonly groundAlign: boolean;
  private readonly baseZ: number;
  private readonly zOffset: number;

  private constructor(params: {
    origin: LocalOrigin;
    minZ: number;
    maxZ: number;
    nodes: Map<string, OctreeNodeMeta>;
    getter: (begin: number, end: number) => Promise<Uint8Array>;
    copc: Copc;
    lazPerf: LazPerf;
    rawNodes: Hierarchy.Node.Map;
    toWgs84: proj4.Converter | null;
    groundAlign: boolean;
    baseZ: number;
    zOffset: number;
  }) {
    this.origin = params.origin;
    this.minZ = params.minZ;
    this.maxZ = params.maxZ;
    this.nodes = params.nodes;
    this.getter = params.getter;
    this.copc = params.copc;
    this.lazPerf = params.lazPerf;
    this.rawNodes = params.rawNodes;
    this.toWgs84 = params.toWgs84;
    this.groundAlign = params.groundAlign;
    this.baseZ = params.baseZ;
    this.zOffset = params.zOffset;
  }

  /** Opens the COPC file, fixes the global origin, and builds the octree catalog without fetching points. */
  static async open(url: string, options: CopcSessionOptions = {}): Promise<CopcSession> {
    const groundAlign = options.groundAlign ?? true;
    const zOffset = options.zOffset ?? 0;

    const getter = createRangeGetter(url);
    const [lazPerf, copc] = await Promise.all([getLazPerf(), Copc.create(getter)]);
    const rawNodes = await loadAllNodes(getter, copc.info.rootHierarchyPage);
    const toWgs84 = copc.wkt ? proj4(copc.wkt, 'EPSG:4326') : null;

    // 1. Compute the single global origin and vertical color range (minZ/maxZ) from the header
    const hasHeaderBounds =
      copc.header.max[0] > copc.header.min[0] && copc.header.max[1] > copc.header.min[1];
    const [hMinX, hMinY, hMinZ] = hasHeaderBounds ? copc.header.min : Bounds.min(copc.info.cube);
    const [hMaxX, hMaxY, hMaxZ] = hasHeaderBounds ? copc.header.max : Bounds.max(copc.info.cube);

    const [originLng, originLat] = toWgs84
      ? toWgs84.forward([(hMinX + hMaxX) * 0.5, (hMinY + hMaxY) * 0.5])
      : [(hMinX + hMaxX) * 0.5, (hMinY + hMaxY) * 0.5];

    const baseZ = groundAlign && hMaxZ > hMinZ ? hMinZ : 0;
    const minAlt = (groundAlign ? hMinZ - baseZ : hMinZ) + zOffset;
    const maxAlt = (groundAlign ? hMaxZ - baseZ : hMaxZ) + zOffset;
    const origin = createLocalOrigin(originLng, originLat, (minAlt + maxAlt) * 0.5);

    const minZ = toRelativeMercator(originLng, originLat, minAlt, origin)[2];
    const maxZ = toRelativeMercator(originLng, originLat, maxAlt, origin)[2];

    // 2. Build spatial metadata (center and diagonal) for every octree node
    const nodes = new Map<string, OctreeNodeMeta>();

    for (const [key, rawNode] of Object.entries(rawNodes)) {
      if (!rawNode || rawNode.pointCount === 0) continue;

      const parsedKey = Key.parse(key);
      const [nMinX, nMinY, nMinZ, nMaxX, nMaxY, nMaxZ] = Bounds.stepTo(copc.info.cube, parsedKey);

      // Clamp the octree cube Z to the actual cloud elevation bounds so the node center doesn't float high above ground
      const clampedMinZ = Math.max(nMinZ, hMinZ);
      const clampedMaxZ = Math.min(nMaxZ, hMaxZ);
      const nodeMinZ = clampedMaxZ >= clampedMinZ ? clampedMinZ : nMinZ;
      const nodeMaxZ = clampedMaxZ >= clampedMinZ ? clampedMaxZ : nMaxZ;

      const [minLng, minLat] = toWgs84 ? toWgs84.forward([nMinX, nMinY]) : [nMinX, nMinY];
      const [maxLng, maxLat] = toWgs84 ? toWgs84.forward([nMaxX, nMaxY]) : [nMaxX, nMaxY];

      const minRel = toRelativeMercator(
        minLng,
        minLat,
        (groundAlign ? nodeMinZ - baseZ : nodeMinZ) + zOffset,
        origin
      );
      const maxRel = toRelativeMercator(
        maxLng,
        maxLat,
        (groundAlign ? nodeMaxZ - baseZ : nodeMaxZ) + zOffset,
        origin
      );

      const center: [number, number, number] = [
        (minRel[0] + maxRel[0]) * 0.5,
        (minRel[1] + maxRel[1]) * 0.5,
        (minRel[2] + maxRel[2]) * 0.5,
      ];
      const diagonal = Math.hypot(
        maxRel[0] - minRel[0],
        maxRel[1] - minRel[1],
        maxRel[2] - minRel[2]
      );

      nodes.set(key, {
        key,
        depth: parsedKey[0],
        pointCount: rawNode.pointCount,
        center,
        diagonal,
        children: [],
      });
    }

    // 3. Link each node to its parent so the octree can be traversed top-down
    for (const meta of nodes.values()) {
      if (meta.depth === 0) continue;
      const parentKey = Key.toString(Key.up(meta.key));
      nodes.get(parentKey)?.children.push(meta.key);
    }

    return new CopcSession({
      origin,
      minZ,
      maxZ,
      nodes,
      getter,
      copc,
      lazPerf,
      rawNodes,
      toWgs84,
      groundAlign,
      baseZ,
      zOffset,
    });
  }

  /** Downloads, decodes, and projects only the points belonging to a single node. */
  async loadNode(key: string): Promise<LoadedNodeData> {
    const rawNode = this.rawNodes[key];
    if (!rawNode || rawNode.pointCount === 0) {
      return { key, positions: new Float32Array(0), pointCount: 0 };
    }

    const view = await Copc.loadPointDataView(this.getter, this.copc, rawNode, {
      lazPerf: this.lazPerf,
      include: ['X', 'Y', 'Z'],
    });

    const getX = view.getter('X');
    const getY = view.getter('Y');
    const getZ = view.getter('Z');
    const positions = new Float32Array(view.pointCount * 3);

    for (let i = 0; i < view.pointCount; i++) {
      const [lng, lat] = this.toWgs84
        ? this.toWgs84.forward([getX(i), getY(i)])
        : [getX(i), getY(i)];
      const alt = (this.groundAlign ? getZ(i) - this.baseZ : getZ(i)) + this.zOffset;
      const [dx, dy, dz] = toRelativeMercator(lng, lat, alt, this.origin);
      positions[i * 3] = dx;
      positions[i * 3 + 1] = dy;
      positions[i * 3 + 2] = dz;
    }

    return { key, positions, pointCount: view.pointCount };
  }
}