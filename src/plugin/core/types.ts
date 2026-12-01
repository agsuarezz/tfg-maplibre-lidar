/** Coordenada geográfica 3D en WGS84 (lng, lat) y elevación en metros. */
export interface Point3D {
  lng: number;
  lat: number;
  z: number;
}

/** Origen espacial local en coordenadas Mercator y su centro geográfico asociado. */
export interface LocalOrigin {
  x: number;
  y: number;
  z: number;
  lng: number;
  lat: number;
  meanZ: number;
}

/** Nube de puntos preprocesada en desplazamientos Float32 relativos al origen local. */
export interface PreparedPointCloud {
  origin: LocalOrigin | null;
  positions: Float32Array;
  pointCount: number;
  minZ: number;
  maxZ: number;
}

/** Opciones comunes de carga para cualquier formato de nube de puntos. */
export interface PointCloudLoadOptions {
  /** Resta la cota mínima para apoyar la nube sobre el mapa plano (por defecto true). */
  groundAlign?: boolean;
  /** Profundidad máxima del octree a descargar cuando el formato lo soporte. */
  maxDepth?: number;
  /** Desplazamiento vertical en metros aplicado a la nube (por defecto 0). */
  zOffset?: number;
  /** Fuerza un identificador de loader concreto en lugar de autodetectarlo por URL. */
  format?: string;
  /** Callback tras cargar cada nivel de detalle (LOD 0, 1, 2...). */
  onProgress?: (points: Point3D[], depth: number) => void;
}

/** Contrato común para cargadores de distintos formatos de nube de puntos (OCP / LSP). */
export interface PointCloudLoader {
  readonly id: string;
  canLoad(url: string): boolean;
  load(url: string, options?: PointCloudLoadOptions): Promise<Point3D[]>;
}

/** Contrato mínimo de renderizado de nubes preparadas (ISP / DIP). */
export interface PointCloudRenderer {
  readonly id: string;
  visible: boolean;
  pointSize: number;
  setPreparedCloud(cloud: PreparedPointCloud): void;
}

/** Punto objetivo para orbitar la cámara alrededor de la nube. */
export interface OrbitTarget {
  center: [number, number];
  elevation: number;
}
