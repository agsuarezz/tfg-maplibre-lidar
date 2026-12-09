# Technical Analysis of `maplibre-gl-lidar`: Pros, Cons, and Roadmap for a New Plugin

This document analyzes the current architecture and implementation of **`maplibre-gl-lidar`** in depth to identify **what works well and should be preserved** and **which technical limitations must be resolved** when designing a new, improved custom plugin.

---

## 1. Summary of the Current Architecture

The plugin is structured around five main blocks:
- **MapLibre and deck.gl integration (`src/lib/core/`)**: [`DeckOverlay.ts`](./src/lib/core/DeckOverlay.ts) connects MapLibre with `@deck.gl/maplibre` (`MapLibreOverlay`), [`ViewportManager.ts`](./src/lib/core/ViewportManager.ts) computes the level of detail (LOD) from the camera, and [`LidarControl.ts`](./src/lib/core/LidarControl.ts) acts as the main controller and `IControl` interface.
- **Data loaders (`src/lib/loaders/`)**: [`PointCloudLoader.ts`](./src/lib/loaders/PointCloudLoader.ts) for full loading (LAS/LAZ/COPC), [`CopcStreamingLoader.ts`](./src/lib/loaders/CopcStreamingLoader.ts) for dynamic octree streaming of COPC files, and [`EptStreamingLoader.ts`](./src/lib/loaders/EptStreamingLoader.ts) for Entwine Point Tiles (EPT) datasets.
- **WebGL layer management (`src/lib/layers/`)**: [`PointCloudManager.ts`](./src/lib/layers/PointCloudManager.ts) manages deck.gl `PointCloudLayer` instances split into chunks.
- **Colorization (`src/lib/colorizers/`)**: [`ColorScheme.ts`](./src/lib/colorizers/ColorScheme.ts) and [`Colormaps.ts`](./src/lib/colorizers/Colormaps.ts) compute RGBA colors by elevation, intensity, ASPRS classification, or RGB.
- **Tools and GUI (`src/lib/tools/`, `src/lib/gui/`)**: Cross-section elevation profile ([`CrossSectionTool.ts`](./src/lib/tools/CrossSectionTool.ts), [`ElevationProfileExtractor.ts`](./src/lib/tools/ElevationProfileExtractor.ts)), control panels, interactive legends, and metadata.

---

## 2. PROS (Strengths Worth Preserving)

### 2.1. Multi-format support and a very solid fallback strategy
- **Supported formats**: LAS (1.0 to 1.4), compressed LAZ, COPC (*Cloud Optimized Point Cloud*), and EPT (*Entwine Point Tiles*, both `laszip` and `binary`).
- **Smart hybrid decompression** ([`PointCloudLoader.ts`](./src/lib/loaders/PointCloudLoader.ts)):
  - Uses `copc.js` + `laz-perf` (WASM loaded locally in [`laz-perf.ts`](./src/lib/loaders/laz-perf.ts) without relying on external CDNs) for LAS 1.2/1.4 and COPC files.
  - When it detects LAS 1.0, 1.1, or 1.3 (unsupported by `copc.js`), it automatically falls back to `@loaders.gl/las` (`LAZRsLoader`).
  - If a remote server fails in streaming mode due to Range/CORS headers, it automatically attempts a full download ([`LidarControl.ts`](./src/lib/core/LidarControl.ts)).
  - Detects LAZ compression by reading bits 6 and 7 of byte 104 directly from the raw header (`isLazCompressed`), avoiding failures when `copc.js` masks that bit.

### 2.2. Spatial precision on GPU via `LNGLAT_OFFSETS`
- **Common WebGL issue**: Geographic coordinates (WGS84) stored in `Float32` lose precision and cause jittering when zooming in.
- **Implemented solution** ([`PointCloudManager.ts`](./src/lib/layers/PointCloudManager.ts)): Computes a `coordinateOrigin` at the bounding-box center `[centerLng, centerLat, 0]` and stores point positions as relative offsets (`lng - originLng`, `lat - originLat`, `z`) using deck.gl's `COORDINATE_SYSTEM.LNGLAT_OFFSETS`.
- **Why keep it**: Maintains sub-millimeter precision with standard `Float32Array` buffers without the overhead of emulating `fp64` on the GPU.

