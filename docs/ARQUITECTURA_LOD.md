# Plan de Arquitectura y Pasos para LOD Dinámico (COPC + MapLibre)

Este documento define la refactorización arquitectónica previa necesaria para pasar de una carga monolítica completa a un sistema de **LOD por nodos del octree** basado en el combo **Visibilidad 3D + Ratio Diagonal/Distancia (`D / d`) + Presupuesto de Puntos (`Point Budget` + LRU)**.

---

## 1. Diagnóstico de la arquitectura actual

Actualmente el flujo está acoplado en un único array plano y un único buffer WebGL:

- **`src/plugin/CopcLoader.ts`**: `loadCopc()` llama a `loadAllNodes()` para recorrer toda la jerarquía y descarga secuencia a secuencia **todos** los niveles (`0..N`), acumulándolos en un único `Point3D[]`.
- **`src/plugin/PointCloudLayer.ts`**: `setPoints()` recalcula el centroide y sube un único `Float32Array` a un solo `WebGLBuffer` (`gl.bufferData`), dibujando siempre la totalidad de puntos con un único `gl.drawArrays`.
- **`src/plugin/MiniLidarPlugin.ts`**: en cada nivel `onProgress` vuelve a llamar a `this.loadPoints(pts, false)`, re-proyectando y re-subiendo toda la nube acumulada.

**Por qué esto impide hacer LOD y borrar puntos no visibles:**
1. No existe granularidad por nodo ni en CPU ni en GPU (`WebGLBuffer`).
2. No se guardan las cajas envolventes (AABB) de los nodos del octree para evaluar visibilidad o distancia.
3. Si se descarga todo en un solo buffer, no se puede dejar de dibujar ni liberar VRAM de un nodo concreto al hacer zoom o mover la cámara.

---

## 2. Arquitectura objetivo (módulos desacoplados)

La idea es dividir el flujo en 4 piezas pequeñas con contratos claros para poder cambiar el criterio de LOD o añadir impostores/props/precarga más adelante sin reescribir el renderizador ni el loader:

```text
  Cámara MapLibre (mainMatrix, cameraPos, zoom)
                      │
                      ▼
            ┌──────────────────┐
            │   LodSelector    │  ◄── Puro / sin WebGL ni HTTP
            │ (Visibilidad +   │      Fácil de cambiar o testear
            │  D/d + Budget)   │
            └────────┬─────────┘
                     │  { renderKeys, loadKeys, evictKeys }
         ┌───────────┴───────────┐
         ▼                       ▼
┌─────────────────┐     ┌──────────────────┐
│   CopcSession   │     │ PointCloudLayer  │
│ (Streaming por  │────▶│ (Caché GPU LRU   │
│  nodo + Abort)  │     │  1 buffer/nodo)  │
└─────────────────┘     └──────────────────┘
```

### Contratos de datos recomendados

```ts
export interface OctreeNodeMeta {
  key: string;              // "depth-x-y-z"
  depth: number;
  pointCount: number;
  /** Centro del nodo en Mercator relativo al origen común de la nube */
  center: [number, number, number];
  /** Esquinas min/max en Mercator relativo al origen común */
  min: [number, number, number];
  max: [number, number, number];
  /** Diagonal 3D del nodo en espacio Mercator relativo */
  diagonal: number;
  /** Espaciado aproximado entre puntos de este nivel (en metros) */
  spacing: number;
  children: string[];
}
```

> **Punto clave:** fijar un **único `origin` (`MercatorCoordinate`) global** para toda la nube (calculado a partir de la cabecera/cubo COPC) desde el principio. Así no hay que recalcular posiciones de los nodos ya subidos cuando llegan nodos nuevos.

---

## 3. Pasos de implementación sobre la arquitectura

### Paso 1 — Extraer el catálogo del octree COPC sin descargar puntos (`CopcLoader.ts`)
- [ ] Separar la inicialización de la descarga de puntos en una clase o sesión (`CopcSession` / `CopcStreamingSource`).
- [ ] En `init()`:
  - Abrir el archivo con `Copc.create(getter)` y obtener `copc.info` (cubo raíz `cube` y `spacing` raíz), `wkt` y `baseZ` (si `groundAlign` está activo).
  - Calcular el **origen Mercator único** (`origin`) a partir del centro de `copc.info.cube` reproyectado a WGS84.
  - Construir la jerarquía de `OctreeNodeMeta` para los nodos (`key`, `depth`, `pointCount`, `children`, `min`, `max`, `center`, `diagonal`, `spacing`).
  - *(Mejora opcional posterior: cargar las subpáginas `Hierarchy.Page` bajo demanda en lugar de `loadAllNodes` al inicio).*
- [ ] Exponer un método unitario `loadNode(key, signal?: AbortSignal): Promise<Float32Array>` que descargue y decodifique **solo** ese nodo con `Copc.loadPointDataView`, reproyecte sus puntos con `proj4` y devuelva un `Float32Array` ya en coordenadas Mercator relativas a `origin` (stride 3: `dx, dy, dz`).

### Paso 2 — Refactorizar `PointCloudLayer.ts` a gestión multi-nodo + LRU
- [ ] Reemplazar el `buffer` y `vao` únicos por un diccionario de nodos en GPU:
  ```ts
  interface GpuNode {
    key: string;
    vao: WebGLVertexArrayObject;
    buffer: WebGLBuffer;
    pointCount: number;
    lastUsedFrame: number;
  }
  ```
