import type * as maplibregl from 'maplibre-gl';
import type { OrbitTarget } from '../core/types';

/** Controlador de órbita 3D con el botón derecho alrededor del objetivo de la nube. */
export class OrbitController {
  private cleanup?: () => void;

  attach(map: maplibregl.Map, getTarget: () => OrbitTarget | null): void {
    this.detach();
    map.dragRotate.disable();
    const canvas = map.getCanvas();
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 2) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const bearing = map.getBearing() + dx * 0.5;
      const pitch = Math.max(0, Math.min(map.getMaxPitch(), map.getPitch() - dy * 0.4));
      const target = getTarget();
      map.jumpTo({
        ...(target ? { center: target.center, elevation: target.elevation } : {}),
        bearing,
        pitch,
      });
    };
    const onMouseUp = () => {
      dragging = false;
    };

    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', onMouseUp);

    this.cleanup = () => {
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
      map.dragRotate.enable();
    };
  }

  detach(): void {
    this.cleanup?.();
    this.cleanup = undefined;
  }
}
