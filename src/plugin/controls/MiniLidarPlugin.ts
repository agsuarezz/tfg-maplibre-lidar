import type * as maplibregl from 'maplibre-gl';
import { LoaderRegistry } from '../core/LoaderRegistry';
import { selectLodNodes } from '../core/LodSelector';
import { getCameraRelativePosition, preparePointCloud } from '../core/MercatorCore';
import type {
  Point3D,
  PointCloudLoadOptions,
  PointCloudLoader,
  PointCloudRenderer,
} from '../core/types';
import { CopcLoader, CopcSession } from '../loaders/CopcLoader';
import { XyzLoader } from '../loaders/XyzLoader';
import { PointCloudLayer } from '../rendering/PointCloudLayer';
import { OrbitController } from './OrbitController';

export type MapLibrePointCloudRenderer = PointCloudRenderer & maplibregl.CustomLayerInterface;

export interface MiniLidarOptions {
  layerId?: string;
  pointSize?: number;
  /** Refine an octree node when `node.diagonal / distance > detailThreshold` (default: 0.5). */
  detailThreshold?: number;
  /** Hysteresis factor in (0, 1] to prevent LOD popping on small camera movements (default: 0.75). */
  lodHysteresis?: number;
  /** Maximum number of concurrent HTTP Range node downloads (default: 4). */
  maxConcurrentLoads?: number;
  renderer?: MapLibrePointCloudRenderer;
  loaders?: PointCloudLoader[];
  registry?: LoaderRegistry;
  orbitController?: OrbitController;
}

/** MapLibre control that coordinates multi-format loading, diagonal/distance LOD, and the renderer. */
export class MiniLidarPlugin implements maplibregl.IControl {
  private map?: maplibregl.Map;
  private readonly renderer: MapLibrePointCloudRenderer;
  private readonly registry: LoaderRegistry;
  private readonly orbit: OrbitController;
  private readonly detailThreshold: number;
  private readonly lodHysteresis: number;
  private readonly maxConcurrentLoads: number;

  private container?: HTMLDivElement;
  private countEl?: HTMLDivElement;
  private toggleBtn?: HTMLButtonElement;
  private center: [number, number] | null = null;
  private centerZ = 0;

  private session: CopcSession | null = null;
  private sessionToken = 0;
  private readonly inFlight = new Set<string>();
  private refinedKeys = new Set<string>();
  private loadQueue: string[] = [];
  private lodTimer: number | null = null;
  private readonly onCameraMove = () => this.scheduleLodUpdate();

  constructor(options: MiniLidarOptions = {}) {
    this.renderer =
      options.renderer ?? new PointCloudLayer(options.layerId ?? 'mini-lidar-layer', options.pointSize ?? 5);
    this.registry =
      options.registry ?? new LoaderRegistry([new CopcLoader(), new XyzLoader()]);
    if (options.loaders) {
      for (const loader of options.loaders) this.registry.register(loader);
    }
    this.orbit = options.orbitController ?? new OrbitController();
    this.detailThreshold = options.detailThreshold ?? 0.5;
    this.lodHysteresis = options.lodHysteresis ?? 0.75;
    this.maxConcurrentLoads = options.maxConcurrentLoads ?? 4;
  }

  onAdd(map: maplibregl.Map): HTMLElement {
    this.map = map;
    const addLayer = () => {
      if (this.map && !this.map.getLayer(this.renderer.id)) this.map.addLayer(this.renderer);
    };
    if (map.isStyleLoaded()) addLayer();
    else map.once('load', addLayer);

    map.on('move', this.onCameraMove);
    map.on('moveend', this.onCameraMove);

    this.orbit.attach(map);

    const btnCss =
      'flex:1;width:auto;height:auto;padding:3px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:11px;cursor:pointer;';
    const box = document.createElement('div');
    box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    box.style.cssText = 'padding:8px 10px;font:12px/1.4 system-ui,sans-serif;min-width:165px;';
    box.innerHTML =
      '<div style="font-weight:700;margin-bottom:2px;">Mini LiDAR</div>' +
      '<div data-count style="color:#475569;margin-bottom:6px;">Loading...</div>' +
      `<div style="display:flex;gap:4px;"><button type="button" data-center style="${btnCss}">Center</button>` +
      `<button type="button" data-toggle style="${btnCss}">Hide</button></div>`;

    this.countEl = box.querySelector('[data-count]')!;
    this.toggleBtn = box.querySelector('[data-toggle]')!;
    box.querySelector('[data-center]')!.addEventListener('click', () => this.flyToCloud());
    this.toggleBtn.addEventListener('click', () => {
      this.renderer.visible = !this.renderer.visible;
      this.toggleBtn!.textContent = this.renderer.visible ? 'Hide' : 'Show';
      this.map?.triggerRepaint();
    });

    this.container = box;
    return box;
  }

  onRemove(): void {
    this.stopStreamingSession();
    this.map?.off('move', this.onCameraMove);
    this.map?.off('moveend', this.onCameraMove);
    this.orbit.detach();
    if (this.map?.getLayer(this.renderer.id)) this.map.removeLayer(this.renderer.id);
    this.container?.remove();
    this.map = undefined;
  }

  /** Registers a new loader at runtime (OCP). */
  registerLoader(loader: PointCloudLoader): this {
    this.registry.register(loader);
    return this;
  }

