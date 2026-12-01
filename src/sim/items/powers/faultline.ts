/**
 * Faultline — power `faultline` (NamedItemDef.powerId, content/items/named.ts; SPEC §3.7–3.8, ITEM_DESIGN §8). OWNER: A3
 * (M2_PLAN §4.5: this file and tests/powers/faultline.test.ts).
 *
 * Seams (SPEC §3.8 table): `setAbilityParam('earthsplitter', 'length', { add: 4 })` + rift field (`fields.ts` kind 'rift'; FxEvent 'power' 'rift'); refund counted per cast (max 3 s).
 *
 * Inc 3 W0 STUB (lead): `install` registers nothing, so the item has no effect yet. Implement it against the W0
 * signatures (ctx.hooks: procs, hit / cost hooks, params — all removed together on uninstall; ctx.clock keyed
 * `powerKey(ctx.uid, name)`; ctx.rolls = the item's power rolls; helpers in ./kit). Item powers set `icd: 0` on procs and
 * gate on the clock (SPEC §3.8 "Cooldowns"). A needed seam is a request to the A-lead; never edit hitHooks.ts or kit.ts.
 * Replace the W0 pin in tests/powers/faultline.test.ts with the SPEC §3.8 power test (trigger, each ICD, ICD across swap /
 * unequip / resume, recursion guard, clean unequip, rolls in range, RNG draws counted).
 */
import type { PowerImpl } from './index';

export const faultline: PowerImpl = {
  id: 'faultline',
  install(ctx): void {
    void ctx; // W0 stub: no effect
  },
};
