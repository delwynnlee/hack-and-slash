# M1 save fixtures (frozen)

Real slot strings of the three M1 stores, produced by the **M1 persist code at commit 0034f65** (before any M2
change) through `SaveStore` on a `MemoryStorage`, during the M2 W0 step (2026-11-28). Read-only from now on
(M2_PLAN §2.5: lead-owned); every later build must load them (`tests/m1-save-fixtures.test.ts`, C's
`tests/persist-settings-m1.test.ts` and `tests/persist-chain.test.ts`).

| File | Store | Content |
|---|---|---|
| `settings.json` | `hc.settings` v1 | slot a (seq 1): a partial change set; slot b (seq 2, newest): every M1 key set to a non-default value. `values` = what the M1 loader returns; `previous` = slot a's values. |
| `records.json` | `hc.records` v1 | slot a (seq 1) after one Hollow run; slot b (seq 2) after four runs on all three tiers. |
| `reports.json` | `hc.reports` v1 | slot a (seq 1): one lab run report; slot b (seq 2): that report plus a soak report. The texts are REPORT_VERSION 2 Markdown formatted by the M1 telemetry from headless lab runs driven by the soak autoplay bot (device line: the owner's iPhone, 402 × 874, DPR 3). |
| `settingsSchema.m1.json` | — | A frozen copy of the M1 `SETTINGS_RULES` and `DEFAULT_SETTINGS`, for rollback tests (an M1 build reading an M2-written settings slot). |

Each `slots` object maps the localStorage key (`<store>.a` / `<store>.b`) to the exact stored string
(`HC|<seq>|<version>|<checksum>|<json>`, src/persist/saveCodec.ts).