### 2.3. LOD heuristic and prioritization in Octree Streaming
- **Adaptive depth calculation** ([`ViewportManager.ts`](./src/lib/core/ViewportManager.ts)):
  - Computes octree `targetDepth` from the current zoom's meters-per-pixel resolution compared against the COPC/EPT root `spacing`.
  - **Pitch adjustment**: Automatically reduces target depth when the map is tilted (3D view), preventing thousands of distant horizon nodes from being downloaded.
- **Center-First priority** ([`CopcStreamingLoader.ts`](./src/lib/loaders/CopcStreamingLoader.ts)):
  - Sorts the download queue prioritizing nodes closest to the screen center with a slight bonus for deeper nodes (`distPriority - depth * 0.0001`), and adds a 20% buffer around the viewport to cover edges under tilted cameras.
- **Region pinning (`loadRegion` and `pauseStreaming`)**:
  - Downloads all octree levels inside a bounding box and pins them so the eviction algorithm does not drop them—very useful for editing, manual classification, or precision measurement tools.

### 2.4. Clean Canvas and WebGL Context management
- **Canvas re-parenting** ([`DeckOverlay.ts`](./src/lib/core/DeckOverlay.ts)): In `MapLibreOverlay` mode, MapLibre inserts deck.gl's canvas inside `.maplibregl-control-container` by default, covering controls and markers. `_moveBelowUi()` moves the canvas right behind the UI and above the base map.
- **`overlay: true` layer system**: Ensures auxiliary layers (such as the cross-section line or selections) always render after streamed point chunks arrive.
- **Explicit WebGL2 release**: On control teardown, calls `gl.getExtension('WEBGL_lose_context')?.loseContext()`, avoiding the typical `luma.gl` WebGL context leak when mounting and unmounting components in React/SPAs.

### 2.5. Automatic CRS and vertical unit transformation
- **WKT and `COMPD_CS` parsing**: Extracts the horizontal projection from compound coordinate systems (`extractProjcsFromWkt`) and automatically reprojects to `EPSG:4326` with `proj4`.
- **Vertical conversion**: Automatically detects whether the Z axis is in *International Feet* (`0.3048`) or *US Survey Feet* (`0.3048006096...`) in the WKT and converts it to meters.

### 2.6. Statistical percentile colorization and per-class styles
- **Outlier clipping** ([`helpers.ts`](./src/lib/utils/helpers.ts), [`ColorScheme.ts`](./src/lib/colorizers/ColorScheme.ts)): Defaults to computing the 2nd–98th percentile range via stratified sampling (max 100,000 samples), giving optimal contrast even when the cloud contains extreme noise points (birds, underground reflections).
- **Per-cloud and per-class styles**: Supports individual overrides per cloud (`PointCloudStyleOverride`) and custom classification names/colors (`ClassificationStyles` for ASPRS codes 64–255).

---

## 3. CONS AND LIMITATIONS (Areas to Improve in the New Plugin)

### 3.1. No Web Workers: Everything runs on the Main Thread
- **Where it happens**: [`PointCloudLoader.ts`](./src/lib/loaders/PointCloudLoader.ts), [`CopcStreamingLoader.ts`](./src/lib/loaders/CopcStreamingLoader.ts), and [`EptStreamingLoader.ts`](./src/lib/loaders/EptStreamingLoader.ts) (line 985 even forces `worker: false` in `LAZRsLoader`).
- **Problem**:
  - LAZ decompression (`laz-perf`), binary dimension parsing, point-by-point `proj4` reprojection (`this._transformer([x, y])` inside a synchronous `for` loop across millions of points), and color generation all execute on the browser's main thread.
- **Impact**: Even though it tries to mitigate blocking with `_yieldToUI()` (`setTimeout(0)`), FPS drops (*jank*) occur while panning or rotating the camera during streaming or with multi-million-point clouds.

### 3.2. Colorization, Elevation Filtering, and Z-Offset on CPU instead of GPU
- **Where it happens**: [`PointCloudManager.ts`](./src/lib/layers/PointCloudManager.ts) (lines 246–275 and 589–744) and [`ColorScheme.ts`](./src/lib/colorizers/ColorScheme.ts).
- **Problem**:
  1. **Full CPU color recomputation**: Changing the colormap, percentile range, or hiding an ASPRS class loops through every loaded point on the CPU to fill a new `Uint8Array(pointCount * 4)`.
  2. **CPU filtering and Z-Offset recreating buffers**: In `_createLayer()`, filtering by `elevationRange` or changing `zOffset` iterates through all points in JS (`for (let i = 0; i < data.pointCount; i++)`), allocates new `Float32Array` (`chunkPositions`) and `Uint8Array` (`chunkColors`), copies data point by point, and destroys/recreates the `PointCloudLayer` instances.
  3. **Massive re-upload during streaming**: Whenever a streaming batch of nodes arrives (every 100 ms), `updatePointCloud()` recomputes colors for the **entire** accumulated cloud and recreates/re-uploads **all** chunks from index 0, instead of uploading only the newly downloaded node.
