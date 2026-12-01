import type { Point3D, PointCloudLoadOptions, PointCloudLoader } from '../core/types';

/** Parsea una nube de puntos ASCII en formato `lng lat z`. */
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

/** Descarga y parsea una nube ASCII .xyz (lng lat z). */
export async function loadXYZ(url: string): Promise<Point3D[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo cargar ${url} (${res.status})`);
  return parseXYZ(await res.text());
}

/** Cargador de nubes en texto plano (.xyz / .txt). */
export class XyzLoader implements PointCloudLoader {
  readonly id = 'xyz';

  canLoad(url: string): boolean {
    return /\.(xyz|txt)(\?.*)?$/i.test(url);
  }

  load(url: string, _options: PointCloudLoadOptions = {}): Promise<Point3D[]> {
    return loadXYZ(url);
  }
}
