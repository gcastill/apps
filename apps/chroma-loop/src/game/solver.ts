import {
  ColorId,
  PIPE_CAPACITY,
  TruckGate,
  TUBE_CAPACITY,
  TubeSegment,
  TubeState,
} from './types';

interface SimTube {
  segments: Array<{ color: ColorId; count: number }>;
  totalCount: number;
  startedEmpty: boolean;
  everOpened: boolean;
  locked: boolean;
  gate: TruckGate | null;
  gateUnlocked: boolean;
}

interface SimState {
  tubes: SimTube[];
  belt: Partial<Record<ColorId, number>>;
  beltTotal: number;
  dispatched: ColorId[];
  moves: number;
  openedCount: number;
}

export interface SolveResult {
  solvable: boolean;
  zeroBaySolvable: boolean;
  bestMoves: number | null;
  theoreticalMinMoves: number;
  isProvenOptimal: boolean;
}

function isGated(t: SimTube): boolean {
  return t.gate !== null && !t.gateUnlocked;
}

function topColor(t: SimTube): ColorId | null {
  return t.segments.length > 0 ? t.segments[t.segments.length - 1].color : null;
}

function cloneState(s: SimState): SimState {
  return {
    tubes: s.tubes.map((t) => ({
      segments: t.segments.map((seg) => ({ color: seg.color, count: seg.count })),
      totalCount: t.totalCount,
      startedEmpty: t.startedEmpty,
      everOpened: t.everOpened,
      locked: t.locked,
      gate: t.gate,
      gateUnlocked: t.gateUnlocked,
    })),
    belt: { ...s.belt },
    beltTotal: s.beltTotal,
    dispatched: [...s.dispatched],
    moves: s.moves,
    openedCount: s.openedCount,
  };
}

function checkGateUnlocks(s: SimState): void {
  for (const t of s.tubes) {
    if (t.gate && !t.gateUnlocked) {
      const ok =
        t.gate.type === 'dispatches'
          ? s.dispatched.length >= t.gate.required
          : s.dispatched.includes(t.gate.requiredColor);
      if (ok) {
        t.gateUnlocked = true;
      }
    }
  }
}

/**
 * Settles all matching crates from the conveyor belt into unlocked, non-gated
 * trucks in physical belt order (left-to-right starting after `startAfterId`).
 */
function settleBelt(s: SimState, startAfterId: number, numColors: number): void {
  const n = s.tubes.length;
  let changed = true;

  while (changed) {
    changed = false;
    for (let step = 1; step <= n; step++) {
      const idx = (startAfterId + step) % n;
      const t = s.tubes[idx];
      if (t.locked || isGated(t)) continue;
      if (t.totalCount === 0 || t.totalCount >= TUBE_CAPACITY) continue;

      const c = topColor(t);
      if (!c) continue;
      const onBelt = s.belt[c] ?? 0;
      if (onBelt <= 0) continue;

      const take = Math.min(onBelt, TUBE_CAPACITY - t.totalCount);
      if (take <= 0) continue;

      const remaining = onBelt - take;
      if (remaining === 0) {
        delete s.belt[c];
      } else {
        s.belt[c] = remaining;
      }
      s.beltTotal -= take;
      t.segments[t.segments.length - 1].count += take;
      t.totalCount += take;
      changed = true;

      if (t.totalCount === TUBE_CAPACITY && t.segments.length === 1) {
        t.locked = true;
        s.dispatched.push(c);
        checkGateUnlocks(s);
      }
    }

    // Mirror engine.ts safety net: if all remaining non-gated trucks are empty
    // and only a single color remains on the belt, it auto-lands for free.
    if (!changed && s.beltTotal > 0 && s.dispatched.length < numColors) {
      const beltColors = Object.keys(s.belt) as ColorId[];
      if (beltColors.length === 1) {
        const finalColor = beltColors[0];
        const count = s.belt[finalColor] ?? 0;
        if (count === TUBE_CAPACITY) {
          const active = s.tubes.filter((t) => !t.locked && !isGated(t));
          if (active.length > 0 && active.every((t) => t.totalCount === 0)) {
            const target = active[0];
            target.segments.push({ color: finalColor, count: TUBE_CAPACITY });
            target.totalCount = TUBE_CAPACITY;
            target.locked = true;
            delete s.belt[finalColor];
            s.beltTotal = 0;
            s.dispatched.push(finalColor);
            checkGateUnlocks(s);
            changed = true;
          }
        }
      }
    }
  }
}

