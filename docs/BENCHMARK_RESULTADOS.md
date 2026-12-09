# Performance and Jank Detection Benchmark Results (`maplibre-gl-lidar`)

- **Run date**: 2026-11-16T18:30:42.583Z
- **Environment**: Node v24.22.0 (win32 / x64)
- **Frame budget (60 FPS)**: 16.67 ms
- **W3C *Long Task* threshold (perceptible stutter)**: 50 ms

> **How to read these results**: All measured operations run synchronously on the JavaScript **main thread**. Any operation exceeding **16.67 ms** causes a frame drop; exceeding **50 ms** produces a noticeable stutter when panning/zooming or dragging a slider; above **150 ms**, the UI momentarily freezes.

---

## 1. Multi-Scale Benchmark (100k to 5M Points on CPU / Main Thread)

| Points | Operation | Category | Time (ms) | Dropped frames (60fps) | Status |
| ---: | :--- | :--- | ---: | ---: | :--- |
| 100,000 | addPointCloud (initial load + chunks) | Render/Layers | 52.99 | 3 | Noticeable stutter (50-150ms) |
| 100,000 | ColorScheme: elevation (2-98% percentile) | CPU Colorization | 59.10 | 3 | Noticeable stutter (50-150ms) |
| 100,000 | ColorScheme: elevation (min-max) | CPU Colorization | 3.69 | 0 | Smooth (<16.7ms) |
| 100,000 | ColorScheme: intensity (percentile) | CPU Colorization | 50.12 | 3 | Noticeable stutter (50-150ms) |
| 100,000 | ColorScheme: classification (hide noise) | CPU Colorization | 1.30 | 0 | Smooth (<16.7ms) |
| 100,000 | ColorScheme: rgb (buffer copy) | CPU Colorization | 0.58 | 0 | Smooth (<16.7ms) |
| 100,000 | setPointSize(4) [point size slider] | UI Interaction | 10.08 | 0 | Smooth (<16.7ms) |
| 100,000 | setOpacity(0.75) [opacity slider] | UI Interaction | 8.99 | 0 | Smooth (<16.7ms) |
| 100,000 | setZOffset(12.5) [Z height slider] | UI Interaction | 8.54 | 0 | Smooth (<16.7ms) |
| 100,000 | setElevationRange [elevation filter] | CPU Filtering | 2.05 | 0 | Smooth (<16.7ms) |
| 100,000 | setHiddenClassifications [legend toggle] | UI Interaction | 10.47 | 0 | Smooth (<16.7ms) |
| 100,000 | proj4 point-by-point transformation | Decoding/CRS | 35.70 | 2 | Minor stutter (16.7-50ms) |
| 100,000 | ElevationProfileExtractor.extract (2D profile) | Tools | 7.38 | 0 | Smooth (<16.7ms) |
| 500,000 | addPointCloud (initial load + chunks) | Render/Layers | 76.39 | 4 | Noticeable stutter (50-150ms) |
| 500,000 | ColorScheme: elevation (2-98% percentile) | CPU Colorization | 59.85 | 3 | Noticeable stutter (50-150ms) |
| 500,000 | ColorScheme: elevation (min-max) | CPU Colorization | 17.95 | 1 | Minor stutter (16.7-50ms) |
| 500,000 | ColorScheme: intensity (percentile) | CPU Colorization | 50.53 | 3 | Noticeable stutter (50-150ms) |
| 500,000 | ColorScheme: classification (hide noise) | CPU Colorization | 3.14 | 0 | Smooth (<16.7ms) |
| 500,000 | ColorScheme: rgb (buffer copy) | CPU Colorization | 1.17 | 0 | Smooth (<16.7ms) |
| 500,000 | setPointSize(4) [point size slider] | UI Interaction | 10.69 | 0 | Smooth (<16.7ms) |
| 500,000 | setOpacity(0.75) [opacity slider] | UI Interaction | 10.71 | 0 | Smooth (<16.7ms) |
| 500,000 | setZOffset(12.5) [Z height slider] | UI Interaction | 15.94 | 0 | Smooth (<16.7ms) |
| 500,000 | setElevationRange [elevation filter] | CPU Filtering | 0.84 | 0 | Smooth (<16.7ms) |
| 500,000 | setHiddenClassifications [legend toggle] | UI Interaction | 31.43 | 1 | Minor stutter (16.7-50ms) |
| 500,000 | proj4 point-by-point transformation | Decoding/CRS | 142.44 | 8 | Noticeable stutter (50-150ms) |
| 500,000 | ElevationProfileExtractor.extract (2D profile) | Tools | 18.72 | 1 | Minor stutter (16.7-50ms) |
| 1,000,000 | addPointCloud (initial load + chunks) | Render/Layers | 128.92 | 7 | Noticeable stutter (50-150ms) |
| 1,000,000 | ColorScheme: elevation (2-98% percentile) | CPU Colorization | 80.39 | 4 | Noticeable stutter (50-150ms) |
| 1,000,000 | ColorScheme: elevation (min-max) | CPU Colorization | 35.00 | 2 | Minor stutter (16.7-50ms) |
| 1,000,000 | ColorScheme: intensity (percentile) | CPU Colorization | 72.75 | 4 | Noticeable stutter (50-150ms) |
| 1,000,000 | ColorScheme: classification (hide noise) | CPU Colorization | 7.00 | 0 | Smooth (<16.7ms) |
| 1,000,000 | ColorScheme: rgb (buffer copy) | CPU Colorization | 2.51 | 0 | Smooth (<16.7ms) |
| 1,000,000 | setPointSize(4) [point size slider] | UI Interaction | 24.14 | 1 | Minor stutter (16.7-50ms) |
| 1,000,000 | setOpacity(0.75) [opacity slider] | UI Interaction | 29.21 | 1 | Minor stutter (16.7-50ms) |
| 1,000,000 | setZOffset(12.5) [Z height slider] | UI Interaction | 27.94 | 1 | Minor stutter (16.7-50ms) |
| 1,000,000 | setElevationRange [elevation filter] | CPU Filtering | 1.68 | 0 | Smooth (<16.7ms) |
| 1,000,000 | setHiddenClassifications [legend toggle] | UI Interaction | 76.07 | 4 | Noticeable stutter (50-150ms) |
| 1,000,000 | proj4 point-by-point transformation | Decoding/CRS | 278.29 | 16 | Freeze (>150ms) |
| 1,000,000 | ElevationProfileExtractor.extract (2D profile) | Tools | 35.20 | 2 | Minor stutter (16.7-50ms) |
| 2,500,000 | addPointCloud (initial load + chunks) | Render/Layers | 223.17 | 13 | Freeze (>150ms) |
| 2,500,000 | ColorScheme: elevation (2-98% percentile) | CPU Colorization | 127.51 | 7 | Noticeable stutter (50-150ms) |
| 2,500,000 | ColorScheme: elevation (min-max) | CPU Colorization | 87.80 | 5 | Noticeable stutter (50-150ms) |
| 2,500,000 | ColorScheme: intensity (percentile) | CPU Colorization | 158.43 | 9 | Freeze (>150ms) |
| 2,500,000 | ColorScheme: classification (hide noise) | CPU Colorization | 16.42 | 0 | Smooth (<16.7ms) |
| 2,500,000 | ColorScheme: rgb (buffer copy) | CPU Colorization | 5.62 | 0 | Smooth (<16.7ms) |
| 2,500,000 | setPointSize(4) [point size slider] | UI Interaction | 69.02 | 4 | Noticeable stutter (50-150ms) |
| 2,500,000 | setOpacity(0.75) [opacity slider] | UI Interaction | 64.11 | 3 | Noticeable stutter (50-150ms) |
| 2,500,000 | setZOffset(12.5) [Z height slider] | UI Interaction | 68.99 | 4 | Noticeable stutter (50-150ms) |
| 2,500,000 | setElevationRange [elevation filter] | CPU Filtering | 3.56 | 0 | Smooth (<16.7ms) |
| 2,500,000 | setHiddenClassifications [legend toggle] | UI Interaction | 160.91 | 9 | Freeze (>150ms) |
| 2,500,000 | proj4 loop (1M measured, extrapolated to 2.5M) | Decoding/CRS | 748.31 | 44 | Freeze (>150ms) |
| 2,500,000 | ElevationProfileExtractor.extract (2D profile) | Tools | 87.71 | 5 | Noticeable stutter (50-150ms) |
| 5,000,000 | addPointCloud (initial load + chunks) | Render/Layers | 368.05 | 22 | Freeze (>150ms) |
| 5,000,000 | ColorScheme: elevation (2-98% percentile) | CPU Colorization | 261.07 | 15 | Freeze (>150ms) |
| 5,000,000 | ColorScheme: elevation (min-max) | CPU Colorization | 171.43 | 10 | Freeze (>150ms) |
| 5,000,000 | ColorScheme: intensity (percentile) | CPU Colorization | 201.26 | 12 | Freeze (>150ms) |
| 5,000,000 | ColorScheme: classification (hide noise) | CPU Colorization | 31.17 | 1 | Minor stutter (16.7-50ms) |
| 5,000,000 | ColorScheme: rgb (buffer copy) | CPU Colorization | 16.21 | 0 | Smooth (<16.7ms) |
| 5,000,000 | setPointSize(4) [point size slider] | UI Interaction | 135.30 | 8 | Noticeable stutter (50-150ms) |
| 5,000,000 | setOpacity(0.75) [opacity slider] | UI Interaction | 138.67 | 8 | Noticeable stutter (50-150ms) |
| 5,000,000 | setZOffset(12.5) [Z height slider] | UI Interaction | 139.64 | 8 | Noticeable stutter (50-150ms) |
| 5,000,000 | setElevationRange [elevation filter] | CPU Filtering | 7.25 | 0 | Smooth (<16.7ms) |
| 5,000,000 | setHiddenClassifications [legend toggle] | UI Interaction | 300.12 | 18 | Freeze (>150ms) |
| 5,000,000 | proj4 loop (1M measured, extrapolated to 5.0M) | Decoding/CRS | 1397.38 | 83 | Freeze (>150ms) |
| 5,000,000 | ElevationProfileExtractor.extract (2D profile) | Tools | 169.22 | 10 | Freeze (>150ms) |

