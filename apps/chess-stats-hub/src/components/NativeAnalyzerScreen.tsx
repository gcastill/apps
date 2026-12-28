import { Ionicons } from '@expo/vector-icons';
import { Chess, Square } from 'chess.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BoardThemeKey,
  CoachKeyMoment,
  ExploreStep,
  MoveQualityInfo,
  NativeAnalyzerGame,
  NativeEvalData,
  StoredGameAnalysis,
} from '../types/analyzer';
import { formatEvalShort, NativeChessBoard } from '@gcastill/chess-core';

interface NativeAnalyzerScreenProps {
  game: NativeAnalyzerGame | null;
  evalData: NativeEvalData | null;
  analysis: StoredGameAnalysis | null;
  analyzing: boolean;
  analysisError: string | null;
  onRequestEval: (fen: string, depth?: number) => void;
  onStopEval: () => void;
  onRequestAnalysis: (game: NativeAnalyzerGame, force?: boolean) => void;
  onClose: () => void;
}

interface ParsedPly {
  ply: number;
  fen: string;
  san: string;
  uci: string | null;
  from: string | null;
  to: string | null;
  moveNumber: number;
  whiteClock: string | null;
  blackClock: string | null;
  whiteClockSec: number | null;
  blackClockSec: number | null;
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
};

const START_COUNTS: Record<string, number> = {
  p: 8,
  n: 2,
  b: 2,
  r: 2,
  q: 1,
};

const CAPTURE_GLYPH: Record<string, string> = {
  p: '♟',
  n: '♞',
  b: '♝',
  r: '♜',
  q: '♛',
};

function parseClockToSeconds(raw: string): number | null {
  const parts = raw.trim().split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      return h * 3600 + m * 60 + s;
    }
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) {
      return m * 60 + s;
    }
  }
  return null;
}

