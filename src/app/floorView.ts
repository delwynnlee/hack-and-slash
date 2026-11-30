/**
 * The shell's two floor-view decisions (SPEC §6.1, §6.10; stream F), DOM-free so tests/app-expedition-seams.test.ts drives
 * them with D's real Renderer in node (Game itself needs a GPU):
 *  - `expeditionPresentation`: an expedition starts in the floor view only while `floorView` is enabled on this device
 *    (a preview opt-in today); a RunDoc's saved presentation is a view choice, not a version (R19).
 *  - `streamFloorChunks`: every rendered frame of a floor-view expedition that is not transition-tagged hands the frame's
 *    shell CPU ms to `Renderer.streamChunks` (D renders at most one wanted chunk under FLOOR_STREAM_WORK_CAP_MS).
 */
import type { PresentationMode } from '../sim/dungeon/types';
import type { FeatureView } from './contracts';

export function expeditionPresentation(features: FeatureView): PresentationMode {
  return features.enabled('floorView') ? 'floor' : 'chamber';
}

/** Returns the chunks streamed this frame (0 outside a floor-view expedition, on a tagged frame, or over D's cap). */
export function streamFloorChunks(
  renderer: { streamChunks(frameWorkMs: number): number }, expedition: { readonly presentation: PresentationMode } | null, tagged: boolean, workMs: number,
): number {
  return expedition && expedition.presentation === 'floor' && !tagged ? renderer.streamChunks(workMs) : 0;
}
