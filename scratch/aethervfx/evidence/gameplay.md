# Gameplay and performance evidence

## Deterministic replay

`../events/successful-run.json` is a normal-input event recording, not an in-simulator auto-win routine. It starts one projectile, issues bounded aim inputs while following the moving resonators, and records the resulting state. Replaying with seed `18472` and fixed step `1/60` reproduced:

| Tick | Resonator | Required energy | Branch energy at contact |
|---:|---|---:|---:|
| 96 | Cinder | 20E | 100E |
| 138 | Aether | 18E | 80E |
| 204 | Gale | 32E | 62E |
| 285 | Tide | 24E | 30E |

Final score: **632** · successful activations: **4 / 4** · operation losses: **0E** · activation energy spent: **94E** · low-energy tail spent: **6E** · useful-spend efficiency: **94%**. The focused suite replays the input tape and compares activation records, score, and ending energy exactly.

Split and merge gameplay is verified independently: a split debits 7E before equal division; compatible merge combines trajectories and loses exactly 5% of combined branch energy. A full eight-branch split tree conserves the ledger. An impact test covers both an undercharged near-collision (no activation) and an intersecting charged segment (activation).

## Runtime / input evidence

Headless Chromium with SwiftShader successfully created a WebGL2 context. The browser smoke run exercised Space cast, split, Q/E cycling, arrow steering, Escape cancel/pause/resume, touch cast/aim/split, practice mode, reduced motion, and aim assistance. The editable replay completed 4/4 targets, displayed 632 points and ×4 chain, and produced **no browser console/page errors**. Screenshots are captured at `arena-idle.png`, `arena-split.png`, `arena-success.png`, and `arena-touch.png` in this folder.

At 390 × 844 CSS px, practice, cast, pointer selection, split, and both checked accessibility options were exercised. A mobile overlap was found during the first touch run (the collapsed settings disclosure intercepted the cast button); moving the collapsed settings strip above the action row fixed it. The 1440 × 900 desktop check also verified visible split/activation pulses and the run-complete state.

## Performance measurement scope

A deterministic Node run measured 600 simulation steps with eight live branches at start: simulation update **p50 0.013 ms / p95 0.027 ms / p99 0.089 ms** (CPU-only). The browser HUD reports rolling main-thread frame work plus renderer submission over the last 600 frames; the desktop WebGL2 replay smoke measured **6.6 ms p95** in this sandbox's SwiftShader headless Chromium while completing all four activations; p95 varies by this shared headless runtime. These figures are measurements in this environment, not a low-end/mobile GPU guarantee, and neither timer measures completion of GPU work.

The arena caps DPR at 1.5, reuses bounded branch-trail buffers and pooled particles / impact pulses, updates predictor attributes in place, and steps transient VFX on simulation time so effects pause and replay consistently. Production bundle has a separate Three.js chunk; see the build report for its exact size.
