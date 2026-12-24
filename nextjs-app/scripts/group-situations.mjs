/**
 * Groups videos that show the same situation (the same bodycam footage re-cut or re-narrated)
 * by comparing captions, and writes the result to video_situations.
 *
 * Two videos share footage when they share rare wording at many separate places, in the same
 * order. Rare wording matters because officers read the same rights and sobriety-test script in
 * unrelated videos; separate places matter because sister channels share the same sponsor read.
 * Captions of the same footage can differ a lot (machine translation), so far less overlap is
 * enough when both videos also state the same incident date.
 * Compilations (several unrelated situations in one video) are left ungrouped.
 *
 * Usage: node scripts/group-situations.mjs [--dry-run]   (needs LOCAL_DATABASE_URL)
 */
import pg from 'pg';

const DRY_RUN = process.argv.includes('--dry-run');
const PAGE = 500;
const MIN_WORDS = 60;
const SHINGLE = 6;          // words per compared phrase
const SAMPLE = 6;           // keep one phrase in six
const RARE_DF = 15;         // a phrase counts only if its rarest 3 words occur in at most this many videos
const WINDOW = 100;         // words per "place"
const BUCKETS = 1 << 26;
const MIN_PLACES = 6;       // long videos: places in common...
const MIN_COVERAGE = 0.18;  // ...and their share of the shorter video
const SHORT_MIN_PLACES = 3; // short videos
const SHORT_MIN_COVERAGE = 0.45;
const SAME_DATE_MIN_PLACES = 2; // both videos state the same incident date
const MIN_ORDER = 0.7;
const MIN_LINKED = 0.5;     // share of cross pairs that must match before two groups merge
const COMPILATION_TITLE = /\b(top \d+|compilation|\d+ (times|minutes|most|of the)|part \d+|#\d+|when [a-z' ]*(s|people|women|men|kids|teens) |meltdowns|moments|worst)\b/i;

const connectionString = process.env.LOCAL_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
    console.error('LOCAL_DATABASE_URL is not set');
    process.exit(1);
}
const pool = new pg.Pool({ connectionString, max: 1 });
const log = (message) => console.log(message);

