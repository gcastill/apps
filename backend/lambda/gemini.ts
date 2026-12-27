import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

const GEMINI_KEY_PARAM =
  process.env.GEMINI_API_KEY_PARAM || '/gcastill-apps/gemini-api-key';
export const GEMINI_MODEL =
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const KEY_CACHE_TTL_MS = 5 * 60_000;

const ssm = new SSMClient({});
let cachedKey: string | null = null;
let keyExpiresAt = 0;

async function getGeminiApiKey(): Promise<string> {
  const now = Date.now();
  if (cachedKey && now < keyExpiresAt) {
    return cachedKey;
  }
  const res = await ssm.send(
    new GetParameterCommand({
      Name: GEMINI_KEY_PARAM,
      WithDecryption: true,
    })
  );
  const val = res.Parameter?.Value?.trim();
  if (!val) {
    throw new Error('Gemini API key is not configured in SSM.');
  }
  cachedKey = val;
  keyExpiresAt = now + KEY_CACHE_TTL_MS;
  return cachedKey;
}

async function callGeminiJson<T>(
  systemInstruction: string,
  userPrompt: string,
  responseSchema: Record<string, unknown>
): Promise<T> {
  const apiKey = await getGeminiApiKey();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Gemini API error (${res.status}): ${errText.slice(0, 200)}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned an empty coaching response.');
  }
  return JSON.parse(text) as T;
}

export interface WeeklyCoachResponse {
  headline: string;
  summary: string;
  patterns: Array<{
    title: string;
    severity: 'high' | 'medium' | 'strength';
    explanation: string;
    fix: string;
    gameId?: string;
    ply?: number;
    moveLabel?: string;
  }>;
  clockAndMental: string;
  studyPlan: string[];
}

export interface DailyCoachResponse {
  headline: string;
  summary: string;
  whatWorked: string;
  mainLeak: string;
  tiltNote: string;
  tomorrowFocus: string;
  notableMoments: Array<{
    title: string;
    note: string;
    gameId?: string;
    ply?: number;
    moveLabel?: string;
  }>;
}

export interface GameCoachResponse {
  verdict: string;
  openingReview: string;
  keyMoments: Array<{
    ply: number;
    moveLabel: string;
    tag: 'blunder' | 'mistake' | 'inaccuracy' | 'turning_point' | 'brilliant';
    title: string;
    explanation: string;
    betterIdea: string;
    betterLineSan?: string;
  }>;
  takeaway: string;
}

export interface RivalCoachResponse {
  headline: string;
  verdict: string;
  opponentHabits: string[];
  yourLeaks: string[];
  gamePlanWhite: string;
  gamePlanBlack: string;
  keyExamples: Array<{
    title: string;
    note: string;
    gameId?: string;
    ply?: number;
    moveLabel?: string;
  }>;
}

export async function generateWeeklyChessCoach(
  payload: unknown
): Promise<WeeklyCoachResponse> {
  const systemInstruction = [
    'You are a sharp, encouraging chess coach analyzing a player’s real recent Chess.com and Lichess games.',
    'Be concrete and specific—reference actual openings, opponents, clock habits, and exact moves from the provided games.',
    'Whenever you cite a mistake or turning point from notableGames, ALWAYS include its exact `gameId`, exact 1-based `ply` from that game’s `plies` list, and `moveLabel` (e.g. "9... Nxd5") so the user can click to jump straight to that position on the interactive board.',
    'Never invent moves or gameIds that are not in the input data. Keep every field crisp and scannable.',
  ].join(' ');

  const userPrompt = `Analyze this player's recent chess performance and notable games, and produce a structured coaching briefing:\n\n${JSON.stringify(
    payload
  )}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      headline: { type: 'STRING' },
      summary: { type: 'STRING' },
      patterns: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            severity: {
              type: 'STRING',
              enum: ['high', 'medium', 'strength'],
            },
            explanation: { type: 'STRING' },
            fix: { type: 'STRING' },
            gameId: { type: 'STRING' },
            ply: { type: 'INTEGER' },
            moveLabel: { type: 'STRING' },
          },
          required: ['title', 'severity', 'explanation', 'fix'],
        },
      },
      clockAndMental: { type: 'STRING' },
      studyPlan: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
    },
    required: ['headline', 'summary', 'patterns', 'clockAndMental', 'studyPlan'],
  };

  return callGeminiJson<WeeklyCoachResponse>(
    systemInstruction,
    userPrompt,
    schema
  );
}

export async function generateDailyChessCoach(
  payload: unknown
): Promise<DailyCoachResponse> {
  const systemInstruction = [
    'You are a sharp, encouraging chess coach writing a concise end-of-day recap for a single completed day of chess.',
    'Reference the player’s actual games, openings, rating swing, clock/tilt patterns, and opponents from that day.',
    'Whenever you highlight a moment from `notableGames`, include its exact `gameId`, exact 1-based `ply` from that game’s `plies` list, and `moveLabel` (e.g., "12... Qxe4") so the user can tap to jump directly to that move on the board.',
    'Never invent moves, openings, ratings, or gameIds not present in the input. Keep every section punchy, practical, and easy to scan on mobile.',
  ].join(' ');

  const userPrompt = `Write a daily chess coaching recap for this completed day:\n\n${JSON.stringify(
    payload
  )}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      headline: { type: 'STRING' },
      summary: { type: 'STRING' },
      whatWorked: { type: 'STRING' },
      mainLeak: { type: 'STRING' },
      tiltNote: { type: 'STRING' },
      tomorrowFocus: { type: 'STRING' },
      notableMoments: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            note: { type: 'STRING' },
            gameId: { type: 'STRING' },
            ply: { type: 'INTEGER' },
            moveLabel: { type: 'STRING' },
          },
          required: ['title', 'note'],
        },
      },
    },
    required: [
      'headline',
      'summary',
      'whatWorked',
      'mainLeak',
      'tiltNote',
      'tomorrowFocus',
      'notableMoments',
    ],
  };

  return callGeminiJson<DailyCoachResponse>(
    systemInstruction,
    userPrompt,
    schema
  );
}

