# HANG LINE // RESCUE

A 3D low-poly alpine grappling-hook climbing and rescue game built with **TypeScript, Vite, and Three.js**.

## Features
- **3D Cliff & Camera Perspective:** Sculpted, curved cliff face with real shadows, outcrop ledges, pine trees, drifting snow, distant peaks, and `Q`/`E` camera yaw orbit.
- **Physics & Momentum:** Fixed-timestep substepping (`1/120s`), exponential linear + quadratic aerodynamic drag, elastic 3D spring-damper rope tension (`SLACK` / `TAUT`), and `W`/`S` reel control.
- **Hazards & Survival:** 3 HP health system, falling boulders with rockfall warnings, patrolling mountain goats, fall impact damage, ridge edge drop-offs, abyss death, and summit helicopter extraction.
- **Modes:** 3 handcrafted rescue peaks (*Pinecrest Ridge*, *Goat's Spine*, *Glacier Spire*) plus *Endless Ascent* with `localStorage` best-score tracking.
- **Procedural Audio:** Web Audio synthesizer for grapple zip, anchor latch, rock clink, ice shatter, rope snap, rescue chime, goat bleat, jet boost, and ambient wind.

## Controls
- **Click / Hold** on a piton anchor ring to grapple and swing (release to let go)
- **`A` / `D`** (or Arrow keys) to pump lateral swing
- **`W` / `S`** to reel rope in / out
- **`Q` / `E`** to orbit camera yaw
- **`Space`** for Jet Boost
- **`P` / `Esc`** to pause · **`R`** to retry

## Local Development
```bash
npm install
npm run dev
```

Build for production:
```bash
npm run build
```

## Live Demo (GitHub Pages)
Once GitHub Pages is enabled (**Settings → Pages → Source: GitHub Actions**), the included workflow publishes `dist/` automatically on every push to `main`:
`https://itz-mafia.github.io/hang-line-rescue/`