  /** Prepares points in the spatial Core, sends them to the renderer, and updates the 3D center. */
  loadPoints(points: Point3D[], flyTo = false, zOffset = 0): void {
    this.stopStreamingSession();
    const prepared = preparePointCloud(points, zOffset);
    this.renderer.setPreparedCloud(prepared);
    if (this.countEl) this.countEl.textContent = `${prepared.pointCount.toLocaleString('en-US')} points`;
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

  /** Loads any supported format; uses diagonal/distance LOD streaming automatically for COPC files. */
  async load(url: string, flyTo = true, options: PointCloudLoadOptions = {}): Promise<void> {
    const isCopc =
      options.format === 'copc' || (!options.format && /\.copc\.laz(\?.*)?$/i.test(url));

    if (isCopc) {
      await this.loadCopcLod(url, flyTo, options);
      return;
    }

    this.stopStreamingSession();
    const zOffset = options.zOffset ?? 0;
    const points = await this.registry.load(url, options);
    this.loadPoints(points, flyTo, zOffset);
  }

  /** Downloads and parses an ASCII .xyz (lng lat z) point cloud. */
  async loadXYZ(url: string, flyTo = true): Promise<void> {
    await this.load(url, flyTo, { format: 'xyz' });
  }

  /** Opens a .copc.laz file and streams nodes dynamically using diagonal/distance LOD. */
  async loadCopc(
    url: string,
    flyTo = true,
    options: Omit<PointCloudLoadOptions, 'onProgress' | 'format'> = {}
  ): Promise<void> {
    await this.loadCopcLod(url, flyTo, options);
  }

  flyToCloud(): void {
    if (this.map && this.center) {
      this.map.flyTo({ center: this.center, elevation: this.centerZ, zoom: 17.8, pitch: 58, bearing: -25 });
    }
  }

  private async loadCopcLod(
    url: string,
    flyTo: boolean,
    options: PointCloudLoadOptions
  ): Promise<void> {
    this.stopStreamingSession();
    const token = this.sessionToken;
    if (this.countEl) this.countEl.textContent = 'Opening COPC...';

    const session = await CopcSession.open(url, {
      groundAlign: options.groundAlign,
      zOffset: options.zOffset,
    });

    // Ignore if another cloud started loading or the control was removed while opening
    if (token !== this.sessionToken) return;

    this.session = session;
    this.renderer.clearNodes();
    this.renderer.setCloudMetadata(session.origin, session.minZ, session.maxZ);
    this.center = [session.origin.lng, session.origin.lat];
    this.centerZ = session.origin.meanZ;

    if (flyTo) this.flyToCloud();
    else this.map?.jumpTo({ center: this.center, elevation: this.centerZ });

    this.updateLod();
  }

  private scheduleLodUpdate(): void {
    if (!this.session || this.lodTimer !== null) return;
    this.lodTimer = window.setTimeout(() => {
      this.lodTimer = null;
      this.updateLod();
    }, 80);
  }

  private updateLod(): void {
    if (!this.session || !this.map) return;

    const cameraPos = getCameraRelativePosition(this.map, this.session.origin);
    const { renderKeys, loadKeys, refinedKeys } = selectLodNodes({
      nodes: this.session.nodes,
      rootKey: this.session.rootKey,
      cameraPos,
      isNodeLoaded: (key) => this.renderer.hasNode(key),
      detailThreshold: this.detailThreshold,
      previousRefinedKeys: this.refinedKeys,
      hysteresis: this.lodHysteresis,
    });

    this.refinedKeys = new Set(refinedKeys);
    this.renderer.setActiveNodes(renderKeys);
    this.loadQueue = loadKeys.filter((key) => !this.inFlight.has(key));
    this.updateCounter(renderKeys.length);
    this.pumpDownloadQueue();
  }

  private pumpDownloadQueue(): void {
    const session = this.session;
    if (!session) return;
    const token = this.sessionToken;

    while (this.inFlight.size < this.maxConcurrentLoads && this.loadQueue.length > 0) {
      const key = this.loadQueue.shift()!;
      if (this.inFlight.has(key) || this.renderer.hasNode(key)) continue;

      this.inFlight.add(key);
      session
        .loadNode(key)
        .then((nodeData) => {
          if (token !== this.sessionToken) return;
          this.renderer.upsertNode(nodeData);
          this.updateLod();
        })
        .catch((err) => {
          console.error(`Error loading COPC node ${key}:`, err);
        })
        .finally(() => {
          this.inFlight.delete(key);
          if (token === this.sessionToken) this.pumpDownloadQueue();
        });
    }
  }

  private updateCounter(activeNodeCount: number): void {
    if (!this.countEl || !this.session) return;
    const pts = this.renderer.getRenderedPointCount().toLocaleString('en-US');
    const totalNodes = this.session.nodes.size;
    this.countEl.textContent = `${pts} pts (${activeNodeCount}/${totalNodes} nodes)`;
  }

  private stopStreamingSession(): void {
    this.sessionToken++;
    this.session = null;
    this.loadQueue = [];
    this.inFlight.clear();
    this.refinedKeys.clear();
    if (this.lodTimer !== null) {
      window.clearTimeout(this.lodTimer);
      this.lodTimer = null;
    }
  }
}