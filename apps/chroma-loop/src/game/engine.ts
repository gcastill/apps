import {
  BoxParticle,
  COLOR_PALETTE,
  ColorId,
  GameState,
  PIPE_CAPACITY,
  SimulationCallbacks,
  TruckGate,
  TUBE_CAPACITY,
  TubeState,
} from './types';
import {
  sampleLoop,
  TUBE_BOTTOM_Y,
  TUBE_HEIGHT,
  TUBE_TOP_Y,
} from './loopGeometry';

export type TapResult =
  | { type: 'launched'; count: number; color: ColorId }
  | { type: 'valve'; open: boolean; starLost: boolean }
  | {
      type: 'error';
      reason:
        | 'locked'
        | 'gated'
        | 'sole_anchor'
        | 'pipe_full'
        | 'won'
        | 'not_toggleable';
      gate?: TruckGate;
    };

export function isTubeGated(tube: TubeState): boolean {
  return tube.gate !== null && !tube.gateUnlocked;
}

function revealTopSegment(tube: TubeState): void {
  if (tube.segments.length > 0) {
    const top = tube.segments[tube.segments.length - 1];
    if (top.hidden) {
      top.hidden = false;
    }
  }
}

export function isPerfectScore(state: GameState): boolean {
  return state.openedCount === 0 && state.moves <= state.perfectMoves;
}

export function getStarRating(state: GameState): number {
  const moveStars =
    state.moves <= state.threeStarMaxMoves
      ? 3
      : state.moves <= state.twoStarMaxMoves
      ? 2
      : 1;
  return Math.max(0, moveStars - state.openedCount);
}

export function getTopColor(tube: TubeState): ColorId | null {
  if (tube.segments.length === 0) return null;
  return tube.segments[tube.segments.length - 1].color;
}

export function getTopSegmentCount(tube: TubeState): number {
  if (tube.segments.length === 0) return 0;
  return tube.segments[tube.segments.length - 1].count;
}

export function getPipeLoad(state: GameState): number {
  let count = 0;
  for (const p of state.particles) {
    if (p.phase === 'launching' || p.phase === 'orbiting') {
      count++;
    }
  }
  return count;
}

function getTubeSurfaceY(count: number): number {
  const fillRatio = Math.max(0, Math.min(1, count / TUBE_CAPACITY));
  return TUBE_BOTTOM_Y - 8 - fillRatio * (TUBE_HEIGHT - 16);
}

/**
 * Handles tapping a tube:
 * - Locked tube -> error feedback
 * - Empty tube -> toggles intake valve (arms/disarms catching the next passing color)
 * - Filled tube -> displaces its top matching-color bundle of tiny boxes into the rotating pipe
 */