- [ ] Añadir métodos granulares en `PointCloudLayer`:
  - `upsertNode(key: string, data: Float32Array, pointCount: number)`: crea su VAO/VBO, sube los datos con `gl.bufferData(..., gl.STATIC_DRAW)` y registra `lastUsedFrame`.
  - `setActiveNodes(keys: string[])`: define el subconjunto exacto de nodos que se dibujará en el frame actual (actualizando `lastUsedFrame`).
  - `evictNodes(keys: string[])` o `trimToBudget(maxPoints: number, protectedKeys: Set<string>)`: ordena por `lastUsedFrame` ascendente los nodos no activos y libera memoria real con `gl.deleteBuffer` y `gl.deleteVertexArray`.
- [ ] En `render()`:
  - Iterar solo sobre `activeNodes` presentes en el `Map` de GPU y ejecutar `gl.drawArrays(gl.POINTS, 0, node.pointCount)` para cada uno.
  - Mantener el cálculo global de `minZ` / `maxZ` desde la cabecera COPC (o acumulado) para que la rampa de color por elevación sea estable y no cambie al aparecer/desaparecer nodos.

### Paso 3 — Implementar el `LodSelector` desacoplado (`src/plugin/LodSelector.ts`)
Crear un módulo puro (sin dependencias de DOM, HTTP ni WebGL) que reciba el árbol de nodos, el estado de cámara y las opciones de LOD, y devuelva:
- `renderKeys`: nodos que deben dibujarse en este frame.
- `loadKeys`: nodos necesarios que aún no están en GPU (ordenados por prioridad).
- `evictKeys`: nodos en GPU que ya superan el presupuesto y pueden borrarse.

Secuencia dentro del selector:
1. **Visibilidad 3D (Culling en NDC):** proyectar las 8 esquinas `[min/max]` del nodo con `mainMatrix` (trasladada a `origin` igual que en `render()`). Si todas quedan fuera del mismo plano de recorte (`x < -1`, `x > 1`, `y < -1`, `y > 1`, `z < -1` o `z > 1`), descartar el nodo y toda su rama.
2. **Criterio LOD (#3 — Diagonal / Distancia):** calcular la distancia `d` desde la posición de cámara (en el mismo espacio Mercator relativo) al centro del nodo.
   - Si `node.diagonal / d > detailThreshold` (ej. `0.5`–`1.0`) y tiene hijos, **evaluar sus hijos**.
   - *(Refinamiento opcional con #2)*: cortar también si `node.spacing <= minPixelSpacing * metersPerPixel`.
   - En caso contrario, seleccionar este nodo como hoja visual para esta vista.
   - *(Nota práctica)*: mientras los hijos aún se están descargando, mantener temporalmente al padre en `renderKeys` para evitar huecos visuales (*LOD fallback*).
3. **Presupuesto (#4 — Point Budget):** ordenar los nodos seleccionados por prioridad (`diagonal / d` descendente, o distancia ascendente) e ir aceptando hasta sumar `pointBudget` (ej. `500_000` o `1_000_000` puntos).

### Paso 4 — Orquestación y cola de descargas en `MiniLidarPlugin.ts`
- [ ] Reemplazar la carga única inicial por un bucle de actualización ligado a los eventos de MapLibre (`move`, `moveend`, `zoom`) con un *throttle* corto (ej. 50–100 ms) para no recalcular en exceso.
- [ ] Gestionar una cola de descargas activas con concurrencia limitada (ej. máximo 4–6 peticiones HTTP Range simultáneas):
  - Si un nodo en cola deja de estar en `loadKeys` tras un movimiento rápido de cámara, cancelar su `fetch` con `AbortController`.
  - Si un nodo en descarga termina y sigue siendo relevante, subirlo con `layer.upsertNode(...)` y llamar a `map.triggerRepaint()`.
- [ ] Actualizar el contador de la UI para mostrar información útil de depuración y benchmark:
  - Puntos dibujados en pantalla vs. puntos totales en caché GPU / nodos activos.

### Paso 5 — Validación y métricas (TFG)
- [ ] Verificar que al hacer *pan* o *zoom in/out* sobre `/eii-ulpgc.copc.laz`:
  - Los nodos fuera de pantalla dejan de dibujarse inmediatamente.
  - Al superar el `pointBudget`, los nodos más antiguos fuera de vista se eliminan de GPU (`gl.deleteBuffer`) sin parpadeos.
  - No hay fugas de VAO/VBO al desmontar el control (`onRemove`).
- [ ] Medir tiempos de selección de LOD, número de peticiones Range, memoria de buffers activos y FPS frente a la versión sin LOD.

---

## 4. Cómo prepara esta arquitectura las fases futuras

Una vez completados los pasos 1–5, las siguientes ampliaciones encajan sin rehacer el núcleo:

- **Zonas precargadas (*Prefetch / Pinned*):** añadir un conjunto `pinnedKeys` protegido frente al LRU y una segunda cola de baja prioridad para nodos vecinos al frustum cuando no queden `loadKeys` visibles pendientes.
- **Impostores:** en `LodSelector`, los nodos descartados para puntos por baja prioridad (`diagonal / d` bajo o fuera del `pointBudget`) pasan a `impostorKeys`; `PointCloudLayer` los dibuja con una pasada ligera (quads/splats) en vez de `gl.POINTS`.
- **Props 3D:** incluir elementos no-LiDAR en el cálculo de presupuesto y prioridad por distancia dentro del mismo planificador de escena.
