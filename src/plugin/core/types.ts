/** 3D geographic coordinate in WGS84 (lng, lat) and elevation in meters. */
export interface Point3D {
  lng: number;
  lat: number;
  z: number;
}

/** Local spatial origin in Mercator coordinates and its associated geographic center. */
export interface LocalOrigin {
  x: number;
  y: number;
  z: number;
  lng: number;
  lat: number;
  meanZ: number;
}

/** Preprocessed point cloud stored as Float32 offsets relative to the local origin. */
export interface PreparedPointCloud {
  origin: LocalOrigin | null;
  positions: Float32Array;
  pointCount: number;
  minZ: number;
  maxZ: number;
}

/** Common loading options for any point cloud format. */
export interface PointCloudLoadOptions {
  /** Subtracts the minimum elevation to rest the cloud on the flat map (default: true). */
  groundAlign?: boolean;
  /** Maximum octree depth to download when supported by the format. */
  maxDepth?: number;
  /** Vertical offset in meters applied to the cloud (default: 0). */
  zOffset?: number;
  /** Forces a specific loader ID instead of auto-detecting it from the URL. */
  format?: string;
  /** Callback invoked after loading each level of detail (LOD 0, 1, 2...). */
  onProgress?: (points: Point3D[], depth: number) => void;
}

/** Common contract for loaders supporting different point cloud formats (OCP / LSP). */
export interface PointCloudLoader {
  readonly id: string;
  canLoad(url: string): boolean;
  load(url: string, options?: PointCloudLoadOptions): Promise<Point3D[]>;
}

/** Rendering contract for single-buffer and multi-node point clouds (ISP / DIP). */
export interface PointCloudRenderer {
  readonly id: string;
  visible: boolean;
  pointSize: number;
  setPreparedCloud(cloud: PreparedPointCloud): void;
  setCloudMetadata(origin: LocalOrigin, minZ: number, maxZ: number): void;
  upsertNode(node: LoadedNodeData): void;
  setActiveNodes(keys: string[]): void;
  hasNode(key: string): boolean;
  clearNodes(): void;
  getRenderedPointCount(): number;
}

/** Target point used to orbit the camera around the cloud. */
export interface OrbitTarget {
  center: [number, number];
  elevation: number;
}

/** Spatial metadata for an octree node in Mercator space relative to the common origin */
export interface OctreeNodeMeta {
  key: string;
  depth: number;
  pointCount: number;
  center: [number, number, number];
  diagonal: number;
  children: string[];
}

/** Projected Float32 point data for a single downloaded octree node */
export interface LoadedNodeData {
  key: string;
  positions: Float32Array;
  pointCount: number;
}