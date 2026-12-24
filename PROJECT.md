# Project: Hang Line Rescue — 3D, Physics, Death & UI/UX Overhaul

## Architecture
Clean separation between contracts, pure testable 3D physics/terrain math, procedural low-poly 3D builders, Three.js engine orchestration, procedural Web Audio, and glassmorphic alpine HUD:

- `src/game/types.ts` — Shared configuration (`StageConfig` with rich biome lighting/atmosphere palettes, `STAGES`), entity interfaces, and extended `HudSnapshot` telemetry contract.
- `src/game/physics.ts` — Pure deterministic 3D math & physics module (zero DOM/WebGL imports so it is directly testable in Node):
  - Deterministic cliff relief `getCliffSurfaceZ(x, y, cliffHalfWidth)` & surface normal `getCliffNormal(x, y, cliffHalfWidth)`
  - Tapered ridge half-width `getCliffHalfWidth(y, summitHeight, mode)`
  - Exponential aerodynamic drag (`linear + quadratic`) with natural terminal velocity
  - 3D elastic spring-damper rope pendulum solver with angular damping & tension readout
  - Cliff surface collision resolution with rock friction & normal impact speed calculation
  - Explicit damage, fall-damage, cliff-edge bounds, abyss fall, and 3D helipad victory checks
- `src/game/ModelBuilders.ts` — Sculpted low-poly 3D models (climber w/ harness, headlamp, articulated scarf, ice axe/grapple launcher, dual-cone jet flame; survivor w/ flare stick & signal beam; goat w/ tapered snout, ears, hooves, goatee, curved horns; high-contrast jagged iron-brown/amber-cracked boulders; helicopter w/ rotor blur disc, hub, strobe, volumetric searchlight, winch; snow-dusted pine trees; varied flattened-bottom clouds; `buildAnchorPiton`; `buildOutcropLedge`).
- `src/game/GameEngine.ts` — Integrates `physics.ts`, `ModelBuilders.ts`, and `AudioEngine.ts`:
  - Seamless sculpted cliff chunks sampled from `getCliffSurfaceZ` with vertex colors (snow caps on upward normals, crevice AO, stage rock palette) and deep 3D flanks
  - Multi-layer depth: foreground framing wisps/spires, midground flanking ridges, 2-ring distant jagged mountain silhouettes, valley cloud sea
  - Camera-tracking `skyMesh` and `sun.shadow.camera` (fixes shadow cutoff >55m and sky clipping >260m)
  - Dynamic 3/4 perspective chase camera with pointer parallax, velocity FOV, and `Q`/`E` yaw orbit
  - Thick braided dynamic 3D rope mesh (catenary sag when slack, high-contrast color shifting with tension, replacing WebGL 1px `THREE.Line`)
  - Fixed-timestep (`1/120s`, max `dt=0.05`, max 6 substeps) physics loop with no click-spam slingshot boosts, grapple cooldown, real `W`/`S` reel control, 3D raycast anchor picking
  - 3 HP + invulnerability + real stun lockout (blocks grapple/boost/steer), fatal fall/impact damage, boulder & goat damage, cliff-edge death (`|x| > 15.5`), abyss fall, 3D helipad footprint check, Endless chunk culling
  - In-world boulder warning (falling dust/pebbles + cliff danger ring decal) and drifting 3D snow motes
  - Full event listener cleanup in `dispose()`, plus `pointercancel` and `webglcontextlost` handling
- `src/game/AudioEngine.ts` — Existing SFX plus continuous speed-modulated wind/drag loop, rope tension creak/snap, distinct `playBoulderHit()`, `playGoatHeadbutt()`, `playFatalFall()`, `playGameOver()`, and pause/resume ducking.
- `src/ui/Hud.ts` & `src/style.css` — Responsive alpine HUD with SVG helicopter icon, pause button, no per-frame `innerHTML` thrashing, live altitude + speed/drag readout + rope tension bar + HP hearts, screen-edge danger/wind vignette, bounds/fall warning banner, prominent color-coded death-cause badge, updated 3D controls legend (including `W/S`, `Q/E`, `R`, `P`/`Esc`), `@media` mobile breakpoints, `:focus-visible`, and `prefers-reduced-motion`.
- `src/main.ts` & `index.html` — Safe DOM guards, `try/catch` WebGL fallback card, HMR `dispose()` hook, SEO meta tags (`description`, `theme-color`, Open Graph).

