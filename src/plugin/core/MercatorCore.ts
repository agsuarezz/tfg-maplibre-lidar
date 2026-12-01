import * as maplibregl from 'maplibre-gl';
import type { LocalOrigin, Point3D, PreparedPointCloud } from './types';

/**
 * Proyecta una nube de puntos WGS84 a desplazamientos Mercator Float32
 * relativos a un origen local común para evitar temblor de precisión (jittering).
 */
export function preparePointCloud(points: Point3D[], zOffset = 0): PreparedPointCloud {
  if (points.length === 0) {
    return {
      origin: null,
      positions: new Float32Array(0),
      pointCount: 0,
      minZ: 0,
      maxZ: 0,
    };
  }

  let sumLng = 0;
  let sumLat = 0;
  let sumZ = 0;
  for (const p of points) {
    sumLng += p.lng;
    sumLat += p.lat;
    sumZ += p.z;
  }

  const meanLng = sumLng / points.length;
  const meanLat = sumLat / points.length;
  const meanZ = sumZ / points.length + zOffset;
  const mcOrigin = maplibregl.MercatorCoordinate.fromLngLat([meanLng, meanLat], 0);

  const origin: LocalOrigin = {
    x: mcOrigin.x,
    y: mcOrigin.y,
    z: mcOrigin.z,
    lng: meanLng,
    lat: meanLat,
    meanZ,
  };

  const positions = new Float32Array(points.length * 3);
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const mc = maplibregl.MercatorCoordinate.fromLngLat([p.lng, p.lat], p.z + zOffset);
    const dz = mc.z - origin.z;
    positions[i * 3] = mc.x - origin.x;
    positions[i * 3 + 1] = mc.y - origin.y;
    positions[i * 3 + 2] = dz;
    if (dz < minZ) minZ = dz;
    if (dz > maxZ) maxZ = dz;
  }

  return {
    origin,
    positions,
    pointCount: points.length,
    minZ,
    maxZ,
  };
}

/**
 * Traslada la matriz de cámara de MapLibre en Float64 al origen local de la nube
 * antes de convertirla a Float32Array para su uso en GPU.
 */
export function translateCameraMatrix(
  mainMatrix: ArrayLike<number>,
  origin: Pick<LocalOrigin, 'x' | 'y' | 'z'>
): Float32Array {
  const m = new Float32Array(mainMatrix);
  for (let r = 0; r < 4; r++) {
    m[12 + r] =
      mainMatrix[r] * origin.x +
      mainMatrix[4 + r] * origin.y +
      mainMatrix[8 + r] * origin.z +
      mainMatrix[12 + r];
  }
  return m;
}
