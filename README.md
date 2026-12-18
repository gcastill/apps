# Running Apps Monorepo

Cross-platform React Native + Expo running & treadmill interval apps sharing a single core engine.

## Structure

```text
.
├── packages/
│   └── workout-core/      # @running/workout-core — shared timer, audio, storage, UI primitives
└── apps/
    ├── c25k/              # Couch to 5K (9-week linear beginner plan)
    ├── tread-studio/      # Orangetheory-style Treadmill HIIT (Base / Push / All Out + inclines)
    └── pushup-100/        # Pushup 100 (6-week ramp + daily grease-the-groove tracker to 100/day)
```

## Quick Start (Expo Go)

Install workspace dependencies once at the repo root:

```bash
npm install
```

Run either app on your phone with **Expo Go**:

```bash
# Couch to 5K (port 8081)
npm run c25k

# Tread Studio — OTF-style treadmill HIIT (port 8082)
npm run tread

# Pushup 100 — 6-week progression + daily 100 tracker (port 8083)
npm run pushups
```

> Tip: If your phone and Mac are on different Wi-Fi networks, run `npm --workspace=apps/tread-studio run start -- --tunnel` (or `apps/c25k`).

## Typecheck Everything

```bash
npm run typecheck
```

## Tread Studio Highlights

- **Pace Profiles**: Power Walker, Jogger, and Runner presets with fine-tunable Base / Push / All-Out speeds and inclines.
- **Curated Templates**: 3G (14m), 2G (23m), Tread 50 (35m / 45m), and Benchmarks including **Orange Everest**, **2.5-Min Push Blocks**, and **12-Min Run for Distance**.
- **Daily Generator**: Pick Endurance, Strength, Power, or ESP + duration and shuffle fresh coached blocks.
- **Custom Builder**: Stack Base, Push, All-Out, Walking Recovery, and incline intervals into saved workouts with optional distance challenge tracking.
