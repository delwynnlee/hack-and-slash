/**
 * Stylesheet of the touch-control layer, injected once per document (reference-counted).
 *
 * Every rule is scoped under `.hc-input`, so gesture suppression (touch-action, user-select, callouts)
 * applies to the game layer only — menus and other DOM keep normal behaviour. Animated properties are
 * limited to transform and opacity (compositor-only on iOS WebKit).
 */
const STYLE_ID = 'hc-input-style';

const CSS = `
.hc-input{position:absolute;inset:0;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;
  -webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;outline:none;contain:layout paint style}
.hc-input--disabled{display:none}
.hc-input__probe{position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;
  padding-top:var(--hc-safe-top,env(safe-area-inset-top,0px));padding-right:var(--hc-safe-right,env(safe-area-inset-right,0px));
  padding-bottom:var(--hc-safe-bottom,env(safe-area-inset-bottom,0px));padding-left:var(--hc-safe-left,env(safe-area-inset-left,0px))}
.hc-input__defs{position:absolute;left:0;top:0;width:0;height:0;overflow:hidden}
.hc-input__controls{position:absolute;inset:0;pointer-events:none;opacity:var(--hc-opacity,0.85);visibility:visible;
  transition:opacity .18s ease-out,visibility 0s linear 0s}
.hc-input--hidden .hc-input__controls{opacity:0;visibility:hidden;transition:opacity .25s ease-in,visibility 0s linear .25s}

.hc-ctl{position:absolute;left:0;top:0;pointer-events:none}
.hc-ctl__body{position:absolute;inset:0;border-radius:50%;box-shadow:0 3px 10px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.35);
  transition:transform 90ms ease-out}
.hc-ctl.is-pressed .hc-ctl__body{transform:scale(.9);transition-duration:35ms}
.hc-ctl svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible}
.hc-glyph{transition:opacity .15s}
.hc-ctl__tint{position:absolute;inset:7%;border-radius:50%;opacity:0;transition:opacity .15s;
  background:radial-gradient(circle at 50% 42%,rgba(96,10,14,.34),rgba(70,6,10,.72))}
.hc-ctl.is-unusable .hc-ctl__tint{opacity:1}
.hc-ctl.is-unusable .hc-glyph{opacity:.5}
.hc-ctl.is-dim .hc-glyph{opacity:.42}
.hc-ctl.is-empty{opacity:.45}
.hc-ctl.is-empty .hc-glyph{opacity:0}
.hc-ctl__label{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  font:700 var(--hc-fs,16px)/1 Georgia,'Times New Roman',serif;color:#f6ead0;letter-spacing:.02em;
  font-variant-numeric:tabular-nums;text-shadow:0 1px 2px #000,0 0 6px rgba(0,0,0,.95)}
.hc-ctl__badge{position:absolute;left:-8%;bottom:-8%;width:44%;height:44%;border-radius:50%;display:flex;
  align-items:center;justify-content:center;font:700 var(--hc-fs-badge,12px)/1 Georgia,'Times New Roman',serif;color:#f6ead0;
  background:radial-gradient(circle at 45% 38%,#7a1a1c,#2a0707);border:1.5px solid #a9802f;box-shadow:0 1px 4px rgba(0,0,0,.7)}
.hc-ctl.is-dim .hc-ctl__badge{border-color:#5a4a2a;color:#a89c84}
.hc-ctl--potion.is-unusable .hc-glyph{opacity:.42}
.hc-ctl--potion.is-unusable .hc-ctl__body{opacity:.72}
.hc-ctl--potion.is-unusable .hc-ctl__badge{border-color:#5a4a2a;color:#a89c84}
.hc-input--lh .hc-ctl__badge{left:auto;right:-8%}
.hc-ctl.is-hidden{display:none}
.hc-ctl__badge[hidden],.hc-ctl__dot[hidden]{display:none}
.hc-ctl__badge--bag{left:-14%;bottom:auto;top:-14%;width:52%;height:52%;background:radial-gradient(circle at 45% 38%,#34343c,#121116)}
.hc-ctl__badge--bag.is-full{background:radial-gradient(circle at 45% 38%,#9a2226,#3a0809);border-color:#f0cf78}
.hc-input--lh .hc-ctl__badge--bag{left:auto;right:-14%}
.hc-ctl__dot{position:absolute;right:-4%;top:-4%;width:28%;height:28%;border-radius:50%;border:1.5px solid #0b0a0c;
  box-shadow:0 0 6px rgba(0,0,0,.7);background:#c8c2b4}
.hc-input--lh .hc-ctl__dot{right:auto;left:-4%}
.hc-ctl__dot[data-rarity="magic"]{background:#6f8fd8}
.hc-ctl__dot[data-rarity="rare"]{background:#e3c35a}
.hc-ctl__dot[data-rarity="legendary"],.hc-ctl__dot[data-rarity="set"]{background:#e07a2a}
.hc-ctl__dot[data-rarity="mythic"]{background:#e8e0ff;border-color:#c2304a}
.hc-ctl__glow{position:absolute;inset:-20%;border-radius:50%;opacity:0;transition:opacity .25s;
  background:radial-gradient(circle,rgba(255,170,70,.6) 0%,rgba(255,110,40,.28) 46%,rgba(255,90,30,0) 70%)}
.hc-ctl.is-full .hc-ctl__glow{opacity:1;animation:hc-glow 1.1s ease-in-out infinite alternate}
.hc-ctl__pulse{position:absolute;inset:0;border-radius:50%;border:3px solid rgba(240,207,120,.95);opacity:0;
  box-shadow:0 0 14px rgba(255,190,90,.6)}
@keyframes hc-glow{from{opacity:.55}to{opacity:1}}
.hc-ctl__riposte{position:absolute;inset:-22%;border-radius:50%;opacity:0;transition:opacity .1s;
  background:radial-gradient(circle,rgba(255,226,130,.85) 0%,rgba(255,200,80,.6) 52%,rgba(255,184,48,.22) 64%,rgba(255,180,40,0) 72%);
  box-shadow:0 0 0 4px rgba(255,220,120,1),0 0 22px 8px rgba(255,190,60,.8)}
.hc-ctl.is-riposte .hc-ctl__riposte{opacity:1;animation:hc-riposte 1.2s linear both}
.hc-ctl.is-riposte .hc-ctl__glow{opacity:0;animation:none}
.hc-ctl.is-riposte .hc-ctl__body{box-shadow:0 0 0 3px #ffe08a,0 0 14px 3px rgba(255,200,80,.9)}
.hc-ctl.is-riposte .hc-glyph{filter:drop-shadow(0 0 3px rgba(255,214,110,.95))}
@keyframes hc-riposte{0%{transform:scale(1.14)}10%{transform:scale(1)}100%{transform:scale(.84);opacity:.55}}

.hc-joy{position:absolute;left:0;top:0;pointer-events:none}
.hc-joy svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible}
.hc-joy__knob{position:absolute;left:0;top:0;border-radius:50%;
  background:radial-gradient(circle at 40% 34%,#55565e 0%,#25242a 52%,#0d0c10 100%);
  border:1.5px solid rgba(201,160,80,.85);box-shadow:0 3px 9px rgba(0,0,0,.6),inset 0 -3px 6px rgba(0,0,0,.55)}
.hc-joy--ghost{opacity:.26;transition:opacity .2s}
.hc-joy--ghost.is-off{opacity:0}
.hc-joy--live{opacity:0;transition:opacity .14s}
.hc-joy--live.is-on{opacity:1;transition:none}

.hc-input--reduced .hc-ctl.is-full .hc-ctl__glow,.hc-input--reduced .hc-ctl.is-riposte .hc-ctl__riposte{animation:none}
@media (prefers-reduced-motion:reduce){
  .hc-ctl.is-full .hc-ctl__glow,.hc-ctl.is-riposte .hc-ctl__riposte{animation:none}
  .hc-ctl__body,.hc-joy--live,.hc-input__controls{transition:none}
}
`;

let refCount = 0;

/** Add the stylesheet to the document head if it is not there yet. */
export function acquireStyles(doc: Document): void {
  refCount++;
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/** Remove the stylesheet when the last input layer is destroyed. */
export function releaseStyles(doc: Document): void {
  refCount = Math.max(0, refCount - 1);
  if (refCount === 0) doc.getElementById(STYLE_ID)?.remove();
}
