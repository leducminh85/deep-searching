import { getPool } from './localDb';
import { getSupabaseAdminClient } from './adminUsers';

/**
 * Per-user search history and saved filter presets, stored in the local Postgres.
 */

const HISTORY_LIMIT = 5;
const HISTORY_KEEP = 30;
const PRESET_LIMIT = 50;
const VALID_MODES = new Set(['and', 'or', 'ai']);

let schemaPromise = null;

export function ensureUserFeatureSchema() {
    if (!schemaPromise) {
        schemaPromise = (async () => {
            const db = getPool();
            await db.query(`
                CREATE TABLE IF NOT EXISTS user_search_history (
                    id BIGSERIAL PRIMARY KEY,
                    user_email TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    terms JSONB NOT NULL DEFAULT '[]'::jsonb,
                    topic TEXT,
                    plan JSONB,
                    dedupe_key TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `);
            await db.query(`CREATE INDEX IF NOT EXISTS idx_user_search_history_user ON user_search_history(user_email, created_at DESC)`);
            await db.query(`
                CREATE TABLE IF NOT EXISTS user_filter_presets (
                    id BIGSERIAL PRIMARY KEY,
                    user_email TEXT NOT NULL,
                    name TEXT NOT NULL,
                    filters JSONB NOT NULL DEFAULT '{}'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `);
            await db.query(`CREATE INDEX IF NOT EXISTS idx_user_filter_presets_user ON user_filter_presets(user_email)`);
            await db.query(`
                CREATE TABLE IF NOT EXISTS user_search_history_seeded (
                    user_email TEXT PRIMARY KEY,
                    imported INT NOT NULL DEFAULT 0,
                    seeded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `);
        })().catch((err) => {
            schemaPromise = null;
            throw err;
        });
    }
    return schemaPromise;
}

const cleanText = (value, max = 200) => String(value ?? '').trim().slice(0, max);

function normalizeHistoryRow(row) {
    return {
        id: String(row.id),
        mode: row.mode,
        terms: Array.isArray(row.terms) ? row.terms : [],
        topic: row.topic || null,
        plan: row.plan || null,
        created_at: row.created_at,
    };
}

function keywordDedupeKey(mode, terms) {
    return `${mode}:${terms.map((term) => term.toLowerCase()).join('\u0001')}`;
}

const seedingUsers = new Map();

/**
 * First time a user's history is read, import their latest keyword searches from the
 * Supabase search_history log so the dropdown is not empty for existing users.
 */
async function seedHistoryFromSupabase(userEmail) {
    const db = getPool();
    const done = await db.query(`SELECT 1 FROM user_search_history_seeded WHERE user_email = $1`, [userEmail]);
    if (done.rowCount) return;

    const { data, error } = await getSupabaseAdminClient()
        .from('search_history')
        .select('full_query, keywords, search_mode, created_at')
        .eq('user_email', userEmail)
        .order('created_at', { ascending: false })
        .limit(200);
    if (error) throw new Error(error.message || 'Không đọc được search_history');

    const seen = new Set();
    const entries = [];
    for (const row of data || []) {
        const mode = String(row.search_mode || '').toLowerCase();
        if (mode !== 'and' && mode !== 'or') continue;
        const source = Array.isArray(row.keywords) && row.keywords.length
            ? row.keywords
            : String(row.full_query || '').split(',');
        const terms = source.map((term) => cleanText(term, 120)).filter(Boolean).slice(0, 30);
        if (!terms.length) continue;
        const key = keywordDedupeKey(mode, terms);
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({ mode, terms, key, created_at: row.created_at });
        if (entries.length >= HISTORY_LIMIT) break;
    }

    for (const entry of entries) {
        await db.query(`
            INSERT INTO user_search_history (user_email, mode, terms, dedupe_key, created_at)
            SELECT $1, $2, $3::jsonb, $4, $5
            WHERE NOT EXISTS (SELECT 1 FROM user_search_history WHERE user_email = $1 AND dedupe_key = $4)
        `, [userEmail, entry.mode, JSON.stringify(entry.terms), entry.key, entry.created_at || new Date()]);
    }
    await db.query(
        `INSERT INTO user_search_history_seeded (user_email, imported) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [userEmail, entries.length],
    );
}

function seedHistoryOnce(userEmail) {
    if (!seedingUsers.has(userEmail)) {
        const promise = seedHistoryFromSupabase(userEmail)
            .catch((err) => console.error('[search-history] Supabase seed failed:', err.message || err))
            .finally(() => seedingUsers.delete(userEmail));
        seedingUsers.set(userEmail, promise);
    }
    return seedingUsers.get(userEmail);
}

export async function listSearchHistory(userEmail, limit = HISTORY_LIMIT) {
    await ensureUserFeatureSchema();
    await seedHistoryOnce(userEmail);
    const result = await getPool().query(
        `SELECT * FROM user_search_history WHERE user_email = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
        [userEmail, limit],
    );
    return result.rows.map(normalizeHistoryRow);
}