function formatClockDisplay(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${Math.floor(secs)
      .toString()
      .padStart(2, '0')}`;
  }
  if (clamped < 20) {
    return `0:${secs.toFixed(1).padStart(4, '0')}`;
  }
  return `${mins}:${Math.floor(secs).toString().padStart(2, '0')}`;
}

function extractBaseSecondsFromPgn(pgn: string): number | null {
  const match = pgn.match(/\[TimeControl\s+"(\d+)/);
  if (!match) return null;
  const base = Number(match[1]);
  return Number.isFinite(base) && base > 0 ? base : null;
}

function extractClkSequenceFromPgn(pgn: string): Array<number | null> {
  // Match all {[%clk H:MM:SS(.d)]} annotations in move order
  const clocks: Array<number | null> = [];
  const regex = /\[%clk\s+([0-9:.]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(pgn)) !== null) {
    clocks.push(parseClockToSeconds(m[1]));
  }
  return clocks;
}

function computeMaterial(fen: string): {
  whiteCaptured: string[];
  blackCaptured: string[];
  whiteAdv: number;
} {
  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return { whiteCaptured: [], blackCaptured: [], whiteAdv: 0 };
  }
  const counts: Record<'w' | 'b', Record<string, number>> = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };
  let whitePts = 0;
  let blackPts = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      counts[sq.color][sq.type] += 1;
      const v = PIECE_VALUES[sq.type] || 0;
      if (sq.color === 'w') whitePts += v;
      else blackPts += v;
    }
  }
  const whiteCaptured: string[] = [];
  const blackCaptured: string[] = [];
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    const missingBlack = Math.max(0, START_COUNTS[t] - counts.b[t]);
    for (let i = 0; i < missingBlack; i++) whiteCaptured.push(CAPTURE_GLYPH[t]);
    const missingWhite = Math.max(0, START_COUNTS[t] - counts.w[t]);
    for (let i = 0; i < missingWhite; i++) blackCaptured.push(CAPTURE_GLYPH[t]);
  }
  return {
    whiteCaptured,
    blackCaptured,
    whiteAdv: whitePts - blackPts,
  };
}

function uciLineToSan(fen: string, pv: string[], maxMoves = 5): string {
  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return '';
  }
  const out: string[] = [];
  for (let i = 0; i < Math.min(pv.length, maxMoves); i++) {
    const uci = pv[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const promotion = uci.length >= 5 ? uci[4] : 'q';
    try {
      const m = chess.move({ from, to, promotion });
      if (!m) break;
      out.push(m.san);
    } catch {
      break;
    }
  }
  return out.join(' ');
}

function parsePgnToPlies(pgn: string): ParsedPly[] {
  const chess = new Chess();
  const startFen = chess.fen();
  const baseSec = extractBaseSecondsFromPgn(pgn);
  const clkSeq = extractClkSequenceFromPgn(pgn);

  let curWhiteSec: number | null = baseSec ?? (clkSeq[0] ?? null);
  let curBlackSec: number | null = baseSec ?? (clkSeq[1] ?? curWhiteSec);

  const plies: ParsedPly[] = [
    {
      ply: 0,
      fen: startFen,
      san: 'Start',
      uci: null,
      from: null,
      to: null,
      moveNumber: 0,
      whiteClock: formatClockDisplay(curWhiteSec),
      blackClock: formatClockDisplay(curBlackSec),
      whiteClockSec: curWhiteSec,
      blackClockSec: curBlackSec,
    },
  ];
  try {
    chess.loadPgn(pgn);
    const history = chess.history({ verbose: true });
    const replay = new Chess();
    history.forEach((m, idx) => {
      replay.move(m);
      const isWhiteMove = idx % 2 === 0;
      const clkAtPly = idx < clkSeq.length ? clkSeq[idx] : null;
      if (clkAtPly !== null) {
        if (isWhiteMove) curWhiteSec = clkAtPly;
        else curBlackSec = clkAtPly;
      }
      plies.push({
        ply: idx + 1,
        fen: replay.fen(),
        san: m.san,
        uci: `${m.from}${m.to}${m.promotion || ''}`,
        from: m.from,
        to: m.to,
        moveNumber: Math.floor(idx / 2) + 1,
        whiteClock: formatClockDisplay(curWhiteSec),
        blackClock: formatClockDisplay(curBlackSec),
        whiteClockSec: curWhiteSec,
        blackClockSec: curBlackSec,
      });
    });
  } catch {
    // Fallback if PGN is malformed
  }
  return plies;
}

function formatGameSubtitle(game: NativeAnalyzerGame): string {
  const parts: string[] = [];
  if (game.timeClass) {
    parts.push(game.timeClass.charAt(0).toUpperCase() + game.timeClass.slice(1));
  }
  if (game.result) {
    parts.push(game.result.toUpperCase());
  }
  if (game.endTime) {
    const ms = game.endTime > 1e12 ? game.endTime : game.endTime * 1000;
    const d = new Date(ms);
    parts.push(
      d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    );
  }
  return parts.join(' · ') || 'Game Analysis';
}

const MOMENT_TAG_META: Record<
  CoachKeyMoment['tag'],
  { label: string; color: string; bg: string }
> = {
  blunder: { label: 'BLUNDER', color: '#FB7185', bg: 'rgba(251, 113, 133, 0.16)' },
  mistake: { label: 'MISTAKE', color: '#FBBF24', bg: 'rgba(251, 191, 36, 0.16)' },
  inaccuracy: { label: 'INACCURACY', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.16)' },
  turning_point: { label: 'TURNING POINT', color: '#A78BFA', bg: 'rgba(167, 139, 250, 0.16)' },
  brilliant: { label: 'BRILLIANT', color: '#22D3EE', bg: 'rgba(34, 211, 238, 0.16)' },
};

export const NativeAnalyzerScreen: React.FC<NativeAnalyzerScreenProps> = ({
  game,
  evalData,
  analysis,
  analyzing,
  analysisError,
  onRequestEval,
  onStopEval,
  onRequestAnalysis,
  onClose,
}) => {
  const plies = useMemo(
    () => (game ? parsePgnToPlies(game.pgn) : []),
    [game]
  );

  const reviewGrades: Record<number, MoveQualityInfo> = useMemo(
    () => analysis?.grades ?? {},
    [analysis]
  );

  const keyMoments: CoachKeyMoment[] = useMemo(
    () => analysis?.coaching?.keyMoments ?? [],
    [analysis]
  );

  const keyMomentByPly = useMemo(() => {
    const map: Record<number, CoachKeyMoment> = {};
    for (const m of keyMoments) {
      map[m.ply] = m;
    }
    return map;
  }, [keyMoments]);

  const [ply, setPly] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [theme, setTheme] = useState<BoardThemeKey>('green');
  const [engineEnabled, setEngineEnabled] = useState(false);
  const [selectedSq, setSelectedSq] = useState<string | null>(null);
  const [exploreSteps, setExploreSteps] = useState<ExploreStep[]>([]);
  const [exploreCursor, setExploreCursor] = useState(0);
  const [baselineEval, setBaselineEval] = useState<NativeEvalData | null>(null);
  const [activeSheet, setActiveSheet] = useState<
    null | 'moves' | 'engine' | 'tools' | 'coach'
  >(null);

  const moveTapeRef = useRef<React.ComponentRef<typeof ScrollView> | null>(
    null
  );
  const evalRef = useRef<NativeEvalData | null>(null);
  evalRef.current = evalData;

  // Reset state when opening a game — pure Viewing Mode (zero backend or Stockfish calls!)
  useEffect(() => {
    if (!game) return;
    const initialPly =
      game.targetPly && game.targetPly > 0
        ? Math.min(plies.length - 1, game.targetPly)
        : 0;
    setPly(Math.max(0, initialPly));
    setFlipped(Boolean(game.flipped));
    setEngineEnabled(false);
    setSelectedSq(null);
    setExploreSteps([]);
    setExploreCursor(0);
    setBaselineEval(null);
    setActiveSheet(null);
  }, [game, plies]);

  const inExplore = exploreCursor > 0 && exploreSteps.length >= exploreCursor;
  const activeExploreStep = inExplore ? exploreSteps[exploreCursor - 1] : null;
  const currentGamePly = plies[ply] || plies[0];

  const currentFen = activeExploreStep
    ? activeExploreStep.fen
    : currentGamePly?.fen || new Chess().fen();
  const currentLastMove = activeExploreStep
    ? { from: activeExploreStep.from, to: activeExploreStep.to }
    : currentGamePly?.from && currentGamePly?.to
    ? { from: currentGamePly.from, to: currentGamePly.to }
    : null;

  const sideToMove = useMemo<'w' | 'b'>(() => {
    const parts = currentFen.split(' ');
    return parts[1] === 'b' ? 'b' : 'w';
  }, [currentFen]);

  // Trigger Stockfish evaluation whenever position changes
  useEffect(() => {
    if (!game) return;
    if (!engineEnabled) {
      onStopEval();
      return;
    }
    onRequestEval(currentFen, 15);
  }, [currentFen, engineEnabled, game, onRequestEval, onStopEval]);

  // Compute legal destinations for currently selected piece
  const legalDestinations = useMemo<string[]>(() => {
    if (!selectedSq) return [];
    const chess = new Chess();
    try {
      chess.load(currentFen);
      const moves = chess.moves({
        square: selectedSq as Square,
        verbose: true,
      });
      return moves.map((m) => String(m.to));
    } catch {
      return [];
    }
  }, [currentFen, selectedSq]);

  const material = useMemo(() => computeMaterial(currentFen), [currentFen]);

  // Review summary counts for Moves bottom sheet
  const reviewCounts = useMemo(() => {
    const counts = { best: 0, great: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    Object.values(reviewGrades).forEach((g) => {
      if (g.grade === 'best') counts.best += 1;
      else if (g.grade === 'great' || g.grade === 'brilliant') counts.great += 1;
      else if (g.grade === 'inaccuracy') counts.inaccuracy += 1;
      else if (g.grade === 'mistake') counts.mistake += 1;
      else if (g.grade === 'blunder') counts.blunder += 1;
    });
    return counts;
  }, [reviewGrades]);

  const exitExplore = useCallback(() => {
    setExploreSteps([]);
    setExploreCursor(0);
    setBaselineEval(null);
    setSelectedSq(null);
  }, []);

  const jumpToPly = useCallback(
    (nextPly: number) => {
      const clamped = Math.max(0, Math.min(plies.length - 1, nextPly));
      setExploreSteps([]);
      setExploreCursor(0);
      setBaselineEval(null);
      setSelectedSq(null);
      setPly(clamped);
    },
    [plies.length]
  );

  const stepBack = useCallback(() => {
    setSelectedSq(null);
    if (exploreCursor > 0) {
      const next = exploreCursor - 1;
      setExploreCursor(next);
      if (next === 0) {
        setBaselineEval(null);
        setExploreSteps([]);
      }
      return;
    }
    if (ply > 0) setPly((p) => Math.max(0, p - 1));
  }, [exploreCursor, ply]);

  const stepForward = useCallback(() => {
    setSelectedSq(null);
    if (exploreCursor > 0 && exploreCursor < exploreSteps.length) {
      setExploreCursor((c) => c + 1);
      return;
    }
    if (exploreCursor === 0 && ply < plies.length - 1) {
      setPly((p) => Math.min(plies.length - 1, p + 1));
    }
  }, [exploreCursor, exploreSteps.length, plies.length, ply]);

  const playHypotheticalMove = useCallback(
    (from: string, to: string, promotion = 'q') => {
      const chess = new Chess();
      try {
        chess.load(currentFen);
      } catch {
        return false;
      }

      if (!inExplore && ply < plies.length - 1) {
        const nextGamePly = plies[ply + 1];
        if (nextGamePly && nextGamePly.from === from && nextGamePly.to === to) {
          setSelectedSq(null);
          setPly(ply + 1);
          return true;
        }
      }

      let moved;
      try {
        moved = chess.move({
          from: from as Square,
          to: to as Square,
          promotion,
        });
      } catch {
        return false;
      }
      if (!moved) return false;

      if (!inExplore && evalRef.current) {
        setBaselineEval(evalRef.current);
      }

      const nextStep: ExploreStep = {
        san: moved.san,
        from: moved.from,
        to: moved.to,
        fen: chess.fen(),
      };
      const nextSteps = [...exploreSteps.slice(0, exploreCursor), nextStep];
      setExploreSteps(nextSteps);
      setExploreCursor(nextSteps.length);
      setSelectedSq(null);
      setEngineEnabled(true);
      return true;
    },
    [currentFen, exploreCursor, exploreSteps, inExplore, plies, ply]
  );

  const playCoachBestLine = useCallback(
    (moment: CoachKeyMoment) => {
      const basePly = Math.max(0, Math.min(plies.length - 1, moment.ply - 1));
      const baseFen = plies[basePly]?.fen;
      if (!baseFen) return;
      setPly(basePly);
      setSelectedSq(null);
      setActiveSheet(null);

      if (!moment.betterLineSan) {
        setExploreSteps([]);
        setExploreCursor(0);
        setBaselineEval(null);
        return;
      }

      const chess = new Chess();
      try {
        chess.load(baseFen);
      } catch {
        return;
      }
      const tokens = moment.betterLineSan
        .replace(/\d+\.(\.\.)?/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const steps: ExploreStep[] = [];
      for (const tok of tokens) {
        try {
          const m = chess.move(tok);
          if (!m) break;
          steps.push({
            san: m.san,
            from: m.from,
            to: m.to,
            fen: chess.fen(),
          });
        } catch {
          break;
        }
      }
      if (steps.length > 0) {
        const storedPt = analysis?.evals?.[basePly];
        if (storedPt) {
          setBaselineEval({
            fen: baseFen,
            depth: analysis?.summary?.depth || 12,
            scoreCp: storedPt.scoreCp,
            mate: storedPt.mate,
            bestMoveUci: storedPt.bestMoveUci,
            lines: [
              {
                multipv: 1,
                scoreCp: storedPt.scoreCp,
                mate: storedPt.mate,
                pv: storedPt.pv || [],
                bestMoveUci: storedPt.bestMoveUci,
              },
            ],
          });
        } else {
          setBaselineEval(null);
        }
        setExploreSteps(steps);
        setExploreCursor(1);
        setEngineEnabled(true);
      }
    },
    [analysis, plies]
  );

  const handleSquarePress = useCallback(
    (sq: string) => {
      if (selectedSq) {
        if (selectedSq === sq) {
          setSelectedSq(null);
          return;
        }
        if (legalDestinations.includes(sq)) {
          playHypotheticalMove(selectedSq, sq);
          return;
        }
      }
      const chess = new Chess();
      try {
        chess.load(currentFen);
        const piece = chess.get(sq as Square);
        if (piece && piece.color === chess.turn()) {
          setSelectedSq(sq);
          return;
        }
      } catch {
        // ignore
      }
      setSelectedSq(null);
    },
    [currentFen, legalDestinations, playHypotheticalMove, selectedSq]
  );

  if (!game) return null;

  const liveMatchingEval =
    evalData && evalData.fen === currentFen ? evalData : null;
  const cachedPlyEval: NativeEvalData | null =
    !inExplore && analysis?.evals?.[ply]
      ? {
          fen: currentFen,
          depth: analysis.summary?.depth || 12,
          scoreCp: analysis.evals[ply].scoreCp,
          mate: analysis.evals[ply].mate,
          bestMoveUci: analysis.evals[ply].bestMoveUci,
          lines: [
            {
              multipv: 1,
              scoreCp: analysis.evals[ply].scoreCp,
              mate: analysis.evals[ply].mate,
              pv: analysis.evals[ply].pv || [],
              bestMoveUci: analysis.evals[ply].bestMoveUci,
            },
          ],
        }
      : null;
  const matchingEval = liveMatchingEval || cachedPlyEval;
  evalRef.current = matchingEval;
  const showEvalBar = engineEnabled || Boolean(cachedPlyEval);
  const activeMoveGrade = !inExplore ? reviewGrades[ply] || null : null;
  const activeKeyMoment = !inExplore ? keyMomentByPly[ply] || null : null;

  // Compute exact eval delta when exploring a What-If move
  let impactText = '';
  let impactColor = '#CBD5E1';
  if (inExplore && baselineEval && matchingEval) {
    const baseStr = formatEvalShort(baselineEval.scoreCp, baselineEval.mate);
    const curStr = formatEvalShort(matchingEval.scoreCp, matchingEval.mate);
    if (
      baselineEval.mate === null &&
      matchingEval.mate === null &&
      baselineEval.scoreCp !== null &&
      matchingEval.scoreCp !== null
    ) {
      const diff = (matchingEval.scoreCp - baselineEval.scoreCp) / 100;
      const sign = diff >= 0 ? '+' : '';
      impactText = `${baseStr} → ${curStr} (${sign}${diff.toFixed(1)})`;
      impactColor =
        Math.abs(diff) < 0.2
          ? '#CBD5E1'
          : diff > 0
          ? '#34D399'
          : '#FB7185';
    } else {
      impactText = `${baseStr} → ${curStr}`;
    }
  } else if (inExplore) {
    impactText = 'Evaluating…';
  }

  const whiteClock = currentGamePly?.whiteClock ?? null;
  const blackClock = currentGamePly?.blackClock ?? null;
  const whiteClockSec = currentGamePly?.whiteClockSec ?? null;
  const blackClockSec = currentGamePly?.blackClockSec ?? null;

  const topPlayer = flipped
    ? {
        name: game.white || 'White',
        elo: game.whiteElo,
        captured: material.whiteCaptured,
        adv: material.whiteAdv > 0 ? `+${material.whiteAdv}` : '',
        dotColor: '#F8FAFC',
        clock: whiteClock,
        clockLow: whiteClockSec !== null && whiteClockSec < 60,
        isTurn: !inExplore && sideToMove === 'w',
      }
    : {
        name: game.black || 'Black',
        elo: game.blackElo,
        captured: material.blackCaptured,
        adv: material.whiteAdv < 0 ? `+${Math.abs(material.whiteAdv)}` : '',
        dotColor: '#475569',
        clock: blackClock,
        clockLow: blackClockSec !== null && blackClockSec < 60,
        isTurn: !inExplore && sideToMove === 'b',
      };

  const bottomPlayer = flipped
    ? {
        name: game.black || 'Black',
        elo: game.blackElo,
        captured: material.blackCaptured,
        adv: material.whiteAdv < 0 ? `+${Math.abs(material.whiteAdv)}` : '',
        dotColor: '#475569',
        clock: blackClock,
        clockLow: blackClockSec !== null && blackClockSec < 60,
        isTurn: !inExplore && sideToMove === 'b',
      }
    : {
        name: game.white || 'White',
        elo: game.whiteElo,
        captured: material.whiteCaptured,
        adv: material.whiteAdv > 0 ? `+${material.whiteAdv}` : '',
        dotColor: '#F8FAFC',
        clock: whiteClock,
        clockLow: whiteClockSec !== null && whiteClockSec < 60,
        isTurn: !inExplore && sideToMove === 'w',
      };

  const topEngineLine =
    matchingEval && matchingEval.lines[0]
      ? uciLineToSan(currentFen, matchingEval.lines[0].pv, 5)
      : '';

  const hasReviewGrades = Object.keys(reviewGrades).length > 0;

  return (
    <Modal
      visible={Boolean(game)}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        {/* 1. Chess Stats Hub Native Top Bar */}
        <View style={styles.topBar}>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            style={styles.topIconBtn}
            accessibilityLabel="Close analyzer"
          >
            <Ionicons name="arrow-back" size={22} color="#F8FAFC" />
          </Pressable>

          <View style={styles.topTitleWrap}>
            <Text style={styles.topTitle} numberOfLines={1}>
              {formatGameSubtitle(game)}
            </Text>
            {game.openingName ? (
              <Text style={styles.topSub} numberOfLines={1}>
                {game.openingName}
              </Text>
            ) : null}
          </View>

          {analyzing ? (
            <View style={styles.analyzeBtnBusy}>
              <ActivityIndicator size="small" color="#34D399" />
              <Text style={styles.analyzeBtnText}>Analyzing…</Text>
            </View>
          ) : analysis ? (
            <Pressable
              onPress={() => setActiveSheet('coach')}
              style={styles.coachBtn}
              accessibilityLabel="Open AI Coach review"
            >
              <Ionicons name="sparkles" size={14} color="#10B981" />
              <Text style={styles.coachBtnText}>
                Coach
                {keyMoments.length > 0 ? ` (${keyMoments.length})` : ''}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => onRequestAnalysis(game, false)}
              style={styles.analyzeBtn}
              accessibilityLabel="Analyze game with Stockfish and AI Coach"
            >
              <Ionicons name="sparkles" size={14} color="#052E16" />
              <Text style={styles.analyzeBtnPrimaryText}>Analyze</Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => setActiveSheet('tools')}
            hitSlop={12}
            style={styles.topIconBtn}
            accessibilityLabel="Board options"
          >
            <Ionicons name="ellipsis-horizontal" size={21} color="#CBD5E1" />
          </Pressable>
        </View>

        {analysisError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText} numberOfLines={2}>
              {analysisError}
            </Text>
          </View>
        ) : null}

        {/* 2. Single-Line Horizontal Scrolling Move Tape (with quality badges!) */}
        <View style={styles.tapeWrap}>
          <ScrollView
            ref={moveTapeRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tapeContent}
          >
            {plies.length <= 1 ? (
              <Text style={styles.tapeEmpty}>Start position</Text>
            ) : (
              plies.slice(1).map((p, idx) => {
                const isWhite = idx % 2 === 0;
                const isActive = !inExplore && ply === p.ply;
                const q = reviewGrades[p.ply];
                return (
                  <React.Fragment key={p.ply}>
                    {isWhite && (
                      <Text style={styles.tapeMoveNum}>{p.moveNumber}.</Text>
                    )}
                    <Pressable
                      onPress={() => jumpToPly(p.ply)}
                      style={[
                        styles.tapeMoveBtn,
                        isActive && styles.tapeMoveBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.tapeMoveText,
                          isActive && styles.tapeMoveTextActive,
                        ]}
                      >
                        {p.san}
                      </Text>
                      {q && q.symbol ? (
                        <Text
                          style={[styles.tapeGradeSym, { color: q.color }]}
                        >
                          {q.symbol}
                        </Text>
                      ) : null}
                    </Pressable>
                  </React.Fragment>
                );
              })
            )}
          </ScrollView>
        </View>

        {/* 3. What-If Hypothetical Banner */}
        {inExplore ? (
          <View style={styles.whatIfBar}>
            <View style={styles.whatIfLeft}>
              <Text style={styles.whatIfTag}>WHAT-IF</Text>
              <Text
                style={[styles.whatIfDelta, { color: impactColor }]}
                numberOfLines={1}
              >
                {impactText}
              </Text>
              <Text style={styles.whatIfMoves} numberOfLines={1}>
                {exploreSteps
                  .slice(0, exploreCursor)
                  .map((s) => s.san)
                  .join(' ')}
              </Text>
            </View>
            <Pressable onPress={exitExplore} style={styles.whatIfResetBtn}>
              <Text style={styles.whatIfResetText}>Back</Text>
            </Pressable>
          </View>
        ) : null}

        {/* 4. Non-Scrolling Full-Screen Centered Board Stage */}
        <View style={styles.centerStage}>
          {/* Opponent Row with Live Game Clock */}
          <View style={styles.playerRow}>
            <View style={styles.playerLeft}>
              <View
                style={[
                  styles.playerDot,
                  { backgroundColor: topPlayer.dotColor },
                ]}
              />
              <View style={styles.playerMetaCol}>
                <View style={styles.playerNameLine}>
                  <Text style={styles.playerName} numberOfLines={1}>
                    {topPlayer.name}
                  </Text>
                  {topPlayer.elo ? (
                    <Text style={styles.playerElo}>{topPlayer.elo}</Text>
                  ) : null}
                </View>
                {topPlayer.captured.length > 0 || topPlayer.adv ? (
                  <View style={styles.captureRow}>
                    <Text style={styles.captureText} numberOfLines={1}>
                      {topPlayer.captured.join('')}
                    </Text>
                    {topPlayer.adv ? (
                      <Text style={styles.advText}>{topPlayer.adv}</Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
            {topPlayer.clock ? (
              <View
                style={[
                  styles.clockPill,
                  topPlayer.isTurn && styles.clockPillActive,
                  topPlayer.clockLow && styles.clockPillLow,
                ]}
              >
                <Text
                  style={[
                    styles.clockText,
                    topPlayer.isTurn && styles.clockTextActive,
                    topPlayer.clockLow && styles.clockTextLow,
                  ]}
                >
                  {topPlayer.clock}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Edge-to-Edge Native Board + Slim Eval Bar */}
          <NativeChessBoard
            fen={currentFen}
            flipped={flipped}
            theme={theme}
            lastMove={currentLastMove}
            selectedSquare={selectedSq}
            legalDestinations={legalDestinations}
            evalData={matchingEval}
            baselineEval={inExplore ? baselineEval : null}
            engineEnabled={showEvalBar}
            onSquarePress={handleSquarePress}
          />

          {/* Bottom Player Row with Live Game Clock */}
          <View style={styles.playerRow}>
            <View style={styles.playerLeft}>
              <View
                style={[
                  styles.playerDot,
                  { backgroundColor: bottomPlayer.dotColor },
                ]}
              />
              <View style={styles.playerMetaCol}>
                <View style={styles.playerNameLine}>
                  <Text style={styles.playerName} numberOfLines={1}>
                    {bottomPlayer.name}
                  </Text>
                  {bottomPlayer.elo ? (
                    <Text style={styles.playerElo}>{bottomPlayer.elo}</Text>
                  ) : null}
                </View>
                {bottomPlayer.captured.length > 0 || bottomPlayer.adv ? (
                  <View style={styles.captureRow}>
                    <Text style={styles.captureText} numberOfLines={1}>
                      {bottomPlayer.captured.join('')}
                    </Text>
                    {bottomPlayer.adv ? (
                      <Text style={styles.advText}>{bottomPlayer.adv}</Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
            {bottomPlayer.clock ? (
              <View
                style={[
                  styles.clockPill,
                  bottomPlayer.isTurn && styles.clockPillActive,
                  bottomPlayer.clockLow && styles.clockPillLow,
                ]}
              >
                <Text
                  style={[
                    styles.clockText,
                    bottomPlayer.isTurn && styles.clockTextActive,
                    bottomPlayer.clockLow && styles.clockTextLow,
                  ]}
                >
                  {bottomPlayer.clock}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Compact 1-Line Engine & Key Moment Bar (fixed height — never shifts board!) */}
          <Pressable
            onPress={() =>
              activeKeyMoment
                ? setActiveSheet('coach')
                : setActiveSheet('engine')
            }
            style={[
              styles.engineStrip,
              activeKeyMoment && styles.engineStripMoment,
            ]}
          >
            <View style={styles.engineBadge}>
              <Text style={styles.engineBadgeText}>
                {!showEvalBar
                  ? 'OFF'
                  : matchingEval
                  ? formatEvalShort(matchingEval.scoreCp, matchingEval.mate)
                  : '…'}
              </Text>
            </View>
            {activeMoveGrade && activeMoveGrade.symbol ? (
              <View
                style={[
                  styles.qualityPill,
                  { borderColor: activeMoveGrade.color },
                ]}
              >
                <Text
                  style={[
                    styles.qualityPillText,
                    { color: activeMoveGrade.color },
                  ]}
                >
                  {activeMoveGrade.symbol} {activeMoveGrade.label}
                </Text>
              </View>
            ) : null}
            <Text
              style={[
                styles.engineBestText,
                activeKeyMoment && styles.engineBestMomentText,
              ]}
              numberOfLines={1}
            >
              {activeKeyMoment
                ? `✦ ${activeKeyMoment.title}`
                : !showEvalBar
                ? 'Viewing mode · tap ⚡ for live engine'
                : topEngineLine
                ? `Best: ${topEngineLine}`
                : 'Evaluating…'}
            </Text>
            {activeKeyMoment ? (
              <View style={styles.engineMomentPill}>
                <Text style={styles.engineMomentPillText}>Coach ›</Text>
              </View>
            ) : matchingEval && matchingEval.depth > 0 ? (
              <Text style={styles.engineDepth}>d{matchingEval.depth}</Text>
            ) : null}
          </Pressable>
        </View>

        {/* 5. Fixed Bottom 5-Icon Navigation Bar */}
        <View style={styles.bottomBar}>
          <Pressable
            onPress={() => setActiveSheet('moves')}
            style={styles.bottomBtn}
            accessibilityLabel="Move list"
          >
            <Ionicons name="menu" size={22} color="#CBD5E1" />
          </Pressable>
          <Pressable
            onPress={() => {
              if (!engineEnabled) {
                setEngineEnabled(true);
              } else {
                setActiveSheet('engine');
              }
            }}
            style={styles.bottomBtn}
            accessibilityLabel="Live engine"
          >
            <Ionicons
              name="flash-outline"
              size={22}
              color={engineEnabled ? '#34D399' : '#64748B'}
            />
          </Pressable>
          <Pressable
            onPress={() => (inExplore ? exitExplore() : setFlipped((f) => !f))}
            style={styles.bottomBtn}
            accessibilityLabel={inExplore ? 'Back to game' : 'Flip board'}
          >
            <Ionicons
              name={inExplore ? 'return-up-back' : 'swap-vertical'}
              size={22}
              color={inExplore ? '#FBBF24' : '#CBD5E1'}
            />
          </Pressable>
          <Pressable
            onPress={stepBack}
            style={styles.bottomBtn}
            accessibilityLabel="Previous move"
          >
            <Ionicons name="chevron-back" size={26} color="#F8FAFC" />
          </Pressable>
          <Pressable
            onPress={stepForward}
            style={styles.bottomBtn}
            accessibilityLabel="Next move"
          >
            <Ionicons name="chevron-forward" size={26} color="#F8FAFC" />
          </Pressable>
        </View>

        {/* Bottom Sheet Modal for Moves / Engine Lines / Tools */}
        <Modal
          visible={activeSheet !== null}
          transparent
          animationType="slide"
          onRequestClose={() => setActiveSheet(null)}
        >
          <Pressable
            style={styles.sheetBackdrop}
            onPress={() => setActiveSheet(null)}
          >
            <Pressable style={styles.sheetCard} onPress={() => {}}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>
                  {activeSheet === 'moves'
                    ? 'Move List & Quality'
                    : activeSheet === 'engine'
                    ? 'Stockfish Lines (Tap to test)'
                    : activeSheet === 'coach'
                    ? 'AI Game Review & Key Moments'
                    : 'Analyzer Options'}
                </Text>
                <Pressable onPress={() => setActiveSheet(null)} hitSlop={10}>
                  <Ionicons name="close" size={22} color="#94A3B8" />
                </Pressable>
              </View>

              {activeSheet === 'moves' && (
                <>
                  {analyzing ? (
                    <Text style={styles.reviewStatusLine}>
                      Analyzing game on Stockfish + AI Coach…
                    </Text>
                  ) : hasReviewGrades ? (
                    <View style={styles.summaryRow}>
                      <Text style={[styles.summaryPill, { color: '#34D399' }]}>
                        ★ {reviewCounts.best} Best
                      </Text>
                      {reviewCounts.great > 0 && (
                        <Text
                          style={[styles.summaryPill, { color: '#38BDF8' }]}
                        >
                          ! {reviewCounts.great} Great
                        </Text>
                      )}
                      <Text style={[styles.summaryPill, { color: '#FBBF24' }]}>
                        ?! {reviewCounts.inaccuracy}
                      </Text>
                      <Text style={[styles.summaryPill, { color: '#FB923C' }]}>
                        ? {reviewCounts.mistake}
                      </Text>
                      <Text style={[styles.summaryPill, { color: '#FB7185' }]}>
                        ?? {reviewCounts.blunder}
                      </Text>
                    </View>
                  ) : null}

                  <ScrollView style={styles.sheetScroll}>
                    {Array.from(
                      { length: Math.ceil((plies.length - 1) / 2) },
                      (_, rowIdx) => {
                        const w = plies[rowIdx * 2 + 1];
                        const b = plies[rowIdx * 2 + 2];
                        const wQ = reviewGrades[w.ply];
                        const bQ = b ? reviewGrades[b.ply] : null;
                        return (
                          <View key={rowIdx} style={styles.moveRow}>
                            <Text style={styles.moveRowNum}>{rowIdx + 1}.</Text>
                            <Pressable
                              onPress={() => {
                                jumpToPly(w.ply);
                                setActiveSheet(null);
                              }}
                              style={[
                                styles.moveCell,
                                !inExplore &&
                                  ply === w.ply &&
                                  styles.moveCellActive,
                              ]}
                            >
                              <Text style={styles.moveCellText}>{w.san}</Text>
                              {wQ && wQ.symbol ? (
                                <Text
                                  style={[
                                    styles.moveCellGrade,
                                    { color: wQ.color },
                                  ]}
                                >
                                  {wQ.symbol}
                                </Text>
                              ) : null}
                            </Pressable>
                            {b ? (
                              <Pressable
                                onPress={() => {
                                  jumpToPly(b.ply);
                                  setActiveSheet(null);
                                }}
                                style={[
                                  styles.moveCell,
                                  !inExplore &&
                                    ply === b.ply &&
                                    styles.moveCellActive,
                                ]}
                              >
                                <Text style={styles.moveCellText}>{b.san}</Text>
                                {bQ && bQ.symbol ? (
                                  <Text
                                    style={[
                                      styles.moveCellGrade,
                                      { color: bQ.color },
                                    ]}
                                  >
                                    {bQ.symbol}
                                  </Text>
                                ) : null}
                              </Pressable>
                            ) : (
                              <View style={styles.moveCell} />
                            )}
                          </View>
                        );
                      }
                    )}
                  </ScrollView>
                </>
              )}

              {activeSheet === 'engine' && (
                <View style={styles.sheetBody}>
                  {!engineEnabled ? (
                    <Text style={styles.sheetMuted}>
                      Stockfish engine is turned off. Enable it in Options (⋯).
                    </Text>
                  ) : !matchingEval || matchingEval.lines.length === 0 ? (
                    <Text style={styles.sheetMuted}>
                      Evaluating position…
                    </Text>
                  ) : (
                    matchingEval.lines.map((ln, idx) => {
                      const score = formatEvalShort(ln.scoreCp, ln.mate);
                      const sanLine = uciLineToSan(currentFen, ln.pv, 6);
                      const firstUci = ln.bestMoveUci || ln.pv[0];
                      return (
                        <Pressable
                          key={idx}
                          onPress={() => {
                            if (firstUci && firstUci.length >= 4) {
                              playHypotheticalMove(
                                firstUci.slice(0, 2),
                                firstUci.slice(2, 4),
                                firstUci[4] || 'q'
                              );
                              setActiveSheet(null);
                            }
                          }}
                          style={styles.engineLineRow}
                        >
                          <Text style={styles.engineLineScore}>{score}</Text>
                          <Text style={styles.engineLineSan} numberOfLines={1}>
                            {sanLine || '—'}
                          </Text>
                        </Pressable>
                      );
                    })
                  )}
                </View>
              )}

              {activeSheet === 'coach' && (
                <ScrollView style={styles.sheetScroll}>
                  {analysis?.summary ? (
                    <View style={styles.accRow}>
                      <View style={styles.accBox}>
                        <Text style={styles.accLabel}>
                          White ({game.white || 'White'})
                        </Text>
                        <Text style={styles.accValue}>
                          {analysis.summary.whiteAccuracy.toFixed(1)}%
                        </Text>
                      </View>
                      <View style={styles.accBox}>
                        <Text style={styles.accLabel}>
                          Black ({game.black || 'Black'})
                        </Text>
                        <Text style={styles.accValue}>
                          {analysis.summary.blackAccuracy.toFixed(1)}%
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {analysis?.coaching ? (
                    <View style={styles.coachBody}>
                      {activeKeyMoment ? (
                        <View style={[styles.momentCard, styles.momentCardCurrent]}>
                          <View style={styles.momentCardTop}>
                            <View
                              style={[
                                styles.momentTagBadge,
                                {
                                  backgroundColor:
                                    MOMENT_TAG_META[activeKeyMoment.tag]?.bg ||
                                    'rgba(16,185,129,0.16)',
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.momentTagText,
                                  {
                                    color:
                                      MOMENT_TAG_META[activeKeyMoment.tag]
                                        ?.color || '#34D399',
                                  },
                                ]}
                              >
                                THIS MOVE ·{' '}
                                {MOMENT_TAG_META[activeKeyMoment.tag]?.label ||
                                  'KEY MOMENT'}
                              </Text>
                            </View>
                            <Text style={styles.momentMoveLabel}>
                              {activeKeyMoment.moveLabel}
                            </Text>
                          </View>
                          <Text style={styles.momentTitle}>
                            {activeKeyMoment.title}
                          </Text>
                          <Text style={styles.coachText}>
                            {activeKeyMoment.explanation}
                          </Text>
                          <Text style={styles.momentBetter}>
                            Better idea: {activeKeyMoment.betterIdea}
                          </Text>
                          {activeKeyMoment.betterLineSan ? (
                            <View style={styles.momentActions}>
                              <Pressable
                                onPress={() =>
                                  playCoachBestLine(activeKeyMoment)
                                }
                                style={[
                                  styles.momentActionBtn,
                                  styles.momentActionPrimary,
                                ]}
                              >
                                <Text style={styles.momentActionPrimaryText}>
                                  Play Best Line ({activeKeyMoment.betterLineSan})
                                </Text>
                              </Pressable>
                            </View>
                          ) : null}
                        </View>
                      ) : null}

                      <View style={styles.coachCard}>
                        <Text style={styles.coachSectionLabel}>VERDICT</Text>
                        <Text style={styles.coachText}>
                          {analysis.coaching.verdict}
                        </Text>
                      </View>

                      {analysis.coaching.openingReview ? (
                        <View style={styles.coachCard}>
                          <Text style={styles.coachSectionLabel}>OPENING</Text>
                          <Text style={styles.coachText}>
                            {analysis.coaching.openingReview}
                          </Text>
                        </View>
                      ) : null}

                      {keyMoments.length > 0 ? (
                        <>
                          <Text style={styles.coachSectionHeader}>
                            Key Moments ({keyMoments.length})
                          </Text>
                          {keyMoments.map((m, idx) => {
                            const meta = MOMENT_TAG_META[m.tag] || {
                              label: 'KEY MOMENT',
                              color: '#34D399',
                              bg: 'rgba(16,185,129,0.16)',
                            };
                            return (
                              <View key={`${m.ply}-${idx}`} style={styles.momentCard}>
                                <View style={styles.momentCardTop}>
                                  <View
                                    style={[
                                      styles.momentTagBadge,
                                      { backgroundColor: meta.bg },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.momentTagText,
                                        { color: meta.color },
                                      ]}
                                    >
                                      {meta.label}
                                    </Text>
                                  </View>
                                  <Text style={styles.momentMoveLabel}>
                                    {m.moveLabel}
                                  </Text>
                                </View>
                                <Text style={styles.momentTitle}>{m.title}</Text>
                                <Text style={styles.coachText}>
                                  {m.explanation}
                                </Text>
                                <Text style={styles.momentBetter}>
                                  Better idea: {m.betterIdea}
                                </Text>
                                <View style={styles.momentActions}>
                                  <Pressable
                                    onPress={() => {
                                      jumpToPly(m.ply);
                                      setActiveSheet(null);
                                    }}
                                    style={styles.momentActionBtn}
                                  >
                                    <Text style={styles.momentActionText}>
                                      Jump to {m.moveLabel}
                                    </Text>
                                  </Pressable>
                                  {m.betterLineSan ? (
                                    <Pressable
                                      onPress={() => playCoachBestLine(m)}
                                      style={[
                                        styles.momentActionBtn,
                                        styles.momentActionPrimary,
                                      ]}
                                    >
                                      <Text
                                        style={styles.momentActionPrimaryText}
                                      >
                                        Play Best Line
                                      </Text>
                                    </Pressable>
                                  ) : null}
                                </View>
                              </View>
                            );
                          })}
                        </>
                      ) : null}

                      {analysis.coaching.takeaway ? (
                        <View style={styles.coachCard}>
                          <Text style={styles.coachSectionLabel}>TAKEAWAY</Text>
                          <Text style={styles.coachText}>
                            {analysis.coaching.takeaway}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : (
                    <Text style={styles.sheetMuted}>
                      Stockfish accuracy & move grades are ready. AI key-moment
                      commentary was not available for this game.
                    </Text>
                  )}
                </ScrollView>
              )}

              {activeSheet === 'tools' && (
                <View style={styles.sheetBody}>
                  <Text style={styles.toolLabel}>Board Theme</Text>
                  <View style={styles.themeRow}>
                    {(['green', 'slate', 'wood'] as BoardThemeKey[]).map(
                      (k) => (
                        <Pressable
                          key={k}
                          onPress={() => setTheme(k)}
                          style={[
                            styles.themePill,
                            theme === k && styles.themePillActive,
                          ]}
                        >
                          <Text style={styles.themePillText}>
                            {k.charAt(0).toUpperCase() + k.slice(1)}
                          </Text>
                        </Pressable>
                      )
                    )}
                  </View>

                  <Pressable
                    onPress={() => {
                      setEngineEnabled((e) => !e);
                      setActiveSheet(null);
                    }}
                    style={styles.toolBtn}
                  >
                    <Text style={styles.toolBtnText}>
                      {engineEnabled
                        ? 'Pause Stockfish Engine'
                        : 'Enable Stockfish Engine'}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      setFlipped((f) => !f);
                      setActiveSheet(null);
                    }}
                    style={styles.toolBtn}
                  >
                    <Text style={styles.toolBtnText}>Flip Board</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      jumpToPly(0);
                      setActiveSheet(null);
                    }}
                    style={styles.toolBtn}
                  >
                    <Text style={styles.toolBtnText}>Jump to Start</Text>
                  </Pressable>

                  {plies.length >= 2 && (
                    <Pressable
                      onPress={() => {
                        onRequestAnalysis(game, true);
                        setActiveSheet(null);
                      }}
                      style={styles.toolBtn}
                    >
                      <Text style={styles.toolBtnText}>
                        {analysis
                          ? 'Re-analyze Game (Stockfish + AI)'
                          : 'Analyze Game (Stockfish + AI)'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
            </Pressable>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#0B0F14',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.12)',
  },
  topIconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  topTitleWrap: {
    flex: 1,
    paddingHorizontal: 6,
  },
  topTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  topSub: {
    color: '#94A3B8',
    fontSize: 11.5,
    marginTop: 1,
  },
  reviewChip: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 4,
  },
  reviewChipText: {
    color: '#34D399',
    fontSize: 10.5,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  tapeWrap: {
    backgroundColor: '#111822',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
    paddingVertical: 5,
  },
  tapeContent: {
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 2,
  },
  tapeEmpty: {
    color: '#64748B',
    fontSize: 12,
  },
  tapeMoveNum: {
    color: '#64748B',
    fontSize: 12,
    fontFamily: 'monospace',
    marginLeft: 6,
    marginRight: 2,
  },
  tapeMoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tapeMoveBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  tapeMoveText: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontFamily: 'monospace',
  },
  tapeMoveTextActive: {
    color: '#34D399',
    fontWeight: '800',
  },
  tapeGradeSym: {
    fontSize: 10.5,
    fontWeight: '900',
  },
  whatIfBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(120, 53, 15, 0.38)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(245, 158, 11, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
  },
  whatIfLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  whatIfTag: {
    color: '#FCD34D',
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  whatIfDelta: {
    fontSize: 12,
    fontWeight: '800',
    fontFamily: 'monospace',
  },
  whatIfMoves: {
    color: '#FDE68A',
    fontSize: 11.5,
    fontFamily: 'monospace',
    flexShrink: 1,
  },
  whatIfResetBtn: {
    backgroundColor: '#F59E0B',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  whatIfResetText: {
    color: '#0B0F14',
    fontSize: 11.5,
    fontWeight: '800',
  },
  centerStage: {
    flex: 1,
    justifyContent: 'center',
  },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    height: 46,
    gap: 10,
  },
  playerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  playerMetaCol: {
    flex: 1,
    minWidth: 0,
  },
  playerNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  playerDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  playerName: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  playerElo: {
    color: '#94A3B8',
    fontSize: 12.5,
    fontWeight: '600',
  },
  captureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  captureText: {
    color: '#94A3B8',
    fontSize: 11.5,
  },
  advText: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '700',
  },
  clockPill: {
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    minWidth: 64,
    alignItems: 'center',
  },
  clockPillActive: {
    backgroundColor: '#161F2C',
    borderColor: 'rgba(52, 211, 153, 0.5)',
  },
  clockPillLow: {
    backgroundColor: 'rgba(159, 18, 57, 0.35)',
    borderColor: 'rgba(251, 113, 133, 0.55)',
  },
  clockText: {
    color: '#94A3B8',
    fontSize: 14.5,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  clockTextActive: {
    color: '#F8FAFC',
  },
  clockTextLow: {
    color: '#FDA4AF',
  },
  engineStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
  },
  engineBadge: {
    backgroundColor: '#F1F5F9',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    minWidth: 38,
    alignItems: 'center',
  },
  engineBadgeText: {
    color: '#0B0F14',
    fontSize: 11,
    fontWeight: '800',
    fontFamily: 'monospace',
  },
  qualityPill: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
  },
  qualityPillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  engineBestText: {
    flex: 1,
    color: '#CBD5E1',
    fontSize: 12,
    fontFamily: 'monospace',
  },
  engineDepth: {
    color: '#64748B',
    fontSize: 10.5,
    fontFamily: 'monospace',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.14)',
    paddingVertical: 6,
    paddingHorizontal: 6,
    backgroundColor: '#111822',
  },
  bottomBtn: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#111822',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    padding: 18,
    maxHeight: '64%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
  },
  reviewStatusLine: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
  },
  summaryPill: {
    fontSize: 12,
    fontWeight: '800',
    backgroundColor: '#161F2C',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  sheetScroll: {
    maxHeight: 320,
  },
  sheetBody: {
    gap: 10,
    paddingBottom: 10,
  },
  sheetMuted: {
    color: '#94A3B8',
    fontSize: 13,
    paddingVertical: 10,
  },
  moveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  moveRowNum: {
    width: 34,
    color: '#64748B',
    fontSize: 12.5,
    fontFamily: 'monospace',
  },
  moveCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  moveCellActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
  },
  moveCellText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontFamily: 'monospace',
    fontWeight: '600',
  },
  moveCellGrade: {
    fontSize: 12,
    fontWeight: '900',
    marginLeft: 6,
  },
  engineLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#161F2C',
    padding: 10,
    borderRadius: 10,
  },
  engineLineScore: {
    color: '#34D399',
    fontSize: 12.5,
    fontWeight: '800',
    fontFamily: 'monospace',
    minWidth: 44,
  },
  engineLineSan: {
    color: '#E2E8F0',
    fontSize: 13,
    fontFamily: 'monospace',
    flex: 1,
  },
  toolLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  themeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
  },
  themePill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#161F2C',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  themePillActive: {
    borderColor: '#10B981',
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  themePillText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  toolBtn: {
    backgroundColor: '#161F2C',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  toolBtnText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  analyzeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#10B981',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 4,
  },
  analyzeBtnPrimaryText: {
    color: '#052E16',
    fontSize: 12.5,
    fontWeight: '800',
  },
  analyzeBtnBusy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginRight: 4,
  },
  analyzeBtnText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '700',
  },
  coachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    marginRight: 4,
  },
  coachBtnText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '800',
  },
  errorBanner: {
    backgroundColor: 'rgba(251, 113, 133, 0.14)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(251, 113, 133, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  errorBannerText: {
    color: '#FDA4AF',
    fontSize: 12,
    fontWeight: '600',
  },
  momentInlineCard: {
    marginHorizontal: 10,
    marginTop: 6,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#111822',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.28)',
    gap: 6,
  },
  momentInlineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  momentInlineTitle: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 12.5,
    fontWeight: '700',
  },
  momentInlineLink: {
    color: '#34D399',
    fontSize: 11.5,
    fontWeight: '700',
  },
  momentInlineBody: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 16.5,
  },
  momentLineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
  },
  momentLineBtnText: {
    color: '#34D399',
    fontSize: 11.5,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  accRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  accBox: {
    flex: 1,
    backgroundColor: '#161F2C',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
  },
  accLabel: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  accValue: {
    color: '#34D399',
    fontSize: 18,
    fontWeight: '800',
    marginTop: 2,
  },
  coachBody: {
    gap: 10,
    paddingBottom: 20,
  },
  coachCard: {
    backgroundColor: '#161F2C',
    borderRadius: 12,
    padding: 12,
    gap: 4,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.14)',
  },
  coachSectionLabel: {
    color: '#34D399',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  coachSectionHeader: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '800',
    marginTop: 4,
  },
  coachText: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 18.5,
  },
  momentCard: {
    backgroundColor: '#161F2C',
    borderRadius: 12,
    padding: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  momentCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  momentTagBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  momentTagText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  momentMoveLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  momentTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  momentBetter: {
    color: '#93C5FD',
    fontSize: 12.5,
    lineHeight: 17.5,
  },
  momentActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  momentActionBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#0B0F14',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    alignItems: 'center',
  },
  momentActionText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  momentActionPrimary: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: '#10B981',
  },
  momentActionPrimaryText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '800',
  },
  engineStripMoment: {
    borderColor: 'rgba(16, 185, 129, 0.5)',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
  },
  engineBestMomentText: {
    color: '#ECFDF5',
    fontWeight: '700',
  },
  engineMomentPill: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  engineMomentPillText: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '800',
  },
  momentCardCurrent: {
    borderColor: '#10B981',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
  },
});
