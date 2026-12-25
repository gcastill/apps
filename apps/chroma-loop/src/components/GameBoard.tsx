import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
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
const ROWS = 20; // 5 x 20 = 100 tiny boxes per tube!
const CHEVRON_COUNT = 12;

/**
 * Memoized tube interior rendering up to 100 distinct tiny boxes (5 cols x 20 rows).
 * Re-renders only when the tube's segment contents or lock/intake state changes.
 */
const SettledTubeView = React.memo(
  ({
    tube,
    tubeWidth,
    isIntroLevel,
  }: {
    tube: TubeState;
    tubeWidth: number;
    isIntroLevel: boolean;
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

    // Flatten tube segments into an ordered list of up to 100 box colors (bottom -> top)
    const boxColors: ColorId[] = [];
    for (const seg of tube.segments) {
      for (let k = 0; k < seg.count && boxColors.length < TUBE_CAPACITY; k++) {
        boxColors.push(seg.color);
      }
    }

    const topColor =
      tube.segments.length > 0
        ? tube.segments[tube.segments.length - 1].color
        : null;
    const accentColor = topColor
      ? COLOR_PALETTE[topColor].base
      : tube.intakeOpen
      ? '#34D399'
      : '#475569';

    return (
      <G>
        {/* Vertical transparent chute connecting rotating pipe bottom to tube mouth */}
        <Rect
          x={tube.portX - 8}
          y={tube.portY + PIPE_INNER_STROKE / 2 - 4}
          width={16}
          height={TUBE_TOP_Y - (tube.portY + PIPE_INNER_STROKE / 2) + 8}
          fill={tube.intakeOpen ? 'rgba(52, 211, 153, 0.22)' : 'rgba(148, 163, 184, 0.12)'}
          stroke={tube.intakeOpen ? '#34D399' : 'rgba(148, 163, 184, 0.28)'}
          strokeWidth={1.2}
        />

        {/* Intake valve indicator inside chute */}
        {tube.totalCount === 0 && (
          <G>
            <Circle
              cx={tube.portX}
              cy={TUBE_TOP_Y - 14}
              r={tube.intakeOpen ? 7.5 : 5.5}
              fill={tube.intakeOpen ? '#10B981' : '#1E293B'}
              stroke={tube.intakeOpen ? '#6EE7B7' : '#64748B'}
              strokeWidth={1.5}
            />
            {tube.intakeOpen ? (
              <Polygon
                points={`${tube.portX - 3.5},${TUBE_TOP_Y - 16} ${tube.portX + 3.5},${TUBE_TOP_Y - 16} ${tube.portX},${TUBE_TOP_Y - 10.5}`}
                fill="#022C22"
              />
            ) : (
              <Rect
                x={tube.portX - 3}
                y={TUBE_TOP_Y - 15}
                width={6}
                height={2}
                rx={1}
                fill="#94A3B8"
              />
            )}
          </G>
        )}

        {/* Outer glow when tube is locked (complete) or intake armed */}
        {(tube.locked || tube.intakeOpen) && (
          <Rect
            x={left - 3}
            y={TUBE_TOP_Y - 3}
            width={tubeWidth + 6}
            height={TUBE_HEIGHT + 6}
            rx={tubeWidth * 0.34}
            fill="none"
            stroke={tube.locked ? accentColor : '#34D399'}
            strokeWidth={2.5}
            strokeOpacity={0.55}
          />
        )}

        {/* Glass tube body */}
        <Rect
          x={left}
          y={TUBE_TOP_Y}
          width={tubeWidth}
          height={TUBE_HEIGHT}
          rx={tubeWidth * 0.28}
          fill="url(#tubeGlass)"
          stroke={
            tube.locked
              ? accentColor
              : tube.intakeOpen
              ? '#34D399'
              : 'rgba(203, 213, 225, 0.32)'
          }
          strokeWidth={tube.locked || tube.intakeOpen ? 2 : 1.5}
        />

        {/* Subtle 25/50/75% graduation marks */}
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

        {/* 100 Tiny Boxes Grid (5 columns x 20 rows, filled bottom-to-top) */}
        {boxColors.map((colorId, idx) => {
          const row = Math.floor(idx / COLS);
          const col = idx % COLS;
          const bx = left + innerPadX + col * cellW + boxGap / 2;
          const by =
            TUBE_BOTTOM_Y - innerPadBottom - (row + 1) * cellH + boxGap / 2;
          const theme = COLOR_PALETTE[colorId];
          // Subtle micro-checker brightness variation so individual tiny boxes pop
          const shade = (row + col) % 3 === 0 ? theme.light : theme.base;
          return (
            <Rect
              key={idx}
              x={bx}
              y={by}
              width={boxW}
              height={boxH}
              rx={1.5}
              fill={shade}
              stroke={theme.dark}
              strokeWidth={0.45}
            />
          );
        })}

        {/* Specular glass reflection along left edge */}
        <Rect
          x={left + 3.5}
          y={TUBE_TOP_Y + 10}
          width={3}
          height={TUBE_HEIGHT - 26}
          rx={1.5}
          fill="rgba(255, 255, 255, 0.14)"
        />

        {/* Tube rim collar */}
        <Rect
          x={left - 2.5}
          y={TUBE_TOP_Y - 3}
          width={tubeWidth + 5}
          height={6}
          rx={3}
          fill={tube.locked ? accentColor : '#334155'}
          stroke={tube.locked ? '#FFFFFF' : 'rgba(226, 232, 240, 0.35)'}
          strokeWidth={0.9}
        />

        {/* Solved badge on locked 100/100 tube */}
        {tube.locked && (
          <G>
            <Circle
              cx={tube.portX}
              cy={TUBE_TOP_Y - 14}
              r={9}
              fill={accentColor}
              stroke="#FFFFFF"
              strokeWidth={1.5}
            />
            <SvgText
              x={tube.portX}
              y={TUBE_TOP_Y - 10.5}
              fontSize={10}
              fontWeight="800"
              fill="#0B1020"
              textAnchor="middle"
            >
              ✓
            </SvgText>
          </G>
        )}

        {/* Empty tube prompt inside tube */}
        {tube.totalCount === 0 && (
          <G>
            <SvgText
              x={tube.portX}
              y={TUBE_TOP_Y + TUBE_HEIGHT / 2 - 4}
              fontSize={tubeWidth < 40 ? 7.5 : 8.5}
              fontWeight="700"
              fill={tube.intakeOpen ? '#6EE7B7' : 'rgba(148, 163, 184, 0.7)'}
              textAnchor="middle"
            >
              {tube.intakeOpen ? 'CATCHING' : isIntroLevel ? 'TAP TO' : 'OPEN'}
            </SvgText>
            {!tube.intakeOpen && isIntroLevel && (
              <SvgText
                x={tube.portX}
                y={TUBE_TOP_Y + TUBE_HEIGHT / 2 + 8}
                fontSize={tubeWidth < 40 ? 7.5 : 8.5}
                fontWeight="700"
                fill="rgba(148, 163, 184, 0.7)"
                textAnchor="middle"
              >
                CATCH
              </SvgText>
            )}
          </G>
        )}

        {/* Capacity readout underneath tube */}
        <SvgText
          x={tube.portX}
          y={TUBE_BOTTOM_Y + 18}
          fontSize={10}
          fontWeight="700"
          fill={
            tube.locked
              ? '#6EE7B7'
              : tube.intakeOpen
              ? '#34D399'
              : 'rgba(148, 163, 184, 0.85)'
          }
          textAnchor="middle"
        >
          {tube.locked ? '100 ✓' : `${tube.totalCount}`}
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
  const loopPath = useMemo(() => getLoopSvgPath(), []);
  const layout = useMemo(
    () => computeTubeLayout(gameState.tubes.length),
    [gameState.tubes.length]
  );

  // Compute animated flow chevrons around the rotating loop pipe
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
    <View style={styles.container}>
      <View style={styles.svgWrapper}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
          preserveAspectRatio="xMidYMid meet"
        >
          <Defs>
            <LinearGradient id="tubeGlass" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#1E293B" stopOpacity="0.82" />
              <Stop offset="0.35" stopColor="#0F172A" stopOpacity="0.65" />
              <Stop offset="1" stopColor="#1E293B" stopOpacity="0.88" />
            </LinearGradient>
            <LinearGradient id="pipeOuter" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#334155" stopOpacity="0.9" />
              <Stop offset="0.5" stopColor="#1E293B" stopOpacity="0.95" />
              <Stop offset="1" stopColor="#0F172A" stopOpacity="0.95" />
            </LinearGradient>
          </Defs>

          {/* Settled Tubes + Chutes */}
          {gameState.tubes.map((tube) => {
            const sig = `${tube.totalCount}|${tube.intakeOpen ? 1 : 0}|${tube.locked ? 1 : 0}|${tube.segments
              .map((s) => `${s.color}:${s.count}`)
              .join(',')}`;
            return (
              <SettledTubeView
                key={tube.id}
                tube={tube}
                tubeWidth={layout.tubeWidth}
                isIntroLevel={gameState.level === 1}
                signature={sig}
              />
            );
          })}

          {/* Rotating Loop / Conveyor Pipe Outer Shell */}
          <Path
            d={loopPath}
            fill="none"
            stroke="url(#pipeOuter)"
            strokeWidth={PIPE_OUTER_STROKE}
            strokeLinejoin="round"
          />
          {/* Pipe Glass Rim Highlight */}
          <Path
            d={loopPath}
            fill="none"
            stroke="rgba(148, 163, 184, 0.35)"
            strokeWidth={PIPE_OUTER_STROKE + 2}
            strokeOpacity={0.35}
          />
          {/* Pipe Inner Hollow Track */}
          <Path
            d={loopPath}
            fill="none"
            stroke="#090E1A"
            strokeWidth={PIPE_INNER_STROKE}
            strokeLinejoin="round"
          />

          {/* Animated Rotating Conveyor Chevrons */}
          <G>{chevrons}</G>

          {/* Center label inside the rotating loop */}
          <SvgText
            x={BOARD_W / 2}
            y={70}
            fontSize={9.5}
            fontWeight="700"
            letterSpacing={1.4}
            fill="rgba(148, 163, 184, 0.65)"
            textAnchor="middle"
          >
            ROTATING PIPE
          </SvgText>
          <SvgText
            x={BOARD_W / 2}
            y={84}
            fontSize={10}
            fontWeight="600"
            fill="rgba(56, 189, 248, 0.85)"
            textAnchor="middle"
          >
            {gameState.pipeDirection === 1 ? 'FLOW ⟶' : '⟵ FLOW'}
          </SvgText>

          {/* Dynamic Moving Tiny Boxes & Celebration Sparks */}
          <ParticleLayer
            particles={gameState.particles}
            sparks={gameState.sparks}
          />
        </Svg>

        {/* Responsive Touch Targets aligned directly over each tube */}
        <View style={styles.touchLayer} pointerEvents="box-none">
          {gameState.tubes.map((tube) => {
            const leftPct = ((tube.portX - layout.tubeWidth / 2 - 4) / BOARD_W) * 100;
            const widthPct = ((layout.tubeWidth + 8) / BOARD_W) * 100;
            const topPct = ((TUBE_TOP_Y - 24) / BOARD_H) * 100;
            const heightPct = ((TUBE_HEIGHT + 46) / BOARD_H) * 100;
            return (
              <Pressable
                key={tube.id}
                onPress={() => onTapTube(tube.id)}
                accessibilityRole="button"
                accessibilityLabel={`Tube ${tube.id + 1}, ${tube.totalCount} boxes`}
                style={({ pressed }) => [
                  styles.tubeHitbox,
                  {
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    top: `${topPct}%`,
                    height: `${heightPct}%`,
                    opacity: pressed ? 0.18 : 0,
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
  },
  svgWrapper: {
    width: '100%',
    maxWidth: 460,
    aspectRatio: BOARD_W / BOARD_H,
    position: 'relative',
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
