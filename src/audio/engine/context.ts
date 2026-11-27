/**
 * AudioContext creation and the iOS unlock ritual.
 *
 * iOS Safari only lets a page produce sound after an AudioContext has been created or resumed inside
 * a user gesture AND something has been started from it; playing a one-sample silent buffer inside
 * that gesture satisfies both. A context can also drop to 'suspended' / 'interrupted' (calls, Siri,
 * backgrounding); the next gesture repeats the ritual.
 *
 * The page's audio session is set to 'ambient' where the Audio Session API exists (Safari 16.4+):
 * like native iOS games, the game mixes with the player's own music and respects the silent switch.
 */

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

interface AudioWindow {
  AudioContext?: AudioContextCtor;
  webkitAudioContext?: AudioContextCtor;
}

interface AudioSessionNavigator {
  audioSession?: { type: string };
}

/** Create an AudioContext tuned for low-latency playback, or null when WebAudio is unavailable. */
export function createAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as AudioWindow;
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    try { return new Ctor(); } catch { return null; }
  }
}

/** Start a one-sample silent buffer (must run inside a user gesture on iOS). */
export function playSilentBuffer(ctx: AudioContext): void {
  try {
    const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    src.onended = () => src.disconnect();
  } catch {
    // A context that refuses to play is retried on the next gesture.
  }
}

/** Resume a context, swallowing the rejection browsers raise outside user gestures. */
export function resumeContext(ctx: AudioContext): void {
  if (ctx.state === 'running' || ctx.state === 'closed') return;
  try {
    void ctx.resume().catch(() => undefined);
  } catch {
    // Older WebKit returns undefined or throws synchronously; the next gesture retries.
  }
}

/** Mix with other audio and respect the silent switch (iOS Safari 16.4+), when the API exists. */
export function preferAmbientSession(): void {
  if (typeof navigator === 'undefined') return;
  const session = (navigator as unknown as AudioSessionNavigator).audioSession;
  if (!session) return;
  try {
    if (session.type === 'auto') session.type = 'ambient';
  } catch {
    // Read-only or unsupported value: keep the platform default.
  }
}
