# Architecture Plan and Steps for Dynamic LOD (COPC + MapLibre)

This document defines the architectural refactoring required to move from a monolithic full-cloud load to an **octree node-based LOD** system built around **3D Visibility + Diagonal/Distance Ratio (`D / d`) + Point Budget (`Point Budget` + LRU)**.

---

## 1. Diagnosis of the Current Architecture

Currently, the pipeline is coupled into a single flat array and a single WebGL buffer:

- **`src/plugin/CopcLoader.ts`**: `loadCopc()` calls `loadAllNodes()` to traverse the entire hierarchy and sequentially downloads **all** levels (`0..N`), accumulating them into a single `Point3D[]`.
- **`src/plugin/PointCloudLayer.ts`**: `setPoints()` recalculates the centroid and uploads a single `Float32Array` to a single `WebGLBuffer` (`gl.bufferData`), always drawing all points with a single `gl.drawArrays`.
- **`src/plugin/MiniLidarPlugin.ts`**: on each `onProgress` level, it calls `this.loadPoints(pts, false)` again, re-projecting and re-uploading the entire accumulated point cloud.

**Why this prevents LOD and removing non-visible points:**
1. There is no per-node granularity on either CPU or GPU (`WebGLBuffer`).
2. Octree node bounding boxes (AABBs) are not stored to evaluate visibility or distance.
3. Because everything is downloaded into a single buffer, it is impossible to stop drawing or free VRAM for a specific node when zooming or moving the camera.

---

## 2. Target Architecture (Decoupled Modules)

The goal is to split the pipeline into 4 small pieces with clear contracts so we can change the LOD criterion or add impostors/props/prefetching later without rewriting the renderer or the loader:

```text
  MapLibre Camera (mainMatrix, cameraPos, zoom)
                       │
                       ▼
             ┌──────────────────┐
             │   LodSelector    │  ◄── Pure / no WebGL or HTTP
             │ (Visibility +    │      Easy to change or test
             │  D/d + Budget)   │
             └────────┬─────────┘
                      │  { renderKeys, loadKeys, evictKeys }
          ┌───────────┴───────────┐
          ▼                       ▼
 ┌─────────────────┐     ┌──────────────────┐
 │   CopcSession   │     │ PointCloudLayer  │
 │ (Per-node       │────▶│ (GPU LRU Cache   │
 │  streaming +    │     │  1 buffer/node)  │
 │  Abort)         │     │                  │
 └─────────────────┘     └──────────────────┘
```

### Recommended Data Contracts

```ts
export interface OctreeNodeMeta {
  key: string;              // "depth-x-y-z"
  depth: number;
  pointCount: number;
  /** Node center in Mercator space relative to the cloud's common origin */
  center: [number, number, number];
  /** Min/max corners in Mercator space relative to the common origin */
  min: [number, number, number];
  max: [number, number, number];
  /** 3D diagonal of the node in relative Mercator space */
  diagonal: number;
  /** Approximate spacing between points at this level (in meters) */
  spacing: number;
  children: string[];
}
```

> **Key point:** fix a **single global `origin` (`MercatorCoordinate`)** for the entire cloud (computed from the COPC header/cube) right from the start. That way, already-uploaded node positions never have to be recalculated when new nodes arrive.

---

## 3. Implementation Steps on the Architecture

### Step 1 — Extract the COPC octree catalog without downloading points (`CopcLoader.ts`)
- [ ] Separate initialization from point downloading into a class or session (`CopcSession` / `CopcStreamingSource`).
- [ ] In `init()`:
  - Open the file with `Copc.create(getter)` and obtain `copc.info` (root `cube` and root `spacing`), `wkt`, and `baseZ` (if `groundAlign` is enabled).
  - Compute the **single Mercator origin** (`origin`) from the center of `copc.info.cube` reprojected to WGS84.
  - Build the `OctreeNodeMeta` hierarchy for the nodes (`key`, `depth`, `pointCount`, `children`, `min`, `max`, `center`, `diagonal`, `spacing`).
  - *(Optional later improvement: load `Hierarchy.Page` subpages on demand instead of calling `loadAllNodes` upfront).*
- [ ] Expose a unit method `loadNode(key, signal?: AbortSignal): Promise<Float32Array>` that downloads and decodes **only** that node with `Copc.loadPointDataView`, reprojects its points with `proj4`, and returns a `Float32Array` already in Mercator coordinates relative to `origin` (stride 3: `dx, dy, dz`).

### Step 2 — Refactor `PointCloudLayer.ts` to multi-node management + LRU
- [ ] Replace the single `buffer` and `vao` with a dictionary of GPU nodes:
  ```ts
  interface GpuNode {
    key: string;
    vao: WebGLVertexArrayObject;
    buffer: WebGLBuffer;
    pointCount: number;
    lastUsedFrame: number;
  }
  ```
