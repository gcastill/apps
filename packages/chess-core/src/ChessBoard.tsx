import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Image,
  type ImageSourcePropType,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Chess, type Square } from 'chess.js';
import type {
  BoardEvalData,
  BoardThemeKey,
  SquareHighlightKind,
} from './types';

export interface ChessBoardProps {
  fen: string;
  flipped: boolean;
  theme?: BoardThemeKey;
  lastMove?: { from: string; to: string } | null;
  selectedSquare?: string | null;
  legalDestinations?: string[];
  squareHighlights?: Partial<Record<string, SquareHighlightKind>>;
  evalData?: BoardEvalData | null;
  baselineEval?: BoardEvalData | null;
  engineEnabled?: boolean;
  showEvalBar?: boolean;
  bestMoveUci?: string | null;
  maxBoardSize?: number;
  horizontalPadding?: number;
  onSquarePress: (square: string) => void;
}

export const BOARD_THEMES: Record<
  BoardThemeKey,
  { light: string; dark: string; lightCoord: string; darkCoord: string }
> = {
  wood: {
    light: '#F0D9B5',
    dark: '#B58863',
    lightCoord: '#B58863',
    darkCoord: '#F0D9B5',
  },
  slate: {
    light: '#DCDDE0',
    dark: '#5A606B',
    lightCoord: '#4B5563',
    darkCoord: '#E2E8F0',
  },
  green: {
    light: '#EEEED2',
    dark: '#769656',
    lightCoord: '#546E38',
    darkCoord: '#EEEED2',
  },
};

