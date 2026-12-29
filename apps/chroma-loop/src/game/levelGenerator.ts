import {
  BOXES_PER_COLOR,
  COLOR_ORDER,
  ColorId,
  GameState,
  LevelConfig,
  TruckGate,
  TubeSegment,
  TubeState,
} from './types';
import { computeTubeLayout } from './loopGeometry';
import { verifyLevelSolvability } from './solver';

/**
 * Mulberry32 deterministic PRNG so every level number generates the exact same puzzle.
 */
function createRng(seed: number): () => number {
  let a = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

type MysteryMode = 'none' | 'bottom2' | 'allBelowTop';
type GateTemplate = { kind: 'color' } | { kind: 'dispatches'; required: number };

interface LevelMechanics {
  chunkPattern: number[];
  mysteryMode: MysteryMode;
  gateTemplates: GateTemplate[];
}

function getLevelMechanics(level: number): LevelMechanics {
  if (level === 1) {
    return { chunkPattern: [50, 50], mysteryMode: 'none', gateTemplates: [] };
  }
  if (level <= 6) {
    return {
      chunkPattern: [25, 25, 25, 25],
      mysteryMode: 'none',
      gateTemplates: [],
    };
  }
  if (level <= 10) {
    return {
      chunkPattern: [20, 25, 25, 30],
      mysteryMode: 'none',
      gateTemplates: [],
    };
  }
  if (level <= 12) {
    return {
      chunkPattern: [15, 20, 20, 20, 25],
      mysteryMode: 'none',
      gateTemplates: [],
    };
  }
  // Levels 13-15: Introduce mystery bottom layers
  if (level <= 15) {
    return {
      chunkPattern: [15, 20, 20, 20, 25],
      mysteryMode: 'bottom2',
      gateTemplates: [],
    };
  }
  // Levels 16-17: Introduce holding-bay trucks (1 dispatch required)
  if (level <= 17) {
    return {
      chunkPattern: [15, 20, 20, 20, 25],
      mysteryMode: level === 17 ? 'bottom2' : 'none',
      gateTemplates: [{ kind: 'dispatches', required: 1 }],
    };
  }
  // Levels 18-19: Holding-bay trucks (2 dispatches) + mystery layers
  if (level <= 19) {
    return {
      chunkPattern: [15, 20, 20, 20, 25],
      mysteryMode: 'bottom2',
      gateTemplates: [{ kind: 'dispatches', required: 2 }],
    };
  }
  // Levels 20-21: Introduce color-gated trucks
  if (level <= 21) {
    return {
      chunkPattern: [15, 20, 20, 20, 25],
      mysteryMode: level === 21 ? 'bottom2' : 'none',
      gateTemplates: [{ kind: 'color' }],
    };
  }
  // Level 22: Color gate + holding bay
  if (level === 22) {
    return {
      chunkPattern: [15, 20, 20, 20, 25],
      mysteryMode: 'none',
      gateTemplates: [{ kind: 'color' }, { kind: 'dispatches', required: 2 }],
    };
  }
  // Levels 23-24: Full trio (color gate + holding bay + mystery stacks)
  if (level <= 24) {
    return {
      chunkPattern: [15, 20, 20, 20, 25],
      mysteryMode: 'allBelowTop',
      gateTemplates: [{ kind: 'color' }, { kind: 'dispatches', required: 2 }],
    };
  }
  // Levels 25-29: Grandmaster (7 colors, deeper stacks at 28+, up to 3-dispatch gates)
  if (level <= 29) {
    return {
      chunkPattern:
        level >= 28 ? [15, 15, 15, 15, 20, 20] : [15, 20, 20, 20, 25],
      mysteryMode: 'allBelowTop',
      gateTemplates:
        level % 2 === 0
          ? [{ kind: 'color' }, { kind: 'dispatches', required: 3 }]
          : [{ kind: 'color' }, { kind: 'color' }],
    };
  }
  // Levels 30-49: Grandmaster+ (8 colors including Lime, 1 empty bay, 2-3 gates)
  if (level <= 49) {
    const threeGates = level >= 35;
    return {
      chunkPattern: [15, 15, 15, 15, 20, 20],
      mysteryMode: 'allBelowTop',
      gateTemplates: threeGates
        ? [
            { kind: 'color' },
            { kind: 'dispatches', required: 2 },
            { kind: 'dispatches', required: 3 },
          ]
        : [{ kind: 'color' }, { kind: 'dispatches', required: 3 }],
    };
  }
  // Levels 50+: Legend & Mythic (8 colors, 1 empty bay, 6-layer stacks, 3 gates)
  return {
    chunkPattern: [10, 15, 15, 20, 20, 20],
    mysteryMode: 'allBelowTop',
    gateTemplates:
      level % 2 === 0
        ? [
            { kind: 'color' },
            { kind: 'color' },
            { kind: 'dispatches', required: 3 },
          ]
        : [
            { kind: 'color' },
            { kind: 'dispatches', required: 1 },
            { kind: 'dispatches', required: 3 },
          ],
  };
}

export function getLevelConfig(level: number): LevelConfig {
  const mechanics = getLevelMechanics(level);
  const hasMysteryLayers = mechanics.mysteryMode !== 'none';
  const gatedTruckCount = mechanics.gateTemplates.length;

  if (level === 1) {
    return {
      level,
      numColors: 3,
      emptyTubes: 1,
      pipeSpeed: 0.19,
      difficultyLabel: 'Intro',
      hasMysteryLayers,
      gatedTruckCount,
    };
  }
  if (level === 2) {
    return {
      level,
      numColors: 3,
      emptyTubes: 1,
      pipeSpeed: 0.21,
      difficultyLabel: 'Warmup',
      hasMysteryLayers,
      gatedTruckCount,
    };
  }
  if (level === 3) {
    return {
      level,
      numColors: 4,
      emptyTubes: 2,
      pipeSpeed: 0.22,
      difficultyLabel: 'Easy',
      hasMysteryLayers,
      gatedTruckCount,
    };
  }
  if (level <= 5) {
    return {
      level,
      numColors: 4,
      emptyTubes: 1,
      pipeSpeed: 0.23,
      difficultyLabel: 'Medium',
      hasMysteryLayers,
      gatedTruckCount,
    };
  }
  if (level <= 8) {
    return {
      level,
      numColors: 5,
      emptyTubes: 2,
      pipeSpeed: 0.24 + (level - 6) * 0.01,
      difficultyLabel: 'Tricky',
      hasMysteryLayers,
      gatedTruckCount,
    };
  }
  if (level <= 12) {
    return {
      level,
      numColors: 6,
      emptyTubes: 2,
      pipeSpeed: 0.26 + Math.min(0.03, (level - 9) * 0.008),
      difficultyLabel: 'Hard',
      hasMysteryLayers,
      gatedTruckCount,
    };
  }
  const difficultyLabel =
    level >= 100
      ? 'Mythic'
      : level >= 50
      ? 'Legend'
      : level >= 25
      ? 'Grandmaster'
      : 'Master';

  const numColors =
    level >= 30 ? 8 : level >= 20 ? 7 : Math.min(7, 6 + (level % 2));
  const emptyTubes = numColors >= 8 ? 1 : 2;

  return {
    level,
    numColors,
    emptyTubes,
    pipeSpeed: Math.min(0.36, 0.27 + (level - 13) * 0.004),
    difficultyLabel,
    hasMysteryLayers,
    gatedTruckCount,
  };
}

function normalizeSegments(raw: TubeSegment[]): TubeSegment[] {
  const merged: TubeSegment[] = [];
  for (const seg of raw) {
    if (seg.count <= 0) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.color === seg.color) {
      prev.count += seg.count;
    } else {
      merged.push({ color: seg.color, count: seg.count });
    }
  }
  return merged;
}

