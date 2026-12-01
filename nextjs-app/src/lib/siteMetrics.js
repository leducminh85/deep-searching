/**
 * Lightweight first-party site analytics stored in local PostgreSQL.
 *
 * Event types:
 *   pageview      – client navigation beacon (path, visitor_id, user_email)
 *   search        – /api/data search, page 1 only (query, result_count, duration_ms)
 *   ai_plan       – /api/search/topic AI keyword plan (duration_ms, status_code)
 *   client_error  – browser error reported to /api/client-errors
 *
 * Seed: the first time stats are read, every Supabase `search_history` row up to that
 * moment is copied in once as a `search` event, replacing any search events tracked
 * before it (they are the same searches). Marker in site_metrics_meta; after that
 * Supabase is never read again for metrics. created_at there is an absolute UTC
 * timestamp, so it maps 1:1 onto occurred_at.
 */
import { getPool } from './localDb';
import { getSupabaseAdminClient } from './adminUsers';
import { DEFAULT_TIME_ZONE, validTimeZone } from './timeZone';

const RETENTION_DAYS = Math.max(Number(process.env.SITE_EVENTS_RETENTION_DAYS || 400), 31);
const EVENT_TYPES = new Set(['pageview', 'search', 'ai_plan', 'client_error']);

let schemaPromise = null;

function clip(value, limit) {
    if (value === null || value === undefined) return null;
    const text = String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    return text ? text.slice(0, limit) : null;
}

function toInt(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.round(number) : null;
}

