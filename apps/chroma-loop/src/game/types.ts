export type ColorId =
  | 'coral'
  | 'cyan'
  | 'amber'
  | 'violet'
  | 'emerald'
  | 'rose'
  | 'sky'
  | 'lime';

export interface ColorTheme {
  id: ColorId;
  name: string;
  base: string;
  light: string;
  dark: string;
  glow: string;
}

export const COLOR_ORDER: ColorId[] = [
  'coral',
  'cyan',
  'amber',
  'violet',
  'emerald',
  'rose',
  'sky',
  'lime',
];

export const COLOR_PALETTE: Record<ColorId, ColorTheme> = {
  coral: {
    id: 'coral',
    name: 'Coral',
    base: '#FF5E6C',
    light: '#FF949E',
    dark: '#C93544',
    glow: 'rgba(255, 94, 108, 0.55)',
  },
  cyan: {
    id: 'cyan',
    name: 'Cyan',
    base: '#22D3EE',
    light: '#7CE9FA',
    dark: '#0E8FA3',
    glow: 'rgba(34, 211, 238, 0.55)',
  },
  amber: {
    id: 'amber',
    name: 'Amber',
    base: '#FBBF24',
    light: '#FDE078',
    dark: '#B87D0A',
    glow: 'rgba(251, 191, 36, 0.55)',
  },
  violet: {
    id: 'violet',
    name: 'Violet',
    base: '#A78BFA',
    light: '#D2C2FD',
    dark: '#6D4CD4',
    glow: 'rgba(167, 139, 250, 0.55)',
  },
  emerald: {
    id: 'emerald',
    name: 'Emerald',
    base: '#34D399',
    light: '#86EBC5',
    dark: '#148F63',
    glow: 'rgba(52, 211, 153, 0.55)',
  },
  rose: {
    id: 'rose',
    name: 'Rose',
    base: '#F472B6',
    light: '#FBB3D8',
    dark: '#BE347D',
    glow: 'rgba(244, 114, 182, 0.55)',
  },
  sky: {
    id: 'sky',
    name: 'Cobalt',
    base: '#60A5FA',
    light: '#A5CCFD',
    dark: '#2563C7',
    glow: 'rgba(96, 165, 250, 0.55)',
  },
  lime: {
    id: 'lime',
    name: 'Lime',
    base: '#A3E635',
    light: '#CFF48A',
    dark: '#659910',
    glow: 'rgba(163, 230, 53, 0.55)',
  },
};

export const BOXES_PER_COLOR = 100;
export const TUBE_CAPACITY = 100;
export const PIPE_CAPACITY = 200;

export interface TubeSegment {
  color: ColorId;
  count: number;
  /** Hidden under a mystery tarp until this segment reaches the top of its truck. */
  hidden?: boolean;
}

export type TruckGate =
  | { type: 'dispatches'; required: number }
  | { type: 'color'; requiredColor: ColorId };

export interface TubeState {
  id: number;
  segments: TubeSegment[];
  totalCount: number;
  startedEmpty: boolean;
  intakeOpen: boolean;
  everOpened: boolean;
  locked: boolean;
  /** Optional prerequisite gate that keeps this bay sealed until satisfied. */
  gate: TruckGate | null;
  /** True when the bay has no gate or its prerequisite has been satisfied. */
  gateUnlocked: boolean;
  exitDelay: number;
  exitProgress: number; // 0 = parked in loading bay, 1 = exited screen
  flash: number;
  portX: number;
  portY: number;
  portS: number;
}

export type ParticlePhase = 'launching' | 'orbiting' | 'falling';

export interface BoxParticle {
  id: number;
  color: ColorId;
  phase: ParticlePhase;
  sourceTubeId: number;
  targetTubeId: number | null;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  t: number;
  s: number;
  laneOffset: number;
  rotation: number;
  spinSpeed: number;
  delay: number;
  passedSourceClearance: boolean;
}

export interface BurstSpark {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface LevelConfig {
  level: number;
  numColors: number;
  emptyTubes: number;
  pipeSpeed: number; // loops per second
  difficultyLabel: string;
  hasMysteryLayers?: boolean;
  gatedTruckCount?: number;
}

export interface GameState {
  level: number;
  config: LevelConfig;
  tubes: TubeState[];
  particles: BoxParticle[];
  sparks: BurstSpark[];
  pipeDirection: 1 | -1; // 1 = bottom goes left->right, -1 = bottom goes right->left
  chevronPhase: number;
  moves: number;
  openedCount: number;
  dispatchOrder: ColorId[];
  perfectMoves: number;
  threeStarMaxMoves: number;
  twoStarMaxMoves: number;
  status: 'playing' | 'won';
  nextParticleId: number;
  elapsedTime: number;
}

export interface SimulationCallbacks {
  onDrop?: (color: ColorId) => void;
  onTubeComplete?: (tubeId: number, color: ColorId) => void;
  onGateUnlock?: (tubeId: number, gate: TruckGate) => void;
  onLevelWin?: (level: number, moves: number) => void;
}