/** Records one search; an identical earlier search moves to the top instead of repeating. */
export async function addSearchHistory(userEmail, entry = {}) {
    const mode = String(entry.mode || '').toLowerCase();
    if (!VALID_MODES.has(mode)) throw new Error('Invalid search mode');

    const terms = (Array.isArray(entry.terms) ? entry.terms : [])
        .map((term) => cleanText(term, 120))
        .filter(Boolean)
        .slice(0, 30);
    const topic = mode === 'ai' ? cleanText(entry.topic, 240) : null;
    if (mode === 'ai' ? !topic : terms.length === 0) throw new Error('Empty search');

    const plan = mode === 'ai' && entry.plan && typeof entry.plan === 'object' ? entry.plan : null;
    const dedupeKey = mode === 'ai'
        ? `ai:${topic.toLowerCase()}`
        : keywordDedupeKey(mode, terms);

    await ensureUserFeatureSchema();
    const db = getPool();
    await db.query(`DELETE FROM user_search_history WHERE user_email = $1 AND dedupe_key = $2`, [userEmail, dedupeKey]);
    const inserted = await db.query(`
        INSERT INTO user_search_history (user_email, mode, terms, topic, plan, dedupe_key)
        VALUES ($1, $2, $3::jsonb, $4, $5::jsonb, $6)
        RETURNING *
    `, [userEmail, mode, JSON.stringify(terms), topic, plan ? JSON.stringify(plan) : null, dedupeKey]);
    await db.query(`
        DELETE FROM user_search_history
        WHERE user_email = $1 AND id NOT IN (
            SELECT id FROM user_search_history WHERE user_email = $1 ORDER BY created_at DESC, id DESC LIMIT $2
        )
    `, [userEmail, HISTORY_KEEP]);
    return normalizeHistoryRow(inserted.rows[0]);
}

function normalizePresetFilters(filters = {}) {
    const days = Number(filters.datePresetDays);
    const channels = Array.isArray(filters.selectedChannels)
        ? filters.selectedChannels.map((name) => cleanText(name, 300)).filter(Boolean)
        : null;
    return {
        minViews: cleanText(filters.minViews, 20).replace(/[^\d]/g, ''),
        maxViews: cleanText(filters.maxViews, 20).replace(/[^\d]/g, ''),
        datePresetDays: Number.isInteger(days) && days > 0 && days <= 3650 ? days : null,
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate || '') ? filters.startDate : '',
        endDate: /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate || '') ? filters.endDate : '',
        // null means "all channels", so channels added later are included too.
        selectedChannels: channels,
    };
}

function normalizePresetRow(row) {
    return {
        id: String(row.id),
        name: row.name,
        filters: normalizePresetFilters(row.filters || {}),
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

export async function listFilterPresets(userEmail) {
    await ensureUserFeatureSchema();
    const result = await getPool().query(
        `SELECT * FROM user_filter_presets WHERE user_email = $1 ORDER BY created_at ASC, id ASC`,
        [userEmail],
    );
    return result.rows.map(normalizePresetRow);
}

export async function createFilterPreset(userEmail, { name, filters }) {
    const cleanName = cleanText(name, 60);
    if (!cleanName) throw new Error('Tên bộ lọc không được để trống');
    await ensureUserFeatureSchema();
    const db = getPool();
    const count = await db.query(`SELECT COUNT(*)::int AS n FROM user_filter_presets WHERE user_email = $1`, [userEmail]);
    if (count.rows[0].n >= PRESET_LIMIT) throw new Error(`Tối đa ${PRESET_LIMIT} bộ lọc`);
    const result = await db.query(`
        INSERT INTO user_filter_presets (user_email, name, filters)
        VALUES ($1, $2, $3::jsonb)
        RETURNING *
    `, [userEmail, cleanName, JSON.stringify(normalizePresetFilters(filters))]);
    return normalizePresetRow(result.rows[0]);
}

export async function updateFilterPreset(userEmail, id, { name, filters } = {}) {
    const sets = [];
    const params = [userEmail, id];
    if (name !== undefined) {
        const cleanName = cleanText(name, 60);
        if (!cleanName) throw new Error('Tên bộ lọc không được để trống');
        params.push(cleanName);
        sets.push(`name = $${params.length}`);
    }
    if (filters !== undefined) {
        params.push(JSON.stringify(normalizePresetFilters(filters)));
        sets.push(`filters = $${params.length}::jsonb`);
    }
    if (!sets.length) return null;
    await ensureUserFeatureSchema();
    const result = await getPool().query(`
        UPDATE user_filter_presets SET ${sets.join(', ')}, updated_at = NOW()
        WHERE user_email = $1 AND id = $2
        RETURNING *
    `, params);
    return result.rows[0] ? normalizePresetRow(result.rows[0]) : null;
}

export async function deleteFilterPreset(userEmail, id) {
    await ensureUserFeatureSchema();
    const result = await getPool().query(
        `DELETE FROM user_filter_presets WHERE user_email = $1 AND id = $2`,
        [userEmail, id],
    );
    return result.rowCount > 0;
}