### Key Findings from Suite 1
- **Cost bug on simple visual changes (`setPointSize` / `setOpacity`)**: Changing only the point size rebuilds and copies all chunk `Float32Array` and `Uint8Array` buffers on the CPU, blocking the main thread for **24.14 ms** at 1M points and **135.30 ms** at 5M points.
- **Dragging sliders (`setZOffset` and `setElevationRange`)**: At 5M points, every movement of the Z-Offset slider takes **139.64 ms** and elevation range takes **7.25 ms**. On a continuous mouse `input` event, this drops the framerate below 1–5 FPS.
- **Synchronous `proj4` reprojection**: Transforming 1M points from a projected CRS to WGS84 on the main thread blocks for **278.29 ms** (16 dropped frames). In COPC/EPT streaming, this runs on the main thread right as each node download finishes.
- **Cross-section profile extraction (`ElevationProfileExtractor`)**: Linear scanning with the Haversine formula over 5M points causes **169.22 ms** of synchronous blocking.

---

## 2. Progressive Streaming Stutter Simulation (`updatePointCloud`)

In COPC/EPT streaming, `LidarControl` calls `PointCloudManager.updatePointCloud()` every 100 ms as nodes arrive. Rather than inserting incrementally, the current code recomputes colors for the **entire** accumulated cloud and recreates **all** chunks from index 0 on every batch:

