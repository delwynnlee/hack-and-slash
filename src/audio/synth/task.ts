/**
 * Contract for incremental offline renders (catalogue sounds, ambience loops): call `step()` until it
 * returns true — each call does a bounded chunk of work — then read the channels from `output()`.
 */
export interface RenderTask {
  /** Sample rate of the output (Hz). */
  readonly rate: number;
  step(): boolean;
  /** Rendered channels (empty until `step()` has returned true). */
  output(): readonly Float32Array[];
}