async function ensureSchemaInternal() {
    const db = getPool();
    await db.query(`
        CREATE TABLE IF NOT EXISTS site_events (
            id BIGSERIAL PRIMARY KEY,
            occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            event_type TEXT NOT NULL,
            path TEXT,
            user_email TEXT,
            visitor_id TEXT,
            query TEXT,
            result_count INTEGER,
            duration_ms INTEGER,
            status_code INTEGER
        )
    `);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_site_events_type_time ON site_events(event_type, occurred_at DESC)`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_site_events_time ON site_events(occurred_at DESC)`);
    await db.query(`
        CREATE TABLE IF NOT EXISTS site_metrics_meta (
            key TEXT PRIMARY KEY,
            value TEXT,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await db.query(`DELETE FROM site_events WHERE occurred_at < NOW() - ($1::int * INTERVAL '1 day')`, [RETENTION_DAYS]);
}

export function ensureSiteMetricsSchema() {
    if (!schemaPromise) {
        schemaPromise = ensureSchemaInternal().catch((err) => {
            schemaPromise = null;
            throw err;
        });
    }
    return schemaPromise;
}

/** Fire-and-forget: never throws, never blocks the caller's response. */
export function recordSiteEvent(event) {
    const type = String(event?.type || '');
    if (!EVENT_TYPES.has(type)) return;

    ensureSiteMetricsSchema()
        .then(() => getPool().query(`
            INSERT INTO site_events (event_type, path, user_email, visitor_id, query, result_count, duration_ms, status_code)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `, [
            type,
            clip(event.path, 300),
            clip(event.userEmail, 320)?.toLowerCase() || null,
            clip(event.visitorId, 64),
            clip(event.query, 500),
            toInt(event.resultCount),
            toInt(event.durationMs),
            toInt(event.statusCode),
        ]))
        .catch((err) => {
            console.error('[site-metrics] Failed to record event:', err.message || err);
        });
}

// v2: v1 stopped at the first tracked search, leaving a gap while production still ran old code.
const SEED_KEY = 'search_history_seeded_v2';
const SEED_LOCK_ID = 774202611;
const SEED_PAGE_SIZE = 1000;
let seedPromise = null;

async function fetchSearchHistoryBefore(cutoffIso) {
    const supabase = getSupabaseAdminClient();
    const rows = [];
    for (let from = 0; ; from += SEED_PAGE_SIZE) {
        const { data, error } = await supabase
            .from('search_history')
            .select('full_query, results_count, user_email, created_at')
            .lt('created_at', cutoffIso)
            .order('created_at', { ascending: true })
            .range(from, from + SEED_PAGE_SIZE - 1);
        if (error) throw new Error(error.message || 'Không đọc được search_history');
        rows.push(...(data || []));
        if (!data || data.length < SEED_PAGE_SIZE) break;
    }
    return rows;
}

async function seedFromSearchHistoryInternal() {
    const db = getPool();
    const done = await db.query(`SELECT 1 FROM site_metrics_meta WHERE key = $1`, [SEED_KEY]);
    if (done.rowCount) return;

    // Import everything up to now; tracked search events before this moment are dropped below
    // because search_history already holds the same searches.
    const cutoff = new Date().toISOString();
    const rows = await fetchSearchHistoryBefore(cutoff);

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        const lock = await client.query('SELECT pg_try_advisory_xact_lock($1) AS ok', [SEED_LOCK_ID]);
        if (!lock.rows[0]?.ok) {
            await client.query('ROLLBACK');
            return;
        }
        const again = await client.query(`SELECT 1 FROM site_metrics_meta WHERE key = $1`, [SEED_KEY]);
        if (again.rowCount) {
            await client.query('ROLLBACK');
            return;
        }

        await client.query(`DELETE FROM site_events WHERE event_type = 'search' AND occurred_at < $1`, [cutoff]);

        for (let index = 0; index < rows.length; index += 2000) {
            const batch = rows.slice(index, index + 2000).filter((row) => row.created_at);
            await client.query(`
                INSERT INTO site_events (occurred_at, event_type, path, user_email, query, result_count)
                SELECT t.occurred_at, 'search', '/api/data', t.user_email, t.query, t.result_count
                FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::int[])
                    AS t(occurred_at, user_email, query, result_count)
            `, [
                batch.map((row) => row.created_at),
                batch.map((row) => clip(row.user_email, 320)?.toLowerCase() || null),
                batch.map((row) => clip(row.full_query, 500)),
                batch.map((row) => toInt(row.results_count)),
            ]);
        }

        await client.query(
            `INSERT INTO site_metrics_meta (key, value) VALUES ($1, $2)`,
            [SEED_KEY, JSON.stringify({ imported: rows.length, cutoff })]
        );
        await client.query('COMMIT');
        console.info(`[site-metrics] Seeded ${rows.length} searches from search_history (before ${cutoff}).`);
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

/** One-time import of historical searches; failures are logged and retried on a later read. */
function seedFromSearchHistoryOnce() {
    if (!seedPromise) {
        seedPromise = seedFromSearchHistoryInternal().catch((err) => {
            console.error('[site-metrics] search_history seed failed:', err.message || err);
            seedPromise = null;
        });
    }
    return seedPromise;
}

function num(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

export async function getPerformanceStats({ days = 30, timeZone = null } = {}) {
    await ensureSiteMetricsSchema();
    await seedFromSearchHistoryOnce();
    const db = getPool();
    // Group days in the viewer's own time zone (sent by the admin's browser).
    const tz = validTimeZone(timeZone) || DEFAULT_TIME_ZONE;
    const rangeDays = Math.min(Math.max(Number(days) || 30, 7), 90);

    // Pageviews were only tracked from the first recorded pageview onward; before that,
    // each search stands in for a visit (searches are the only historical signal we have).
    const firstPageview = await db.query(`SELECT MIN(occurred_at) AS first FROM site_events WHERE event_type = 'pageview'`);
    const viewsSince = firstPageview.rows[0]?.first || new Date();
    const isView = (alias) => `(${alias}.event_type = 'pageview' OR (${alias}.event_type = 'search' AND ${alias}.occurred_at < $2))`;

    // "today" and "this month" are calendar boundaries in the metrics time zone.
    const bounds = `
        WITH b AS (
            SELECT
                (date_trunc('day', NOW() AT TIME ZONE $1) AT TIME ZONE $1) AS day_start,
                (date_trunc('month', NOW() AT TIME ZONE $1) AT TIME ZONE $1) AS month_start
        )
    `;

    const [summary, daily, byHour, system] = await Promise.all([
        db.query(`
            ${bounds}
            SELECT
                COUNT(*) FILTER (WHERE ${isView('e')} AND e.occurred_at >= b.day_start)::int AS pageviews_today,
                COUNT(*) FILTER (WHERE ${isView('e')})::int AS pageviews_month,
                COUNT(*) FILTER (WHERE e.event_type = 'search' AND e.occurred_at >= b.day_start)::int AS searches_today,
                COUNT(*) FILTER (WHERE e.event_type = 'search')::int AS searches_month,
                COUNT(*) FILTER (WHERE e.event_type = 'ai_plan' AND e.occurred_at >= b.day_start)::int AS ai_plans_today,
                COUNT(*) FILTER (WHERE e.event_type = 'ai_plan')::int AS ai_plans_month,
                COUNT(DISTINCT e.user_email) FILTER (WHERE e.occurred_at >= b.day_start)::int AS active_users_today,
                COUNT(DISTINCT e.user_email)::int AS active_users_month,
                COUNT(*) FILTER (WHERE e.event_type = 'client_error' AND e.occurred_at >= b.day_start)::int AS client_errors_today,
                COUNT(*) FILTER (WHERE e.event_type = 'client_error')::int AS client_errors_month,
                ROUND(AVG(e.duration_ms) FILTER (WHERE e.event_type = 'ai_plan'))::int AS ai_plan_avg_ms_month,
                COUNT(*) FILTER (WHERE e.event_type = 'search' AND e.result_count = 0)::int AS zero_result_searches_month
            FROM b
            LEFT JOIN site_events e ON e.occurred_at >= b.month_start
            GROUP BY b.day_start, b.month_start
        `, [tz, viewsSince]),
        db.query(`
            WITH days AS (
                SELECT generate_series(
                    date_trunc('day', NOW() AT TIME ZONE $1) - (($3::int - 1) * INTERVAL '1 day'),
                    date_trunc('day', NOW() AT TIME ZONE $1),
                    INTERVAL '1 day'
                ) AS day
            ),
            ev AS (
                SELECT date_trunc('day', occurred_at AT TIME ZONE $1) AS day, *
                FROM site_events
                WHERE occurred_at >= (date_trunc('day', NOW() AT TIME ZONE $1) - (($3::int - 1) * INTERVAL '1 day')) AT TIME ZONE $1
            )
            SELECT
                to_char(d.day, 'YYYY-MM-DD') AS day,
                COUNT(*) FILTER (WHERE ${isView('ev')})::int AS pageviews,
                COUNT(*) FILTER (WHERE ev.event_type = 'search')::int AS searches,
                COUNT(DISTINCT ev.user_email)::int AS active_users
            FROM days d
            LEFT JOIN ev ON ev.day = d.day
            GROUP BY d.day
            ORDER BY d.day
        `, [tz, viewsSince, rangeDays]),
        // Search habit: searches per hour of day (viewer's zone) over the last 3 months,
        // averaged over the calendar days in that window (or since the first search, if later).
        db.query(`
            WITH w AS (
                SELECT
                    (NOW() AT TIME ZONE $1)::date AS today,
                    ((NOW() AT TIME ZONE $1)::date - INTERVAL '3 months')::date + 1 AS start_day
            ),
            s AS (
                SELECT e.occurred_at AT TIME ZONE $1 AS local_at
                FROM site_events e, w
                WHERE e.event_type = 'search'
                  AND (e.occurred_at AT TIME ZONE $1)::date >= w.start_day
            ),
            span AS (
                SELECT GREATEST(w.today - GREATEST(MIN(s.local_at)::date, w.start_day) + 1, 1) AS days
                FROM w LEFT JOIN s ON TRUE
                GROUP BY w.today, w.start_day
            )
            SELECT
                h.hour,
                COUNT(s.local_at)::int AS searches,
                (SELECT days FROM span)::int AS days
            FROM generate_series(0, 23) AS h(hour)
            LEFT JOIN s ON EXTRACT(HOUR FROM s.local_at)::int = h.hour
            GROUP BY h.hour
            ORDER BY h.hour
        `, [tz]),
        db.query(`
            SELECT
                pg_database_size(current_database())::bigint AS db_bytes,
                (SELECT MIN(occurred_at) FROM site_events) AS tracking_since
        `),
    ]);

    const s = summary.rows[0] || {};
    const memory = process.memoryUsage();

    return {
        time_zone: tz,
        range_days: rangeDays,
        generated_at: new Date().toISOString(),
        summary: Object.fromEntries(Object.entries(s).map(([key, value]) => [key, value === null ? null : num(value)])),
        daily: daily.rows.map((row) => ({
            day: row.day,
            pageviews: num(row.pageviews),
            searches: num(row.searches),
            active_users: num(row.active_users),
        })),
        searches_by_hour: (() => {
            const total = byHour.rows.reduce((sum, row) => sum + num(row.searches), 0);
            const spanDays = num(byHour.rows[0]?.days) || 1;
            return {
                days: total ? spanDays : 0,
                total,
                hours: byHour.rows.map((row) => ({
                    hour: num(row.hour),
                    searches: num(row.searches),
                    avg_per_day: total ? num(row.searches) / spanDays : 0,
                    share: total ? num(row.searches) / total : 0,
                })),
            };
        })(),
        system: {
            db_bytes: num(system.rows[0]?.db_bytes),
            tracking_since: system.rows[0]?.tracking_since || null,
            pageviews_tracked_since: firstPageview.rows[0]?.first || null,
            process_uptime_seconds: Math.round(process.uptime()),
            memory_rss_bytes: memory.rss,
            memory_heap_used_bytes: memory.heapUsed,
        },
    };
}
