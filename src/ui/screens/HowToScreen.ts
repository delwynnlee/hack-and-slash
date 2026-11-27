/**
 * How to Play: the controls for touch, keyboard + mouse and gamepad in plain words (matching the
 * bindings in src/input), one scheme at a time behind a segmented switch (it opens on the scheme the
 * player is most likely using), plus the three rules of survival in the laboratory.
 */
import { button, h, uid, type Child } from '../dom';
import { Segmented } from '../widgets/Segmented';
import { Screen } from './Screen';
import '../styles/howto.css';

export interface HowToActions { back(): void }

type Scheme = 'touch' | 'keyboard' | 'gamepad';
type Line = readonly [action: string, how: readonly Child[]];

const kbd = (...keys: string[]): Child[] => {
  const out: Child[] = [];
  keys.forEach((k, i) => {
    if (i > 0) out.push(' ');
    out.push(h('kbd', { class: 'hc-kbd', text: k }));
  });
  return out;
};

const LINES: Readonly<Record<Scheme, readonly Line[]>> = {
  touch: [
    ['Move', ['Drag anywhere on the left side of the screen.']],
    ['Attack', ['Hold the sword. Swings chain into a three-strike combo.']],
    ['Abilities', ['Tap to strike your target, or drag to aim and release. Slide back onto the button to cancel.']],
    ['Dodge', ['Tap the chevrons. Two charges; untouchable mid-roll.']],
    ['Flask', ['Tap the flask to heal. Kills refill it.']],
    ['Target', ['Tap an enemy to focus it. Pause sits in the top corner.']],
  ],
  keyboard: [
    ['Move', [...kbd('W', 'A', 'S', 'D'), ' or the arrow keys.']],
    ['Attack', ['Hold the left mouse button; you swing toward the cursor.']],
    ['Abilities', [...kbd('Q', 'E', 'R'), ' or ', ...kbd('1', '2', '3'), ', aimed at the cursor.']],
    ['Dodge', [...kbd('Space'), ' rolls where you move.']],
    ['Flask', [...kbd('F'), ' drinks a flask.']],
    ['Target', ['Click an enemy. Pause with ', ...kbd('Esc'), ' or ', ...kbd('P'), '.']],
  ],
  gamepad: [
    ['Move', ['Left stick. The right stick aims; otherwise blows find the nearest foe.']],
    ['Attack', ['Hold ', ...kbd('A'), '.']],
    ['Abilities', [...kbd('X'), ' ', ...kbd('Y'), ' ', ...kbd('B'), '.']],
    ['Dodge', [...kbd('RB'), ' rolls where you move.']],
    ['Flask', [...kbd('LB'), ' drinks a flask.']],
    ['Menus', [...kbd('Start'), ' pauses. D-pad moves, ', ...kbd('A'), ' chooses, ', ...kbd('B'), ' goes back.']],
  ],
};

const SCHEMES: readonly { value: Scheme; label: string }[] = [
  { value: 'touch', label: 'Touch' },
  { value: 'keyboard', label: 'Keyboard' },
  { value: 'gamepad', label: 'Gamepad' },
];

function likelyScheme(win: Window): Scheme {
  const nav = win.navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
  try {
    if (typeof nav.getGamepads === 'function' && Array.from(nav.getGamepads()).some((p) => !!p && p.connected)) return 'gamepad';
  } catch {
    /* Gamepad access can be blocked by permissions policy; fall through. */
  }
  const coarse = typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
  return coarse || (nav.maxTouchPoints ?? 0) > 0 ? 'touch' : 'keyboard';
}

export class HowToScreen extends Screen {
  private readonly backBtn: HTMLButtonElement;
  private readonly seg: Segmented<Scheme>;
  private readonly lists = new Map<Scheme, HTMLElement>();

  constructor(private readonly actions: HowToActions, private readonly win: Window = window) {
    super('howto', 'How to Play');
    this.el.classList.add('hc-scrim');
    this.backBtn = button('hc-btn hc-btn--ghost hc-back', '', () => this.actions.back(), { 'aria-label': 'Back' });
    this.backBtn.innerHTML = '<svg class="hc-btn__chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M9 2 L4 7 L9 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Back</span>';

    const segLabel = uid('hc-scheme');
    this.seg = new Segmented<Scheme>(segLabel, SCHEMES, (s) => this.show(s));
    const body = h('div', { class: 'hc-howto__body' });
    for (const { value } of SCHEMES) {
      const list = h('dl', { class: 'hc-howto__list', hidden: true },
        LINES[value].map(([action, how]) => h('div', { class: 'hc-howto__item' }, [h('dt', { text: action }), h('dd', {}, how)])));
      this.lists.set(value, list);
      body.appendChild(list);
    }
    body.appendChild(h('ul', { class: 'hc-howto__tips' }, [
      h('li', {}, [h('b', { text: 'Read the ground. ' }), 'Red markings show where a blow will land; strike or roll before they fill.']),
      h('li', {}, [h('b', { text: 'Roll through it. ' }), 'A dodge makes you untouchable for most of the roll. Roll through a blow as it lands for a Riposte: your next cleave hit crits.']),
      h('li', {}, [h('b', { text: 'Feed the Rage. ' }), 'Hits build it; spend it on Gale and Earthsplitter. Knights block from the front.']),
    ]));

    const panel = h('div', { class: 'hc-panel hc-grain hc-howto' }, [
      h('header', { class: 'hc-howto__head' }, [
        this.backBtn,
        h('h2', { class: 'hc-h2', id: this.titleId, text: 'How to Play' }),
        h('div', { class: 'hc-howto__scheme' }, [h('span', { class: 'hc-visually-hidden', id: segLabel, text: 'Controls for' }), this.seg.el]),
      ]),
      body,
    ]);
    this.el.appendChild(panel);
    this.show('touch');
  }

  initialFocus(): HTMLElement | null { return this.backBtn; }

  back(): void { this.actions.back(); }

  protected override onOpen(): void {
    this.show(likelyScheme(this.win));
  }

  private show(scheme: Scheme): void {
    this.seg.select(SCHEMES.findIndex((s) => s.value === scheme));
    for (const [id, list] of this.lists) list.hidden = id !== scheme;
  }
}
