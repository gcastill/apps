import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import {
  BoxParticle,
  BurstSpark,
  COLOR_PALETTE,
  ColorId,
  GameState,
  TUBE_CAPACITY,
  TubeState,
} from '../game/types';
import {
  BOARD_H,
  BOARD_W,
  computeTubeLayout,
  getLoopSvgPath,
  PIPE_INNER_STROKE,
  PIPE_OUTER_STROKE,
  sampleLoop,
  TUBE_BOTTOM_Y,
  TUBE_HEIGHT,
  TUBE_TOP_Y,
} from '../game/loopGeometry';

interface GameBoardProps {
  gameState: GameState;
  renderTick: number;
  onTapTube: (tubeId: number) => void;
}

const COLS = 5;
const ROWS = 20; // 5 x 20 = 100 tiny shipping crates per truck trailer!
const CHEVRON_COUNT = 12;
const CAB_HEIGHT = 36;

/**
 * Memoized Cargo Truck & Loading Bay.
 * When a truck reaches 100/100 crates of a single color, its headlights flare
 * and the entire truck drives downward out of its loading bay!
 */
const CargoTruckBay = React.memo(
  ({
    tube,
    tubeWidth,
    isIntroLevel,
    dispatchedCount,
  }: {
    tube: TubeState;
    tubeWidth: number;
    isIntroLevel: boolean;
    dispatchedCount: number;
    signature: string;
  }) => {
    const left = tube.portX - tubeWidth / 2;
    const innerPadX = 4;
    const innerPadBottom = 6;
    const innerPadTop = 8;
    const innerW = tubeWidth - innerPadX * 2;
    const innerH = TUBE_HEIGHT - innerPadTop - innerPadBottom;
    const cellW = innerW / COLS;
    const cellH = innerH / ROWS;
    const boxGap = 1.2;
    const boxW = Math.max(2, cellW - boxGap);
    const boxH = Math.max(2, cellH - boxGap);

    const isGated = tube.gate !== null && !tube.gateUnlocked;
    const gateColorTheme =
      isGated && tube.gate?.type === 'color'
        ? COLOR_PALETTE[tube.gate.requiredColor]
        : null;
    const gateAccent = gateColorTheme ? gateColorTheme.base : '#F59E0B';
    const remainingDispatches =
      isGated && tube.gate?.type === 'dispatches'
        ? Math.max(1, tube.gate.required - dispatchedCount)
        : 0;

    // Flatten trailer segments into up to 100 tiny cargo crates (front -> back)
    const boxes: Array<{ color: ColorId; hidden: boolean }> = [];
    const hiddenBands: Array<{ startIdx: number; endIdx: number }> = [];
    for (const seg of tube.segments) {
      const startIdx = boxes.length;
      const hidden = Boolean(seg.hidden);
      for (let k = 0; k < seg.count && boxes.length < TUBE_CAPACITY; k++) {
        boxes.push({ color: seg.color, hidden });
      }
      if (hidden && boxes.length > startIdx) {
        hiddenBands.push({ startIdx, endIdx: boxes.length });
      }
    }

    const topColor =
      tube.segments.length > 0
        ? tube.segments[tube.segments.length - 1].color
        : null;
    const accentColor = isGated
      ? gateAccent
      : topColor
      ? COLOR_PALETTE[topColor].base
      : tube.intakeOpen
      ? '#34D399'
      : '#475569';

    // Smooth accelerating exit animation downward off the loading dock
    const exitOffsetY =
      tube.locked && tube.exitProgress > 0
        ? tube.exitProgress * tube.exitProgress * 340
        : 0;
    const truckHasExited = tube.locked && tube.exitProgress >= 1;

    const cabTop = TUBE_BOTTOM_Y + 3;
    const cabW = Math.max(22, tubeWidth - 4);
    const cabLeft = tube.portX - cabW / 2;
    const wheelW = 3.2;
    const wheelH = 14;

    return (
      <G>
        {/* Static Loading Bay Floor Outline (revealed once full truck drives out!) */}
        <Rect
          x={left - 2}
          y={TUBE_TOP_Y - 2}
          width={tubeWidth + 4}
          height={TUBE_HEIGHT + CAB_HEIGHT + 10}
          rx={8}
          fill={tube.locked ? 'rgba(16, 185, 129, 0.06)' : 'rgba(15, 23, 42, 0.35)'}
          stroke={
            tube.locked
              ? 'rgba(52, 211, 153, 0.35)'
              : 'rgba(148, 163, 184, 0.16)'
          }
          strokeWidth={1.2}
          strokeDasharray="4 4"
        />

        {/* Bay floor stencil visible once the truck drives away */}
        {tube.locked && tube.exitProgress > 0.15 && (
          <G opacity={Math.min(1, tube.exitProgress * 1.4)}>
            <Circle
              cx={tube.portX}
              cy={TUBE_TOP_Y + TUBE_HEIGHT / 2 - 10}
              r={12}
              fill="rgba(16, 185, 129, 0.2)"
              stroke="#34D399"
              strokeWidth={1.4}
            />
            <SvgText
              x={tube.portX}
              y={TUBE_TOP_Y + TUBE_HEIGHT / 2 - 6}
              fontSize={12}
              fontWeight="900"
              fill="#6EE7B7"
              textAnchor="middle"
            >
              ✓
            </SvgText>
            <SvgText
              x={tube.portX}
              y={TUBE_TOP_Y + TUBE_HEIGHT / 2 + 16}
              fontSize={tubeWidth < 38 ? 6.5 : 7.5}
              fontWeight="800"
              letterSpacing={0.6}
              fill="#6EE7B7"
              textAnchor="middle"
            >
              SENT
            </SvgText>
          </G>
        )}

        {/* Overhead Loading Chute connecting rotating conveyor to bay */}
        <Rect
          x={tube.portX - 8}
          y={tube.portY + PIPE_INNER_STROKE / 2 - 4}
          width={16}
          height={TUBE_TOP_Y - (tube.portY + PIPE_INNER_STROKE / 2) + 6}
          fill={
            tube.intakeOpen
              ? 'rgba(52, 211, 153, 0.22)'
              : 'rgba(148, 163, 184, 0.12)'
          }
          stroke={
            tube.intakeOpen ? '#34D399' : 'rgba(148, 163, 184, 0.28)'
          }
          strokeWidth={1.2}
        />

        {/* Bay intake gate indicator for empty standby trucks */}
        {tube.startedEmpty && tube.totalCount === 0 && !tube.locked && (
          <G>
            <Circle
              cx={tube.portX}
              cy={TUBE_TOP_Y - 13}
              r={tube.intakeOpen ? 7.5 : 5.5}
              fill={tube.intakeOpen ? '#10B981' : '#1E293B'}
              stroke={tube.intakeOpen ? '#6EE7B7' : '#64748B'}
              strokeWidth={1.5}
            />
            {tube.intakeOpen ? (
              <Polygon
                points={`${tube.portX - 3.5},${TUBE_TOP_Y - 15} ${tube.portX + 3.5},${TUBE_TOP_Y - 15} ${tube.portX},${TUBE_TOP_Y - 9.5}`}
                fill="#022C22"
              />
            ) : (
              <Rect
                x={tube.portX - 3}
                y={TUBE_TOP_Y - 14}
                width={6}
                height={2}
                rx={1}
                fill="#94A3B8"
              />
            )}
          </G>
        )}

        {/* THE CARGO TRUCK (translates downward when driving out!) */}
        {!truckHasExited && (
          <G transform={`translate(0, ${exitOffsetY.toFixed(1)})`}>
            {/* Tires along trailer & cab sides */}
            {[TUBE_TOP_Y + 24, TUBE_BOTTOM_Y - 34, cabTop + 10].map(
              (wy, wIdx) => (
                <G key={wIdx}>
                  <Rect
                    x={left - wheelW + 0.5}
                    y={wy}
                    width={wheelW}
                    height={wheelH}
                    rx={1.5}
                    fill="#090D16"
                    stroke="#475569"
                    strokeWidth={0.7}
                  />
                  <Rect
                    x={left + tubeWidth - 0.5}
                    y={wy}
                    width={wheelW}
                    height={wheelH}
                    rx={1.5}
                    fill="#090D16"
                    stroke="#475569"
                    strokeWidth={0.7}
                  />
                </G>
              )
            )}

            {/* Outer glow when truck is full (sealed) or bay armed */}
            {(tube.locked || tube.intakeOpen) && (
              <Rect
                x={left - 3}
                y={TUBE_TOP_Y - 3}
                width={tubeWidth + 6}
                height={TUBE_HEIGHT + CAB_HEIGHT + 9}
                rx={10}
                fill="none"
                stroke={tube.locked ? accentColor : '#34D399'}
                strokeWidth={2.4}
                strokeOpacity={0.6}
              />
            )}

            {/* Cargo Trailer Bed */}
            <Rect
              x={left}
              y={TUBE_TOP_Y}
              width={tubeWidth}
              height={TUBE_HEIGHT}
              rx={7}
              fill="url(#trailerBed)"
              stroke={
                tube.locked
                  ? accentColor
                  : isGated
                  ? gateAccent
                  : tube.intakeOpen
                  ? '#34D399'
                  : 'rgba(203, 213, 225, 0.42)'
              }
              strokeWidth={tube.locked || tube.intakeOpen || isGated ? 2 : 1.5}
            />

            {/* Subtle 25/50/75% cargo load markings */}
            {[0.25, 0.5, 0.75].map((ratio) => {
              const y = TUBE_BOTTOM_Y - innerPadBottom - innerH * ratio;
              return (
                <Rect
                  key={ratio}
                  x={left + 2}
                  y={y}
                  width={4}
                  height={1}
                  fill="rgba(226, 232, 240, 0.22)"
                />
              );
            })}

            {/* 100 Tiny Cargo Crates Grid (5 columns x 20 rows, packed front-to-back) */}
            {boxes.map((box, idx) => {
              const row = Math.floor(idx / COLS);
              const col = idx % COLS;
              const bx = left + innerPadX + col * cellW + boxGap / 2;
              const by =
                TUBE_BOTTOM_Y - innerPadBottom - (row + 1) * cellH + boxGap / 2;
              if (box.hidden) {
                const mysteryFill =
                  (row + col) % 2 === 0 ? '#1E293B' : '#283548';
                return (
                  <Rect
                    key={idx}
                    x={bx}
                    y={by}
                    width={boxW}
                    height={boxH}
                    rx={1.4}
                    fill={mysteryFill}
                    stroke="#3B4D66"
                    strokeWidth={0.45}
                  />
                );
              }
              const theme = COLOR_PALETTE[box.color];
              const shade = (row + col) % 3 === 0 ? theme.light : theme.base;
              return (
                <Rect
                  key={idx}
                  x={bx}
                  y={by}
                  width={boxW}
                  height={boxH}
                  rx={1.4}
                  fill={shade}
                  stroke={theme.dark}
                  strokeWidth={0.45}
                />
              );
            })}

            {/* Mystery tarp `?` labels over each hidden segment band */}
            {!isGated &&
              hiddenBands.map((band, bIdx) => {
                const midIdx = Math.floor((band.startIdx + band.endIdx - 1) / 2);
                const midRow = Math.floor(midIdx / COLS);
                const cy =
                  TUBE_BOTTOM_Y - innerPadBottom - (midRow + 0.5) * cellH;
                return (
                  <SvgText
                    key={`m-${bIdx}`}
                    x={tube.portX}
                    y={cy + 3.5}
                    fontSize={tubeWidth < 36 ? 9 : 10.5}
                    fontWeight="900"
                    fill="rgba(148, 163, 184, 0.85)"
                    textAnchor="middle"
                  >
                    ?
                  </SvgText>
                );
              })}

            {/* Holding-bay / color-gated shutter overlay */}
            {isGated && (
              <G>
                <Rect
                  x={left + 1}
                  y={TUBE_TOP_Y + 1}
                  width={tubeWidth - 2}
                  height={TUBE_HEIGHT - 2}
                  rx={6}
                  fill="rgba(8, 12, 24, 0.58)"
                />
                {/* Shuttered chute gate bar at top */}
                <Rect
                  x={left - 2}
                  y={TUBE_TOP_Y - 4}
                  width={tubeWidth + 4}
                  height={7}
                  rx={3}
                  fill={gateAccent}
                  stroke="#0B1020"
                  strokeWidth={1}
                />
                {/* Centered lock medallion */}
                <Circle
                  cx={tube.portX}
                  cy={TUBE_TOP_Y + TUBE_HEIGHT / 2}
                  r={tubeWidth < 36 ? 12 : 14}
                  fill="#0B1020"
                  stroke={gateAccent}
                  strokeWidth={2.2}
                />
                {/* Padlock shackle above badge */}
                <Path
                  d={`M ${tube.portX - 4.5} ${TUBE_TOP_Y + TUBE_HEIGHT / 2 - (tubeWidth < 36 ? 11 : 13)} A 4.5 5 0 0 1 ${tube.portX + 4.5} ${TUBE_TOP_Y + TUBE_HEIGHT / 2 - (tubeWidth < 36 ? 11 : 13)}`}
                  fill="none"
                  stroke={gateAccent}
                  strokeWidth={2}
                />
                {gateColorTheme ? (
                  <Circle
                    cx={tube.portX}
                    cy={TUBE_TOP_Y + TUBE_HEIGHT / 2}
                    r={tubeWidth < 36 ? 6.5 : 7.5}
                    fill={gateColorTheme.base}
                    stroke="#FFFFFF"
                    strokeWidth={1.2}
                  />
                ) : (
                  <SvgText
                    x={tube.portX}
                    y={TUBE_TOP_Y + TUBE_HEIGHT / 2 + 4.5}
                    fontSize={tubeWidth < 36 ? 12 : 13.5}
                    fontWeight="900"
                    fill="#FDE68A"
                    textAnchor="middle"
                  >
                    {remainingDispatches}
                  </SvgText>
                )}
              </G>
            )}

            {/* Trailer rear loading dock bar / doors */}
            <Rect
              x={left - 1.5}
              y={TUBE_TOP_Y - 2.5}
              width={tubeWidth + 3}
              height={5.5}
              rx={2.5}
              fill={tube.locked ? accentColor : '#475569'}
              stroke={tube.locked ? '#FFFFFF' : 'rgba(226, 232, 240, 0.4)'}
              strokeWidth={0.8}
            />

            {/* Hitch connecting trailer to cab */}
            <Rect
              x={tube.portX - 5}
              y={TUBE_BOTTOM_Y - 1}
              width={10}
              height={5}
              fill="#334155"
            />

            {/* Front Truck Cab */}
            <Rect
              x={cabLeft}
              y={cabTop}
              width={cabW}
              height={CAB_HEIGHT}
              rx={8}
              fill={tube.locked ? accentColor : '#334155'}
              stroke={
                tube.locked
                  ? '#FFFFFF'
                  : tube.intakeOpen
                  ? '#34D399'
                  : '#64748B'
              }
              strokeWidth={1.3}
            />

            {/* Cab roof highlight */}
            <Rect
              x={cabLeft + 4}
              y={cabTop + 3}
              width={cabW - 8}
              height={10}
              rx={3}
              fill={tube.locked ? 'rgba(255,255,255,0.28)' : '#475569'}
            />

            {/* Front Windshield */}
            <Rect
              x={cabLeft + 3.5}
              y={cabTop + 16}
              width={cabW - 7}
              height={9.5}
              rx={3}
              fill="#0F172A"
              stroke="rgba(125, 211, 252, 0.5)"
              strokeWidth={0.9}
            />

            {/* Headlights (glow bright warm yellow when driving out!) */}
            <Rect
              x={cabLeft + 3}
              y={cabTop + CAB_HEIGHT - 4.5}
              width={5.5}
              height={3.2}
              rx={1.2}
              fill={tube.locked ? '#FEF08A' : '#CBD5E1'}
            />
            <Rect
              x={cabLeft + cabW - 8.5}
              y={cabTop + CAB_HEIGHT - 4.5}
              width={5.5}
              height={3.2}
              rx={1.2}
              fill={tube.locked ? '#FEF08A' : '#CBD5E1'}
            />

            {/* Headlight beams when full truck is departing! */}
            {tube.locked && (
              <G opacity={0.45}>
                <Polygon
                  points={`${cabLeft + 3},${cabTop + CAB_HEIGHT} ${cabLeft + 8.5},${cabTop + CAB_HEIGHT} ${cabLeft + 13},${cabTop + CAB_HEIGHT + 28} ${cabLeft - 2},${cabTop + CAB_HEIGHT + 28}`}
                  fill="#FEF08A"
                />
                <Polygon
                  points={`${cabLeft + cabW - 8.5},${cabTop + CAB_HEIGHT} ${cabLeft + cabW - 3},${cabTop + CAB_HEIGHT} ${cabLeft + cabW + 2},${cabTop + CAB_HEIGHT + 28} ${cabLeft + cabW - 13},${cabTop + CAB_HEIGHT + 28}`}
                  fill="#FEF08A"
                />
              </G>
            )}

            {/* Empty standby truck prompt inside trailer */}
            {tube.startedEmpty && tube.totalCount === 0 && !tube.locked && (
              <G>
                <SvgText
                  x={tube.portX}
                  y={TUBE_TOP_Y + TUBE_HEIGHT / 2 - 4}
                  fontSize={tubeWidth < 38 ? 7 : 8}
                  fontWeight="800"
                  fill={tube.intakeOpen ? '#6EE7B7' : 'rgba(148, 163, 184, 0.72)'}
                  textAnchor="middle"
                >
                  {tube.intakeOpen ? 'OPEN' : isIntroLevel ? 'TAP TO' : 'EMPTY'}
                </SvgText>
                {!tube.intakeOpen && isIntroLevel && (
                  <SvgText
                    x={tube.portX}
                    y={TUBE_TOP_Y + TUBE_HEIGHT / 2 + 8}
                    fontSize={tubeWidth < 38 ? 7 : 8}
                    fontWeight="800"
                    fill="rgba(148, 163, 184, 0.72)"
                    textAnchor="middle"
                  >
                    OPEN
                  </SvgText>
                )}
              </G>
            )}

            {/* Full / Sealed checkmark badge riding on the departing trailer */}
            {tube.locked && (
              <G>
                <Circle
                  cx={tube.portX}
                  cy={TUBE_TOP_Y + 18}
                  r={9.5}
                  fill="#0B1020"
                  stroke="#FFFFFF"
                  strokeWidth={1.6}
                />
                <SvgText
                  x={tube.portX}
                  y={TUBE_TOP_Y + 22}
                  fontSize={11}
                  fontWeight="900"
                  fill="#6EE7B7"
                  textAnchor="middle"
                >
                  ✓
                </SvgText>
              </G>
            )}
          </G>
        )}

        {/* Bay capacity / status readout on the loading dock apron */}
        <SvgText
          x={tube.portX}
          y={TUBE_BOTTOM_Y + CAB_HEIGHT + 22}
          fontSize={isGated && tubeWidth < 36 ? 7.5 : 9.5}
          fontWeight="800"
          fill={
            tube.locked
              ? '#6EE7B7'
              : isGated
              ? gateAccent
              : tube.intakeOpen
              ? '#34D399'
              : 'rgba(148, 163, 184, 0.85)'
          }
          textAnchor="middle"
        >
          {tube.locked
            ? 'SENT ✓'
            : isGated
            ? gateColorTheme
              ? 'WAIT'
              : `HOLD ${remainingDispatches}`
            : `${tube.totalCount}`}
        </SvgText>
      </G>
    );
  },
  (prev, next) =>
    prev.signature === next.signature &&
    prev.tubeWidth === next.tubeWidth &&
    prev.isIntroLevel === next.isIntroLevel
);

