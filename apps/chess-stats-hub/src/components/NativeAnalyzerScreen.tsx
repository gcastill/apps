import { Ionicons } from '@expo/vector-icons';
import { Chess, Square } from 'chess.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
  ExploreStep,
  NativeAnalyzerGame,
  NativeEvalData,
} from '../types/analyzer';
import { formatEvalShort, NativeChessBoard } from './NativeChessBoard';

interface NativeAnalyzerScreenProps {
  game: NativeAnalyzerGame | null;
  evalData: NativeEvalData | null;
  onRequestEval: (fen: string, depth?: number) => void;
  onStopEval: () => void;
  onClose: () => void;
}

interface ParsedPly {
  ply: number;
  fen: string;
  san: string;
  from: string | null;
  to: string | null;
  moveNumber: number;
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
  const plies: ParsedPly[] = [
    { ply: 0, fen: startFen, san: 'Start', from: null, to: null, moveNumber: 0 },
  ];
  try {
    chess.loadPgn(pgn);
    const history = chess.history({ verbose: true });
    const replay = new Chess();
    history.forEach((m, idx) => {
      replay.move(m);
      plies.push({
        ply: idx + 1,
        fen: replay.fen(),
        san: m.san,
        from: m.from,
        to: m.to,
        moveNumber: Math.floor(idx / 2) + 1,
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

export const NativeAnalyzerScreen: React.FC<NativeAnalyzerScreenProps> = ({
  game,
  evalData,
  onRequestEval,
  onStopEval,
  onClose,
}) => {
  const plies = useMemo(
    () => (game ? parsePgnToPlies(game.pgn) : []),
    [game]
  );

  const [ply, setPly] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [theme, setTheme] = useState<BoardThemeKey>('wood');
  const [engineEnabled, setEngineEnabled] = useState(true);
  const [selectedSq, setSelectedSq] = useState<string | null>(null);
  const [exploreSteps, setExploreSteps] = useState<ExploreStep[]>([]);
  const [exploreCursor, setExploreCursor] = useState(0);
  const [baselineEval, setBaselineEval] = useState<NativeEvalData | null>(null);
  const [activeSheet, setActiveSheet] = useState<
    null | 'moves' | 'engine' | 'tools'
  >(null);

  const moveTapeRef = useRef<React.ComponentRef<typeof ScrollView> | null>(
    null
  );
  const evalRef = useRef<NativeEvalData | null>(null);
  evalRef.current = evalData;

  // Reset state when a new game opens
  useEffect(() => {
    if (!game) return;
    const initialPly =
      game.targetPly && game.targetPly > 0
        ? Math.min(plies.length - 1, game.targetPly)
        : plies.length - 1;
    setPly(Math.max(0, initialPly));
    setFlipped(Boolean(game.flipped));
    setSelectedSq(null);
    setExploreSteps([]);
    setExploreCursor(0);
    setBaselineEval(null);
    setActiveSheet(null);
  }, [game, plies.length]);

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

      // If on main line and user plays the exact next move of the game, just advance ply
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

      // Capture baseline eval of the actual game position before branching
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
      return true;
    },
    [currentFen, exploreCursor, exploreSteps, inExplore, plies, ply]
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
      // Select piece of the side to move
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

  const matchingEval =
    evalData && evalData.fen === currentFen ? evalData : null;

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

  const topPlayer = flipped
    ? {
        name: game.white || 'White',
        elo: game.whiteElo,
        captured: material.whiteCaptured,
        adv: material.whiteAdv > 0 ? `+${material.whiteAdv}` : '',
        dotColor: '#F8FAFC',
      }
    : {
        name: game.black || 'Black',
        elo: game.blackElo,
        captured: material.blackCaptured,
        adv: material.whiteAdv < 0 ? `+${Math.abs(material.whiteAdv)}` : '',
        dotColor: '#475569',
      };

  const bottomPlayer = flipped
    ? {
        name: game.black || 'Black',
        elo: game.blackElo,
        captured: material.blackCaptured,
        adv: material.whiteAdv < 0 ? `+${Math.abs(material.whiteAdv)}` : '',
        dotColor: '#475569',
      }
    : {
        name: game.white || 'White',
        elo: game.whiteElo,
        captured: material.whiteCaptured,
        adv: material.whiteAdv > 0 ? `+${material.whiteAdv}` : '',
        dotColor: '#F8FAFC',
      };

  const topEngineLine =
    matchingEval && matchingEval.lines[0]
      ? uciLineToSan(currentFen, matchingEval.lines[0].pv, 5)
      : '';

  return (
    <Modal
      visible={Boolean(game)}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        {/* 1. Lichess-Style Minimal Top Bar */}
        <View style={styles.topBar}>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            style={styles.topIconBtn}
            accessibilityLabel="Close analyzer"
          >
            <Ionicons name="arrow-back" size={23} color="#F8FAFC" />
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

          <Pressable
            onPress={() => setActiveSheet('tools')}
            hitSlop={12}
            style={styles.topIconBtn}
            accessibilityLabel="Board options"
          >
            <Ionicons name="ellipsis-horizontal" size={22} color="#E2E8F0" />
          </Pressable>
        </View>

        {/* 2. Single-Line Horizontal Scrolling Move Tape */}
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
                    </Pressable>
                  </React.Fragment>
                );
              })
            )}
          </ScrollView>
        </View>

        {/* 3. What-If Hypothetical Banner (shown when testing hypothetical moves) */}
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

        {/* 4. Main Non-Scrolling Centered Board Area */}
        <View style={styles.centerStage}>
          {/* Opponent Row */}
          <View style={styles.playerRow}>
            <View style={styles.playerLeft}>
              <View
                style={[
                  styles.playerDot,
                  { backgroundColor: topPlayer.dotColor },
                ]}
              />
              <Text style={styles.playerName} numberOfLines={1}>
                {topPlayer.name}
              </Text>
              {topPlayer.elo ? (
                <Text style={styles.playerElo}>{topPlayer.elo}</Text>
              ) : null}
            </View>
            <View style={styles.captureRow}>
              <Text style={styles.captureText} numberOfLines={1}>
                {topPlayer.captured.join('')}
              </Text>
              {topPlayer.adv ? (
                <Text style={styles.advText}>{topPlayer.adv}</Text>
              ) : null}
            </View>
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
            engineEnabled={engineEnabled}
            onSquarePress={handleSquarePress}
          />

          {/* Bottom Player Row */}
          <View style={styles.playerRow}>
            <View style={styles.playerLeft}>
              <View
                style={[
                  styles.playerDot,
                  { backgroundColor: bottomPlayer.dotColor },
                ]}
              />
              <Text style={styles.playerName} numberOfLines={1}>
                {bottomPlayer.name}
              </Text>
              {bottomPlayer.elo ? (
                <Text style={styles.playerElo}>{bottomPlayer.elo}</Text>
              ) : null}
            </View>
            <View style={styles.captureRow}>
              <Text style={styles.captureText} numberOfLines={1}>
                {bottomPlayer.captured.join('')}
              </Text>
              {bottomPlayer.adv ? (
                <Text style={styles.advText}>{bottomPlayer.adv}</Text>
              ) : null}
            </View>
          </View>

          {/* Compact 1-Line Live Engine Bar */}
          <Pressable
            onPress={() => setActiveSheet('engine')}
            style={styles.engineStrip}
          >
            <View style={styles.engineBadge}>
              <Text style={styles.engineBadgeText}>
                {!engineEnabled
                  ? 'OFF'
                  : matchingEval
                  ? formatEvalShort(matchingEval.scoreCp, matchingEval.mate)
                  : '…'}
              </Text>
            </View>
            <Text style={styles.engineBestText} numberOfLines={1}>
              {!engineEnabled
                ? 'Engine off · Tap any piece to test moves'
                : topEngineLine
                ? `Best: ${topEngineLine}`
                : 'Tap any piece to test a hypothetical move'}
            </Text>
            {matchingEval && matchingEval.depth > 0 ? (
              <Text style={styles.engineDepth}>d{matchingEval.depth}</Text>
            ) : null}
          </Pressable>
        </View>

        {/* 5. Fixed Lichess-Style Bottom 5-Icon Navigation Bar */}
        <View style={styles.bottomBar}>
          <Pressable
            onPress={() => setActiveSheet('moves')}
            style={styles.bottomBtn}
            accessibilityLabel="Move list"
          >
            <Ionicons name="menu" size={22} color="#CBD5E1" />
          </Pressable>
          <Pressable
            onPress={() => setActiveSheet('engine')}
            style={styles.bottomBtn}
            accessibilityLabel="Engine lines"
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
                    ? 'Move List'
                    : activeSheet === 'engine'
                    ? 'Stockfish Lines (Tap to test)'
                    : 'Analyzer Options'}
                </Text>
                <Pressable onPress={() => setActiveSheet(null)} hitSlop={10}>
                  <Ionicons name="close" size={22} color="#94A3B8" />
                </Pressable>
              </View>

