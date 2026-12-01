import type * as maplibregl from 'maplibre-gl';
import { LoaderRegistry } from '../core/LoaderRegistry';
import { preparePointCloud } from '../core/MercatorCore';
import type {
  Point3D,
  PointCloudLoadOptions,
  PointCloudLoader,
  PointCloudRenderer,
} from '../core/types';
import { CopcLoader } from '../loaders/CopcLoader';
import { XyzLoader } from '../loaders/XyzLoader';
import { PointCloudLayer } from '../rendering/PointCloudLayer';
import { OrbitController } from './OrbitController';

export type MapLibrePointCloudRenderer = PointCloudRenderer & maplibregl.CustomLayerInterface;

export interface MiniLidarOptions {
  layerId?: string;
  pointSize?: number;
  renderer?: MapLibrePointCloudRenderer;
  loaders?: PointCloudLoader[];
  registry?: LoaderRegistry;
  orbitController?: OrbitController;
}

/** Control de MapLibre que coordina la carga multiformato, el Core espacial y el renderizador. */
export class MiniLidarPlugin implements maplibregl.IControl {
  private map?: maplibregl.Map;
  private readonly renderer: MapLibrePointCloudRenderer;
  private readonly registry: LoaderRegistry;
  private readonly orbit: OrbitController;
  private container?: HTMLDivElement;
  private countEl?: HTMLDivElement;
  private toggleBtn?: HTMLButtonElement;
  private center: [number, number] | null = null;
  private centerZ = 0;

  constructor(options: MiniLidarOptions = {}) {
    this.renderer =
      options.renderer ?? new PointCloudLayer(options.layerId ?? 'mini-lidar-layer', options.pointSize ?? 5);
    this.registry =
      options.registry ?? new LoaderRegistry([new CopcLoader(), new XyzLoader()]);
    if (options.loaders) {
      for (const loader of options.loaders) this.registry.register(loader);
    }
    this.orbit = options.orbitController ?? new OrbitController();
  }

  onAdd(map: maplibregl.Map): HTMLElement {
    this.map = map;
    const addLayer = () => {
      if (this.map && !this.map.getLayer(this.renderer.id)) this.map.addLayer(this.renderer);
    };
    if (map.isStyleLoaded()) addLayer();
    else map.once('load', addLayer);

    this.orbit.attach(map, () =>
      this.center ? { center: this.center, elevation: this.centerZ } : null
    );

    const btnCss =
      'flex:1;width:auto;height:auto;padding:3px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:11px;cursor:pointer;';
    const box = document.createElement('div');
    box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    box.style.cssText = 'padding:8px 10px;font:12px/1.4 system-ui,sans-serif;min-width:145px;';
    box.innerHTML =
      '<div style="font-weight:700;margin-bottom:2px;">Mini LiDAR</div>' +
      '<div data-count style="color:#475569;margin-bottom:6px;">Cargando...</div>' +
      `<div style="display:flex;gap:4px;"><button type="button" data-center style="${btnCss}">Centrar</button>` +
      `<button type="button" data-toggle style="${btnCss}">Ocultar</button></div>`;

    this.countEl = box.querySelector('[data-count]')!;
    this.toggleBtn = box.querySelector('[data-toggle]')!;
    box.querySelector('[data-center]')!.addEventListener('click', () => this.flyToCloud());
    this.toggleBtn.addEventListener('click', () => {
      this.renderer.visible = !this.renderer.visible;
      this.toggleBtn!.textContent = this.renderer.visible ? 'Ocultar' : 'Mostrar';
      this.map?.triggerRepaint();
    });

    this.container = box;
    return box;
  }

  onRemove(): void {
    this.orbit.detach();
    if (this.map?.getLayer(this.renderer.id)) this.map.removeLayer(this.renderer.id);
    this.container?.remove();
    this.map = undefined;
  }

  /** Registra un nuevo cargador en tiempo de ejecución (OCP). */
  registerLoader(loader: PointCloudLoader): this {
    this.registry.register(loader);
    return this;
  }

  /** Prepara los puntos en el Core espacial, los envía al renderizador y actualiza el centro 3D. */
  loadPoints(points: Point3D[], flyTo = false, zOffset = 0): void {
    const prepared = preparePointCloud(points, zOffset);
    this.renderer.setPreparedCloud(prepared);
    if (this.countEl) this.countEl.textContent = `${prepared.pointCount.toLocaleString('es-ES')} puntos`;
    if (!prepared.origin) {
      this.center = null;
      this.centerZ = 0;
      return;
    }
    this.center = [prepared.origin.lng, prepared.origin.lat];
    this.centerZ = prepared.origin.meanZ;
    if (flyTo) this.flyToCloud();
    else this.map?.jumpTo({ center: this.center, elevation: this.centerZ });
  }

  /** Carga cualquier formato soportado por el LoaderRegistry. */
  async load(url: string, flyTo = true, options: PointCloudLoadOptions = {}): Promise<void> {
    const zOffset = options.zOffset ?? 0;
    let receivedProgress = false;
    const points = await this.registry.load(url, {
      ...options,
      onProgress: (pts, depth) => {
        receivedProgress = true;
        this.loadPoints(pts, false, zOffset);
        if (this.countEl) {
          this.countEl.textContent = `${pts.length.toLocaleString('es-ES')} puntos (LOD ${depth})`;
        }
        options.onProgress?.(pts, depth);
      },
    });

    if (!receivedProgress) {
      this.loadPoints(points, flyTo, zOffset);
      return;
    }

    if (this.countEl) this.countEl.textContent = `${points.length.toLocaleString('es-ES')} puntos`;
    if (flyTo) this.flyToCloud();
  }

  /** Descarga y parsea una nube ASCII .xyz (lng lat z). */
  async loadXYZ(url: string, flyTo = true): Promise<void> {
    await this.load(url, flyTo, { format: 'xyz' });
  }

  /** Descarga y renderiza progresivamente por niveles (LOD) un archivo .copc.laz. */
  async loadCopc(
    url: string,
    flyTo = true,
    options: Omit<PointCloudLoadOptions, 'onProgress' | 'format'> = {}
  ): Promise<void> {
    await this.load(url, flyTo, { ...options, format: 'copc' });
  }

  flyToCloud(): void {
    if (this.map && this.center) {
      this.map.flyTo({ center: this.center, elevation: this.centerZ, zoom: 17.8, pitch: 58, bearing: -25 });
    }
  }
}