export function handleTubeTap(state: GameState, tubeId: number): TapResult {
  if (state.status === 'won') {
    return { type: 'error', reason: 'won' };
  }

  const tube = state.tubes[tubeId];
  if (!tube) {
    return { type: 'error', reason: 'locked' };
  }

  if (tube.locked) {
    return { type: 'error', reason: 'locked' };
  }

  if (isTubeGated(tube)) {
    return { type: 'error', reason: 'gated', gate: tube.gate! };
  }

  // Empty truck: only standby trucks that started empty can be opened/toggled.
  // Trucks that started full cannot be toggled once drained.
  if (tube.totalCount === 0) {
    if (!tube.startedEmpty) {
      return { type: 'error', reason: 'not_toggleable' };
    }
    if (!tube.intakeOpen) {
      tube.intakeOpen = true;
      tube.flash = 0.8;
      let starLost = false;
      if (!tube.everOpened) {
        tube.everOpened = true;
        state.openedCount += 1;
        starLost = true;
      }
      return { type: 'valve', open: true, starLost };
    }
    return { type: 'valve', open: true, starLost: false };
  }

  // Guard against accidentally emptying a non-standby truck down to 0 when
  // no other unlocked bay can receive its sole remaining color.
  if (!tube.startedEmpty && tube.segments.length === 1) {
    const soleColor = tube.segments[0].color;
    const hasReceiver = state.tubes.some((other) => {
      if (other.id === tube.id || other.locked || isTubeGated(other)) {
        return false;
      }
      if (other.totalCount >= TUBE_CAPACITY) {
        return false;
      }
      const otherTop = getTopColor(other);
      return otherTop === soleColor || (otherTop === null && other.intakeOpen);
    });
    const hasIncomingReceiver = state.particles.some(
      (p) =>
        p.phase === 'falling' &&
        p.targetTubeId !== null &&
        p.targetTubeId !== tube.id &&
        p.color === soleColor
    );
    if (!hasReceiver && !hasIncomingReceiver) {
      return { type: 'error', reason: 'sole_anchor' };
    }
  }

  // Non-empty tube: displace top color bundle into rotating pipe
  const pipeLoad = getPipeLoad(state);
  const availablePipeSpace = PIPE_CAPACITY - pipeLoad;
  if (availablePipeSpace <= 0) {
    return { type: 'error', reason: 'pipe_full' };
  }

  const topSeg = tube.segments[tube.segments.length - 1];
  const color = topSeg.color;
  const toLaunch = Math.min(topSeg.count, availablePipeSpace);
  const drainedAll = toLaunch >= topSeg.count;

  const startSurfaceY = getTubeSurfaceY(tube.totalCount);

  topSeg.count -= toLaunch;
  tube.totalCount -= toLaunch;
  if (topSeg.count <= 0) {
    tube.segments.pop();
    revealTopSegment(tube);
  }
  tube.intakeOpen = false;
  tube.flash = 0.7;

  // Spawn individual tiny box particles streaming up into the rotating pipe
  const stagger = toLaunch > 40 ? 0.0085 : 0.012;
  for (let i = 0; i < toLaunch; i++) {
    const jitterX = ((i % 5) - 2) * 3.2;
    const laneOffset = (((i * 7) % 9) - 4) * 1.45;
    const particle: BoxParticle = {
      id: state.nextParticleId++,
      color,
      phase: 'launching',
      sourceTubeId: tubeId,
      targetTubeId: null,
      x: tube.portX + jitterX,
      y: Math.max(TUBE_TOP_Y + 6, startSurfaceY + (i / toLaunch) * 18),
      startX: tube.portX + jitterX,
      startY: Math.max(TUBE_TOP_Y + 6, startSurfaceY + (i / toLaunch) * 14),
      targetX: tube.portX,
      targetY: tube.portY,
      t: 0,
      s: tube.portS,
      laneOffset,
      rotation: (i * 29) % 360,
      spinSpeed: (i % 2 === 0 ? 1 : -1) * (120 + (i % 5) * 35),
      delay: i * stagger,
      passedSourceClearance: false,
    };
    state.particles.push(particle);
  }

  // Only consume a move when the entire tapped color segment is drained
  if (drainedAll) {
    state.moves += 1;
  }
  return { type: 'launched', count: toLaunch, color };
}

export function togglePipeDirection(state: GameState): 1 | -1 {
  state.pipeDirection = state.pipeDirection === 1 ? -1 : 1;
  return state.pipeDirection;
}

function didCrossPort(
  prevS: number,
  nextS: number,
  portS: number,
  dir: 1 | -1
): boolean {
  if (dir === 1) {
    if (nextS >= prevS) {
      return portS > prevS && portS <= nextS;
    }
    // Wrapped around 1 -> 0
    return portS > prevS || portS <= nextS;
  } else {
    if (nextS <= prevS) {
      return portS < prevS && portS >= nextS;
    }
    // Wrapped around 0 -> 1
    return portS < prevS || portS >= nextS;
  }
}

function angularDistance(a: number, b: number): number {
  const diff = Math.abs(a - b);
  return Math.min(diff, 1 - diff);
}