function stateKey(s: SimState): string {
  const tubePart = s.tubes
    .map((t) => {
      if (t.locked) return 'L';
      const gateTag = isGated(t) ? 'G' : '';
      const segs = t.segments.map((seg) => `${seg.color[0]}${seg.color[1]}${seg.count}`).join(',');
      return `${gateTag}${segs}`;
    })
    .join('|');
  const beltPart = Object.keys(s.belt)
    .sort()
    .map((k) => `${k[0]}${k[1]}${s.belt[k as ColorId]}`)
    .join(',');
  return `${tubePart}#${beltPart}`;
}

/**
 * Heuristic score (higher is better) guiding beam search toward fast, clean wins.
 */
function scoreState(s: SimState, prereqColors: Set<ColorId>): number {
  let score = s.dispatched.length * 1000;
  let totalSegs = 0;
  let unlockedCount = 0;
  let pureProgress = 0;

  for (const t of s.tubes) {
    if (t.locked) continue;
    if (!isGated(t)) unlockedCount += 1;
    totalSegs += t.segments.length;
    if (t.segments.length === 1) {
      const c = t.segments[0].color;
      const weight = prereqColors.has(c) ? 4.5 : 2.2;
      pureProgress += t.totalCount * weight;
      // Bonus if this single-color truck is already unlocked and ready to fill
      if (!isGated(t)) {
        pureProgress += 40;
      }
    } else if (t.segments.length > 1) {
      // Bonus for exposing a prerequisite color near the top
      const top = t.segments[t.segments.length - 1];
      if (!isGated(t) && prereqColors.has(top.color)) {
        pureProgress += 35;
      }
    }
  }

  score += unlockedCount * 160;
  score += pureProgress;
  score -= totalSegs * 35;
  score -= s.beltTotal * 1.4;
  score -= s.openedCount * 500;
  return score;
}

function runBeamSearch(
  initial: SimState,
  numColors: number,
  allowStandby: boolean,
  beamWidth: number,
  maxDepth: number
): number | null {
  const prereqColors = new Set<ColorId>();
  for (const t of initial.tubes) {
    if (t.gate?.type === 'color') {
      prereqColors.add(t.gate.requiredColor);
    }
  }

  let frontier: SimState[] = [initial];
  const globalVisited = new Set<string>([stateKey(initial)]);

  for (let depth = 0; depth <= maxDepth && frontier.length > 0; depth++) {
    const nextCandidates: Array<{ state: SimState; score: number }> = [];

    for (const cur of frontier) {
      if (cur.dispatched.length === numColors && cur.beltTotal === 0) {
        return cur.moves;
      }

      // 1) Try launching the top segment from each unlocked, non-gated, non-empty tube
      for (let i = 0; i < cur.tubes.length; i++) {
        const t = cur.tubes[i];
        if (t.locked || isGated(t) || t.totalCount === 0) continue;

        const topSeg = t.segments[t.segments.length - 1];
        if (cur.beltTotal + topSeg.count > PIPE_CAPACITY) continue;

        const next = cloneState(cur);
        const nt = next.tubes[i];
        const launched = nt.segments.pop()!;
        nt.totalCount -= launched.count;
        next.belt[launched.color] = (next.belt[launched.color] ?? 0) + launched.count;
        next.beltTotal += launched.count;
        next.moves += 1;

        settleBelt(next, i, numColors);

        if (next.dispatched.length === numColors && next.beltTotal === 0) {
          return next.moves;
        }

        const key = stateKey(next);
        if (!globalVisited.has(key)) {
          globalVisited.add(key);
          nextCandidates.push({
            state: next,
            score: scoreState(next, prereqColors),
          });
        }
      }

      // 2) Optionally try opening an empty standby bay to catch a color on the belt
      if (allowStandby && cur.beltTotal > 0) {
        const emptyIdx = cur.tubes.findIndex(
          (t) => !t.locked && !isGated(t) && t.startedEmpty && t.totalCount === 0
        );
        if (emptyIdx !== -1) {
          for (const colorKey of Object.keys(cur.belt) as ColorId[]) {
            const onBelt = cur.belt[colorKey] ?? 0;
            if (onBelt <= 0) continue;

            const next = cloneState(cur);
            const et = next.tubes[emptyIdx];
            const take = Math.min(onBelt, TUBE_CAPACITY);
            const rem = onBelt - take;
            if (rem === 0) {
              delete next.belt[colorKey];
            } else {
              next.belt[colorKey] = rem;
            }
            next.beltTotal -= take;
            et.segments.push({ color: colorKey, count: take });
            et.totalCount = take;
            if (!et.everOpened) {
              et.everOpened = true;
              next.openedCount += 1;
            }
            if (et.totalCount === TUBE_CAPACITY && et.segments.length === 1) {
              et.locked = true;
              next.dispatched.push(colorKey);
              checkGateUnlocks(next);
            }

            settleBelt(next, emptyIdx, numColors);

            if (next.dispatched.length === numColors && next.beltTotal === 0) {
              return next.moves;
            }

            const key = stateKey(next);
            if (!globalVisited.has(key)) {
              globalVisited.add(key);
              nextCandidates.push({
                state: next,
                score: scoreState(next, prereqColors),
              });
            }
          }
        }
      }
    }

    nextCandidates.sort((a, b) => b.score - a.score);
    frontier = nextCandidates.slice(0, beamWidth).map((c) => c.state);
  }

  return null;
}