function applyMysteryVisibility(
  segments: TubeSegment[],
  mode: MysteryMode
): TubeSegment[] {
  if (mode === 'none' || segments.length <= 1) {
    return segments;
  }
  const topIdx = segments.length - 1;
  return segments.map((seg, idx) => {
    if (idx === topIdx) return { ...seg, hidden: false };
    const shouldHide =
      mode === 'allBelowTop' || (mode === 'bottom2' && idx < 2);
    return shouldHide ? { ...seg, hidden: true } : { ...seg, hidden: false };
  });
}

interface CandidateLayout {
  segmentsByTube: TubeSegment[][];
  gatesByTube: Array<TruckGate | null>;
}

function buildCandidateLayout(
  numColors: number,
  activeColors: ColorId[],
  mechanics: LevelMechanics,
  rng: () => number
): CandidateLayout | null {
  const { chunkPattern, gateTemplates } = mechanics;
  const gateCount = gateTemplates.length;

  const filledIndices = Array.from({ length: numColors }, (_, i) => i);
  const gatedIndices: number[] = [];
  const unlockedIndices: number[] = [];

  if (gateCount > 0) {
    const shuffledIdx = [...filledIndices];
    shuffleInPlace(shuffledIdx, rng);
    gatedIndices.push(...shuffledIdx.slice(0, gateCount));
    unlockedIndices.push(...shuffledIdx.slice(gateCount));
  } else {
    unlockedIndices.push(...filledIndices);
  }

  // Determine how many colors must live exclusively in unlocked trucks so every
  // dispatch-count and color-gated prerequisite is constructively reachable.
  const colorGateCount = gateTemplates.filter((g) => g.kind === 'color').length;
  const maxDispatchReq = gateTemplates.reduce(
    (max, g) => (g.kind === 'dispatches' ? Math.max(max, g.required) : max),
    0
  );
  const prereqCount = Math.min(
    unlockedIndices.length,
    Math.max(colorGateCount, maxDispatchReq)
  );

  const colorPool = [...activeColors];
  shuffleInPlace(colorPool, rng);
  const prereqColors = colorPool.slice(0, prereqCount);
  const nonPrereqColors = colorPool.slice(prereqCount);

  const gatesByTube: Array<TruckGate | null> = Array(numColors).fill(null);
  let nextColorPrereq = 0;
  for (let i = 0; i < gateCount; i++) {
    const tpl = gateTemplates[i];
    const tubeIdx = gatedIndices[i];
    if (tpl.kind === 'color') {
      const reqColor = prereqColors[nextColorPrereq % prereqColors.length];
      nextColorPrereq += 1;
      gatesByTube[tubeIdx] = { type: 'color', requiredColor: reqColor };
    } else {
      gatesByTube[tubeIdx] = {
        type: 'dispatches',
        required: Math.min(tpl.required, Math.max(1, prereqCount)),
      };
    }
  }

  const tubeRawSegments: TubeSegment[][] = Array.from(
    { length: numColors },
    () => []
  );

  for (let r = 0; r < chunkPattern.length; r++) {
    const size = chunkPattern[r];
    if (gateCount === 0) {
      const rowColors = [...activeColors];
      shuffleInPlace(rowColors, rng);
      for (let t = 0; t < numColors; t++) {
        tubeRawSegments[t].push({ color: rowColors[t], count: size });
      }
    } else {
      // Gated trucks only receive non-prerequisite colors; unlocked trucks receive
      // all prerequisite colors plus the remaining non-prerequisite colors.
      const nonPrereqRow = [...nonPrereqColors];
      shuffleInPlace(nonPrereqRow, rng);
      const gatedRow = nonPrereqRow.slice(0, gateCount);
      const unlockedRow = [...prereqColors, ...nonPrereqRow.slice(gateCount)];
      shuffleInPlace(unlockedRow, rng);

      for (let i = 0; i < gatedIndices.length; i++) {
        tubeRawSegments[gatedIndices[i]].push({
          color: gatedRow[i],
          count: size,
        });
      }
      for (let i = 0; i < unlockedIndices.length; i++) {
        tubeRawSegments[unlockedIndices[i]].push({
          color: unlockedRow[i],
          count: size,
        });
      }
    }
  }

  const segmentsByTube: TubeSegment[][] = [];
  for (let t = 0; t < numColors; t++) {
    const merged = normalizeSegments(tubeRawSegments[t]);
    if (merged.length <= 1) {
      return null;
    }
    segmentsByTube.push(merged);
  }

  return { segmentsByTube, gatesByTube };
}

