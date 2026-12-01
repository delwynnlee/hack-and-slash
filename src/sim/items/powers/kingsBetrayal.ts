/**
 * The King's Betrayal — power `kings_betrayal` (NamedItemDef.powerId, content/items/named.ts; SPEC §3.7–3.8, ITEM_DESIGN §8). OWNER: A2
 * (M2_PLAN §4.5: this file and tests/powers/kingsBetrayal.test.ts).
 *
 * Seams (SPEC §3.8 table): crit hook (`isBehind`) + `more` vs elite / boss; kill from behind → `setUnseen` (sim/stealth.ts) 1.5 s, ICD 8 s; enemy AI reads `isUnseen`, bosses ignore.
 *
 * Inc 3 W0 STUB (lead): `install` registers nothing, so the item has no effect yet. Implement it against the W0
 * signatures (ctx.hooks: procs, hit / cost hooks, params — all removed together on uninstall; ctx.clock keyed
 * `powerKey(ctx.uid, name)`; ctx.rolls = the item's power rolls; helpers in ./kit). Item powers set `icd: 0` on procs and
 * gate on the clock (SPEC §3.8 "Cooldowns"). A needed seam is a request to the A-lead; never edit hitHooks.ts or kit.ts.
 * Replace the W0 pin in tests/powers/kingsBetrayal.test.ts with the SPEC §3.8 power test (trigger, each ICD, ICD across swap /
 * unequip / resume, recursion guard, clean unequip, rolls in range, RNG draws counted).
 */
import type { PowerImpl } from './index';

export const kingsBetrayal: PowerImpl = {
  id: 'kings_betrayal',
  install(ctx): void {
    void ctx; // W0 stub: no effect
  },
};