              {activeSheet === 'moves' && (
                <ScrollView style={styles.sheetScroll}>
                  {Array.from(
                    { length: Math.ceil((plies.length - 1) / 2) },
                    (_, rowIdx) => {
                      const w = plies[rowIdx * 2 + 1];
                      const b = plies[rowIdx * 2 + 2];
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
                              !inExplore && ply === w.ply && styles.moveCellActive,
                            ]}
                          >
                            <Text style={styles.moveCellText}>{w.san}</Text>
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
                            </Pressable>
                          ) : (
                            <View style={styles.moveCell} />
                          )}
                        </View>
                      );
                    }
                  )}
                </ScrollView>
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

              {activeSheet === 'tools' && (
                <View style={styles.sheetBody}>
                  <Text style={styles.toolLabel}>Board Theme</Text>
                  <View style={styles.themeRow}>
                    {(['wood', 'slate', 'green'] as BoardThemeKey[]).map(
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
    backgroundColor: '#121210',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 6,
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
  tapeWrap: {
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
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tapeMoveBtnActive: {
    backgroundColor: 'rgba(251, 191, 36, 0.2)',
  },
  tapeMoveText: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontFamily: 'monospace',
  },
  tapeMoveTextActive: {
    color: '#FBBF24',
    fontWeight: '800',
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
    paddingVertical: 9,
  },
  playerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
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
  },
  captureText: {
    color: '#94A3B8',
    fontSize: 12,
  },
  advText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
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
    backgroundColor: 'rgba(30, 41, 59, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.14)',
  },
  engineBadge: {
    backgroundColor: '#E2E8F0',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    minWidth: 38,
    alignItems: 'center',
  },
  engineBadgeText: {
    color: '#0F172A',
    fontSize: 11,
    fontWeight: '800',
    fontFamily: 'monospace',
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
    borderTopColor: 'rgba(148, 163, 184, 0.12)',
    paddingVertical: 6,
    paddingHorizontal: 6,
    backgroundColor: '#121210',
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
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#161B22',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    padding: 18,
    maxHeight: '60%',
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
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  moveCellActive: {
    backgroundColor: 'rgba(251, 191, 36, 0.2)',
  },
  moveCellText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontFamily: 'monospace',
    fontWeight: '600',
  },
  engineLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.7)',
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
    backgroundColor: '#1E293B',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  themePillActive: {
    borderColor: '#34D399',
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  themePillText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  toolBtn: {
    backgroundColor: '#1E293B',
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
});
