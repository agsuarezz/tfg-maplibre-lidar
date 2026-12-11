import type { OctreeNodeMeta } from './types';

export interface LodSelectionInput {
  nodes: ReadonlyMap<string, OctreeNodeMeta>;
  rootKey: string;
  /** Camera position in Mercator space relative to the cloud's common origin. */
  cameraPos: [number, number, number];
  /** Returns true if a node is already loaded (or queued) in the renderer. */
  isNodeLoaded: (key: string) => boolean;
  /** Refine a node into its children when `node.diagonal / distance > detailThreshold` (default: 0.5). */
  detailThreshold?: number;
  /** Previously refined parent keys used for hysteresis so active detail doesn't pop off immediately. */
  previousRefinedKeys?: ReadonlySet<string>;
  /** Hysteresis factor in (0, 1]: already-refined nodes stay refined until `ratio <= detailThreshold * hysteresis` (default: 0.75). */
  hysteresis?: number;
}

export interface LodSelectionResult {
  /** Loaded nodes to draw on the current frame. */
  renderKeys: string[];
  /** Missing nodes to download, sorted by coarsest depth first and then highest D/d ratio. */
  loadKeys: string[];
  /** Parent nodes that were refined into their children on this evaluation (pass back as `previousRefinedKeys`). */
  refinedKeys: string[];
}

/**
 * Pure octree LOD selector based on the Diagonal / Distance (`D / d`) criterion.
 * Uses COPC additive refinement: ancestor nodes remain rendered alongside refined children
 * because each point exists in only one octree node.
 */
export function selectLodNodes(input: LodSelectionInput): LodSelectionResult {
  const { nodes, rootKey, cameraPos, isNodeLoaded, previousRefinedKeys } = input;
  const detailThreshold = input.detailThreshold ?? 0.5;
  const hysteresis = Math.min(1, Math.max(0.05, input.hysteresis ?? 0.75));

  const renderKeys: string[] = [];
  const refinedKeys: string[] = [];
  const pending: Array<{ key: string; depth: number; ratio: number }> = [];

  const visit = (key: string): void => {
    const node = nodes.get(key);
    if (!node) return;

    const dx = cameraPos[0] - node.center[0];
    const dy = cameraPos[1] - node.center[1];
    const dz = cameraPos[2] - node.center[2];
    const distance = Math.max(Math.hypot(dx, dy, dz), 1e-9);
    const ratio = node.diagonal / distance;

    if (isNodeLoaded(key)) {
      renderKeys.push(key);
    } else {
      pending.push({ key, depth: node.depth, ratio });
    }

    // Apply hysteresis: once refined, require a lower ratio before collapsing children back to the parent
    const wasRefined = previousRefinedKeys?.has(key) ?? false;
    const threshold = wasRefined ? detailThreshold * hysteresis : detailThreshold;

    // Refine into children if the node is large enough relative to its distance from the camera
    if (ratio > threshold && node.children.length > 0) {
      refinedKeys.push(key);
      for (const childKey of node.children) {
        visit(childKey);
      }
    }
  };

  visit(rootKey);

  // Prioritize coarser levels first (fast overview), then closer/larger nodes (higher D/d)
  pending.sort((a, b) => a.depth - b.depth || b.ratio - a.ratio);

  return {
    renderKeys,
    loadKeys: pending.map((item) => item.key),
    refinedKeys,
  };
}