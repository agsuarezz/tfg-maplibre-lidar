import * as maplibregl from 'maplibre-gl';
import type { LocalOrigin, Point3D, PreparedPointCloud } from './types';

/**
 * Projects a WGS84 point cloud into Float32 Mercator offsets
 * relative to a common local origin to avoid precision jittering.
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
 * Translates the MapLibre camera matrix in Float64 to the cloud's local origin
 * before converting it to a Float32Array for GPU use.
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

/** Creates a fixed local Mercator origin for an entire streaming session */
export function createLocalOrigin(lng: number, lat: number, meanZ: number): LocalOrigin {
  const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
  return {x: mc.x, y: mc.y, z: mc.z, lng, lat, meanZ};
}

/** Converts a WGS84 point (lng, lat, z in meters) to a Mercator offset relative to the origin */
export function toRelativeMercator(lng: number, lat: number, z: number, origin: Pick<LocalOrigin, 'x' | 'y' | 'z'>): [number, number, number] {
  const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], z);
  return [mc.x - origin.x, mc.y - origin.y, mc.z - origin.z];
}

/** Computes the MapLibre 3D camera position in Mercator space relative to the cloud origin. */
export function getCameraRelativePosition(
  map: maplibregl.Map,
  origin: Pick<LocalOrigin, 'x' | 'y' | 'z'>
): [number, number, number] {
  const center = map.getCenter();
  const centerMc = maplibregl.MercatorCoordinate.fromLngLat(
    [center.lng, center.lat],
    map.getCenterElevation()
  );

  const fovRad = (map.getVerticalFieldOfView() * Math.PI) / 180;
  const height = Math.max(map.getContainer().clientHeight, 1);
  const cameraToCenterPx = (0.5 * height) / Math.tan(fovRad * 0.5);
  const worldSize = 512 * Math.pow(2, map.getZoom());
  const distMercator = cameraToCenterPx / worldSize;

  const pitchRad = (map.getPitch() * Math.PI) / 180;
  const bearingRad = (map.getBearing() * Math.PI) / 180;
  const horiz = distMercator * Math.sin(pitchRad);

  const camX = centerMc.x - Math.sin(bearingRad) * horiz;
  const camY = centerMc.y + Math.cos(bearingRad) * horiz;
  const camZ = centerMc.z + distMercator * Math.cos(pitchRad);

  return [camX - origin.x, camY - origin.y, camZ - origin.z];
}