/**
 * Builds the per-frame ControlsView (cooldown sweeps, usability, dodge / potion charges and flask
 * usability, Rage rim)
 * that the shell pushes into the touch controls, from the Revenant's PlayerState and ability
 * catalogue. The view object is owned and reused: building it never allocates.
 */
import type { ControlSlotView, ControlsView } from './contracts';
import { abilityInSlot, potionUsable, slotUsable } from '../sim/player';
import type { Entity } from '../sim/types';

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

function emptySlot(): ControlSlotView {
  return { abilityId: null, icon: null, name: '', cooldownFrac: 0, cooldownLeft: 0, usable: false, aim: 'none', range: 0 };
}

export class ControlsViewBuilder {
  readonly view: ControlsView = {
    slots: [emptySlot(), emptySlot(), emptySlot()],
    dodge: { charges: 0, max: 0, rechargeFrac: 0 },
    potion: { charges: 0, max: 0, fill: 0, usable: false },
    resourceFrac: 0,
    // Set by the shell from the Riposte FxEvents (riposteGlow.ts), not from the player state.
    riposte: 0,
  };

  /** Refresh the view from `player` (an entity with PlayerState) and return it. */
  build(player: Entity): ControlsView {
    const v = this.view;
    const st = player.player;
    const alive = player.alive && !player.remove;
    for (let i = 0; i < 3; i++) {
      const out = v.slots[i];
      const slot = st ? st.slots[i] : null;
      const def = abilityInSlot(player, i);
      if (!slot || !def) {
        out.abilityId = null;
        out.icon = null;
        out.name = '';
        out.cooldownFrac = 0;
        out.cooldownLeft = 0;
        out.usable = false;
        out.aim = 'none';
        out.range = 0;
        continue;
      }
      const left = slot.cooldown > 0 ? slot.cooldown : 0;
      out.abilityId = def.id;
      out.icon = def.icon;
      out.name = def.name;
      out.cooldownLeft = left;
      out.cooldownFrac = slot.cooldownMax > 0 ? clamp01(left / slot.cooldownMax) : 0;
      out.usable = alive && slotUsable(player, i);
      out.aim = def.aim;
      out.range = def.range;
    }
    if (st) {
      const per = player.stats ? player.stats.get('dodgeRecharge') : 0;
      v.dodge.charges = st.dodgeCharges;
      v.dodge.max = st.dodgeMax;
      v.dodge.rechargeFrac = st.dodgeCharges >= st.dodgeMax || !(per > 0) ? 0 : clamp01(st.dodgeRecharge / per);
      v.potion.charges = st.potionCharges;
      v.potion.max = st.potionMax;
      v.potion.fill = st.potionCharges >= st.potionMax ? 0 : clamp01(st.potionFill);
      // The sim's own refusal rule (no charge, full life, dead): a press would be rejected outright.
      v.potion.usable = alive && potionUsable(player);
    } else {
      v.dodge.charges = v.dodge.max = v.dodge.rechargeFrac = 0;
      v.potion.charges = v.potion.max = v.potion.fill = 0;
      v.potion.usable = false;
    }
    const r = player.resource;
    v.resourceFrac = r && r.max > 0 ? clamp01(r.current / r.max) : 0;
    return v;
  }
}
