import type { Point3D, PointCloudLoadOptions, PointCloudLoader } from '../core/types';

/** Parses an ASCII point cloud in `lng lat z` format. */
export function parseXYZ(text: string): Point3D[] {
  const points: Point3D[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [lng, lat, z] = line.split(/\s+/).map(Number);
    if (Number.isFinite(lng) && Number.isFinite(lat) && Number.isFinite(z)) {
      points.push({ lng, lat, z });
    }
  }
  return points;
}

/** Downloads and parses an ASCII .xyz (lng lat z) point cloud. */
export async function loadXYZ(url: string): Promise<Point3D[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  return parseXYZ(await res.text());
}

/** Loader for plain-text point clouds (.xyz / .txt). */
export class XyzLoader implements PointCloudLoader {
  readonly id = 'xyz';

  canLoad(url: string): boolean {
    return /\.(xyz|txt)(\?.*)?$/i.test(url);
  }

  load(url: string, _options: PointCloudLoadOptions = {}): Promise<Point3D[]> {
    return loadXYZ(url);
  }
}