- **Impact**: Heavy garbage collector (GC) pressure, duplicated RAM consumption (loader buffers + chunk buffers), and sluggishness when dragging UI sliders.

### 3.3. Pre-allocated Monolithic Buffer and Flashing during Streaming
- **Where it happens**: [`CopcStreamingLoader.ts`](./src/lib/loaders/CopcStreamingLoader.ts) (`_allocateBuffers`, `evictLoadedNodesOutsideViewport`) and [`LidarControl.ts`](./src/lib/core/LidarControl.ts) (lines 1524–1529 and 1779–1788).
- **Problem**:
  - As soon as a streaming file is initialized, it pre-allocates typed buffers for the full `pointBudget` (5,000,000 points by default: `positions` 60 MB + `intensities` 20 MB + `colors` 20 MB + `classifications` 5 MB + `extraAttributes` = **>120 MB of RAM per cloud** before loading a single point).
  - All nodes are written into that single flat array. When 80% of the budget is filled and viewport coverage is below 50% (`budgetReached && needsCoverage`), it calls `resetLoadedData()`, **clearing the entire point cloud at once** and reloading from scratch, causing a very noticeable visual flash.
  - Additionally, `selectNodesForViewport` accumulates all nodes from `depth = 0` up to `targetDepth + 1`, but when the user zooms out, deep nodes still inside the viewport are never evicted to free budget.

### 3.4. Full recursive loading of the COPC hierarchy upfront
- **Where it happens**: [`CopcStreamingLoader.ts`](./src/lib/loaders/CopcStreamingLoader.ts) (lines 611–658, `_ensureHierarchyLoaded` and `_loadHierarchyRecursive`).
- **Problem**: Although comments state that hierarchy pages are loaded on demand, the first call to `selectNodesForViewport` recursively downloads **all hierarchy subpages** of the COPC file before requesting any point nodes. On very large COPC files with deep trees, this adds unnecessary latency to the first render.

### 3.5. `interleaved: false` mode and 3D Terrain issues
- **Where it happens**: [`DeckOverlay.ts`](./src/lib/core/DeckOverlay.ts) (line 25) and [`LidarControl.ts`](./src/lib/core/LidarControl.ts) (`setTerrain`, `autoZOffset`).
- **Problem**:
  - Using `interleaved: false`, deck.gl renders onto a separate canvas above MapLibre without sharing the map's depth buffer. As a result, MapLibre's 3D terrain or 3D building layers (`fill-extrusion`) never properly occlude the point cloud.
  - `autoZOffset` simply subtracts a constant (`-zOffsetBase`) from the entire cloud to place it at elevation 0. When 3D terrain (`terrainEnabled: true`) is enabled, the base map already has real elevation (DEM), so subtracting `zOffsetBase` sinks the cloud underground or misaligns it relative to mountains and slopes.

### 3.6. Basic visual quality: No EDL (Eye-Dome Lighting) or Adaptive Point Size
- **Where it happens**: [`PointCloudManager.ts`](./src/lib/layers/PointCloudManager.ts) (lines 713–738).
- **Problem**:
  - Uses deck.gl's standard `PointCloudLayer` with `sizeUnits: 'pixels'`, constant point size, and a fixed normal `[0, 0, 1]`.
  - Lacks **Eye-Dome Lighting (EDL)**, the screen-space shading filter used by professional viewers such as Potree or CloudCompare to highlight edges and depth without needing normals.
  - Does not adapt point radius based on camera distance or LOD density either, so zooming out causes excessive overlap while zooming in leaves empty gaps between points.

### 3.7. Geometric and spatial search inefficiencies
- **Brute-force $O(N)$ elevation profile** ([`ElevationProfileExtractor.ts`](./src/lib/tools/ElevationProfileExtractor.ts)):
  - Sequentially scans **every** point of all loaded clouds and executes trigonometric formulas (`haversineDistance` with `Math.sin`, `Math.cos`, `Math.atan2`) per point, without first rejecting via a fast 2D bounding box or using the octree spatial index (`nodeRanges`).