export async function generateGameChessCoach(
  payload: unknown
): Promise<GameCoachResponse> {
  const systemInstruction = [
    'You are a sharp, accurate chess coach reviewing a single completed game alongside an interactive step-through board.',
    'When `engineTurningPoints` is provided, it contains Stockfish-verified evaluations, best moves (`bestMoveSan` / `bestLineSan`), and deterministic board facts (`boardFactsBefore` / `boardFactsAfter`) for the biggest swings in the game.',
    'CRITICAL FACTUAL RULES:',
    '1. Choose 3 to 5 `keyMoments` ONLY from the provided `engineTurningPoints` (if present), using their exact 1-based `ply` and `moveLabel`.',
    '2. Base every `betterIdea` strictly on Stockfish’s `bestMoveSan` / `bestLineSan`, and ALWAYS explain in clear plain English WHY that move is better (what it defends, attacks, develops, or prevents) instead of writing raw chess notation. Never output bare move sequences in `betterIdea`.',
    '3. Copy Stockfish’s exact `bestLineSan` string verbatim into `betterLineSan` for each turning point so the user can click "Explore this line" to watch it play out on the board.',
    '4. Strictly obey `boardFactsBefore` and `boardFactsAfter` (`whiteAlreadyCastled`, `blackAlreadyCastled`, `whiteCanStillCastle`, `blackCanStillCastle`, `whiteKingSq`, `blackKingSq`, `materialDiffWhite`). NEVER claim a player lost or kept castling rights if `AlreadyCastled` is true or `CanStillCastle` is false.',
    '5. Ignore sound opening book moves (such as 1. d4 vs 1. e4 or moves within `engineSummary.bookPlies`). Never nitpick opening repertoire choice; focus on real post-book tactical or positional turning points.',
    '6. Translate the eval swing (e.g., `+1.2 → -2.5`) into plain, practical English suited to the player’s rating level without robotic engine dumps.',
  ].join(' ');

  const userPrompt = `Review this chess game and identify the key turning points to step through on the board:\n\n${JSON.stringify(
    payload
  )}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      verdict: { type: 'STRING' },
      openingReview: { type: 'STRING' },
      keyMoments: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            ply: { type: 'INTEGER' },
            moveLabel: { type: 'STRING' },
            tag: {
              type: 'STRING',
              enum: [
                'blunder',
                'mistake',
                'inaccuracy',
                'turning_point',
                'brilliant',
              ],
            },
            title: { type: 'STRING' },
            explanation: { type: 'STRING' },
            betterIdea: { type: 'STRING' },
            betterLineSan: { type: 'STRING' },
          },
          required: [
            'ply',
            'moveLabel',
            'tag',
            'title',
            'explanation',
            'betterIdea',
            'betterLineSan',
          ],
        },
      },
      takeaway: { type: 'STRING' },
    },
    required: ['verdict', 'openingReview', 'keyMoments', 'takeaway'],
  };

  const result = await callGeminiJson<GameCoachResponse>(
    systemInstruction,
    userPrompt,
    schema
  );

  // Deterministically lock `betterLineSan` from Stockfish's exact PV so the LLM can never alter moves
  const turningPoints = Array.isArray(
    (payload as { engineTurningPoints?: unknown })?.engineTurningPoints
  )
    ? ((payload as { engineTurningPoints: Array<{ ply?: number; bestLineSan?: string }> })
        .engineTurningPoints)
    : [];
  if (turningPoints.length > 0 && Array.isArray(result.keyMoments)) {
    const byPly = new Map<number, string>();
    for (const tp of turningPoints) {
      if (typeof tp.ply === 'number' && typeof tp.bestLineSan === 'string' && tp.bestLineSan.trim()) {
        byPly.set(tp.ply, tp.bestLineSan.trim());
      }
    }
    for (const m of result.keyMoments) {
      const exactLine = byPly.get(m.ply);
      if (exactLine) {
        m.betterLineSan = exactLine;
      }
    }
  }

  return result;
}

export async function generateRivalChessCoach(
  payload: unknown
): Promise<RivalCoachResponse> {
  const systemInstruction = [
    'You are a sharp, practical chess coach preparing a head-to-head scouting report for the USER against a frequent opponent.',
    'CRITICAL PERSPECTIVE RULES (NEVER INVERT WHO PLAYED WHICH SIDE OR OPENING):',
    '1. On every opening and game, `userColor` is ALWAYS the USER’s color ("white" or "black"), `opponentColor` is the OPPONENT’s color, and `whitePlayer`/`blackPlayer` explicitly state which side is "USER" vs the opponent.',
    '2. Defenses (Pirc Defense, Sicilian, French, Caro-Kann, Chigorin Defense, King’s Indian, Modern Defense, etc.) are played by BLACK; first-move systems (London, Italian, Ruy Lopez, Queen’s Gambit, Vienna, etc.) are played by WHITE.',
    '3. Therefore, if `userColor` is "black" in a Pirc Defense game, the USER played the Pirc Defense (as Black) and the OPPONENT played White against it — NEVER call it "their Pirc Defense". Conversely, if `userColor` is "white" in a Chigorin Defense game, the OPPONENT played the Chigorin Defense (as Black) against the USER’s White opening.',
    '4. Odd plies (1., 2., 3.) are WHITE’s moves (`whitePlayer`); even plies (1..., 2..., 3...) are BLACK’s moves (`blackPlayer`). Double-check `whitePlayer`/`blackPlayer` before attributing any move or blunder to the USER vs the opponent.',
    '5. `keyExamples` MUST focus on the specific game-shifting mistakes or turning points from games where `userResult === "loss"` that caused the USER to lose against this opponent (only include a win/draw example if the user has fewer than 3 losses in the input). For every example, ALWAYS include the exact `gameId`, exact 1-based `ply` from that game’s `plies` list, and `moveLabel` (e.g. "11... Nxe4") so the user can click straight into that losing moment on the board.',
    '6. Never invent games, openings, ratings, or moves not present in the input. Keep every point punchy and actionable.',
  ].join(' ');

  const userPrompt = `Prepare a head-to-head scouting report for this matchup:\n\n${JSON.stringify(
    payload
  )}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      headline: { type: 'STRING' },
      verdict: { type: 'STRING' },
      opponentHabits: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
      yourLeaks: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
      gamePlanWhite: { type: 'STRING' },
      gamePlanBlack: { type: 'STRING' },
      keyExamples: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            note: { type: 'STRING' },
            gameId: { type: 'STRING' },
            ply: { type: 'INTEGER' },
            moveLabel: { type: 'STRING' },
          },
          required: ['title', 'note'],
        },
      },
    },
    required: [
      'headline',
      'verdict',
      'opponentHabits',
      'yourLeaks',
      'gamePlanWhite',
      'gamePlanBlack',
      'keyExamples',
    ],
  };

  return callGeminiJson<RivalCoachResponse>(
    systemInstruction,
    userPrompt,
    schema
  );
}