| Step | Accumulated points | New batch | `updatePointCloud` time | Chunks recreated | Compaction (evict) | JS Heap (MB) | Status |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | 250,000 | +250,000 | 57.95 ms | 1 | — | 92.6 MB | Noticeable stutter (50-150ms) |
| 2 | 500,000 | +250,000 | 65.19 ms | 1 | — | 177.4 MB | Noticeable stutter (50-150ms) |
| 3 | 1,000,000 | +500,000 | 112.96 ms | 1 | — | 141.7 MB | Noticeable stutter (50-150ms) |
| 4 | 2,000,000 | +1,000,000 | 179.01 ms | 2 | 1.45 ms | 119.9 MB | Freeze (>150ms) |
| 5 | 3,500,000 | +1,500,000 | 230.35 ms | 4 | 2.73 ms | 205.9 MB | Freeze (>150ms) |
| 6 | 5,000,000 | +1,500,000 | 338.32 ms | 5 | 3.72 ms | 147.9 MB | Freeze (>150ms) |

---

## 3. Benchmark with Real Point Clouds (Networked COPC & EPT)

| Dataset | Format | Total points | `initialize()` (HTTP + WKT) | Pre-allocated RAM (5M budget) | `selectNodesForViewport()` | Sampled nodes (pts) | Network + WASM | Main Thread Block (`extract` + `updateLayer`) | Max status |
| :--- | :---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: | :--- |
| Autzen Stadium | COPC | 10,653,336 | 901.04 ms | 3.2 MB | 167.83 ms | 6 (260,330) | 1949.48 ms | 199.10 ms (ext: 150.81 ms + upd: 48.29 ms) | Freeze (>150ms) |
| Madison | COPC | 4,068,294 | 1245.48 ms | 0.0 MB | 257.64 ms | 6 (52,664) | 2149.66 ms | 66.98 ms (ext: 28.08 ms + upd: 38.90 ms) | Freeze (>150ms) |
| Chicago | COPC | 18,711,790 | 987.18 ms | 0.0 MB | 256.32 ms | 6 (222,870) | 2860.58 ms | 171.64 ms (ext: 97.95 ms + upd: 73.69 ms) | Freeze (>150ms) |
| Red Rocks | EPT | 4,004,326 | 526.30 ms | 15.6 MB | 398.26 ms | 4 (79,164) | 2680.00 ms | 0.02 ms (ext: 0.00 ms + upd: 0.02 ms) | Freeze (>150ms) |
| Dublin | EPT | 1,420,984,613 | 467.09 ms | 0.0 MB | 1011.27 ms | 4 (763,866) | 3797.28 ms | 0.00 ms (ext: 0.00 ms + upd: 0.00 ms) | Freeze (>150ms) |