- **2-corner bounds transformation** ([`PointCloudLoader.ts`](./src/lib/loaders/PointCloudLoader.ts), [`CopcStreamingLoader.ts`](./src/lib/loaders/CopcStreamingLoader.ts)):
  - To compute WGS84 bounds, it only transforms `[minX, minY]` and `[maxX, maxY]`. In conic or UTM projections far from the central meridian, the projected rectangle is rotated relative to lat/lng, so all **4 corners** must be transformed to get an accurate AABB.
- **Hardcoded CRS heuristic**: In [`CopcStreamingLoader.ts`](./src/lib/loaders/CopcStreamingLoader.ts) (lines 370–375), if a file lacks WKT and its coordinates fall between 100,000 and 900,000, it directly assumes `EPSG:2180` (Poland), which is wrong for almost every UTM zone in the world.

### 3.8. UI/Core coupling in a monolithic file
- **Where it happens**: [`LidarControl.ts`](./src/lib/core/LidarControl.ts) (**3,364 lines**).
- **Problem**: Mixes state management, loader orchestration, panel DOM manipulation, window listeners, and terrain logic inside a single giant class. It also mutates `document.documentElement.classList` for light/dark themes, globally affecting the document if multiple instances coexist.

---

## 4. Design Proposal for the New Plugin (What to Keep + Improvements)

| Area | What to keep from `maplibre-gl-lidar` | What to improve in the new plugin |
| :--- | :--- | :--- |
| **Formats & Decoding** | LAS 1.0–1.4, LAZ, COPC, and EPT support; LAZ bit detection; local `laz-perf` WASM and `proj4`. | **Web Worker Pool**: Move WASM decompression, node parsing, and `proj4` reprojection to background Workers using `Transferable Objects` (`ArrayBuffer`) to maintain a steady 60 FPS on the main thread. |
| **Precision & Coordinates** | `LNGLAT_OFFSETS` with `coordinateOrigin` at the cloud center and automatic feet-to-meters conversion. | Transform all **4 corners** of each node/header when computing WGS84 bounds; remove the hardcoded `EPSG:2180` fallback and allow passing a `defaultCrs` or EPSG selector in the UI when WKT is missing. |
| **Rendering & Colorization** | Scientific colormaps (`viridis`, `turbo`, etc.), 2–98% percentile calculation via stratified sampling, ASPRS legends. | **100% GPU Colorization & Filtering (Custom Shader / LayerExtension)**: Pass `z`, `intensity`, and `classification` as WebGL attributes and the colormap as a 1D texture (LUT). Apply `zOffset`, `elevationRange`, and class visibility in the *Vertex Shader* (0 ms CPU cost when dragging sliders). |
| **3D Visual Quality** | Clean WebGL context lifecycle management and overlay layers. | Add **Eye-Dome Lighting (EDL)** for depth perception, **adaptive point size** by zoom/camera distance (or smooth circular splatting), and `interleaved: true` support for real occlusion with 3D buildings and terrain. |
| **Streaming Engine (COPC/EPT)** | Center-first priority, `targetDepth` adjustment by `pitch` and zoom, and region pinning with `loadRegion`. | **Per-Node GPU LRU Cache**: Each octree node should be an independent sublayer/buffer instead of rewriting and re-uploading a single 5M-point buffer every 100 ms. Evict deep nodes on zoom-out without a global `resetLoadedData()` (zero flickering) and load COPC hierarchy subpages truly lazily. |
| **3D Terrain** | DEM integration and exaggeration control. | Automatically sync elevation mode with terrain: disable or adjust `autoZOffset` when 3D terrain is active, or sample DEM elevation (`map.queryTerrainElevation`) to align clouds at relative ground heights. |
| **Analysis Tools** | Interactive cross-section profile tool (`CrossSectionTool`) and hover/click attribute inspection. | **Octree Spatial Indexing**: In `ElevationProfileExtractor`, first filter which nodes intersect the segment's bounding box and use a local planar projection in meters instead of `haversineDistance` across all points. Add **3D measurement** tools (3D distance, slope, building/tree height). |
| **Code Architecture** | Clear event API (`load`, `streamingprogress`, `pointclick`), URL-shareable state, and React support. | **Headless Core vs. UI Separation**: Split the `LidarControl.ts` monolith into a pure DOM-free engine (`LidarEngine`) and decoupled UI components, scoping theme CSS variables to the control container instead of `<html>`. |
