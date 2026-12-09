import type { Point3D, PointCloudLoadOptions, PointCloudLoader } from './types';

/**
 * Extensible registry for point cloud loaders (OCP / DIP).
 * Allows adding new formats without modifying the core or renderer.
 */
export class LoaderRegistry {
  private readonly loaders: PointCloudLoader[] = [];

  constructor(initialLoaders: PointCloudLoader[] = []) {
    for (const loader of initialLoaders) {
      this.register(loader);
    }
  }

  /** Registers a loader (replaces an existing one if they share the same id). */
  register(loader: PointCloudLoader): this {
    const idx = this.loaders.findIndex((item) => item.id === loader.id);
    if (idx >= 0) this.loaders[idx] = loader;
    else this.loaders.push(loader);
    return this;
  }

  getById(id: string): PointCloudLoader | undefined {
    return this.loaders.find((loader) => loader.id === id);
  }

  resolve(url: string): PointCloudLoader {
    const match = this.loaders.find((loader) => loader.canLoad(url));
    if (!match) {
      const supported = this.loaders.map((l) => l.id).join(', ') || 'none';
      throw new Error(`Unsupported format for "${url}". Registered loaders: ${supported}`);
    }
    return match;
  }

  async load(url: string, options: PointCloudLoadOptions = {}): Promise<Point3D[]> {
    const loader = options.format ? this.getById(options.format) : this.resolve(url);
    if (!loader) {
      throw new Error(`No loader registered with id "${options.format}"`);
    }
    return loader.load(url, options);
  }
}