## Code Layout
```
/home/antigravity/hang-line-rescue/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── main.ts
    ├── style.css
    ├── game/
    │   ├── types.ts
    │   ├── physics.ts
    │   ├── AudioEngine.ts
    │   ├── ModelBuilders.ts
    │   └── GameEngine.ts
    └── ui/
        └── Hud.ts
```

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | True 3D depth & cliff relief | Deterministic `getCliffSurfaceZ(x,y)` + sculpted seamless cliff with buttresses, overhangs, deep side flanks, vertex-color snow/AO | M1, M2 | ORIGINAL_REQUEST §1, Survey 1 & 2 |
| 2 | Multi-layer alpine atmosphere | Flanking midground ridges, 2-ring distant mountains, valley cloud sea, snow motes, rich per-stage biome palettes | M1, M2 | ORIGINAL_REQUEST §1, Survey 2 |
| 3 | Dynamic 3/4 camera & tracking | Off-axis chase camera, pointer parallax, FOV pull, `Q/E` yaw orbit; `skyMesh` and `sun.shadow.camera` track climber Y | M2 | ORIGINAL_REQUEST §1, Survey 1 & 2 |
| 4 | Thick 3D braided rope & reticles | Replace 1px `THREE.Line` with catenary-sagged 3D tube/cylinder chain shifting color with tension; 3D anchor-locked target reticle | M2 | ORIGINAL_REQUEST §1-2, Survey 2 |
| 5 | Upgraded low-poly models | Articulated climber w/ scarf/axe/harness, flare survivor, detailed goat, contrasting iron/amber boulders, helicopter blur/strobe/searchlight, snow-dusted pines, rock-supported outcrops | M2 | ORIGINAL_REQUEST §1, Survey 2 |
| 6 | Realistic 3D physics & drag | Fixed-timestep (`1/120s`) 3D spring-damper rope pendulum, exponential linear+quadratic air drag, natural terminal velocity, rock friction | M1, M2 | ORIGINAL_REQUEST §2, Survey 1 |
| 7 | Eliminate infinite flying bug | Remove free latch (`+4.5`) and release (`+5.2`, `1.12x`) boosts, add grapple cooldown, cap reach (`18m`), `W/S` reel control, bounded jet boost | M1, M2 | ORIGINAL_REQUEST §2-3, Survey 1 |
| 8 | Real health, damage & death | 3 HP, invuln frames, real stun lockout, boulder & goat damage + outward/downward knockback, fall/impact damage, abyss fall, ridge cliff-edge death (`|x|>15.5`), 3D helipad victory zone | M1, M2 | ORIGINAL_REQUEST §3, Survey 1 |
| 9 | Endless chunk culling | Dispose cliff chunks, anchors, trees, ledges, survivors, goats far below climber | M2 | ORIGINAL_REQUEST §3, Survey 1 |
| 10 | Procedural 3D audio cues | Continuous wind/drag loop, rope strain/snap, distinct boulder hit, goat headbutt, fatal fall, game over sting, pause ducking | M1 | ORIGINAL_REQUEST §2-4, Survey 3 |
| 11 | In-world hazard telegraphing | Falling dust/pebbles + cliff danger decal during boulder `warningTime`; goat turn smoothing & charge telegraph | M2 | ORIGINAL_REQUEST §1-3, Survey 2 |
| 12 | UI/UX polish & telemetry | Live altitude, speed/drag, rope tension bar, HP hearts, danger/bounds vignette, death-cause badge, pause button, SVG heli icon, no `innerHTML` churn, responsive `@media`, `:focus-visible`, `prefers-reduced-motion`, WebGL guard & SEO tags | M3 | ORIGINAL_REQUEST §4, Survey 3 |
| 13 | Verification & leak fixes | Listener cleanup in `dispose()`, `pointercancel`/`webglcontextlost`, `tsc --noEmit && npm run build`, headless Node physics/death tests, live browser verification | M1–M3, Verify | ORIGINAL_REQUEST §4, Survey 3 |