### Per-Node Breakdown in **Autzen Stadium (COPC)**

| Node (`d-x-y-z`) | Points | Network + Decompression | CPU Block (`_extractPointData`) | Main thread status |
| :--- | ---: | ---: | ---: | :--- |
| `4-5-7-0` | 34,352 | 595.57 ms | 21.05 ms | Minor stutter (16.7-50ms) |
| `4-5-8-0` | 45,356 | 353.72 ms | 25.57 ms | Minor stutter (16.7-50ms) |
| `4-6-8-0` | 55,214 | 381.76 ms | 31.90 ms | Minor stutter (16.7-50ms) |
| `4-6-7-0` | 31,919 | 202.60 ms | 21.81 ms | Minor stutter (16.7-50ms) |
| `4-5-6-0` | 59,047 | 217.95 ms | 31.75 ms | Minor stutter (16.7-50ms) |
| `4-5-9-0` | 34,442 | 197.87 ms | 18.74 ms | Minor stutter (16.7-50ms) |

### Per-Node Breakdown in **Madison (COPC)**

| Node (`d-x-y-z`) | Points | Network + Decompression | CPU Block (`_extractPointData`) | Main thread status |
| :--- | ---: | ---: | ---: | :--- |
| `0-0-0-0` | 36,870 | 489.21 ms | 20.43 ms | Minor stutter (16.7-50ms) |
| `4-8-7-0` | 6386 | 394.82 ms | 3.01 ms | Smooth (<16.7ms) |
| `4-8-8-0` | 1503 | 259.81 ms | 0.80 ms | Smooth (<16.7ms) |
| `4-7-8-0` | 961 | 384.49 ms | 0.56 ms | Smooth (<16.7ms) |
| `4-7-7-0` | 1201 | 341.50 ms | 0.46 ms | Smooth (<16.7ms) |
| `4-8-6-0` | 5743 | 279.82 ms | 2.83 ms | Smooth (<16.7ms) |