export interface WorkoutCoachResponse {
  readinessTag: string;
  headline: string;
  effortSummary: string;
  recoveryInsight: string;
  nextSessionTip: string;
}

export async function generateWorkoutCoach(
  payload: unknown
): Promise<WorkoutCoachResponse> {
  const systemInstruction = [
    'You are a supportive, sharp personal running and fitness coach analyzing a single completed workout.',
    'You are given verified workout telemetry (app workout metadata + Garmin Health Connect heart rate curve, 5-zone times, distance, pace, calories, and/or pushup reps).',
    'STRICT ACCURACY RULES:',
    '- ONLY cite numbers that appear verbatim in the JSON input (BPM, zone times, percentages, distance, pace, reps, minutes). Never invent splits, speeds, or metrics not present.',
    '- If HR data was clipped to the app workout duration because the watch ran long, base all feedback on the clipped workout metrics.',
    '- Keep every field concise, practical, and motivating — no generic filler or medical disclaimers.',
    '- Never mention AI, models, or backend vendors.',
  ].join('\n');

  const responseSchema = {
    type: 'OBJECT',
    required: [
      'readinessTag',
      'headline',
      'effortSummary',
      'recoveryInsight',
      'nextSessionTip',
    ],
    properties: {
      readinessTag: {
        type: 'STRING',
        description:
          'Short 2-4 word status badge, e.g. "Ready to Progress", "Strong Base Day", "Ease Pace Slightly", or "Solid Volume".',
      },
      headline: {
        type: 'STRING',
        description: 'One crisp sentence summarizing the workout.',
      },
      effortSummary: {
        type: 'STRING',
        description:
          '2 concise sentences on effort level, heart rate zones (citing exact zone times/percentages when present), pace, or rep volume.',
      },
      recoveryInsight: {
        type: 'STRING',
        description:
          '2 concise sentences on heart rate recovery between intervals / into cool-down, watch timing alignment if noticeable, or pacing consistency.',
      },
      nextSessionTip: {
        type: 'STRING',
        description:
          '1-2 concrete, actionable sentences for what to do on the very next workout.',
      },
    },
  };

  return callGeminiJson<WorkoutCoachResponse>(
    systemInstruction,
    `Analyze this workout and return structured coaching feedback:\n${JSON.stringify(
      payload
    )}`,
    responseSchema
  );
}
