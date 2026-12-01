/**
 * Renderer preview entry (dev only: open /render-preview.html).
 *
 * Query parameters:
 *   scene=gallery|arena|anims|loot|icons|probe|room|floor|vigil   what to show (default arena); loot: see preview/loot.ts;
 *                               vigil: the Ashen Vigil arena, ember lanes, power FX, the reveal (preview/vigil.ts);
 *                               gallery&vigil=1: the Grave Knight with each Vigil part and the full boss look;
 *                               room / floor: an Ossuary chamber / the floor view (preview/dungeon.ts);
 *                               icons: the 46 procedural icons beside the generated PNGs (DOM); probe: run the
 *                               Dungeon bake probe once and print its rows
 *   anim=<AnimName>             gallery/anims: force one animation (loops)
 *   u=<0..1>                    freeze the forced animation at this progress
 *   face=<deg>                  world facing for gallery rigs (default 45 = toward camera); spin=1 rotates
 *   rig=<RigId>                 anims scene: which rig
 *   t=<seconds>                 deterministic: simulate t seconds, render once, then stop (screenshots)
 *   aim=circle|line|cone [valid=0]  show an ability aim preview from the player
 *   effects=low|medium|high, dpr=<n>, flashes=reduced
 */
import { DEFAULT_SETTINGS, type Settings } from '../../app/contracts';
import { Renderer } from '../Renderer';
import { buildScene } from './scenes';
import { showIconGallery } from './icons';

declare global {
  interface Window { __hcPreview?: { ready: boolean; renderer: Renderer; stepTo(t: number): void } }
}

async function main(): Promise<void> {
  const q = new URLSearchParams(location.search);
  if (q.get('scene') === 'icons') { await showIconGallery(q); return; }
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    effects: (q.get('effects') as Settings['effects']) ?? 'high',
    maxPixelRatio: Number(q.get('dpr') ?? 2),
    reducedFlashes: q.get('flashes') === 'reduced',
    lootLabels: q.get('labels') === 'large' ? 'large' : 'standard',
  };
  const stage = document.getElementById('stage') as HTMLElement;
  const hud = document.getElementById('hud') as HTMLElement;
  const renderer = new Renderer(stage, settings);
  const t0 = performance.now();
  await renderer.init();
  const t1 = performance.now();
  if (q.get('scene') === 'probe') {
    hud.textContent = 'bake probe running…';
    const r = await renderer.runBakeProbe({ capMB: Number(q.get('cap') ?? 32) });
    const lines = r.rows.map((x) => `${x.label} @${x.res}: median ${x.medianMs.toFixed(1)} ms · max ${x.maxMs.toFixed(1)} ms`);
    const g = r.floorGate;
    // QA Q14: the probe measures only its part of the SPEC §6.1 gate; say so, and name what it leaves to a preview session.
    const gate = g ? `\nSPEC §6.1 floor gate, probe part (entry / chunk / RT / live; ${g.source}): ${g.pass ? 'PASS' : 'FAIL'} · entry ${g.entryMs.toFixed(1)} ms (${g.entryChunks} chunks) · chunk median ${g.chunkMedianMs.toFixed(2)} / max ${g.chunkMaxMs.toFixed(2)} ms · peak ${g.peakRtMB} MB · live ≤ ${g.liveChunksMax}`
      + '\nframe p95, draw calls p95, door frames: from a preview session (not measured here)' : '';
    hud.textContent = `bake probe · peak RT ${r.peakRtMB} MB · capped ${r.capped}${gate}\n${lines.join('\n')}`;
    console.info(`[preview] probe ${JSON.stringify(r)}`);
    window.__hcPreview = { ready: true, renderer, stepTo: () => {} };
    return;
  }
  const scene = buildScene(q);
  scene.setup?.(renderer);
  renderer.setWorld(scene.sim.world);
  const bakeInfo = `init ${Math.round(t1 - t0)} ms · map bake ${Math.round(performance.now() - t1)} ms`;
  console.info(`[preview] ${bakeInfo}`);
  const aim = q.get('aim');
  if (aim === 'circle' || aim === 'line' || aim === 'cone') {
    const dir = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
    const valid = q.get('valid') !== '0';
    scene.tick = () => {
      const pp = scene.sim.world.player();
      if (!pp) return;
      renderer.setAimPreview(aim === 'circle'
        ? { shape: 'circle', origin: { ...pp.pos }, dir, length: 4.5, radius: 2.6, valid }
        : aim === 'line' ? { shape: 'line', origin: { ...pp.pos }, dir, length: 8, radius: 0.9, valid } : { shape: 'cone', origin: { ...pp.pos }, dir, length: 2.3, radius: 2.2, valid });
    };
  }

  const fixedT = q.get('t');
  const pump = (realDt: number): void => {
    const w0 = performance.now();
    const alpha = scene.sim.advance(realDt);
    scene.tick?.(realDt);
    renderer.handleFx(scene.sim.world.drainFx());
    renderer.render(scene.sim.world, alpha, realDt);
    // As Game.ts does: the floor view streams ≤ 1 chunk on a frame whose work stayed under the cap.
    renderer.streamChunks(performance.now() - w0);
  };
  const floorInfo = (): string => {
    const b = renderer.bakeStats();
    if (b.presentation !== 'floor') return '';
    return `\nfloor view · entry ${b.entryBakeMs.toFixed(1)} ms · live ${b.liveChunks} chunks · ${b.residentRtMB.toFixed(1)} MB · streamed ${b.stream.chunks} (max ${b.stream.maxMs.toFixed(1)} ms) · bursts ${b.burst.frames} (worst ${b.burst.maxChunks} chunks, ${b.burst.maxMs.toFixed(1)} ms)`;
  };

  const api = {
    ready: false,
    renderer,
    stepTo(t: number): void {
      // Headless (software WebGL) screenshots: every frame's updates run, but only the last 0.5 s is drawn on the GPU.
      while (scene.sim.world.time < t - 1e-6) {
        renderer.skipDraw = scene.sim.world.time < t - 0.5;
        pump(1 / 60);
      }
      renderer.skipDraw = false;
      pump(1 / 60);
    },
  };
  window.__hcPreview = api;

  if (fixedT !== null) {
    api.stepTo(Number(fixedT));
    api.ready = true;
    hud.textContent = `${scene.title}\nt=${fixedT}s · ${bakeInfo}${floorInfo()}`;
    return;
  }
  let last = performance.now();
  const loop = (now: number): void => {
    const dt = (now - last) / 1000;
    last = now;
    pump(dt);
    const s = renderer.debugStats();
    hud.textContent = `${scene.title}\n${s.fps ?? 0} fps · ${s.sprites} sprites · ${s.particles} particles\n${bakeInfo}${floorInfo()}`;
    requestAnimationFrame(loop);
  };
  api.ready = true;
  requestAnimationFrame(loop);
}

void main();