function spawnTubeCompleteSparks(state: GameState, tube: TubeState, color: ColorId): void {
  const theme = COLOR_PALETTE[color];
  for (let i = 0; i < 18; i++) {
    const angle = (-Math.PI * 0.85) + (i / 17) * (Math.PI * 0.7) + (Math.random() - 0.5) * 0.2;
    const speed = 75 + Math.random() * 120;
    state.sparks.push({
      id: state.nextParticleId++,
      x: tube.portX + (Math.random() - 0.5) * 20,
      y: TUBE_TOP_Y + 8,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 30,
      color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? theme.light : theme.base,
      life: 0,
      maxLife: 0.55 + Math.random() * 0.35,
      size: 3.5 + Math.random() * 3.5,
    });
  }
}

function spawnGateUnlockSparks(state: GameState, tube: TubeState): void {
  const accent =
    tube.gate?.type === 'color'
      ? COLOR_PALETTE[tube.gate.requiredColor].base
      : '#38BDF8';
  for (let i = 0; i < 14; i++) {
    const angle = (-Math.PI * 0.9) + (i / 13) * (Math.PI * 0.8);
    const speed = 65 + Math.random() * 95;
    state.sparks.push({
      id: state.nextParticleId++,
      x: tube.portX + (Math.random() - 0.5) * 16,
      y: TUBE_TOP_Y + 20,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 20,
      color: i % 2 === 0 ? '#FFFFFF' : accent,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.25,
      size: 3 + Math.random() * 3,
    });
  }
}

/**
 * Advances the entire game physics simulation by `dt` seconds (clamped for stability).
 * Mutates `state` in place for zero-GC 60fps performance.
 */
