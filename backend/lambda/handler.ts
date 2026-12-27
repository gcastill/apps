import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyResultV2,
} from 'aws-lambda';
import { isAdminEmail, isEmailAllowed } from './allowlist';
import { query } from './db';
import {
  GEMINI_MODEL,
  generateDailyChessCoach,
  generateGameChessCoach,
  generateRivalChessCoach,
  generateWeeklyChessCoach,
  generateWorkoutCoach,
} from './gemini';

const WEEKLY_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 1 fresh weekly insight per 24h per user
const MAX_NEW_GAME_COACH_PER_24H = 15; // prevents spam while allowing normal study sessions

interface AiInsightRow {
  insight_key: string;
  kind: string;
  model: string;
  payload: unknown;
  created_at: string;
}
import {
  computeUnifiedStreak,
  DEFAULT_REST_DAYS,
  sanitizeRestDays,
  type UnifiedStreakSummary,
} from './streak';

const ALLOWED_APPS = new Set([
  'c25k',
  'pushup-100',
  'tread-studio',
  'chess-stats-hub',
  'garmin',
]);

interface AuthUser {
  userId: string;
  email: string | null;
  displayName: string | null;
}

interface BackupRow {
  app_id: string;
  schema_version: number;
  payload: unknown;
  updated_at: string;
}

interface WorkoutRow {
  id: string;
  app_id: string;
  workout_key: string;
  workout_title: string;
  completed_at: string;
  local_date: string;
  duration_sec: number;
  running_sec: number | null;
  reps: number | null;
  distance_miles: number | null;
  metadata: unknown;
}

function jsonResponse(
  statusCode: number,
  body: unknown
): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

function getAuthUser(
  event: APIGatewayProxyEventV2WithJWTAuthorizer
): AuthUser | null {
  const claims = event.requestContext.authorizer?.jwt?.claims;
  if (!claims || typeof claims.sub !== 'string' || !claims.sub) {
    return null;
  }
  return {
    userId: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : null,
    displayName: typeof claims.name === 'string' ? claims.name : null,
  };
}

function parseJsonBody<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function upsertUser(user: AuthUser): Promise<void> {
  await query(
    `INSERT INTO users (user_id, email, display_name, created_at, updated_at)
     VALUES ($1, $2, $3, NOW(), NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       email = COALESCE(EXCLUDED.email, users.email),
       display_name = COALESCE(EXCLUDED.display_name, users.display_name),
       updated_at = NOW()`,
    [user.userId, user.email, user.displayName]
  );
}

async function getUserRestDays(userId: string): Promise<number[]> {
  const res = await query<{ rest_days: unknown }>(
    `SELECT rest_days FROM users WHERE user_id = $1`,
    [userId]
  );
  if (res.rows.length === 0 || res.rows[0].rest_days == null) {
    return [...DEFAULT_REST_DAYS];
  }
  return sanitizeRestDays(res.rows[0].rest_days);
}

async function getStreakForUser(
  userId: string,
  todayIso: string
): Promise<UnifiedStreakSummary> {
  const [res, restDays] = await Promise.all([
    query<{ local_date: string }>(
      `SELECT local_date
       FROM workout_sessions
       WHERE user_id = $1
       ORDER BY local_date ASC`,
      [userId]
    ),
    getUserRestDays(userId),
  ]);
  const dates = res.rows.map((r) => r.local_date);
  return computeUnifiedStreak(dates, dates.length, todayIso, restDays);
}

async function backfillWorkoutsFromBackup(
  userId: string,
  appId: string,
  payload: unknown
): Promise<void> {
  if (!payload || typeof payload !== 'object') return;
  const data = payload as Record<string, unknown>;

  if (appId === 'c25k' && data.completedMap && typeof data.completedMap === 'object') {
    for (const [workoutKey, entry] of Object.entries(
      data.completedMap as Record<string, { completedAt?: string }>
    )) {
      const completedAt = entry?.completedAt;
      if (typeof completedAt !== 'string' || completedAt.length < 10) continue;
      const localDate = completedAt.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) continue;
      const existing = await query<{ id: string }>(
        `SELECT id FROM workout_sessions
         WHERE user_id = $1 AND app_id = 'c25k' AND (workout_key = $2 OR local_date = $3)
         LIMIT 1`,
        [userId, workoutKey, localDate]
      );
      if (existing.rows.length > 0) continue;
      await query(
        `INSERT INTO workout_sessions (user_id, id, app_id, workout_key, workout_title, completed_at, local_date, duration_sec, metadata)
         VALUES ($1, $2, 'c25k', $3, $4, $5::timestamptz, $6, 1800, '{}'::jsonb)
         ON CONFLICT (user_id, id) DO NOTHING`,
        [userId, `c25k-backfill-${workoutKey}`, workoutKey, `${workoutKey.toUpperCase()} Run`, completedAt, localDate]
      );
    }
  } else if (appId === 'pushup-100' && data.logs && typeof data.logs === 'object') {
    for (const [dateKey, entry] of Object.entries(
      data.logs as Record<string, { entries?: Array<{ reps?: number; loggedAt?: string }> }>
    )) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      const totalReps = Array.isArray(entry?.entries)
        ? entry.entries.reduce((s, e) => s + (Number(e?.reps) || 0), 0)
        : 0;
      if (totalReps <= 0) continue;
      const existing = await query<{ id: string }>(
        `SELECT id FROM workout_sessions
         WHERE user_id = $1 AND app_id = 'pushup-100' AND local_date = $2
         LIMIT 1`,
        [userId, dateKey]
      );
      if (existing.rows.length > 0) continue;
      const completedAt = entry?.entries?.[0]?.loggedAt || `${dateKey}T12:00:00.000Z`;
      await query(
        `INSERT INTO workout_sessions (user_id, id, app_id, workout_key, workout_title, completed_at, local_date, duration_sec, reps, metadata)
         VALUES ($1, $2, 'pushup-100', $3, $4, $5::timestamptz, $6, 0, $7, '{}'::jsonb)
         ON CONFLICT (user_id, id) DO NOTHING`,
        [userId, `pushup-backfill-${dateKey}`, dateKey, `${totalReps} Pushups`, completedAt, dateKey, totalReps]
      );
    }
  }
}