/**
 * Verifies solvability of a generated level and computes an achievable
 * 0-standby-bay move count (comparing it against the theoretical lower bound).
 */
export function verifyLevelSolvability(
  tubes: Pick<TubeState, 'segments' | 'totalCount' | 'startedEmpty' | 'gate' | 'gateUnlocked'>[],
  numColors: number,
  options: { beamWidth?: number } = {}
): SolveResult {
  const totalSegments = tubes.reduce((sum, t) => sum + t.segments.length, 0);
  const bottomColors = new Set<ColorId>();
  for (const t of tubes) {
    if (t.segments.length > 0) {
      bottomColors.add(t.segments[0].color);
    }
  }
  const theoreticalMinMoves = Math.max(1, totalSegments - bottomColors.size);
  const beamWidth = options.beamWidth ?? 24;
  const maxDepth = theoreticalMinMoves + numColors + 10;

  const initial: SimState = {
    tubes: tubes.map((t) => ({
      segments: t.segments.map((seg: TubeSegment) => ({
        color: seg.color,
        count: seg.count,
      })),
      totalCount: t.totalCount,
      startedEmpty: t.startedEmpty,
      everOpened: false,
      locked: false,
      gate: t.gate,
      gateUnlocked: t.gateUnlocked,
    })),
    belt: {},
    beltTotal: 0,
    dispatched: [],
    moves: 0,
    openedCount: 0,
  };

  // First try strictly with 0 standby bays opened (required for Perfect score)
  const zeroBayMoves = runBeamSearch(
    initial,
    numColors,
    false,
    beamWidth,
    maxDepth
  );

  if (zeroBayMoves !== null) {
    return {
      solvable: true,
      zeroBaySolvable: true,
      bestMoves: zeroBayMoves,
      theoreticalMinMoves,
      isProvenOptimal: zeroBayMoves === theoreticalMinMoves,
    };
  }

  // Fallback check: is it at least solvable if the player opens standby bays?
  const withStandbyMoves = runBeamSearch(
    initial,
    numColors,
    true,
    beamWidth,
    maxDepth + 6
  );

  return {
    solvable: withStandbyMoves !== null,
    zeroBaySolvable: false,
    bestMoves: withStandbyMoves,
    theoreticalMinMoves,
    isProvenOptimal: false,
  };
}
