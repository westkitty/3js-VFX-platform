# AetherVFX — The Spell That Divides

An isolated first-person Three.js wizard simulator. You stand at an observatory threshold facing a moving spell field; mouse look, WASD movement, and a camera-mounted focus crystal make casting physical. All implementation, event data, tests, and evidence live in this scratch folder; project source is consumed read-only. The prototype imports the existing deterministic `EngineClock` and `SeededRandom` from `src/core/` and does not alter core project code or dependencies.

## Run

From the repository root:

```sh
npx vite scratch/aethervfx --config scratch/aethervfx/vite.config.ts --host 0.0.0.0 --port 3000
```

## Play

- **First-person focus:** click **ENTER THE FOCUS** to capture the mouse. Mouse movement turns the view; **W/A/S/D** walks the threshold. Press Escape to release focus, then again to pause. Touch devices keep direct tap/drag controls without pointer lock.
- **Space / Cast or click the field:** send the 100-energy spell from the visible focus crystal toward the reticle or clicked point. The cast event records its actual launch point and bearing.
- **Pointer or touch after casting:** drag across the standing spell field to select and steer a branch toward a world point. Branches follow at a maximum 2.55 rad/s.
- **Split:** creates two branches from the selected branch. The split operation spends 7 energy, then divides the remainder equally. Eight concurrent branches maximum.
- **Merge:** combines the selected branch with the nearest branch within 2.4 arena units when bearings are compatible. It conserves 95% of their combined energy and accounts for the 5% operation loss.
- **Q / E:** select previous / next active branch. Arrow keys provide optional discrete steering and speed nudges; acceleration remains capped at 1.5 arena units/s². In first-person focus, mouse look continuously steers the selected cast toward the reticle.
- **F / M:** split / merge. **R:** reset. **Escape:** release pointer lock, cancel an active aim, or pause/resume.
- **Arcade:** 120-second timed score run. **Practice:** unrestricted time. Targets drift on deterministic paths and require 18, 20, 24, or 32 energy.

AetherVFX takes place inside a procedurally built astral observatory, not against a flat backdrop: a long tiled causeway and recessed floor sigils lead through repeated vaulted ribs, carved piers, floating crystals, and a monumental gate toward a distant moon. The resonators are dimensional metal hoops around luminous 3D cores. Each answered resonator lights its matching gate-lock and physically withdraws one quarter of the dark seal; when all four answer, the aperture opens onto a world beyond that dwarfs the observatory. The spell plane remains in the same deterministic world coordinates, while the architectural layers provide real perspective and parallax as you move and look. A camera-mounted sleeve, hands, and focus crystal make casting tactile without imported assets; the centered reticle is also the actual aim ray.

Run score combines successful activations and collision precision; the efficiency metric is the fraction of energy spent on valid activations rather than operation / miss / expiry losses. An answered resonator stops drifting at its impact position and dims into a persistent scar, leaving the arena as a spatial record instead of erasing the event. A failed low-energy collision breaks the chain. Branch energy is debited when it expires or leaves the arena. A target activates only if the simulated branch segment intersects its moving radius with sufficient energy.

## Accessibility and VFX

Slower practice halves simulation time. Aim assistance biases an uncommanded branch toward the nearest reachable-energy resonator. Reduced motion removes the target pulse/spin and limits impact particles. Target names and numeric energies remain visible alongside hues. The sound toggle and volume slider are independent of game effects. Touch controls are at least 56 CSS px tall in the narrow layout. The arena uses one renderer, DPR ≤ 1.5, one fixed-step loop, bounded trails (84 samples × 8 branches), 84 pooled particles, and 12 pooled event pulses. Predictive telegraph attributes are updated in place; transient VFX age on simulation time and pause with it.

The display's **FRAME P95** is an in-browser rolling p95 of main-thread frame work plus renderer submission (last 600 frames); GPU completion time is not measured by this CPU timer.

## Event JSON

`events/successful-run.json` preserves the original steering-route replay; `events/first-person-run.json` is an exported first-person cast with its world-space launch point, bearing, aim-assist change, and four resulting activations. Both are editable and replayable `aethervfx-performance-v1` recordings. Use **Export event JSON** or **Replay JSON** in the arena. Event operations target branch IDs; no success routine is embedded in the simulator. Imports require all accessibility settings, cap files at 8 MB and event count at 20,000, and enforce a mode-specific horizon (7,200 ticks in arcade; 100,000 in practice), so an accepted replay can always reach its final event.

## Verification

```sh
npx tsc -p scratch/aethervfx/tsconfig.json --noEmit
npx tsx --test scratch/aethervfx/tests/sim.test.ts
npx vite build scratch/aethervfx --config scratch/aethervfx/vite.config.ts --outDir /tmp/aethervfx-build
```

The focused tests cover split and merge energy ledgers, trajectory changes, steering / acceleration bounds, valid and insufficient-energy collisions, deterministic replay, slow practice, and an end-to-end successful event run. `evidence/gameplay.md` records the replay result and current measurement scope.