export async function handler(
  event: APIGatewayProxyEventV2WithJWTAuthorizer
): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext.http.method.toUpperCase();
  const rawPath = event.rawPath;

  if (method === 'GET' && rawPath === '/health') {
    return jsonResponse(200, { ok: true, service: 'apps-backend' });
  }

  const user = getAuthUser(event);
  if (!user) {
    return jsonResponse(401, { error: 'Unauthorized' });
  }

  const isChessRoute =
    rawPath === '/backups/chess-stats-hub' || rawPath.startsWith('/ai/chess-');

  if (isChessRoute) {
    try {
      if (!(await isEmailAllowed(user.email))) {
        return jsonResponse(403, {
          error: 'Access to Chess Stats Hub is restricted to authorized accounts.',
        });
      }
    } catch (err) {
      console.error('Allowlist lookup failed:', err);
      return jsonResponse(503, { error: 'Authorization check unavailable' });
    }
  }

  const todayIso =
    event.queryStringParameters?.today ??
    new Date().toISOString().slice(0, 10);

  try {
    // GET /health/weight or POST /health/weight — Synced body weight + cross-app workout timeline
    if (rawPath === '/health/weight') {
      if (method === 'GET') {
        const daysRaw = Number(event.queryStringParameters?.days ?? 90);
        const days = Math.max(7, Math.min(365, Number.isFinite(daysRaw) ? Math.floor(daysRaw) : 90));
        const cutoffDate = new Date(Date.now() - days * 86_400_000)
          .toISOString()
          .slice(0, 10);

        const [firstWorkoutRes, workoutsRes] = await Promise.all([
          query<{ first_date: string | null }>(
            `SELECT MIN(local_date) AS first_date
             FROM workout_sessions
             WHERE user_id = $1`,
            [user.userId]
          ),
          query<{
            local_date: string;
            app_id: string;
            workout_title: string;
            duration_sec: number;
            reps: number | null;
          }>(
            `SELECT local_date, app_id, workout_title, duration_sec, reps
             FROM workout_sessions
             WHERE user_id = $1 AND local_date >= $2
             ORDER BY local_date ASC`,
            [user.userId, cutoffDate]
          ),
        ]);

        const firstWorkoutDate = firstWorkoutRes.rows[0]?.first_date ?? null;
        const effectiveStart =
          firstWorkoutDate && firstWorkoutDate > cutoffDate
            ? firstWorkoutDate
            : cutoffDate;

        const weightsRes = await query<{
          local_date: string;
          weight_lbs: number;
          source: string;
          recorded_at: string;
        }>(
          `SELECT local_date, weight_lbs, source, recorded_at
           FROM weight_entries
           WHERE user_id = $1 AND local_date >= $2
           ORDER BY local_date ASC`,
          [user.userId, effectiveStart]
        );

        const weightList: Array<{
          localDate: string;
          weightLbs: number;
          source: string;
          recordedAt: string;
          isBootstrap?: boolean;
        }> = weightsRes.rows.map((r) => ({
          localDate: r.local_date,
          weightLbs: Number(r.weight_lbs),
          source: r.source,
          recordedAt: r.recorded_at,
        }));

        // If we have a first workout date and no weigh-in on that exact date,
        // bootstrap the starting weight from the latest available weigh-in prior to it.
        if (
          firstWorkoutDate &&
          firstWorkoutDate >= effectiveStart &&
          !weightList.some((w) => w.localDate === firstWorkoutDate)
        ) {
          const priorRes = await query<{
            local_date: string;
            weight_lbs: number;
            source: string;
            recorded_at: string;
          }>(
            `SELECT local_date, weight_lbs, source, recorded_at
             FROM weight_entries
             WHERE user_id = $1 AND local_date < $2
             ORDER BY local_date DESC
             LIMIT 1`,
            [user.userId, firstWorkoutDate]
          );
          if (priorRes.rows.length > 0) {
            const p = priorRes.rows[0];
            weightList.unshift({
              localDate: firstWorkoutDate,
              weightLbs: Number(p.weight_lbs),
              source: p.source,
              recordedAt: p.recorded_at,
              isBootstrap: true,
            });
          }
        }

        return jsonResponse(200, {
          days,
          firstWorkoutDate,
          weights: weightList,
          workouts: workoutsRes.rows.map((r) => ({
            localDate: r.local_date,
            appId: r.app_id,
            workoutTitle: r.workout_title,
            durationSec: Number(r.duration_sec) || 0,
            reps: r.reps !== null && r.reps !== undefined ? Number(r.reps) : null,
          })),
        });
      }

      if (method === 'POST') {
        const body = parseJsonBody<{
          entries?: Array<{
            localDate?: string;
            weightLbs?: number;
            source?: string;
            recordedAt?: string;
          }>;
        }>(event.body);
        if (!body || !Array.isArray(body.entries)) {
          return jsonResponse(400, {
            error: 'Request body must include entries array',
          });
        }

        await upsertUser(user);
        const batch = body.entries.slice(0, 365);
        let savedCount = 0;

        for (const item of batch) {
          const localDate = typeof item?.localDate === 'string' ? item.localDate.trim() : '';
          const weightLbs = Number(item?.weightLbs);
          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(localDate) ||
            !Number.isFinite(weightLbs) ||
            weightLbs < 40 ||
            weightLbs > 700
          ) {
            continue;
          }
          const source =
            typeof item.source === 'string' && item.source.trim()
              ? item.source.trim().slice(0, 40)
              : 'health_connect';
          const recordedAt =
            typeof item.recordedAt === 'string' && !Number.isNaN(Date.parse(item.recordedAt))
              ? item.recordedAt
              : `${localDate}T12:00:00.000Z`;

          await query(
            `INSERT INTO weight_entries (user_id, local_date, weight_lbs, source, recorded_at)
             VALUES ($1, $2, $3, $4, $5::timestamptz)
             ON CONFLICT (user_id, local_date) DO UPDATE SET
               weight_lbs = EXCLUDED.weight_lbs,
               source = EXCLUDED.source,
               recorded_at = EXCLUDED.recorded_at`,
            [user.userId, localDate, Math.round(weightLbs * 10) / 10, source, recordedAt]
          );
          savedCount += 1;
        }

        return jsonResponse(200, { savedCount });
      }
    }

    // POST /health/garmin-sync — link external watch workouts (Garmin via Health Connect)
    // to existing app workouts and optionally import unmatched sessions as standalone
    if (method === 'POST' && rawPath === '/health/garmin-sync') {
      const body = parseJsonBody<{
        sessions?: Array<{
          externalId?: string;
          title?: string;
          exerciseType?: number;
          startTime?: string;
          endTime?: string;
          localDate?: string;
          durationSec?: number;
          distanceMiles?: number | null;
          avgHr?: number | null;
          maxHr?: number | null;
          calories?: number | null;
          dataOrigin?: string | null;
          hrSeries?: Array<{ t?: number; bpm?: number }> | null;
        }>;
        linkToWorkouts?: boolean;
        importStandalone?: boolean;
      }>(event.body);

      if (!body || !Array.isArray(body.sessions)) {
        return jsonResponse(400, {
          error: 'Request body must include sessions array',
        });
      }

      const linkToWorkouts = body.linkToWorkouts !== false;
      const importStandalone = body.importStandalone === true;

      await upsertUser(user);

      const appWorkoutsRes = await query<WorkoutRow>(
        `SELECT id, app_id, workout_key, workout_title, completed_at, local_date,
                duration_sec, running_sec, reps, distance_miles, metadata
         FROM workout_sessions
         WHERE user_id = $1 AND app_id <> 'garmin'
         ORDER BY completed_at DESC
         LIMIT 500`,
        [user.userId]
      );
      const appWorkouts = appWorkoutsRes.rows;
      const usedWorkoutIds = new Set<string>();

      const RUNNING_TYPES = new Set([56, 57, 79, 37]); // RUNNING, RUNNING_TREADMILL, WALKING, HIKING
      const STRENGTH_TYPES = new Set([13, 70, 81, 10]); // CALISTHENICS, STRENGTH_TRAINING, WEIGHTLIFTING, BOOT_CAMP

      let linkedCount = 0;
      let importedCount = 0;

      for (const raw of body.sessions.slice(0, 120)) {
        const externalId =
          typeof raw?.externalId === 'string' ? raw.externalId.trim().slice(0, 120) : '';
        const startTime =
          typeof raw?.startTime === 'string' && !Number.isNaN(Date.parse(raw.startTime))
            ? raw.startTime
            : '';
        const endTime =
          typeof raw?.endTime === 'string' && !Number.isNaN(Date.parse(raw.endTime))
            ? raw.endTime
            : '';
        const localDate =
          typeof raw?.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.localDate)
            ? raw.localDate
            : endTime.slice(0, 10);
        if (!externalId || !startTime || !endTime || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
          continue;
        }

        const exerciseType = Number.isFinite(Number(raw.exerciseType))
          ? Math.round(Number(raw.exerciseType))
          : 0;
        const durationSec = Math.max(
          0,
          Math.round(
            Number.isFinite(Number(raw.durationSec))
              ? Number(raw.durationSec)
              : (Date.parse(endTime) - Date.parse(startTime)) / 1000
          )
        );
        const distanceMiles =
          raw.distanceMiles !== null &&
          raw.distanceMiles !== undefined &&
          Number.isFinite(Number(raw.distanceMiles)) &&
          Number(raw.distanceMiles) > 0
            ? Math.round(Number(raw.distanceMiles) * 100) / 100
            : null;
        const avgHr =
          raw.avgHr !== null &&
          raw.avgHr !== undefined &&
          Number.isFinite(Number(raw.avgHr)) &&
          Number(raw.avgHr) > 30 &&
          Number(raw.avgHr) < 240
            ? Math.round(Number(raw.avgHr))
            : null;
        const maxHr =
          raw.maxHr !== null &&
          raw.maxHr !== undefined &&
          Number.isFinite(Number(raw.maxHr)) &&
          Number(raw.maxHr) > 30 &&
          Number(raw.maxHr) < 240
            ? Math.round(Number(raw.maxHr))
            : null;
        const calories =
          raw.calories !== null &&
          raw.calories !== undefined &&
          Number.isFinite(Number(raw.calories)) &&
          Number(raw.calories) > 0
            ? Math.round(Number(raw.calories))
            : null;
        const paceSecPerMile =
          distanceMiles && distanceMiles >= 0.05 && durationSec >= 60
            ? Math.round(durationSec / distanceMiles)
            : null;
        const title =
          typeof raw.title === 'string' && raw.title.trim()
            ? raw.title.trim().slice(0, 80)
            : 'Garmin Workout';
        const dataOrigin =
          typeof raw.dataOrigin === 'string' && raw.dataOrigin.trim()
            ? raw.dataOrigin.trim().slice(0, 80)
            : 'garmin';

        const hrSeries = Array.isArray(raw.hrSeries)
          ? raw.hrSeries
              .slice(0, 120)
              .map((pt) => ({
                t: Math.round(Number(pt?.t)),
                bpm: Math.round(Number(pt?.bpm)),
              }))
              .filter(
                (pt) =>
                  Number.isFinite(pt.t) &&
                  pt.t >= 0 &&
                  pt.t <= 86400 &&
                  Number.isFinite(pt.bpm) &&
                  pt.bpm > 30 &&
                  pt.bpm < 240
              )
          : null;

        const garminPayload = {
          externalId,
          title,
          exerciseType,
          startTime,
          endTime,
          durationSec,
          distanceMiles,
          avgHr,
          maxHr,
          calories,
          paceSecPerMile,
          dataOrigin,
          ...(hrSeries && hrSeries.length > 1 ? { hrSeries } : {}),
        };

        let matchedWorkout: WorkoutRow | null = null;

        if (linkToWorkouts) {
          // 1. Check if already linked to an app workout by externalId
          matchedWorkout =
            appWorkouts.find((w) => {
              if (usedWorkoutIds.has(w.id)) return false;
              const meta =
                w.metadata && typeof w.metadata === 'object'
                  ? (w.metadata as Record<string, unknown>)
                  : null;
              const g =
                meta?.garmin && typeof meta.garmin === 'object'
                  ? (meta.garmin as Record<string, unknown>)
                  : null;
              return g?.externalId === externalId;
            }) ?? null;

          // 2. Otherwise match best same-day app workout
          if (!matchedWorkout) {
            const sameDay = appWorkouts.filter(
              (w) => w.local_date === localDate && !usedWorkoutIds.has(w.id)
            );
            const endMs = Date.parse(endTime);
            let bestScore = -1;
            for (const candidate of sameDay) {
              const isRunType = RUNNING_TYPES.has(exerciseType);
              const isStrengthType = STRENGTH_TYPES.has(exerciseType);
              const appIsRun =
                candidate.app_id === 'c25k' || candidate.app_id === 'tread-studio';
              const appIsStrength = candidate.app_id === 'pushup-100';

              const typeMatch =
                (isRunType && appIsRun) || (isStrengthType && appIsStrength);
              // Do not cross-link a running Garmin session to Pushup 100 or vice versa
              if ((isRunType && appIsStrength) || (isStrengthType && appIsRun)) {
                continue;
              }
              const diffHours =
                Math.abs(Date.parse(candidate.completed_at) - endMs) / 3_600_000;
              const score = (typeMatch ? 1000 : 100) - Math.min(diffHours, 24);
              if (score > bestScore) {
                bestScore = score;
                matchedWorkout = candidate;
              }
            }
          }
        }

        const standaloneId = `garmin-${externalId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)}`;

        if (matchedWorkout) {
          usedWorkoutIds.add(matchedWorkout.id);
          const existingMeta =
            matchedWorkout.metadata && typeof matchedWorkout.metadata === 'object'
              ? (matchedWorkout.metadata as Record<string, unknown>)
              : {};
          const mergedMeta = { ...existingMeta, garmin: garminPayload };
          await query(
            `UPDATE workout_sessions
             SET distance_miles = COALESCE($3, distance_miles),
                 metadata = $4::jsonb
             WHERE user_id = $1 AND id = $2`,
            [user.userId, matchedWorkout.id, distanceMiles, JSON.stringify(mergedMeta)]
          );
          // Remove any previously imported standalone duplicate for this Garmin session
          await query(
            `DELETE FROM workout_sessions WHERE user_id = $1 AND id = $2`,
            [user.userId, standaloneId]
          );
          linkedCount += 1;
        } else if (importStandalone) {
          await query(
            `INSERT INTO workout_sessions (
               user_id, id, app_id, workout_key, workout_title, completed_at, local_date,
               duration_sec, running_sec, reps, distance_miles, metadata, created_at
             )
             VALUES ($1, $2, 'garmin', $3, $4, $5::timestamptz, $6, $7, NULL, NULL, $8, $9::jsonb, NOW())
             ON CONFLICT (user_id, id) DO UPDATE SET
               workout_title = EXCLUDED.workout_title,
               completed_at = EXCLUDED.completed_at,
               local_date = EXCLUDED.local_date,
               duration_sec = EXCLUDED.duration_sec,
               distance_miles = EXCLUDED.distance_miles,
               metadata = EXCLUDED.metadata`,
            [
              user.userId,
              standaloneId,
              `garmin-${exerciseType}`,
              title,
              endTime,
              localDate,
              durationSec,
              distanceMiles,
              JSON.stringify({ garmin: garminPayload }),
            ]
          );
          importedCount += 1;
        }
      }

      const streak = await getStreakForUser(user.userId, todayIso);
      return jsonResponse(200, { linkedCount, importedCount, streak });
    }

    // DELETE /health/garmin-standalone — remove standalone Garmin workouts when toggled off
    // (keeps Garmin metrics linked onto C25K / Tread Studio / Pushup 100 sessions)
    if (method === 'DELETE' && rawPath === '/health/garmin-standalone') {
      await query(
        `DELETE FROM workout_sessions WHERE user_id = $1 AND app_id = 'garmin'`,
        [user.userId]
      );
      const streak = await getStreakForUser(user.userId, todayIso);
      return jsonResponse(200, { cleared: true, streak });
    }

    // DELETE /me — permanently delete all user data across all tables
    if (method === 'DELETE' && rawPath === '/me') {
      await query(`DELETE FROM workout_sessions WHERE user_id = $1`, [user.userId]);
      await query(`DELETE FROM app_backups WHERE user_id = $1`, [user.userId]);
      await query(`DELETE FROM weight_entries WHERE user_id = $1`, [user.userId]);
      await query(`DELETE FROM ai_insights WHERE user_id = $1`, [user.userId]);
      await query(`DELETE FROM feedback_items WHERE user_id = $1`, [user.userId]);
      await query(`DELETE FROM users WHERE user_id = $1`, [user.userId]);
      return jsonResponse(200, { deleted: true, userId: user.userId });
    }

    // GET /me — profile + unified cross-app streak
    if (method === 'GET' && rawPath === '/me') {
      await upsertUser(user);
      const streak = await getStreakForUser(user.userId, todayIso);
      return jsonResponse(200, {
        user,
        streak,
      });
    }

    // PUT /me/rest-days — configure weekly rest days (0 = Sun ... 6 = Sat)
    if (method === 'PUT' && rawPath === '/me/rest-days') {
      const body = parseJsonBody<{ restDays?: unknown }>(event.body);
      if (!body || !Array.isArray(body.restDays)) {
        return jsonResponse(400, {
          error: 'Request body must include restDays array (integers 0..6)',
        });
      }
      const restDays = sanitizeRestDays(body.restDays);
      await upsertUser(user);
      await query(
        `UPDATE users SET rest_days = $2::jsonb, updated_at = NOW() WHERE user_id = $1`,
        [user.userId, JSON.stringify(restDays)]
      );
      const streak = await getStreakForUser(user.userId, todayIso);
      return jsonResponse(200, { restDays, streak });
    }

    // GET /ai/chess-weekly — Load persisted Weekly AI Coach insight (zero Gemini calls)
    if (method === 'GET' && rawPath === '/ai/chess-weekly') {
      const res = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = 'weekly:latest'`,
        [user.userId]
      );
      if (res.rows.length === 0) {
        return jsonResponse(200, { coaching: null, cached: false });
      }
      const row = res.rows[0];
      const createdMs = Date.parse(row.created_at);
      return jsonResponse(200, {
        coaching: row.payload,
        cached: true,
        model: row.model,
        createdAt: row.created_at,
        nextRefreshAt: Number.isFinite(createdMs)
          ? new Date(createdMs + WEEKLY_COOLDOWN_MS).toISOString()
          : null,
      });
    }

    // POST /ai/chess-weekly — Gemini Weekly Coaching (cached in DSQL, 24h cooldown)
    if (method === 'POST' && rawPath === '/ai/chess-weekly') {
      const body = parseJsonBody<Record<string, unknown>>(event.body);
      if (!body) {
        return jsonResponse(400, { error: 'Invalid JSON request body' });
      }

      const existing = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = 'weekly:latest'`,
        [user.userId]
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        const createdMs = Date.parse(row.created_at);
        if (
          Number.isFinite(createdMs) &&
          Date.now() - createdMs < WEEKLY_COOLDOWN_MS
        ) {
          return jsonResponse(200, {
            coaching: row.payload,
            cached: true,
            cooldownActive: true,
            model: row.model,
            createdAt: row.created_at,
            nextRefreshAt: new Date(
              createdMs + WEEKLY_COOLDOWN_MS
            ).toISOString(),
          });
        }
      }

      const coaching = await generateWeeklyChessCoach(body);
      await upsertUser(user);
      const saved = await query<{ created_at: string }>(
        `INSERT INTO ai_insights (user_id, insight_key, kind, model, payload, created_at)
         VALUES ($1, 'weekly:latest', 'chess_weekly', $2, $3::jsonb, NOW())
         ON CONFLICT (user_id, insight_key) DO UPDATE SET
           model = EXCLUDED.model,
           payload = EXCLUDED.payload,
           created_at = NOW()
         RETURNING created_at`,
        [user.userId, GEMINI_MODEL, JSON.stringify(coaching)]
      );
      const createdAt = saved.rows[0]?.created_at ?? new Date().toISOString();
      return jsonResponse(200, {
        coaching,
        cached: false,
        model: GEMINI_MODEL,
        createdAt,
        nextRefreshAt: new Date(
          Date.parse(createdAt) + WEEKLY_COOLDOWN_MS
        ).toISOString(),
      });
    }

    // GET /ai/chess-daily?date=YYYY-MM-DD — Load persisted Daily AI Coach insight (zero AI calls)
    if (method === 'GET' && rawPath === '/ai/chess-daily') {
      const dateStr = event.queryStringParameters?.date?.trim() ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return jsonResponse(400, { error: 'Invalid or missing date (expected YYYY-MM-DD)' });
      }
      const insightKey = `daily:${dateStr}`;
      const res = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = $2`,
        [user.userId, insightKey]
      );
      if (res.rows.length === 0) {
        return jsonResponse(200, { coaching: null, cached: false, date: dateStr });
      }
      const row = res.rows[0];
      return jsonResponse(200, {
        coaching: row.payload,
        cached: true,
        date: dateStr,
        model: row.model,
        createdAt: row.created_at,
      });
    }

    // POST /ai/chess-daily — End-of-day Chess Coaching for a completed day (persisted forever per date)
    if (method === 'POST' && rawPath === '/ai/chess-daily') {
      const body = parseJsonBody<Record<string, unknown>>(event.body);
      const dateStr = typeof body?.date === 'string' ? body.date.trim() : '';
      if (!body || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return jsonResponse(400, { error: 'Missing valid date (YYYY-MM-DD)' });
      }
      const localToday = typeof body.localToday === 'string' ? body.localToday.trim() : '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(localToday) && dateStr >= localToday) {
        return jsonResponse(400, {
          error: 'Daily coaching is only available for completed days.',
        });
      }

      const insightKey = `daily:${dateStr}`;
      const forceRefresh = body.forceRefresh === true;
      if (!forceRefresh) {
        const existing = await query<AiInsightRow>(
          `SELECT insight_key, kind, model, payload, created_at
           FROM ai_insights
           WHERE user_id = $1 AND insight_key = $2`,
          [user.userId, insightKey]
        );
        if (existing.rows.length > 0) {
          const row = existing.rows[0];
          return jsonResponse(200, {
            coaching: row.payload,
            cached: true,
            date: dateStr,
            model: row.model,
            createdAt: row.created_at,
          });
        }
      }

      const recentCount = await query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM ai_insights
         WHERE user_id = $1
           AND kind = 'chess_daily'
           AND created_at >= NOW() - INTERVAL '24 hours'`,
        [user.userId]
      );
      if (Number(recentCount.rows[0]?.cnt ?? 0) >= MAX_NEW_GAME_COACH_PER_24H) {
        return jsonResponse(429, {
          error: `Daily coaching generation limit reached (${MAX_NEW_GAME_COACH_PER_24H}/day). Already-generated days remain available anytime.`,
        });
      }

      const coaching = await generateDailyChessCoach(body);
      await upsertUser(user);
      const saved = await query<{ created_at: string }>(
        `INSERT INTO ai_insights (user_id, insight_key, kind, model, payload, created_at)
         VALUES ($1, $2, 'chess_daily', $3, $4::jsonb, NOW())
         ON CONFLICT (user_id, insight_key) DO UPDATE SET
           model = EXCLUDED.model,
           payload = EXCLUDED.payload,
           created_at = NOW()
         RETURNING created_at`,
        [user.userId, insightKey, GEMINI_MODEL, JSON.stringify(coaching)]
      );
      return jsonResponse(200, {
        coaching,
        cached: false,
        date: dateStr,
        model: GEMINI_MODEL,
        createdAt: saved.rows[0]?.created_at ?? new Date().toISOString(),
      });
    }

    // GET /ai/chess-rival?opponent=... — Return persisted head-to-head scouting report (0 Gemini calls)
    if (method === 'GET' && rawPath === '/ai/chess-rival') {
      const rawOpp = event.queryStringParameters?.opponent?.trim().toLowerCase().slice(0, 80);
      if (!rawOpp) {
        return jsonResponse(400, { error: 'Missing opponent query parameter' });
      }
      const insightKey = `rival:v3:${rawOpp}`;
      const existing = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = $2`,
        [user.userId, insightKey]
      );
      if (existing.rows.length === 0) {
        return jsonResponse(200, { coaching: null, cached: false });
      }
      const row = existing.rows[0];
      return jsonResponse(200, {
        coaching: row.payload,
        cached: true,
        model: row.model,
        createdAt: row.created_at,
      });
    }

    // POST /ai/chess-rival — Head-to-head AI scouting report against a frequent opponent
    if (method === 'POST' && rawPath === '/ai/chess-rival') {
      const body = parseJsonBody<Record<string, unknown>>(event.body);
      if (!body || typeof body.opponent !== 'string' || !body.opponent.trim()) {
        return jsonResponse(400, { error: 'Missing opponent in request body' });
      }
      const normOpp = body.opponent.trim().toLowerCase().slice(0, 80);
      const insightKey = `rival:v3:${normOpp}`;
      const forceRefresh = body.forceRefresh === true;

      if (!forceRefresh) {
        const existing = await query<AiInsightRow>(
          `SELECT insight_key, kind, model, payload, created_at
           FROM ai_insights
           WHERE user_id = $1 AND insight_key = $2`,
          [user.userId, insightKey]
        );
        if (existing.rows.length > 0) {
          const row = existing.rows[0];
          return jsonResponse(200, {
            coaching: row.payload,
            cached: true,
            model: row.model,
            createdAt: row.created_at,
          });
        }
      }

      const recentCount = await query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM ai_insights
         WHERE user_id = $1
           AND kind = 'chess_rival'
           AND created_at >= NOW() - INTERVAL '24 hours'`,
        [user.userId]
      );
      if (Number(recentCount.rows[0]?.cnt ?? 0) >= MAX_NEW_GAME_COACH_PER_24H) {
        return jsonResponse(429, {
          error: `Daily rival scouting limit reached (${MAX_NEW_GAME_COACH_PER_24H}/day). Saved scouting reports remain available anytime.`,
        });
      }

      const coaching = await generateRivalChessCoach(body);
      await upsertUser(user);
      const saved = await query<{ created_at: string }>(
        `INSERT INTO ai_insights (user_id, insight_key, kind, model, payload, created_at)
         VALUES ($1, $2, 'chess_rival', $3, $4::jsonb, NOW())
         ON CONFLICT (user_id, insight_key) DO UPDATE SET
           model = EXCLUDED.model,
           payload = EXCLUDED.payload,
           created_at = NOW()
         RETURNING created_at`,
        [user.userId, insightKey, GEMINI_MODEL, JSON.stringify(coaching)]
      );
      return jsonResponse(200, {
        coaching,
        cached: false,
        model: GEMINI_MODEL,
        createdAt: saved.rows[0]?.created_at ?? new Date().toISOString(),
      });
    }

    // GET /ai/chess-game?gameId=... — Return persisted Stockfish-grounded per-game coaching (0 Gemini calls)
    if (method === 'GET' && rawPath === '/ai/chess-game') {
      const rawGameId = event.queryStringParameters?.gameId?.trim().slice(0, 120);
      if (!rawGameId) {
        return jsonResponse(400, { error: 'Missing gameId query parameter' });
      }
      const insightKey = `game:v5:${rawGameId}`;
      const existing = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = $2`,
        [user.userId, insightKey]
      );
      if (existing.rows.length === 0) {
        return jsonResponse(200, { coaching: null, cached: false });
      }
      const row = existing.rows[0];
      return jsonResponse(200, {
        coaching: row.payload,
        cached: true,
        model: row.model,
        createdAt: row.created_at,
      });
    }

    // POST /ai/chess-game — Stockfish-Grounded Per-Game Coach (persisted forever per gameId + daily cap)
    if (method === 'POST' && rawPath === '/ai/chess-game') {
      const body = parseJsonBody<Record<string, unknown>>(event.body);
      if (!body) {
        return jsonResponse(400, { error: 'Invalid JSON request body' });
      }

      const rawGameId =
        typeof body.gameId === 'string' && body.gameId.trim()
          ? body.gameId.trim().slice(0, 120)
          : null;
      const insightKey = rawGameId ? `game:v5:${rawGameId}` : null;

      if (insightKey) {
        const existing = await query<AiInsightRow>(
          `SELECT insight_key, kind, model, payload, created_at
           FROM ai_insights
           WHERE user_id = $1 AND insight_key = $2`,
          [user.userId, insightKey]
        );
        if (existing.rows.length > 0) {
          const row = existing.rows[0];
          return jsonResponse(200, {
            coaching: row.payload,
            cached: true,
            model: row.model,
            createdAt: row.created_at,
          });
        }
      }

      // Enforce daily cap on brand-new game generations
      const recentCountRes = await query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM ai_insights
         WHERE user_id = $1
           AND kind = 'chess_game'
           AND created_at >= NOW() - INTERVAL '24 hours'`,
        [user.userId]
      );
      const recentCount = Number(recentCountRes.rows[0]?.cnt ?? 0);
      if (recentCount >= MAX_NEW_GAME_COACH_PER_24H) {
        return jsonResponse(429, {
          error: `Daily AI game coaching limit reached (${MAX_NEW_GAME_COACH_PER_24H}/day). Already-coached games remain available anytime.`,
        });
      }

      const coaching = await generateGameChessCoach(body);
      let createdAt = new Date().toISOString();
      if (insightKey) {
        await upsertUser(user);
        const saved = await query<{ created_at: string }>(
          `INSERT INTO ai_insights (user_id, insight_key, kind, model, payload, created_at)
           VALUES ($1, $2, 'chess_game', $3, $4::jsonb, NOW())
           ON CONFLICT (user_id, insight_key) DO UPDATE SET
             model = EXCLUDED.model,
             payload = EXCLUDED.payload,
             created_at = NOW()
           RETURNING created_at`,
          [user.userId, insightKey, GEMINI_MODEL, JSON.stringify(coaching)]
        );
        createdAt = saved.rows[0]?.created_at ?? createdAt;
      }
      return jsonResponse(200, {
        coaching,
        cached: false,
        model: GEMINI_MODEL,
        createdAt,
      });
    }

    // GET /ai/workout-coach?workoutId=... — returns cached Coach Breakdown if already generated
    if (method === 'GET' && rawPath === '/ai/workout-coach') {
      const workoutId = event.queryStringParameters?.workoutId?.trim().slice(0, 120);
      if (!workoutId) {
        return jsonResponse(400, { error: 'Missing workoutId query parameter' });
      }
      const insightKey = `workout:v1:${workoutId}`;
      const existing = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = $2`,
        [user.userId, insightKey]
      );
      if (existing.rows.length === 0) {
        return jsonResponse(200, { coaching: null, cached: false });
      }
      const row = existing.rows[0];
      return jsonResponse(200, {
        coaching: row.payload,
        cached: true,
        createdAt: row.created_at,
      });
    }

    // POST /ai/workout-coach — Grounded per-workout Coach Breakdown (permanently cached per workoutId)
    if (method === 'POST' && rawPath === '/ai/workout-coach') {
      const body = parseJsonBody<{ workoutId?: string }>(event.body);
      const workoutId =
        typeof body?.workoutId === 'string' && body.workoutId.trim()
          ? body.workoutId.trim().slice(0, 120)
          : '';
      if (!workoutId) {
        return jsonResponse(400, { error: 'Missing workoutId in request body' });
      }

      const insightKey = `workout:v1:${workoutId}`;
      const existing = await query<AiInsightRow>(
        `SELECT insight_key, kind, model, payload, created_at
         FROM ai_insights
         WHERE user_id = $1 AND insight_key = $2`,
        [user.userId, insightKey]
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        return jsonResponse(200, {
          coaching: row.payload,
          cached: true,
          createdAt: row.created_at,
        });
      }

      const recentCountRes = await query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM ai_insights
         WHERE user_id = $1
           AND kind = 'workout_coach'
           AND created_at >= NOW() - INTERVAL '24 hours'`,
        [user.userId]
      );
      const isAllowlisted = await isEmailAllowed(user.email).catch(() => false);
      const dailyLimit = isAllowlisted ? MAX_NEW_GAME_COACH_PER_24H : 3;
      const recentCount = Number(recentCountRes.rows[0]?.cnt ?? 0);
      if (recentCount >= dailyLimit) {
        return jsonResponse(429, {
          error: `Daily coaching limit reached (${dailyLimit}/day). Already-generated breakdowns remain available anytime.`,
        });
      }

      const wRes = await query<WorkoutRow>(
        `SELECT id, app_id, workout_key, workout_title, completed_at, local_date,
                duration_sec, running_sec, reps, distance_miles, metadata
         FROM workout_sessions
         WHERE user_id = $1 AND id = $2
         LIMIT 1`,
        [user.userId, workoutId]
      );
      if (wRes.rows.length === 0) {
        return jsonResponse(404, { error: 'Workout not found' });
      }
      const w = wRes.rows[0];

      // Build deterministic grounded facts (clipping HR if watch ran longer than planned workout)
      const meta =
        w.metadata && typeof w.metadata === 'object'
          ? (w.metadata as Record<string, unknown>)
          : null;
      const g =
        meta?.garmin && typeof meta.garmin === 'object'
          ? (meta.garmin as {
              title?: string;
              durationSec?: number;
              distanceMiles?: number | null;
              avgHr?: number | null;
              maxHr?: number | null;
              calories?: number | null;
              paceSecPerMile?: number | null;
              hrSeries?: Array<{ t: number; bpm: number }>;
            })
          : null;

      const plannedDurationSec =
        w.app_id !== 'garmin' && w.duration_sec >= 60 ? w.duration_sec : 0;
      const rawSeries =
        Array.isArray(g?.hrSeries) && g.hrSeries.length > 1 ? g.hrSeries : null;
      const isClipped = Boolean(
        plannedDurationSec > 0 &&
          g &&
          (g.durationSec ?? 0) > plannedDurationSec + 30 &&
          rawSeries
      );
      const hrSeries =
        isClipped && rawSeries
          ? rawSeries.filter((pt) => pt.t <= plannedDurationSec)
          : rawSeries;
      const effectiveDurSec = isClipped
        ? plannedDurationSec
        : g?.durationSec || w.duration_sec;

      let hrFacts: Record<string, unknown> | null = null;
      if (hrSeries && hrSeries.length > 1) {
        const avgHr = Math.round(
          hrSeries.reduce((s, p) => s + p.bpm, 0) / hrSeries.length
        );
        const maxHr = hrSeries.reduce((mx, p) => Math.max(mx, p.bpm), 0);
        const estMaxHr = Math.max(190, maxHr + 4);
        const zoneSec: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        for (let i = 0; i < hrSeries.length; i++) {
          const cur = hrSeries[i];
          const nextT =
            i + 1 < hrSeries.length
              ? hrSeries[i + 1].t
              : Math.max(cur.t, effectiveDurSec);
          const dt = Math.max(1, Math.min(120, nextT - cur.t));
          const pct = cur.bpm / estMaxHr;
          const z =
            pct >= 0.9 ? 5 : pct >= 0.8 ? 4 : pct >= 0.7 ? 3 : pct >= 0.6 ? 2 : 1;
          zoneSec[z] += dt;
        }
        const totalZ = Object.values(zoneSec).reduce((a, b) => a + b, 0) || 1;
        const fmtSec = (sec: number) => {
          const m = Math.floor(sec / 60);
          const r = Math.round(sec % 60);
          return `${m}:${r.toString().padStart(2, '0')}`;
        };
        const firstSurge = hrSeries.find((p) => p.bpm >= Math.round(estMaxHr * 0.75));
        const last3Min = hrSeries.filter((p) => p.t >= Math.max(0, effectiveDurSec - 180));
        const cooldownDrop =
          last3Min.length >= 2
            ? last3Min[0].bpm - last3Min[last3Min.length - 1].bpm
            : null;

        hrFacts = {
          clippedToAppDuration: isClipped,
          watchDurationMin: g?.durationSec ? Math.round(g.durationSec / 60) : null,
          analyzedDurationMin: Math.round(effectiveDurSec / 60),
          avgHrBpm: avgHr,
          peakHrBpm: maxHr,
          estimatedMaxHrBpm: estMaxHr,
          firstHighEffortSurgeAtSec: firstSurge ? firstSurge.t : null,
          finalThreeMinHrDropBpm: cooldownDrop,
          timeInZones: {
            zone1WarmUp: { time: fmtSec(zoneSec[1]), pct: Math.round((zoneSec[1] / totalZ) * 100) },
            zone2FatBurn: { time: fmtSec(zoneSec[2]), pct: Math.round((zoneSec[2] / totalZ) * 100) },
            zone3Endurance: { time: fmtSec(zoneSec[3]), pct: Math.round((zoneSec[3] / totalZ) * 100) },
            zone4Threshold: { time: fmtSec(zoneSec[4]), pct: Math.round((zoneSec[4] / totalZ) * 100) },
            zone5Peak: { time: fmtSec(zoneSec[5]), pct: Math.round((zoneSec[5] / totalZ) * 100) },
          },
          sampledHrPointsEvery90s: hrSeries
            .filter((_, idx) => idx % 3 === 0)
            .slice(0, 28)
            .map((p) => ({ min: Math.round((p.t / 60) * 10) / 10, bpm: p.bpm })),
        };
      } else if (g?.avgHr || g?.maxHr) {
        hrFacts = {
          avgHrBpm: g.avgHr ?? null,
          peakHrBpm: g.maxHr ?? null,
        };
      }

      const paceStr =
        g?.paceSecPerMile && g.paceSecPerMile > 0
          ? `${Math.floor(g.paceSecPerMile / 60)}:${Math.round(g.paceSecPerMile % 60)
              .toString()
              .padStart(2, '0')} /mi`
          : null;

      const groundedPayload = {
        app: w.app_id,
        workoutTitle: w.workout_title,
        workoutKey: w.workout_key,
        date: w.local_date,
        plannedDurationMin: w.duration_sec ? Math.round(w.duration_sec / 60) : null,
        runningMinutes: w.running_sec ? Math.round(w.running_sec / 60) : null,
        pushupReps: w.reps ?? null,
        distanceMiles: g?.distanceMiles ?? w.distance_miles ?? null,
        avgPace: paceStr,
        calories: g?.calories ?? null,
        garminActivityTitle: g?.title ?? null,
        heartRate: hrFacts,
      };

      const coaching = await generateWorkoutCoach(groundedPayload);
      await upsertUser(user);
      const saved = await query<{ created_at: string }>(
        `INSERT INTO ai_insights (user_id, insight_key, kind, model, payload, created_at)
         VALUES ($1, $2, 'workout_coach', $3, $4::jsonb, NOW())
         ON CONFLICT (user_id, insight_key) DO UPDATE SET
           model = EXCLUDED.model,
           payload = EXCLUDED.payload,
           created_at = NOW()
         RETURNING created_at`,
        [user.userId, insightKey, GEMINI_MODEL, JSON.stringify(coaching)]
      );

      return jsonResponse(200, {
        coaching,
        cached: false,
        createdAt: saved.rows[0]?.created_at ?? new Date().toISOString(),
      });
    }

    // GET /backups/{appId} or PUT /backups/{appId}
    if (rawPath.startsWith('/backups/')) {
      const appId = event.pathParameters?.appId ?? rawPath.slice('/backups/'.length);
      if (!ALLOWED_APPS.has(appId)) {
        return jsonResponse(400, {
          error: `Unsupported appId "${appId}"`,
          allowed: Array.from(ALLOWED_APPS),
        });
      }

      if (method === 'GET') {
        const res = await query<BackupRow>(
          `SELECT app_id, schema_version, payload, updated_at
           FROM app_backups
           WHERE user_id = $1 AND app_id = $2`,
          [user.userId, appId]
        );
        if (res.rows.length === 0) {
          return jsonResponse(200, { appId, backup: null });
        }
        const row = res.rows[0];
        return jsonResponse(200, {
          appId: row.app_id,
          backup: {
            schemaVersion: row.schema_version,
            payload: row.payload,
            updatedAt: row.updated_at,
          },
        });
      }

      if (method === 'PUT') {
        const body = parseJsonBody<{
          schemaVersion?: number;
          payload?: unknown;
        }>(event.body);
        if (!body || body.payload === undefined || body.payload === null) {
          return jsonResponse(400, { error: 'Request body must include payload' });
        }
        const schemaVersion =
          typeof body.schemaVersion === 'number' &&
          Number.isInteger(body.schemaVersion)
            ? body.schemaVersion
            : 1;

        await upsertUser(user);
        const res = await query<{ updated_at: string }>(
          `INSERT INTO app_backups (user_id, app_id, schema_version, payload, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, NOW())
           ON CONFLICT (user_id, app_id) DO UPDATE SET
             schema_version = EXCLUDED.schema_version,
             payload = EXCLUDED.payload,
             updated_at = NOW()
           RETURNING updated_at`,
          [user.userId, appId, schemaVersion, JSON.stringify(body.payload)]
        );
        await backfillWorkoutsFromBackup(user.userId, appId, body.payload).catch(() => {});
        return jsonResponse(200, {
          appId,
          schemaVersion,
          updatedAt: res.rows[0]?.updated_at ?? new Date().toISOString(),
        });
      }
    }

    // GET /workouts or POST /workouts
    if (rawPath === '/workouts') {
      if (method === 'GET') {
        const appIdFilter = event.queryStringParameters?.appId;
        const limitRaw = Number(event.queryStringParameters?.limit ?? 100);
        const limit = Math.max(1, Math.min(500, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 100));

        const res = appIdFilter
          ? await query<WorkoutRow>(
              `SELECT id, app_id, workout_key, workout_title, completed_at, local_date,
                      duration_sec, running_sec, reps, distance_miles, metadata
               FROM workout_sessions
               WHERE user_id = $1 AND app_id = $2
               ORDER BY completed_at DESC
               LIMIT $3`,
              [user.userId, appIdFilter, limit]
            )
          : await query<WorkoutRow>(
              `SELECT id, app_id, workout_key, workout_title, completed_at, local_date,
                      duration_sec, running_sec, reps, distance_miles, metadata
               FROM workout_sessions
               WHERE user_id = $1
               ORDER BY completed_at DESC
               LIMIT $2`,
              [user.userId, limit]
            );

        const streak = await getStreakForUser(user.userId, todayIso);
        return jsonResponse(200, {
          workouts: res.rows,
          streak,
        });
      }

      if (method === 'POST') {
        const body = parseJsonBody<{
          id?: string;
          appId?: string;
          workoutKey?: string;
          workoutTitle?: string;
          completedAt?: string;
          localDate?: string;
          durationSec?: number;
          runningSec?: number | null;
          reps?: number | null;
          distanceMiles?: number | null;
          metadata?: unknown;
        }>(event.body);

        if (
          !body ||
          typeof body.id !== 'string' ||
          !body.id.trim() ||
          typeof body.appId !== 'string' ||
          !ALLOWED_APPS.has(body.appId) ||
          typeof body.workoutKey !== 'string' ||
          typeof body.workoutTitle !== 'string'
        ) {
          return jsonResponse(400, {
            error: 'Required fields: id, appId, workoutKey, workoutTitle',
          });
        }

        const completedAt =
          typeof body.completedAt === 'string' && !Number.isNaN(Date.parse(body.completedAt))
            ? body.completedAt
            : new Date().toISOString();
        const localDate =
          typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
            ? body.localDate
            : completedAt.slice(0, 10);
        const durationSec =
          typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
            ? Math.max(0, Math.round(body.durationSec))
            : 0;

        await upsertUser(user);
        await query(
          `INSERT INTO workout_sessions (
             user_id, id, app_id, workout_key, workout_title, completed_at, local_date,
             duration_sec, running_sec, reps, distance_miles, metadata, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9, $10, $11, $12::jsonb, NOW())
           ON CONFLICT (user_id, id) DO UPDATE SET
             workout_title = EXCLUDED.workout_title,
             completed_at = EXCLUDED.completed_at,
             local_date = EXCLUDED.local_date,
             duration_sec = EXCLUDED.duration_sec,
             running_sec = EXCLUDED.running_sec,
             reps = EXCLUDED.reps,
             distance_miles = EXCLUDED.distance_miles,
             metadata = EXCLUDED.metadata`,
          [
            user.userId,
            body.id.trim(),
            body.appId,
            body.workoutKey,
            body.workoutTitle,
            completedAt,
            localDate,
            durationSec,
            typeof body.runningSec === 'number' ? Math.round(body.runningSec) : null,
            typeof body.reps === 'number' ? Math.round(body.reps) : null,
            typeof body.distanceMiles === 'number' ? body.distanceMiles : null,
            body.metadata !== undefined ? JSON.stringify(body.metadata) : null,
          ]
        );

        const streak = await getStreakForUser(user.userId, todayIso);
        return jsonResponse(200, { saved: true, id: body.id.trim(), streak });
      }
    }

    // DELETE /workouts/{id}
    if (method === 'DELETE' && rawPath.startsWith('/workouts/')) {
      const id = event.pathParameters?.id ?? rawPath.slice('/workouts/'.length);
      if (!id) {
        return jsonResponse(400, { error: 'Missing workout id' });
      }
      await query(
        `DELETE FROM workout_sessions WHERE user_id = $1 AND id = $2`,
        [user.userId, id]
      );
      const streak = await getStreakForUser(user.userId, todayIso);
      return jsonResponse(200, { deleted: true, id, streak });
    }

    // GET /feedback or POST /feedback
    if (rawPath === '/feedback') {
      const admin = await isAdminEmail(user.email);

      if (method === 'GET') {
        interface FeedbackRow {
          id: string;
          user_id: string;
          user_email: string | null;
          user_name: string | null;
          app_id: string;
          category: string;
          title: string;
          message: string;
          status: string;
          app_version: string | null;
          platform: string | null;
          created_at: string;
          updated_at: string;
        }
        const res = admin
          ? await query<FeedbackRow>(
              `SELECT id, user_id, user_email, user_name, app_id, category, title, message,
                      status, app_version, platform, created_at, updated_at
               FROM feedback_items
               ORDER BY created_at DESC
               LIMIT 200`
            )
          : await query<FeedbackRow>(
              `SELECT id, user_id, user_email, user_name, app_id, category, title, message,
                      status, app_version, platform, created_at, updated_at
               FROM feedback_items
               WHERE user_id = $1
               ORDER BY created_at DESC
               LIMIT 50`,
              [user.userId]
            );
        return jsonResponse(200, {
          isAdmin: admin,
          items: res.rows.map((r) => ({
            id: r.id,
            appId: r.app_id,
            category: r.category,
            title: r.title,
            message: r.message,
            status: r.status,
            appVersion: r.app_version,
            platform: r.platform,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
            ...(admin
              ? { userEmail: r.user_email, userName: r.user_name }
              : {}),
          })),
        });
      }

      if (method === 'POST') {
        const body = parseJsonBody<{
          appId?: string;
          category?: string;
          title?: string;
          message?: string;
          appVersion?: string;
          platform?: string;
        }>(event.body);
        const appId = typeof body?.appId === 'string' ? body.appId.trim() : '';
        const category = typeof body?.category === 'string' ? body.category.trim().toLowerCase() : 'feedback';
        const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : '';
        const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 2000) : '';
        const appVersion = typeof body?.appVersion === 'string' ? body.appVersion.trim().slice(0, 40) : null;
        const platform = typeof body?.platform === 'string' ? body.platform.trim().slice(0, 32) : null;

        if (!ALLOWED_APPS.has(appId)) {
          return jsonResponse(400, { error: 'Invalid appId' });
        }
        if (!['bug', 'feature', 'feedback'].includes(category)) {
          return jsonResponse(400, { error: 'Invalid category (bug, feature, or feedback)' });
        }
        if (title.length < 3 || message.length < 5) {
          return jsonResponse(400, { error: 'Please include a short title and details.' });
        }

        const recentCount = await query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt
           FROM feedback_items
           WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
          [user.userId]
        );
        if (Number(recentCount.rows[0]?.cnt ?? 0) >= 10) {
          return jsonResponse(429, {
            error: 'Feedback limit reached for today (10/day). Thanks for sharing!',
          });
        }

        const id = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        await upsertUser(user);
        const saved = await query<{ created_at: string }>(
          `INSERT INTO feedback_items (
             id, user_id, user_email, user_name, app_id, category, title, message,
             status, app_version, platform, created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new', $9, $10, NOW(), NOW())
           RETURNING created_at`,
          [
            id,
            user.userId,
            user.email,
            user.displayName,
            appId,
            category,
            title,
            message,
            appVersion,
            platform,
          ]
        );
        return jsonResponse(201, {
          id,
          appId,
          category,
          title,
          message,
          status: 'new',
          appVersion,
          platform,
          createdAt: saved.rows[0]?.created_at ?? new Date().toISOString(),
        });
      }
    }

    // PATCH or DELETE /feedback/{id} (admin only)
    if (
      (method === 'PATCH' || method === 'DELETE') &&
      rawPath.startsWith('/feedback/')
    ) {
      const admin = await isAdminEmail(user.email);
      if (!admin) {
        return jsonResponse(403, { error: 'Admin access required' });
      }
      const id = event.pathParameters?.id ?? rawPath.slice('/feedback/'.length);
      if (!id) {
        return jsonResponse(400, { error: 'Missing feedback id' });
      }

      if (method === 'DELETE') {
        await query(`DELETE FROM feedback_items WHERE id = $1`, [id]);
        return jsonResponse(200, { deleted: true, id });
      }

      const body = parseJsonBody<{ status?: string }>(event.body);
      const status = typeof body?.status === 'string' ? body.status.trim().toLowerCase() : '';
      if (!['new', 'planned', 'done', 'archived'].includes(status)) {
        return jsonResponse(400, { error: 'Invalid status (new, planned, done, archived)' });
      }
      await query(
        `UPDATE feedback_items SET status = $2, updated_at = NOW() WHERE id = $1`,
        [id, status]
      );
      return jsonResponse(200, { updated: true, id, status });
    }

    return jsonResponse(404, { error: `Not found: ${method} ${rawPath}` });
  } catch (err) {
    console.error('API handler error:', err);
    return jsonResponse(500, { error: 'Internal server error' });
  }
}