export function stepSimulation(
  state: GameState,
  rawDt: number,
  callbacks: SimulationCallbacks = {}
): void {
  const dt = Math.min(0.05, Math.max(0.001, rawDt));
  state.elapsedTime += dt;

  const speed = state.config.pipeSpeed;
  const dir = state.pipeDirection;

  // Animate conveyor flow chevrons smoothly along the rotating pipe
  state.chevronPhase = (state.chevronPhase + dir * speed * dt + 1) % 1;

  // Decay tube flash glows & animate full trucks exiting their loading bays
  for (const tube of state.tubes) {
    if (tube.flash > 0) {
      tube.flash = Math.max(0, tube.flash - dt * 2.8);
    }
    if (tube.locked && tube.exitProgress < 1) {
      if (tube.exitDelay > 0) {
        tube.exitDelay = Math.max(0, tube.exitDelay - dt);
      } else {
        const prev = tube.exitProgress;
        tube.exitProgress = Math.min(1, tube.exitProgress + dt * 1.35);
        // Subtle exhaust puffs as the loaded truck pulls away
        if (
          tube.exitProgress < 0.7 &&
          Math.floor(prev * 14) !== Math.floor(tube.exitProgress * 14)
        ) {
          const easeY = tube.exitProgress * tube.exitProgress * 320;
          state.sparks.push({
            id: state.nextParticleId++,
            x: tube.portX + (Math.random() - 0.5) * 8,
            y: TUBE_TOP_Y + easeY - 2,
            vx: (Math.random() - 0.5) * 18,
            vy: -24 - Math.random() * 20,
            color: 'rgba(203, 213, 225, 0.75)',
            life: 0,
            maxLife: 0.45,
            size: 4 + Math.random() * 3,
          });
        }
      }
    }
  }

  // Track reserved capacity & color for particles already falling into each tube
  const incomingCount = new Array<number>(state.tubes.length).fill(0);
  const incomingColor = new Array<ColorId | null>(state.tubes.length).fill(null);

  for (const p of state.particles) {
    if (p.phase === 'falling' && p.targetTubeId !== null) {
      incomingCount[p.targetTubeId] += 1;
      incomingColor[p.targetTubeId] = p.color;
    }
  }

  const remainingParticles: BoxParticle[] = [];
  let droppedThisFrame: ColorId | null = null;

  for (let i = 0; i < state.particles.length; i++) {
    const p = state.particles[i];

    if (p.phase === 'launching') {
      if (p.delay > 0) {
        p.delay -= dt;
        remainingParticles.push(p);
        continue;
      }
      p.t += dt * 4.8; // ~210ms crisp launch up the nozzle
      const ease = 1 - Math.pow(1 - Math.min(1, p.t), 2);
      p.x = p.startX + (p.targetX - p.startX) * ease;
      p.y = p.startY + (p.targetY - p.startY) * ease;
      p.rotation = (p.rotation + p.spinSpeed * dt) % 360;

      if (p.t >= 1) {
        p.phase = 'orbiting';
        p.t = 0;
        const sample = sampleLoop(p.s);
        p.x = sample.x + sample.nx * p.laneOffset;
        p.y = sample.y + sample.ny * p.laneOffset;
      }
      remainingParticles.push(p);
      continue;
    }

    if (p.phase === 'orbiting') {
      const prevS = p.s;
      const nextS = (prevS + dir * speed * dt + 1) % 1;
      p.s = nextS;
      p.rotation = (p.rotation + p.spinSpeed * dt * 0.7) % 360;

      const sourceTube = state.tubes[p.sourceTubeId];
      if (!p.passedSourceClearance && sourceTube) {
        if (angularDistance(nextS, sourceTube.portS) > 0.065) {
          p.passedSourceClearance = true;
        }
      }

      // Check if particle passed over a tube intake port that can accept it
      let matchedTube: TubeState | null = null;
      for (const tube of state.tubes) {
        if (tube.locked || isTubeGated(tube)) continue;
        if (tube.id === p.sourceTubeId && !p.passedSourceClearance) continue;

        if (!didCrossPort(prevS, nextS, tube.portS, dir)) continue;

        const effectiveCount = tube.totalCount + incomingCount[tube.id];
        if (effectiveCount >= TUBE_CAPACITY) continue;

        const currentTopColor = incomingColor[tube.id] ?? getTopColor(tube);
        const canAccept =
          currentTopColor === p.color ||
          (currentTopColor === null && tube.intakeOpen);

        if (canAccept) {
          matchedTube = tube;
          break;
        }
      }

      if (matchedTube) {
        p.phase = 'falling';
        p.targetTubeId = matchedTube.id;
        p.t = 0;
        p.startX = matchedTube.portX;
        p.startY = matchedTube.portY;
        const projectedCount = matchedTube.totalCount + incomingCount[matchedTube.id];
        p.targetX = matchedTube.portX + ((p.id % 7) - 3) * 2.5;
        p.targetY = getTubeSurfaceY(projectedCount);
        incomingCount[matchedTube.id] += 1;
        incomingColor[matchedTube.id] = p.color;
        // Once seeded into an armed empty tube, keep pulling same color via incomingColor
        matchedTube.intakeOpen = false;
      } else {
        const sample = sampleLoop(p.s);
        p.x = sample.x + sample.nx * p.laneOffset;
        p.y = sample.y + sample.ny * p.laneOffset;
      }

      remainingParticles.push(p);
      continue;
    }

    if (p.phase === 'falling') {
      p.t += dt * 4.4; // gravity fall into tube
      const gravityEase = Math.min(1, p.t * p.t);
      p.x = p.startX + (p.targetX - p.startX) * Math.min(1, p.t);
      p.y = p.startY + (p.targetY - p.startY) * gravityEase;
      p.rotation = (p.rotation + p.spinSpeed * dt * 1.1) % 360;

      if (p.t >= 1 && p.targetTubeId !== null) {
        const tube = state.tubes[p.targetTubeId];
        // Decrement reserved incoming count immediately so particles processed later
        // in this same frame do not double-count this box against TUBE_CAPACITY.
        if (incomingCount[p.targetTubeId] > 0) {
          incomingCount[p.targetTubeId] -= 1;
          if (incomingCount[p.targetTubeId] === 0) {
            incomingColor[p.targetTubeId] = null;
          }
        }

        if (tube && !tube.locked && tube.totalCount < TUBE_CAPACITY) {
          const lastSeg = tube.segments[tube.segments.length - 1];
          if (lastSeg && lastSeg.color === p.color) {
            lastSeg.count += 1;
          } else {
            tube.segments.push({ color: p.color, count: 1 });
          }
          tube.totalCount += 1;
          tube.flash = Math.min(1, tube.flash + 0.35);
          droppedThisFrame = p.color;

          // Check if truck is now full (100/100 single color!)
          if (tube.totalCount === TUBE_CAPACITY && tube.segments.length === 1) {
            tube.locked = true;
            tube.exitDelay = 0.24;
            tube.exitProgress = 0;
            tube.intakeOpen = false;
            tube.flash = 1;
            state.dispatchOrder.push(p.color);
            spawnTubeCompleteSparks(state, tube, p.color);
            callbacks.onTubeComplete?.(tube.id, p.color);

            // Unlock any held/gated bays whose prerequisite is now satisfied
            for (const other of state.tubes) {
              if (other.gate && !other.gateUnlocked) {
                const satisfied =
                  other.gate.type === 'dispatches'
                    ? state.dispatchOrder.length >= other.gate.required
                    : state.dispatchOrder.includes(other.gate.requiredColor);
                if (satisfied) {
                  other.gateUnlocked = true;
                  other.flash = 1;
                  revealTopSegment(other);
                  spawnGateUnlockSparks(state, other);
                  callbacks.onGateUnlock?.(other.id, other.gate);
                }
              }
            }
          }
        } else if (tube) {
          // Safety net: never drop/lose a particle; return it to orbit if capacity changed mid-fall
          p.phase = 'orbiting';
          p.targetTubeId = null;
          p.t = 0;
          p.s = tube.portS;
          p.passedSourceClearance = true;
          const sample = sampleLoop(p.s);
          p.x = sample.x + sample.nx * p.laneOffset;
          p.y = sample.y + sample.ny * p.laneOffset;
          remainingParticles.push(p);
        }
        // Particle has settled — do not push back into remainingParticles
      } else {
        remainingParticles.push(p);
      }
    }
  }

  state.particles = remainingParticles;

  if (droppedThisFrame) {
    callbacks.onDrop?.(droppedThisFrame);
  }

  // Update celebration sparks
  if (state.sparks.length > 0) {
    const nextSparks = [];
    for (const sp of state.sparks) {
      sp.life += dt;
      if (sp.life < sp.maxLife) {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 280 * dt;
        nextSparks.push(sp);
      }
    }
    state.sparks = nextSparks;
  }

  // Safety net / quality-of-life: if every remaining truck is empty and all
  // crates still on the conveyor are a single final color, auto-open one bay
  // for free so the last 100 crates never get stranded circling the belt.
  if (state.status === 'playing' && state.particles.length > 0) {
    const activeTubes = state.tubes.filter((t) => !t.locked && !isTubeGated(t));
    const allRemainingEmpty =
      activeTubes.length > 0 && activeTubes.every((t) => t.totalCount === 0);
    const anyBayOpen = activeTubes.some((t) => t.intakeOpen);
    const anyFalling = state.particles.some((p) => p.phase === 'falling');
    if (allRemainingEmpty && !anyBayOpen && !anyFalling) {
      const firstColor = state.particles[0].color;
      const singleColorLeft = state.particles.every(
        (p) => p.color === firstColor
      );
      if (singleColorLeft) {
        activeTubes[0].intakeOpen = true;
      }
    }
  }

  // Check win condition: no particles in flight AND every loaded truck has exited
  if (state.status === 'playing' && state.particles.length === 0) {
    const exitedTrucks = state.tubes.filter(
      (t) => t.locked && t.exitProgress >= 1
    ).length;
    if (exitedTrucks === state.config.numColors) {
      state.status = 'won';
      callbacks.onLevelWin?.(state.level, state.moves);
    }
  }
}
