/**
 * The app's item icon provider (SPEC §2.4, §11.1; stream F wires what D built). Pure choice, tested in
 * tests/app-features.test.ts: ManifestIcons (the 46 generated tier-I PNGs, labelled "generated" in STATUS) with
 * ProceduralIcons as its per-key fallback while `manifestIcons` is enabled; ProceduralIcons alone otherwise —
 * always in the single-file build (Features.enabled is false there for side-file features). The same object goes
 * to Renderer.setItemIcons (gather flights) and UiManager.setItemIcons (cells, tooltip, toasts).
 */
import type { FeatureView } from './contracts';
import { ManifestIcons } from '../render/icons/ManifestIcons';
import { ProceduralIcons } from '../render/icons/ProceduralIcons';

export type AppItemIcons = ProceduralIcons | ManifestIcons;

export function createItemIcons(features: FeatureView): AppItemIcons {
  return features.enabled('manifestIcons') ? new ManifestIcons(new ProceduralIcons()) : new ProceduralIcons();
}