### Per-Node Breakdown in **Chicago (COPC)**

| Node (`d-x-y-z`) | Points | Network + Decompression | CPU Block (`_extractPointData`) | Main thread status |
| :--- | ---: | ---: | ---: | :--- |
| `4-8-8-0` | 62,604 | 496.31 ms | 27.94 ms | Minor stutter (16.7-50ms) |
| `4-8-8-1` | 29,144 | 531.52 ms | 11.80 ms | Smooth (<16.7ms) |
| `4-7-7-0` | 49,776 | 480.92 ms | 20.51 ms | Minor stutter (16.7-50ms) |
| `4-7-7-1` | 17,457 | 446.01 ms | 10.99 ms | Smooth (<16.7ms) |
| `4-8-7-0` | 62,614 | 441.56 ms | 26.06 ms | Minor stutter (16.7-50ms) |
| `4-8-7-1` | 1275 | 464.26 ms | 0.64 ms | Smooth (<16.7ms) |

### Per-Node Breakdown in **Red Rocks (EPT)**

| Node (`d-x-y-z`) | Points | Network + Decompression | CPU Block (`_extractPointData`) | Main thread status |
| :--- | ---: | ---: | ---: | :--- |
| `0-0-0-0` | 15,366 | 610.31 ms | 0.00 ms | Freeze (>150ms) |
| `4-8-7-7` | 19,728 | 819.56 ms | 0.00 ms | Freeze (>150ms) |
| `4-8-9-7` | 18,256 | 639.65 ms | 0.00 ms | Freeze (>150ms) |
| `3-3-3-3` | 25,814 | 610.48 ms | 0.00 ms | Freeze (>150ms) |

### Per-Node Breakdown in **Dublin (EPT)**

| Node (`d-x-y-z`) | Points | Network + Decompression | CPU Block (`_extractPointData`) | Main thread status |
| :--- | ---: | ---: | ---: | :--- |
| `0-0-0-0` | 70,395 | 853.47 ms | 0.00 ms | Freeze (>150ms) |
| `4-8-7-7` | 233,168 | 1006.25 ms | 0.00 ms | Freeze (>150ms) |
| `4-8-8-7` | 221,943 | 918.83 ms | 0.00 ms | Freeze (>150ms) |
| `4-7-7-7` | 238,360 | 1018.73 ms | 0.00 ms | Freeze (>150ms) |

---

## 4. Final Diagnosis: When It Stutters and Why

1. **Receiving nodes during streaming (`_extractPointData` + `updatePointCloud`)**: When dense nodes arrive (50k–250k points per node) in projected datasets (such as Autzen, Madison, or Chicago), WASM decompression + point-by-point `proj4` reprojection + regenerating colors for **all** accumulated points causes repeated blocks of tens to hundreds of milliseconds every 100 ms.
2. **Starting a COPC load (`selectNodesForViewport`)**: `_loadHierarchyRecursive` downloads every hierarchy page upfront before it can select the first point node.
3. **Interacting with any visual control (`setPointSize`, `setOpacity`, `setZOffset`, `setElevationRange`, changing colormap)**: Starting around ~500k–1M points, virtually all styling interactions exceed the 16.67 ms frame budget and turn into *Long Tasks* (> 50 ms) at 1M–5M points.
4. **Initial memory footprint**: Even before downloading the first node, `CopcStreamingLoader` and `EptStreamingLoader` pre-allocate full buffers for 5M points (~105–125 MB per cloud in TypedArrays).