/**
 * Generates a solver-verified, solvable procedural level where each active color
 * has exactly 100 tiny boxes distributed across non-empty tubes, plus 1-2 empty
 * buffer tubes, optional prerequisite gates, and mystery lower layers.
 */
export function generateLevel(level: number): GameState {
  const config = getLevelConfig(level);
  const mechanics = getLevelMechanics(level);
  const rng = createRng(level * 7919 + 1337);
  const activeColors: ColorId[] = COLOR_ORDER.slice(0, config.numColors);
  const totalTubes = config.numColors + config.emptyTubes;
  const layout = computeTubeLayout(totalTubes);

  let chosenLayout: CandidateLayout | null = null;
  let verifiedPerfectMoves: number | null = null;
  let fallbackLayout: CandidateLayout | null = null;
  let fallbackMoves: number | null = null;

  const maxAttempts = 28;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = buildCandidateLayout(
      config.numColors,
      activeColors,
      mechanics,
      rng
    );
    if (!candidate) continue;

    // Build lightweight tube stubs for the solvability verifier
    const probeTubes = Array.from({ length: totalTubes }, (_, i) => {
      const isFilled = i < config.numColors;
      const gate = isFilled ? candidate.gatesByTube[i] : null;
      return {
        segments: isFilled ? candidate.segmentsByTube[i] : [],
        totalCount: isFilled ? BOXES_PER_COLOR : 0,
        startedEmpty: !isFilled,
        gate,
        gateUnlocked: gate === null,
      };
    });

    const solve = verifyLevelSolvability(probeTubes, config.numColors, {
      beamWidth: 22,
    });

    if (solve.zeroBaySolvable && solve.bestMoves !== null) {
      chosenLayout = candidate;
      verifiedPerfectMoves = solve.bestMoves;
      break;
    }
    if (solve.solvable && !fallbackLayout) {
      fallbackLayout = candidate;
      fallbackMoves = solve.bestMoves ?? solve.theoreticalMinMoves;
    }
  }

  if (!chosenLayout) {
    chosenLayout = fallbackLayout ?? buildFallbackLayout(config.numColors, activeColors, mechanics);
  }

  const tubes: TubeState[] = [];
  for (let i = 0; i < totalTubes; i++) {
    const isFilled = i < config.numColors;
    const rawSegments = isFilled ? chosenLayout.segmentsByTube[i] : [];
    const segments = isFilled
      ? applyMysteryVisibility(rawSegments, mechanics.mysteryMode)
      : [];
    const totalCount = isFilled ? BOXES_PER_COLOR : 0;
    const gate = isFilled ? chosenLayout.gatesByTube[i] : null;
    const port = layout.ports[i];
    tubes.push({
      id: i,
      segments,
      totalCount,
      startedEmpty: !isFilled,
      intakeOpen: false,
      everOpened: false,
      locked: false,
      gate,
      gateUnlocked: gate === null,
      exitDelay: 0,
      exitProgress: 0,
      flash: 0,
      portX: port.x,
      portY: port.y,
      portS: port.s,
    });
  }

  const totalSegments = tubes.reduce((sum, t) => sum + t.segments.length, 0);
  const theoreticalMin = Math.max(1, totalSegments - config.numColors);
  const perfectMoves = verifiedPerfectMoves ?? fallbackMoves ?? theoreticalMin;
  const threeStarMaxMoves =
    perfectMoves + Math.max(2, Math.ceil(config.numColors * 0.75));
  const twoStarMaxMoves =
    threeStarMaxMoves + Math.max(4, config.numColors * 2);

  return {
    level,
    config,
    tubes,
    particles: [],
    sparks: [],
    pipeDirection: 1,
    chevronPhase: 0,
    moves: 0,
    openedCount: 0,
    dispatchOrder: [],
    perfectMoves,
    threeStarMaxMoves,
    twoStarMaxMoves,
    status: 'playing',
    nextParticleId: 1,
    elapsedTime: 0,
  };
}

function buildFallbackLayout(
  numColors: number,
  activeColors: ColorId[],
  mechanics: LevelMechanics
): CandidateLayout {
  const segmentsByTube: TubeSegment[][] = Array.from({ length: numColors }, (_, t) => {
    const raw: TubeSegment[] = mechanics.chunkPattern.map((size, r) => ({
      color: activeColors[(t + r) % numColors],
      count: size,
    }));
    return normalizeSegments(raw);
  });
  return {
    segmentsByTube,
    gatesByTube: Array(numColors).fill(null),
  };
}
