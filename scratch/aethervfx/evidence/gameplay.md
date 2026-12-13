# Gameplay and performance evidence

## Deterministic replay

`../events/successful-run.json` is the original normal-input steering tape (retained as a compatibility check); `../events/first-person-run.json` was exported from an actual first-person mouse click on Cinder with aim assistance enabled. The latter records its reticle-derived wand origin/bearing and setting change, then replays all four resonators. Replaying the legacy tape with seed `18472` and fixed step `1/60` reproduced:

| Tick | Resonator | Required energy | Branch energy at contact |
|---:|---|---:|---:|
| 96 | Cinder | 20E | 100E |
| 138 | Aether | 18E | 80E |
| 204 | Gale | 32E | 62E |
| 285 | Tide | 24E | 30E |

Legacy tape: **632 points**, 4/4, 94% efficiency (ticks 96, 138, 204, 285). First-person capture: **638 points**, ×4 chain, 4/4, 94% efficiency (ticks 44, 126, 183, 256). The focused suite replays both input tapes, matching target/tick/energy outcomes exactly and comparing cross-engine impact precision within 1e-10.

Split and merge gameplay is verified independently: a split debits 7E before equal division; compatible merge combines trajectories and loses exactly 5% of combined branch energy. A full eight-branch split tree conserves the ledger. An impact test covers both an undercharged near-collision (no activation) and an intersecting charged segment (activation).

## Runtime / input evidence

The scene now inhabits a procedural 3D astral observatory: a tiled causeway, recessed floor sigils, repeated receding vault ribs, carved piers, floating crystal sconces, a monumental gate, and a distant moon surround the standing spell field. Resonators have metal torus rims and solid luminous cores. Each successful activation lights one of four matching gate locks and retracts the seal; the successful four-target replay reveals a much larger world behind it. Headless Chromium with SwiftShader successfully created WebGL2. The player enters pointer lock, looks with mouse movement, walks with WASD, and casts from the camera-mounted focus crystal through the center reticle. Pointer lock focused the canvas so Space works immediately; Escape releases focus. A direct click on the Cinder world position activated it in the live first-person view. Enabling aim assistance from that initial cast completed all four resonators; the UI-exported `first-person-run.json` replayed in Chromium to **638 points, ×4, 4/4**, with no console/page errors. Completed targets remain as frozen impact scars. Evidence images include the locked first-person view (`arena-first-person.png`), a world-only observatory view (`arena-world.png`), plus idle, active cast, successful replay, and touch states.

At 390 × 844 CSS px, touch cast and drag steering through the perspective field, practice mode, reduced motion, aim assistance, and settings were exercised. The view uses the same standing spell plane as the deterministic 2D simulation; mouse/keyboard movement changes the 3D viewing position, while touch retains direct field aiming. The focused suite checks that first-person casts preserve their actual launch point and bearing in replay.

## Performance measurement scope

A matched CPU-only churn benchmark compared `baecdca` with this revision: 300 split/merge cycles followed by 600 fixed steps at eight live branches, repeated five times in Node. Median per-step p50/p95/p99 was **0.0039 / 0.0205 / 0.0271 ms before** versus **0.0033 / 0.0047 / 0.0119 ms after**; the simulator retained 615 branch records before versus 8 live records after. This is a synthetic long-session stress case, not a normal-run guarantee. With the completed observatory and the four-lock gate open, the headless SwiftShader Chromium HUD reported **5.8 ms frame p95** in the final successful desktop replay capture; the same environment class reported **6.4 ms** at 390 × 844 after an 8.5-second mobile warm-up. These are single-run software-renderer observations, not GPU-completion time or low-end hardware guarantees.

The arena caps DPR at 1.5, reuses bounded branch-trail buffers and pooled particles / impact pulses, updates predictor attributes in place, and steps transient VFX on simulation time so effects pause and replay consistently. Production bundle has a separate Three.js chunk; see the build report for its exact size.