// Official Cburnett chess pieces matching Chessground on web
const PIECE_IMAGES: Record<string, ImageSourcePropType> = {
  wp: require('../assets/pieces/wp.png'),
  wn: require('../assets/pieces/wn.png'),
  wb: require('../assets/pieces/wb.png'),
  wr: require('../assets/pieces/wr.png'),
  wq: require('../assets/pieces/wq.png'),
  wk: require('../assets/pieces/wk.png'),
  bp: require('../assets/pieces/bp.png'),
  bn: require('../assets/pieces/bn.png'),
  bb: require('../assets/pieces/bb.png'),
  br: require('../assets/pieces/br.png'),
  bq: require('../assets/pieces/bq.png'),
  bk: require('../assets/pieces/bk.png'),
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export function evalToWhitePercent(
  scoreCp: number | null,
  mate: number | null
): number {
  if (mate !== null) {
    return mate > 0 ? 98 : 2;
  }
  if (scoreCp === null) return 50;
  // Smooth logistic curve matching Lichess/Stockfish eval bar feel
  const clamped = Math.max(-1200, Math.min(1200, scoreCp));
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
  return Math.max(4, Math.min(96, pct));
}

export function formatEvalShort(
  scoreCp: number | null,
  mate: number | null
): string {
  if (mate !== null) {
    return `${mate > 0 ? '+' : '-'}M${Math.abs(mate)}`;
  }
  if (scoreCp === null) return '0.0';
  const pawns = scoreCp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  flipped,
  theme = 'green',
  lastMove = null,
  selectedSquare = null,
  legalDestinations = [],
  squareHighlights,
  evalData = null,
  baselineEval = null,
  engineEnabled = false,
  showEvalBar = true,
  maxBoardSize = 640,
  horizontalPadding = 0,
  onSquarePress,
}) => {
  const { width: screenWidth } = useWindowDimensions();
  const evalBarWidth = showEvalBar ? 18 : 0;
  const boardSize = Math.max(
    240,
    Math.min(screenWidth - horizontalPadding - evalBarWidth, maxBoardSize)
  );
  const sqSize = boardSize / 8;

  const palette = BOARD_THEMES[theme] || BOARD_THEMES.green;
  const legalSet = useMemo(
    () => new Set(legalDestinations),
    [legalDestinations]
  );

  const { boardGrid, checkedKingSq } = useMemo(() => {
    const chess = new Chess();
    try {
      chess.load(fen);
    } catch {
      // keep default start position
    }
    const grid = chess.board();
    let kingSq: string | null = null;
    if (chess.inCheck()) {
      const turn = chess.turn();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const piece = grid[r][c];
          if (piece && piece.type === 'k' && piece.color === turn) {
            kingSq = `${FILES[c]}${RANKS[r]}`;
          }
        }
      }
    }
    return { boardGrid: grid, checkedKingSq: kingSq };
  }, [fen]);

  // Smooth animated eval bar height
  const targetWhitePct =
    showEvalBar && engineEnabled && evalData
      ? evalToWhitePercent(evalData.scoreCp, evalData.mate)
      : 50;
  const evalAnim = useRef(new Animated.Value(targetWhitePct)).current;

  useEffect(() => {
    if (!showEvalBar) return;
    Animated.timing(evalAnim, {
      toValue: targetWhitePct,
      duration: 240,
      useNativeDriver: false,
    }).start();
  }, [evalAnim, targetWhitePct, showEvalBar]);

  const evalHeightInterpolated = evalAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const baselinePct =
    showEvalBar && engineEnabled && baselineEval
      ? evalToWhitePercent(baselineEval.scoreCp, baselineEval.mate)
      : null;

  const evalLabel =
    !showEvalBar || !engineEnabled
      ? ''
      : evalData
      ? formatEvalShort(evalData.scoreCp, evalData.mate)
      : '…';
  const whiteAhead = evalData
    ? evalData.mate !== null
      ? evalData.mate > 0
      : (evalData.scoreCp ?? 0) >= 0
    : true;
  const showEvalOnBottom =
    (whiteAhead && !flipped) || (!whiteAhead && flipped);

  const rowIndices = flipped
    ? [7, 6, 5, 4, 3, 2, 1, 0]
    : [0, 1, 2, 3, 4, 5, 6, 7];
  const colIndices = flipped
    ? [7, 6, 5, 4, 3, 2, 1, 0]
    : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <View style={[styles.row, { width: boardSize + evalBarWidth }]}>
      {showEvalBar ? (
        <View
          style={[
            styles.evalBar,
            {
              width: evalBarWidth,
              height: boardSize,
              justifyContent: flipped ? 'flex-start' : 'flex-end',
            },
          ]}
        >
          <Animated.View
            style={[styles.evalWhite, { height: evalHeightInterpolated }]}
          />
          {baselinePct !== null && (
            <View
              pointerEvents="none"
              style={[
                styles.baselineTick,
                flipped
                  ? { top: `${baselinePct.toFixed(1)}%` }
                  : { bottom: `${baselinePct.toFixed(1)}%` },
              ]}
            />
          )}
          {!showEvalOnBottom && evalLabel ? (
            <Text
              style={[styles.evalText, styles.evalTextTop]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {evalLabel}
            </Text>
          ) : null}
          {showEvalOnBottom && evalLabel ? (
            <Text
              style={[styles.evalText, styles.evalTextBottom]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {evalLabel}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={{ width: boardSize, height: boardSize }}>
        {rowIndices.map((r, visualRow) => (
          <View key={r} style={styles.boardRow}>
            {colIndices.map((c, visualCol) => {
              const sq = `${FILES[c]}${RANKS[r]}` as Square;
              const isLight = (r + c) % 2 === 0;
              const piece = boardGrid[r][c];
              const isSelected = selectedSquare === sq;
              const highlight = squareHighlights?.[sq];
              const isLast =
                lastMove !== null &&
                (lastMove.from === sq || lastMove.to === sq);
              const isLegal = legalSet.has(sq);
              const isChecked = checkedKingSq === sq;

              let bg = isLight ? palette.light : palette.dark;
              if (isSelected || highlight === 'selected') {
                bg = '#10B981';
              } else if (highlight === 'correct') {
                bg = '#16A34A';
              } else if (highlight === 'wrong') {
                bg = '#DC2626';
              } else if (highlight === 'solution') {
                bg = '#D97706';
              } else if (highlight === 'hint') {
                bg = '#2563EB';
              }

              const showRank = visualCol === 7;
              const showFile = visualRow === 7;
              const coordColor =
                isSelected || highlight
                  ? '#F8FAFC'
                  : isLight
                  ? palette.lightCoord
                  : palette.darkCoord;

              return (
                <Pressable
                  key={sq}
                  onPress={() => onSquarePress(sq)}
                  style={[
                    styles.square,
                    { width: sqSize, height: sqSize, backgroundColor: bg },
                  ]}
                >
                  {isLast && !isSelected && !highlight && (
                    <View style={styles.lastMoveOverlay} />
                  )}
                  {isChecked && <View style={styles.checkGlow} />}

                  {piece ? (
                    <Image
                      source={PIECE_IMAGES[`${piece.color}${piece.type}`]}
                      style={{
                        width: sqSize * 0.92,
                        height: sqSize * 0.92,
                      }}
                      resizeMode="contain"
                    />
                  ) : null}

                  {isLegal && !piece && (
                    <View
                      style={[
                        styles.legalDot,
                        {
                          width: sqSize * 0.28,
                          height: sqSize * 0.28,
                          borderRadius: sqSize * 0.14,
                        },
                      ]}
                    />
                  )}
                  {isLegal && piece && (
                    <View
                      style={[
                        styles.captureRing,
                        {
                          width: sqSize * 0.88,
                          height: sqSize * 0.88,
                          borderRadius: sqSize * 0.44,
                          borderWidth: Math.max(3, sqSize * 0.08),
                        },
                      ]}
                    />
                  )}

                  {showRank && (
                    <Text style={[styles.coordRank, { color: coordColor }]}>
                      {RANKS[r]}
                    </Text>
                  )}
                  {showFile && (
                    <Text style={[styles.coordFile, { color: coordColor }]}>
                      {FILES[c]}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
};

// Backwards-compatible alias for chess-stats-hub
export const NativeChessBoard = ChessBoard;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignSelf: 'center',
  },
  evalBar: {
    backgroundColor: '#111822',
    overflow: 'hidden',
    position: 'relative',
    borderRightWidth: 1,
    borderRightColor: '#1E293B',
  },
  evalWhite: {
    width: '100%',
    backgroundColor: '#F1F5F9',
  },
  baselineTick: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2.5,
    backgroundColor: '#F59E0B',
    zIndex: 10,
  },
  evalText: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: 7.5,
    fontWeight: '800',
    zIndex: 12,
  },
  evalTextTop: {
    top: 3,
    color: '#E2E8F0',
  },
  evalTextBottom: {
    bottom: 3,
    color: '#0F172A',
  },
  boardRow: {
    flexDirection: 'row',
  },
  square: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  lastMoveOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(16, 185, 129, 0.28)',
    borderWidth: 2,
    borderColor: '#34D399',
  },
  checkGlow: {
    position: 'absolute',
    top: 2,
    left: 2,
    right: 2,
    bottom: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(239, 68, 68, 0.58)',
  },
  legalDot: {
    position: 'absolute',
    backgroundColor: 'rgba(15, 23, 42, 0.28)',
  },
  captureRing: {
    position: 'absolute',
    borderColor: 'rgba(15, 23, 42, 0.32)',
  },
  coordRank: {
    position: 'absolute',
    top: 2,
    right: 2.5,
    fontSize: 9,
    fontWeight: '700',
  },
  coordFile: {
    position: 'absolute',
    bottom: 1.5,
    left: 2.5,
    fontSize: 9,
    fontWeight: '700',
  },
});