## Milestones
| # | Name | Owned Files | Dependencies | Status |
|---|------|-------------|-------------|--------|
| M1 | Contracts, Pure 3D Physics & Audio | `src/game/types.ts`, `src/game/physics.ts`, `src/game/AudioEngine.ts` | none | PLANNED |
| M2 | 3D Models, Terrain, Lighting & GameEngine | `src/game/ModelBuilders.ts`, `src/game/GameEngine.ts` | M1 | PLANNED |
| M3 | UI/HUD Polish, CSS, Entry & SEO | `src/ui/Hud.ts`, `src/style.css`, `src/main.ts`, `index.html` | M1 | PLANNED |
| V1 | Verification Wave (Reviewers + Challengers + Auditor) | read-only + isolated temp test probes | M2, M3 | PLANNED |

## Interface Contracts

### `src/game/types.ts` (shared across M1, M2, M3)
- `StageConfig`: keeps existing fields (`id`, `name`, `tagline`, `summitHeight`, `survivors`, `goatRate`, `boulderInterval`, `crumbleChance`, `skyTop`, `skyBottom`, `rockColor`) and adds biome fields:
  - `sunColor: string`, `sunIntensity: number`, `hemiSky: string`, `hemiGround: string`, `fogColor: string`, `fogDensity: number`, `snowColor: string`, `iceColor: string`, `foliageColor: string`, `peakColor: string`, `snowiness: number` (0..1)
- `HudSnapshot`: keeps existing fields and adds:
  - `stageIndex: number`
  - `currentAltitude: number`
  - `speed: number`
  - `ropeTension: number` (0..1)
  - `isHooked: boolean`
  - `hp: number`
  - `maxHp: number`
  - `dangerLevel: number` (0..1)
  - `dangerEdge: boolean`
  - `boundsWarning: string | null`
  - `deathCategory: 'fall' | 'boulder' | 'goat' | 'bounds' | null`
  - `maxSpeed: number`

### `src/game/physics.ts` (pure, zero DOM/Three imports)
Exports clean Vec3 interface `{ x: number; y: number; z: number }` (compatible with `THREE.Vector3` via structural typing):
- `PHYSICS_CONSTANTS` (gravity, fixedDt, drag coeffs, rope stiffness/damping/limits, reach, cooldown, hp, edge/abyss bounds, fall damage thresholds)
- `getCliffHalfWidth(y: number, summitHeight: number, mode: GameMode): number`
- `getCliffSurfaceZ(x: number, y: number, halfWidth?: number): number`
- `getCliffNormal(x: number, y: number, halfWidth?: number): Vec3`
- `applyAerodynamicDrag(vel: Vec3, hooked: boolean, dt: number): number` (mutates `vel`, returns new speed)
- `solveRopeConstraint(pos: Vec3, vel: Vec3, anchor: Vec3, ropeLength: number, dt: number): { dist: number; stretch: number; tension: number; taut: boolean }`
- `resolveCliffCollision(pos: Vec3, vel: Vec3, radius: number, halfWidth: number): { hit: boolean; impactSpeed: number; normal: Vec3 }`
- `evaluateFallDamage(impactSpeed: number, maxReachedY: number, isBaseLedge: boolean): { damage: number; fatal: boolean; reason: string | null; category: 'fall' | null }`
- `checkBoundsDeath(pos: Vec3, maxReachedY: number, halfWidth: number): { dangerEdge: boolean; boundsWarning: string | null; dead: boolean; reason: string | null; category: 'fall' | 'bounds' | null }`
- `checkHelipadVictory(pos: Vec3, summitHeight: number): boolean`