function ParticleLayer({
  particles,
  sparks,
}: {
  particles: BoxParticle[];
  sparks: BurstSpark[];
}) {
  return (
    <G>
      {particles.map((p) => {
        if (p.phase === 'launching' && p.delay > 0) return null;
        const theme = COLOR_PALETTE[p.color];
        const size = p.phase === 'orbiting' ? 6.2 : 5.8;
        const half = size / 2;
        return (
          <Rect
            key={p.id}
            x={p.x - half}
            y={p.y - half}
            width={size}
            height={size}
            rx={1.5}
            fill={theme.base}
            stroke={theme.light}
            strokeWidth={0.8}
            transform={`rotate(${p.rotation.toFixed(0)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
          />
        );
      })}

      {sparks.map((sp) => {
        const opacity = Math.max(0, 1 - sp.life / sp.maxLife);
        return (
          <Rect
            key={sp.id}
            x={sp.x - sp.size / 2}
            y={sp.y - sp.size / 2}
            width={sp.size}
            height={sp.size}
            rx={1}
            fill={sp.color}
            opacity={opacity}
          />
        );
      })}
    </G>
  );
}

export const GameBoard: React.FC<GameBoardProps> = ({
  gameState,
  onTapTube,
}) => {
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });

  const onContainerLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setBoxSize((prev) =>
        Math.abs(prev.w - width) > 1 || Math.abs(prev.h - height) > 1
          ? { w: width, h: height }
          : prev
      );
    }
  };

  // Fit the BOARD_W x BOARD_H canvas cleanly to fill the full available
  // viewport on both phones and large tablets without clipping.
  const fittedSize = useMemo(() => {
    if (boxSize.w <= 0 || boxSize.h <= 0) {
      return null;
    }
    const scale = Math.min(boxSize.w / BOARD_W, boxSize.h / BOARD_H);
    return {
      width: Math.floor(BOARD_W * scale),
      height: Math.floor(BOARD_H * scale),
    };
  }, [boxSize.h, boxSize.w]);

  const loopPath = useMemo(() => getLoopSvgPath(), []);
  const layout = useMemo(
    () => computeTubeLayout(gameState.tubes.length),
    [gameState.tubes.length]
  );

  // Animated conveyor flow chevrons around the overhead track
  const chevrons = [];
  for (let i = 0; i < CHEVRON_COUNT; i++) {
    const s = (i / CHEVRON_COUNT + gameState.chevronPhase) % 1;
    const sample = sampleLoop(s);
    const rot =
      gameState.pipeDirection === 1 ? sample.angleDeg : sample.angleDeg + 180;
    chevrons.push(
      <Polygon
        key={i}
        points="-4,-3.5 4,0 -4,3.5 -1.5,0"
        fill="rgba(148, 163, 184, 0.34)"
        transform={`translate(${sample.x.toFixed(1)}, ${sample.y.toFixed(1)}) rotate(${rot.toFixed(1)})`}
      />
    );
  }

  return (
    <View style={styles.container} onLayout={onContainerLayout}>
      <View
        style={[
          styles.svgWrapper,
          fittedSize
            ? { width: fittedSize.width, height: fittedSize.height }
            : styles.svgWrapperFallback,
        ]}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
          preserveAspectRatio="xMidYMid meet"
        >
          <Defs>
            <LinearGradient id="trailerBed" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#1E293B" stopOpacity="0.92" />
              <Stop offset="0.5" stopColor="#0F172A" stopOpacity="0.82" />
              <Stop offset="1" stopColor="#1E293B" stopOpacity="0.92" />
            </LinearGradient>
            <LinearGradient id="pipeOuter" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#334155" stopOpacity="0.92" />
              <Stop offset="0.5" stopColor="#1E293B" stopOpacity="0.96" />
              <Stop offset="1" stopColor="#0F172A" stopOpacity="0.96" />
            </LinearGradient>
          </Defs>

          {/* Subtle exit road line at bottom of loading yard */}
          <Line
            x1={14}
            y1={TUBE_BOTTOM_Y + CAB_HEIGHT + 34}
            x2={BOARD_W - 14}
            y2={TUBE_BOTTOM_Y + CAB_HEIGHT + 34}
            stroke="rgba(251, 191, 36, 0.25)"
            strokeWidth={1.5}
            strokeDasharray="10 8"
          />

          {/* Cargo Truck Loading Bays */}
          {gameState.tubes.map((tube) => {
            const exitStep = Math.round(tube.exitProgress * 100);
            const dispatchedCount = gameState.dispatchOrder.length;
            const gateKey = tube.gate
              ? `${tube.gateUnlocked ? 'U' : 'G'}:${
                  tube.gate.type === 'dispatches'
                    ? `${tube.gate.required}-${dispatchedCount}`
                    : tube.gate.requiredColor
                }`
              : 'N';
            const sig = `${tube.totalCount}|${tube.intakeOpen ? 1 : 0}|${tube.locked ? 1 : 0}|${exitStep}|${gateKey}|${tube.segments
              .map((s) => `${s.color}:${s.count}${s.hidden ? '?' : ''}`)
              .join(',')}`;
            return (
              <CargoTruckBay
                key={tube.id}
                tube={tube}
                tubeWidth={layout.tubeWidth}
                isIntroLevel={gameState.level === 1}
                dispatchedCount={dispatchedCount}
                signature={sig}
              />
            );
          })}

          {/* Overhead Rotating Conveyor Outer Track */}
          <Path
            d={loopPath}
            fill="none"
            stroke="url(#pipeOuter)"
            strokeWidth={PIPE_OUTER_STROKE}
            strokeLinejoin="round"
          />
          <Path
            d={loopPath}
            fill="none"
            stroke="rgba(148, 163, 184, 0.35)"
            strokeWidth={PIPE_OUTER_STROKE + 2}
            strokeOpacity={0.35}
          />
          {/* Conveyor Inner Channel */}
          <Path
            d={loopPath}
            fill="none"
            stroke="#090E1A"
            strokeWidth={PIPE_INNER_STROKE}
            strokeLinejoin="round"
          />

          {/* Animated Conveyor Chevrons */}
          <G>{chevrons}</G>

          {/* Center label inside the overhead conveyor loop */}
          <SvgText
            x={BOARD_W / 2}
            y={66}
            fontSize={9.5}
            fontWeight="800"
            letterSpacing={1.4}
            fill="rgba(148, 163, 184, 0.7)"
            textAnchor="middle"
          >
            CARGO CONVEYOR
          </SvgText>
          <SvgText
            x={BOARD_W / 2}
            y={80}
            fontSize={9.5}
            fontWeight="700"
            fill="rgba(56, 189, 248, 0.85)"
            textAnchor="middle"
          >
            FLOW ⟶
          </SvgText>

          {/* Dynamic Moving Crates & Exhaust / Celebration Sparks */}
          <ParticleLayer
            particles={gameState.particles}
            sparks={gameState.sparks}
          />
        </Svg>

        {/* Responsive Touch Targets aligned directly over each truck bay */}
        <View style={styles.touchLayer} pointerEvents="box-none">
          {gameState.tubes.map((tube) => {
            const leftPct =
              ((tube.portX - layout.tubeWidth / 2 - 4) / BOARD_W) * 100;
            const widthPct = ((layout.tubeWidth + 8) / BOARD_W) * 100;
            const topPct = ((TUBE_TOP_Y - 20) / BOARD_H) * 100;
            const heightPct =
              ((TUBE_HEIGHT + CAB_HEIGHT + 40) / BOARD_H) * 100;
            return (
              <Pressable
                key={tube.id}
                onPress={() => onTapTube(tube.id)}
                accessibilityRole="button"
                accessibilityLabel={`Cargo truck ${tube.id + 1}, ${tube.totalCount} crates`}
                style={({ pressed }) => [
                  styles.tubeHitbox,
                  {
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    top: `${topPct}%`,
                    height: `${heightPct}%`,
                    opacity: pressed && !tube.locked ? 0.16 : 0,
                  },
                ]}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  svgWrapper: {
    position: 'relative',
  },
  svgWrapperFallback: {
    width: '100%',
    maxWidth: 460,
    aspectRatio: BOARD_W / BOARD_H,
  },
  touchLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  tubeHitbox: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
  },
});
