import {
  BOXES_PER_COLOR,
  COLOR_ORDER,
  ColorId,
  GameState,
  LevelConfig,
  TubeSegment,
  TubeState,
} from './types';
import { computeTubeLayout } from './loopGeometry';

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

export function getLevelConfig(level: number): LevelConfig {
  if (level === 1) {
    return {
      level,
      numColors: 3,
      emptyTubes: 1,
      pipeSpeed: 0.19,
      difficultyLabel: 'Intro',
    };
  }
  if (level === 2) {
    return {
      level,
      numColors: 3,
      emptyTubes: 1,
      pipeSpeed: 0.21,
      difficultyLabel: 'Warmup',
    };
  }
  if (level === 3) {
    return {
      level,
      numColors: 4,
      emptyTubes: 2,
      pipeSpeed: 0.22,
      difficultyLabel: 'Easy',
    };
  }
  if (level <= 5) {
    return {
      level,
      numColors: 4,
      emptyTubes: 1,
      pipeSpeed: 0.23,
      difficultyLabel: 'Medium',
    };
  }
  if (level <= 8) {
    return {
      level,
      numColors: 5,
      emptyTubes: 2,
      pipeSpeed: 0.24 + (level - 6) * 0.01,
      difficultyLabel: 'Tricky',
    };
  }
  if (level <= 12) {
    return {
      level,
      numColors: 6,
      emptyTubes: 2,
      pipeSpeed: 0.26 + Math.min(0.03, (level - 9) * 0.008),
      difficultyLabel: 'Hard',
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

  return {
    level,
    numColors: level >= 20 ? 7 : Math.min(7, 6 + (level % 2)),
    emptyTubes: 2,
    pipeSpeed: Math.min(0.36, 0.27 + (level - 13) * 0.004),
    difficultyLabel,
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

/**
 * Generates a solvable procedural level where each active color has exactly
 * 100 tiny boxes distributed across non-empty tubes, plus 1-2 empty buffer tubes.
 */
export function generateLevel(level: number): GameState {
  const config = getLevelConfig(level);
  const rng = createRng(level * 7919 + 1337);
  const activeColors: ColorId[] = COLOR_ORDER.slice(0, config.numColors);

  // Choose chunking pattern per level
  const chunkPattern: number[] =
    level === 1
      ? [50, 50]
      : level <= 6
      ? [25, 25, 25, 25]
      : level <= 10
      ? [20, 25, 25, 30]
      : [15, 20, 20, 20, 25];

  const chunksPerTube = chunkPattern.length;
  // Build slot matrix: each row is one chunk size slot so every tube totals exactly 100 boxes
  // For each slot index r, we assign a permutation of activeColors so every color gets
  // every chunk size exactly once -> sum per color == sum(chunkPattern) == 100!
  const tubeRawSegments: TubeSegment[][] = Array.from(
    { length: config.numColors },
    () => []
  );

  let attempts = 0;
  let valid = false;

  while (!valid && attempts < 40) {
    attempts++;
    for (let t = 0; t < config.numColors; t++) {
      tubeRawSegments[t] = [];
    }

    for (let r = 0; r < chunksPerTube; r++) {
      const size = chunkPattern[r];
      const rowColors = [...activeColors];
      shuffleInPlace(rowColors, rng);
      for (let t = 0; t < config.numColors; t++) {
        tubeRawSegments[t].push({ color: rowColors[t], count: size });
      }
    }

    // Ensure no tube starts already solved (all one color)
    valid = true;
    for (let t = 0; t < config.numColors; t++) {
      const merged = normalizeSegments(tubeRawSegments[t]);
      if (merged.length <= 1) {
        valid = false;
        break;
      }
    }
  }

  // Fallback deterministic swap if somehow still invalid
  if (!valid && config.numColors >= 2) {
    const tmp = tubeRawSegments[0][0].color;
    tubeRawSegments[0][0].color = tubeRawSegments[1][0].color;
    tubeRawSegments[1][0].color = tmp;
  }

  const totalTubes = config.numColors + config.emptyTubes;
  const layout = computeTubeLayout(totalTubes);

  // Place empty tubes on the right (or flank/interleave for aesthetic balance)
  const tubes: TubeState[] = [];
  for (let i = 0; i < totalTubes; i++) {
    const isFilled = i < config.numColors;
    const segments = isFilled ? normalizeSegments(tubeRawSegments[i]) : [];
    const totalCount = isFilled ? BOXES_PER_COLOR : 0;
    const port = layout.ports[i];
    tubes.push({
      id: i,
      segments,
      totalCount,
      startedEmpty: !isFilled,
      intakeOpen: false,
      everOpened: false,
      locked: false,
      exitDelay: 0,
      exitProgress: 0,
      flash: 0,
      portX: port.x,
      portY: port.y,
      portS: port.s,
    });
  }

  // Compute fair, guaranteed-achievable par thresholds from actual starting segments
  const totalSegments = tubes.reduce((sum, t) => sum + t.segments.length, 0);
  const perfectMoves = Math.max(1, totalSegments - config.numColors);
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
