import type { Point3D, PointCloudLoadOptions, PointCloudLoader } from './types';

/**
 * Registro extensible de cargadores de nubes de puntos (OCP / DIP).
 * Permite añadir nuevos formatos sin modificar el núcleo ni el renderizador.
 */
export class LoaderRegistry {
  private readonly loaders: PointCloudLoader[] = [];

  constructor(initialLoaders: PointCloudLoader[] = []) {
    for (const loader of initialLoaders) {
      this.register(loader);
    }
  }

  /** Registra un cargador (reemplaza uno previo si comparte el mismo id). */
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
      const supported = this.loaders.map((l) => l.id).join(', ') || 'ninguno';
      throw new Error(`Formato no soportado para "${url}". Loaders registrados: ${supported}`);
    }
    return match;
  }

  async load(url: string, options: PointCloudLoadOptions = {}): Promise<Point3D[]> {
    const loader = options.format ? this.getById(options.format) : this.resolve(url);
    if (!loader) {
      throw new Error(`No existe ningún loader registrado con id "${options.format}"`);
    }
    return loader.load(url, options);
  }
}