- [ ] Add granular methods in `PointCloudLayer`:
  - `upsertNode(key: string, data: Float32Array, pointCount: number)`: creates its VAO/VBO, uploads data with `gl.bufferData(..., gl.STATIC_DRAW)`, and records `lastUsedFrame`.
  - `setActiveNodes(keys: string[])`: sets the exact subset of nodes to draw on the current frame (updating `lastUsedFrame`).
  - `evictNodes(keys: string[])` or `trimToBudget(maxPoints: number, protectedKeys: Set<string>)`: sorts inactive nodes by ascending `lastUsedFrame` and frees actual GPU memory with `gl.deleteBuffer` and `gl.deleteVertexArray`.
- [ ] In `render()`:
  - Iterate only over `activeNodes` present in the GPU `Map` and run `gl.drawArrays(gl.POINTS, 0, node.pointCount)` for each.
  - Keep a global `minZ` / `maxZ` from the COPC header (or accumulated) so the elevation color ramp stays stable and does not shift as nodes appear or disappear.

### Step 3 — Implement the decoupled `LodSelector` (`src/plugin/LodSelector.ts`)
Create a pure module (with no DOM, HTTP, or WebGL dependencies) that takes the node tree, camera state, and LOD options, and returns:
- `renderKeys`: nodes to draw on this frame.
- `loadKeys`: needed nodes not yet on the GPU (sorted by priority).
- `evictKeys`: nodes on the GPU that exceed the budget and can be evicted.

Sequence inside the selector:
1. **3D Visibility (NDC Culling):** project the 8 `[min/max]` corners of the node with `mainMatrix` (translated to `origin` just as in `render()`). If all corners lie outside the same clip plane (`x < -1`, `x > 1`, `y < -1`, `y > 1`, `z < -1`, or `z > 1`), discard the node and its entire branch.
2. **LOD Criterion (#3 — Diagonal / Distance):** compute the distance `d` from the camera position (in the same relative Mercator space) to the node center.
   - If `node.diagonal / d > detailThreshold` (e.g. `0.5`–`1.0`) and it has children, **evaluate its children**.
   - *(Optional refinement with #2)*: also stop refining if `node.spacing <= minPixelSpacing * metersPerPixel`.
   - Otherwise, select this node as the visual leaf for this view.
   - *(Practical note)*: while children are still downloading, temporarily keep the parent in `renderKeys` to avoid visual holes (*LOD fallback*).
3. **Budget (#4 — Point Budget):** sort selected nodes by priority (descending `diagonal / d` or ascending distance) and accept nodes until reaching `pointBudget` (e.g. `500_000` or `1_000_000` points).

### Step 4 — Orchestration and download queue in `MiniLidarPlugin.ts`
- [ ] Replace the single initial load with an update loop tied to MapLibre events (`move`, `moveend`, `zoom`) with a short *throttle* (e.g. 50–100 ms) to avoid excessive recalculation.
- [ ] Manage an active download queue with bounded concurrency (e.g. max 4–6 concurrent HTTP Range requests):
  - If a queued node is no longer in `loadKeys` after a fast camera movement, cancel its `fetch` with `AbortController`.
  - If an in-flight node finishes and is still relevant, upload it with `layer.upsertNode(...)` and call `map.triggerRepaint()`.
- [ ] Update the UI counter to show useful debugging and benchmark info:
  - Points rendered on screen vs. total points in GPU cache / active nodes.

### Step 5 — Validation and metrics (Thesis / TFG)
- [ ] Verify that when panning or zooming in/out over `/eii-ulpgc.copc.laz`:
  - Off-screen nodes stop being drawn immediately.
  - When exceeding `pointBudget`, the oldest out-of-view nodes are evicted from GPU (`gl.deleteBuffer`) without flickering.
  - There are no VAO/VBO leaks when unmounting the control (`onRemove`).
- [ ] Measure LOD selection time, number of Range requests, active buffer memory, and FPS compared to the non-LOD version.

---

## 4. How This Architecture Prepares Future Phases

Once Steps 1–5 are complete, the following extensions fit cleanly without rewriting the core:

- **Prefetched / Pinned zones:** add a `pinnedKeys` set protected from LRU eviction and a second low-priority queue for nodes neighboring the frustum when no visible `loadKeys` remain pending.
- **Impostors:** in `LodSelector`, nodes skipped for point rendering due to low priority (low `diagonal / d` or outside `pointBudget`) move into `impostorKeys`; `PointCloudLayer` draws them with a lightweight pass (quads/splats) instead of `gl.POINTS`.
- **3D Props:** include non-LiDAR elements in the same distance-priority and budget calculation inside the scene planner.