// ---- Incident date ("On September 4th, 2025, officers..."), if the video states exactly one ----
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE_PATTERN = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20[0-2]\\d)\\b`, 'gi');
function incidentDate(text) {
    const found = new Set();
    for (const [, month, day, year] of text.matchAll(DATE_PATTERN)) {
        found.add(Number(year) * 10000 + (MONTHS.indexOf(month.toLowerCase()) + 1) * 100 + Number(day));
    }
    return found.size === 1 ? [...found][0] : null;
}

// ---- Text to hashes ----
function wordHashes(text) {
    const words = String(text || '').toLowerCase().replace(/\u2019/g, "'").match(/[a-z0-9']+/g) || [];
    const out = new Int32Array(words.length);
    for (let i = 0; i < words.length; i++) {
        let h = 0x811c9dc5;
        const w = words[i];
        for (let j = 0; j < w.length; j++) h = Math.imul(h ^ w.charCodeAt(j), 0x01000193);
        out[i] = h;
    }
    return out;
}

function mix(h) {
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
}

function gramHashes(words, size, seed) {
    const n = words.length - size + 1;
    const out = new Uint32Array(Math.max(n, 0));
    for (let i = 0; i < n; i++) {
        let h = seed;
        for (let j = 0; j < size; j++) h = Math.imul(h, 0x01000193) + mix(words[i + j] ^ seed) | 0;
        out[i] = mix(h);
    }
    return out;
}
const trigramBuckets = (words) => {
    const grams = gramHashes(words, 3, 0x1b873593);
    for (let i = 0; i < grams.length; i++) grams[i] &= BUCKETS - 1;
    return grams;
};

async function* captions() {
    let lastId = 0;
    for (;;) {
        const { rows } = await pool.query(
            `SELECT id, title, caption, left(summary, 1500) AS summary FROM videos
             WHERE id > $1 AND length(caption) > 300 ORDER BY id LIMIT ${PAGE}`,
            [lastId],
        );
        if (!rows.length) return;
        yield* rows;
        lastId = rows[rows.length - 1].id;
    }
}

// ---- Pass 1: in how many videos does each 3-word phrase occur ----
async function countTrigrams() {
    const df = new Uint8Array(BUCKETS);
    for await (const row of captions()) {
        const grams = trigramBuckets(wordHashes(row.caption)).sort();
        for (let i = 0; i < grams.length; i++) {
            if (i && grams[i] === grams[i - 1]) continue;
            if (df[grams[i]] < 255) df[grams[i]]++;
        }
    }
    return df;
}

// ---- Pass 2: the rare phrases of each video, with their positions ----
async function collectPhrases(df) {
    let capacity = 1 << 22;
    let size = 0;
    let keys = new Float64Array(capacity);
    let positions = new Int32Array(capacity);
    let owners = new Int32Array(capacity);
    const videos = [];
    for await (const row of captions()) {
        const words = wordHashes(row.caption);
        if (words.length < MIN_WORDS) continue;
        const doc = videos.length;
        const start = size;
        const rarity = trigramBuckets(words);
        const high = gramHashes(words, SHINGLE, 0x2f1b3c5d);
        const low = gramHashes(words, SHINGLE, 0x6a09e667);
        const seen = new Set();
        for (let i = 0; i < high.length; i++) {
            if (high[i] % SAMPLE) continue;
            let rarest = 255;
            for (let j = 0; j <= SHINGLE - 3; j++) rarest = Math.min(rarest, df[rarity[i + j]]);
            if (rarest < 2 || rarest > RARE_DF) continue;
            const key = high[i] * 2097152 + (low[i] >>> 11);
            if (seen.has(key)) continue;
            seen.add(key);
            if (size === capacity) {
                capacity *= 2;
                const grow = (Type, old) => { const next = new Type(capacity); next.set(old); return next; };
                keys = grow(Float64Array, keys);
                positions = grow(Int32Array, positions);
                owners = grow(Int32Array, owners);
            }
            keys[size] = key;
            positions[size] = i;
            owners[size] = doc;
            size++;
        }
        videos.push({
            id: row.id,
            title: row.title || '',
            words: words.length,
            incident: incidentDate(`${row.caption} ${row.summary || ''}`),
            start,
            end: size,
        });
    }
    return { videos, keys, positions, owners, size };
}

// ---- Compare ----
const places = (list) => new Set(list.map((p) => Math.floor(p / WINDOW))).size;
function span(list, length) {
    const sorted = [...list].sort((a, b) => a - b);
    return [sorted[Math.floor((sorted.length - 1) * 0.05)] / length, sorted[Math.ceil((sorted.length - 1) * 0.95)] / length];
}

function findLinks({ videos, keys, positions, owners, size }) {
    const slots = 1 << 23;
    const heads = new Int32Array(slots).fill(-1);
    const next = new Int32Array(size);
    const slotOf = (key) => mix(Math.floor(key / 2097152) | 0) & (slots - 1);
    // Filled backwards so every chain runs in ascending video order.
    for (let i = size - 1; i >= 0; i--) {
        const slot = slotOf(keys[i]);
        next[i] = heads[slot];
        heads[slot] = i;
    }
    const links = videos.map(() => new Map()); // video -> other -> { from, to, strength }
    for (let a = 0; a < videos.length; a++) {
        const shared = new Map();
        for (let i = videos[a].start; i < videos[a].end; i++) {
            for (let k = next[i]; k !== -1; k = next[k]) {
                if (keys[k] !== keys[i] || owners[k] === a) continue;
                let hit = shared.get(owners[k]);
                if (!hit) shared.set(owners[k], hit = [[], []]);
                hit[0].push(positions[i]);
                hit[1].push(positions[k]);
            }
        }
        for (const [b, [inA, inB]] of shared) {
            if (inA.length < 3) continue;
            const common = Math.min(places(inA), places(inB));
            const coverage = common / (Math.min(videos[a].words, videos[b].words) / WINDOW);
            const enough = (common >= MIN_PLACES && coverage >= MIN_COVERAGE)
                || (common >= SHORT_MIN_PLACES && coverage >= SHORT_MIN_COVERAGE)
                || (common >= SAME_DATE_MIN_PLACES && videos[a].incident && videos[a].incident === videos[b].incident);
            if (!enough) continue;
            let ordered = 0; // inA is already ascending
            for (let i = 1; i < inB.length; i++) if (inB[i] > inB[i - 1]) ordered++;
            if (ordered / (inB.length - 1) < MIN_ORDER) continue;
            const spanA = span(inA, videos[a].words);
            const spanB = span(inB, videos[b].words);
            links[a].set(b, { own: spanA, other: spanB, strength: coverage });
            links[b].set(a, { own: spanB, other: spanA, strength: coverage });
        }
    }
    return links;
}

// ---- Group ----
const overlap = (x, y) => Math.max(0, Math.min(x[1], y[1]) - Math.max(x[0], y[0]))
    / Math.max(1e-6, Math.min(x[1] - x[0], y[1] - y[0]));
const cover = (list) => [Math.min(...list.map((l) => l.own[0])), Math.max(...list.map((l) => l.own[1]))];
const hasSeparateParts = (spans) => spans.some((x, i) => spans.some((y, j) => j < i && overlap(x, y) < 0.3));

function findCompilations(videos, links) {
    const compilations = new Set();
    links.forEach((own, v) => {
        if (own.size < 2) return;
        // Matches that do not match each other, on different parts of the video.
        const seen = new Set();
        const parts = [];
        for (const first of own.keys()) {
            if (seen.has(first)) continue;
            seen.add(first);
            const stack = [first];
            const part = [];
            while (stack.length) {
                const x = stack.pop();
                part.push(own.get(x));
                for (const y of links[x].keys()) if (own.has(y) && !seen.has(y)) { seen.add(y); stack.push(y); }
            }
            parts.push(part);
        }
        if (parts.length > 1 && hasSeparateParts(parts.map(cover))) compilations.add(v);
    });
    const found = new Set(compilations);
    links.forEach((own, v) => {
        // Only one of its situations is in the library: the title gives it away.
        if (found.has(v) || !COMPILATION_TITLE.test(videos[v].title)) return;
        const rest = [...own].filter(([other]) => !found.has(other)).map(([, link]) => link);
        if (!rest.length) return;
        const [from, to] = cover(rest);
        if (to - from < 0.6 && rest.some((l) => l.other[1] - l.other[0] >= 0.5)) compilations.add(v);
    });
    return compilations;
}

function cluster(links, skip) {
    const groupOf = new Map();
    const members = new Map();
    const between = new Map();
    const edges = [];
    links.forEach((own, a) => {
        if (!own.size || skip.has(a)) return;
        groupOf.set(a, a);
        members.set(a, [a]);
        between.set(a, new Map());
        for (const [b, link] of own) if (a < b && !skip.has(b)) edges.push([link.strength, a, b]);
    });
    for (const [, a, b] of edges) { between.get(a).set(b, 1); between.get(b).set(a, 1); }
    edges.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
    for (const [, a, b] of edges) {
        let x = groupOf.get(a);
        let y = groupOf.get(b);
        if (x === y) continue;
        if (between.get(x).get(y) / (members.get(x).length * members.get(y).length) < MIN_LINKED) continue;
        if (members.get(x).length < members.get(y).length) [x, y] = [y, x];
        for (const m of members.get(y)) { groupOf.set(m, x); members.get(x).push(m); }
        members.delete(y);
        for (const [z, count] of between.get(y)) {
            between.get(z).delete(y);
            if (z === x) continue;
            between.get(x).set(z, (between.get(x).get(z) || 0) + count);
            between.get(z).set(x, (between.get(z).get(x) || 0) + count);
        }
        between.delete(y);
    }
    return { groupOf, members };
}

function groupVideos(videos, links, excluded) {
    const skip = findCompilations(videos, links);
    // Videos taken out by hand are left out before clustering, so they cannot tie two groups together.
    for (const v of excluded) skip.add(v);
    const { groupOf } = cluster(links, skip);
    // A video tied to several groups through different parts is a compilation too.
    for (const v of groupOf.keys()) {
        const byGroup = new Map();
        for (const [other, link] of links[v]) {
            const group = groupOf.get(other);
            if (group === undefined) continue;
            if (!byGroup.has(group)) byGroup.set(group, []);
            byGroup.get(group).push(link);
        }
        if (byGroup.size > 1 && hasSeparateParts([...byGroup.values()].map(cover))) skip.add(v);
    }
    const { members } = cluster(links, skip);
    return { groups: [...members.values()].filter((m) => m.length > 1), compilations: [...skip].filter((v) => !excluded.has(v)).length };
}

async function save(videos, groups) {
    const ids = [];
    const groupIds = [];
    for (const group of groups) {
        // The lowest video id names the group, so it stays stable between runs.
        const groupId = Math.min(...group.map((v) => videos[v].id));
        for (const v of group) { ids.push(videos[v].id); groupIds.push(groupId); }
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query('DELETE FROM video_situations');
        await client.query(
            `INSERT INTO video_situations (video_id, group_id)
             SELECT t.video_id, t.group_id FROM unnest($1::int[], $2::int[]) AS t(video_id, group_id)
             WHERE EXISTS (SELECT 1 FROM videos v WHERE v.id = t.video_id)`,
            [ids, groupIds],
        );
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

try {
    const startedAt = Date.now();
    await pool.query(`
        CREATE TABLE IF NOT EXISTS video_situations (
            video_id INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
            group_id INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_video_situations_group_id ON video_situations(group_id);
        CREATE TABLE IF NOT EXISTS video_situation_edits (
            video_id INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
            action TEXT NOT NULL CHECK (action IN ('detach', 'hide')),
            user_email TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);
    const phrases = await collectPhrases(await countTrigrams());
    const links = findLinks(phrases);
    // Videos taken out of their group (or hidden) by hand on /duplicate stay out.
    const edited = new Set((await pool.query('SELECT video_id FROM video_situation_edits')).rows.map((r) => r.video_id));
    const excluded = new Set();
    phrases.videos.forEach((video, v) => { if (edited.has(video.id)) excluded.add(v); });
    const { groups, compilations } = groupVideos(phrases.videos, links, excluded);
    // An empty result from a non-empty library means something went wrong: keep the last one.
    if (!DRY_RUN && (groups.length || phrases.videos.length < 100)) await save(phrases.videos, groups);
    const grouped = groups.reduce((sum, g) => sum + g.length, 0);
    log(JSON.stringify({
        videos: phrases.videos.length,
        groups: groups.length,
        grouped,
        duplicates: grouped - groups.length,
        compilations,
        seconds: Math.round((Date.now() - startedAt) / 1000),
        memory_mb: Math.round(process.memoryUsage().rss / 1048576),
    }));
} catch (err) {
    console.error(err.message);
    process.exitCode = 1;
} finally {
    await pool.end();
}
