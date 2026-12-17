/**
 * Admin playlist imports: a YouTube playlist is read through the Data API and its items are
 * stored in admin_playlist_items. The admin playlist tab lists them through queryVideos with
 * `playlistIds`, so items already in `videos` show their stored title/summary and the rest
 * show YouTube metadata with an empty caption and summary.
 */
import { getPool } from './localDb';
import { findExistingAdminChannelByUrl, findQueuedAdminChannelByUrl } from './adminDb';
import { youtubeGet } from './youtubeChannelSync';

let schemaPromise = null;

export function ensurePlaylistSchema() {
    if (!schemaPromise) {
        schemaPromise = getPool().query(`
            CREATE TABLE IF NOT EXISTS admin_playlists (
                id SERIAL PRIMARY KEY,
                playlist_id TEXT NOT NULL UNIQUE,
                url TEXT NOT NULL,
                title TEXT,
                channel_title TEXT,
                item_count INTEGER NOT NULL DEFAULT 0,
                sync_status TEXT NOT NULL DEFAULT 'pending',
                last_error TEXT,
                last_synced_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
            CREATE TABLE IF NOT EXISTS admin_playlist_items (
                id SERIAL PRIMARY KEY,
                playlist_id INTEGER NOT NULL REFERENCES admin_playlists(id) ON DELETE CASCADE,
                video_id TEXT NOT NULL,
                url TEXT NOT NULL,
                title TEXT,
                channel_name TEXT,
                channel_youtube_id TEXT,
                views INTEGER NOT NULL DEFAULT 0,
                date_published TIMESTAMPTZ,
                thumbnail TEXT,
                position INTEGER,
                added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                UNIQUE (playlist_id, video_id)
            );
            CREATE INDEX IF NOT EXISTS idx_admin_playlist_items_url ON admin_playlist_items (url);
            CREATE TABLE IF NOT EXISTS admin_playlist_channels (
                channel_youtube_id TEXT PRIMARY KEY,
                channel_name TEXT,
                handle TEXT,
                thumbnail TEXT,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
        `).catch((err) => {
            schemaPromise = null;
            throw err;
        });
    }
    return schemaPromise;
}

export function extractPlaylistId(raw) {
    const value = String(raw || '').trim();
    const fromQuery = value.match(/[?&]list=([\w-]+)/);
    if (fromQuery) return fromQuery[1];
    if (/^(PL|UU|OL|FL|LL|RD)[\w-]{10,}$/.test(value)) return value;
    return null;
}

/** Playlist ids from a "1,2,3" query value, as safe integers for inlining into SQL. */
export function parsePlaylistScope(raw) {
    return String(raw || '')
        .split(',')
        .map((part) => Number.parseInt(part, 10))
        .filter((id) => Number.isSafeInteger(id) && id > 0);
}

export async function listPlaylists() {
    await ensurePlaylistSchema();
    const result = await getPool().query(`
        SELECT p.*,
               (SELECT COUNT(*)::INT FROM admin_playlist_items i
                 WHERE i.playlist_id = p.id
                   AND EXISTS (SELECT 1 FROM videos v WHERE v.url = i.url)) AS in_library_count
        FROM admin_playlists p
        ORDER BY p.created_at DESC, p.id DESC
    `);
    return result.rows;
}

export async function addPlaylist(rawUrl) {
    await ensurePlaylistSchema();
    const playlistId = extractPlaylistId(rawUrl);
    if (!playlistId) {
        const err = new Error('Link playlist không hợp lệ. Cần link có dạng ...?list=PL...');
        err.status = 400;
        throw err;
    }
    const result = await getPool().query(`
        INSERT INTO admin_playlists (playlist_id, url)
        VALUES ($1, $2)
        ON CONFLICT (playlist_id) DO UPDATE SET url = admin_playlists.url
        RETURNING *, (xmax = 0) AS inserted
    `, [playlistId, `https://www.youtube.com/playlist?list=${playlistId}`]);
    return result.rows[0];
}

export async function deletePlaylist(id) {
    await ensurePlaylistSchema();
    await getPool().query('DELETE FROM admin_playlists WHERE id = $1', [id]);
}

async function fetchPlaylistItems(playlistId, options) {
    const items = [];
    let pageToken = null;
    do {
        const payload = await youtubeGet('playlistItems', {
            part: 'snippet,contentDetails,status',
            playlistId,
            maxResults: 50,
            pageToken,
        }, options);
        items.push(...(payload.items || []));
        pageToken = payload.nextPageToken || null;
    } while (pageToken);
    return items;
}

async function fetchVideoDetails(ids, options) {
    const details = new Map();
    for (let index = 0; index < ids.length; index += 50) {
        const batch = ids.slice(index, index + 50);
        const payload = await youtubeGet('videos', {
            part: 'snippet,statistics',
            id: batch.join(','),
            maxResults: 50,
        }, options);
        for (const item of payload.items || []) details.set(item.id, item);
    }
    return details;
}

async function refreshChannelInfo(channelIds, options) {
    const db = getPool();
    const known = await db.query(
        'SELECT channel_youtube_id FROM admin_playlist_channels WHERE channel_youtube_id = ANY($1)',
        [channelIds],
    );
    const knownIds = new Set(known.rows.map((row) => row.channel_youtube_id));
    const missing = channelIds.filter((id) => !knownIds.has(id));
    for (let index = 0; index < missing.length; index += 50) {
        const batch = missing.slice(index, index + 50);
        const payload = await youtubeGet('channels', { part: 'snippet', id: batch.join(','), maxResults: 50 }, options);
        for (const item of payload.items || []) {
            const snippet = item.snippet || {};
            await db.query(`
                INSERT INTO admin_playlist_channels (channel_youtube_id, channel_name, handle, thumbnail, updated_at)
                VALUES ($1, $2, $3, $4, now())
                ON CONFLICT (channel_youtube_id) DO UPDATE
                SET channel_name = EXCLUDED.channel_name, handle = EXCLUDED.handle,
                    thumbnail = EXCLUDED.thumbnail, updated_at = now()
            `, [item.id, snippet.title || '', snippet.customUrl || null, snippet.thumbnails?.default?.url || null]);
        }
    }
}

export async function syncPlaylist(id, options = {}) {
    await ensurePlaylistSchema();
    const db = getPool();
    const { rows } = await db.query('SELECT * FROM admin_playlists WHERE id = $1', [id]);
    const playlist = rows[0];
    if (!playlist) throw new Error('Không tìm thấy playlist');

    await db.query(`UPDATE admin_playlists SET sync_status = 'running', last_error = NULL WHERE id = $1`, [id]);
    try {
        const meta = await youtubeGet('playlists', { part: 'snippet', id: playlist.playlist_id, maxResults: 1 }, options);
        const snippet = meta.items?.[0]?.snippet;
        if (!snippet) throw new Error('Playlist không tồn tại hoặc đang ở chế độ riêng tư');

        const items = await fetchPlaylistItems(playlist.playlist_id, options);
        const ids = [...new Set(items
            .map((item) => item.contentDetails?.videoId || item.snippet?.resourceId?.videoId)
            .filter(Boolean))];
        const details = await fetchVideoDetails(ids, options);
        const positions = new Map(items.map((item) => [
            item.contentDetails?.videoId || item.snippet?.resourceId?.videoId,
            item.snippet?.position ?? null,
        ]));

        const client = await db.connect();
        try {
            await client.query('BEGIN');
            // Deleted or private videos have no details and are dropped from the stored list.
            await client.query(
                'DELETE FROM admin_playlist_items WHERE playlist_id = $1 AND NOT (video_id = ANY($2))',
                [id, [...details.keys()]],
            );
            for (const [videoId, item] of details) {
                const s = item.snippet || {};
                await client.query(`
                    INSERT INTO admin_playlist_items
                        (playlist_id, video_id, url, title, channel_name, channel_youtube_id, views, date_published, thumbnail, position)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                    ON CONFLICT (playlist_id, video_id) DO UPDATE
                    SET title = EXCLUDED.title, channel_name = EXCLUDED.channel_name,
                        channel_youtube_id = EXCLUDED.channel_youtube_id, views = EXCLUDED.views,
                        date_published = EXCLUDED.date_published, thumbnail = EXCLUDED.thumbnail,
                        position = EXCLUDED.position
                `, [
                    id,
                    videoId,
                    `https://www.youtube.com/watch?v=${videoId}`,
                    s.title || '',
                    s.channelTitle || '',
                    s.channelId || null,
                    Math.min(Number(item.statistics?.viewCount || 0), 2147483647),
                    s.publishedAt || null,
                    s.thumbnails?.high?.url || s.thumbnails?.medium?.url || s.thumbnails?.default?.url || '',
                    positions.get(videoId),
                ]);
            }
            await client.query(`
                UPDATE admin_playlists
                SET title = $2, channel_title = $3, item_count = $4,
                    sync_status = 'completed', last_error = NULL, last_synced_at = now()
                WHERE id = $1
            `, [id, snippet.title || '', snippet.channelTitle || '', details.size]);
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK').catch(() => {});
            throw err;
        } finally {
            client.release();
        }

        const channelIds = [...new Set([...details.values()].map((item) => item.snippet?.channelId).filter(Boolean))];
        await refreshChannelInfo(channelIds, options).catch(() => {});
        return { id, items: details.size };
    } catch (err) {
        await db.query(`UPDATE admin_playlists SET sync_status = 'failed', last_error = $2 WHERE id = $1`, [id, err.message || 'Sync failed']);
        throw err;
    }
}

export async function syncAllPlaylists(options = {}, onProgress = () => {}) {
    const playlists = await listPlaylists();
    let failed = 0;
    for (const playlist of playlists) {
        if (options.signal?.aborted) break;
        try {
            const result = await syncPlaylist(playlist.id, options);
            onProgress('info', `Playlist "${playlist.title || playlist.playlist_id}": ${result.items} video.`);
        } catch (err) {
            failed += 1;
            onProgress('warning', `Playlist "${playlist.title || playlist.playlist_id}" lỗi: ${err.message}`);
        }
    }
    return { total: playlists.length, failed };
}

/**
 * Channels that appear in the scoped playlists but have no video in the library and no row in
 * channel_sources. `queued` marks the ones already waiting in channel_source_queue.
 */
export async function listMissingChannels(playlistIds) {
    await ensurePlaylistSchema();
    const db = getPool();
    const result = await db.query(`
        WITH chans AS (
            SELECT i.channel_youtube_id,
                   COALESCE(MAX(c.channel_name), MAX(i.channel_name)) AS channel_name,
                   MAX(c.handle) AS handle,
                   MAX(c.thumbnail) AS thumbnail,
                   COUNT(DISTINCT i.video_id)::INT AS video_count,
                   COUNT(DISTINCT i.video_id) FILTER (
                       WHERE EXISTS (SELECT 1 FROM videos v WHERE v.url = i.url)
                   )::INT AS in_library
            FROM admin_playlist_items i
            LEFT JOIN admin_playlist_channels c ON c.channel_youtube_id = i.channel_youtube_id
            WHERE i.playlist_id = ANY($1)
              AND i.channel_youtube_id IS NOT NULL
            GROUP BY i.channel_youtube_id
        )
        SELECT * FROM chans
        WHERE in_library = 0
          AND NOT EXISTS (
                SELECT 1 FROM channel_sources cs
                WHERE lower(btrim(cs.channel_name)) = lower(btrim(chans.channel_name))
                   OR lower(coalesce(cs.channel_id, '')) = lower(coalesce(chans.handle, '-'))
                   OR lower(coalesce(cs.channel_id, '')) = lower('@' || chans.channel_youtube_id)
          )
        ORDER BY video_count DESC, channel_name
    `, [playlistIds]);

    const channels = [];
    for (const row of result.rows) {
        const channelUrl = row.handle
            ? `https://www.youtube.com/${row.handle.startsWith('@') ? row.handle : `@${row.handle}`}`
            : `https://www.youtube.com/channel/${row.channel_youtube_id}`;
        // A channel can be in channel_sources under a URL we did not match by name or handle.
        const existing = await findExistingAdminChannelByUrl(channelUrl);
        if (existing) continue;
        const queued = await findQueuedAdminChannelByUrl(channelUrl);
        channels.push({ ...row, channel_url: channelUrl, queued: Boolean(queued) });
    }
    return channels;
}

/** SQL for queryVideos' FROM clause: the scoped playlist videos, shaped like the videos table. */
export function playlistVideosSource(playlistIds) {
    const ids = playlistIds.map((id) => Number(id)).filter((id) => Number.isSafeInteger(id) && id > 0);
    const list = ids.length ? ids.join(',') : '0';
    return `(
        SELECT v.id, v.title, v.url, v.channel_name, v.views, v.date_published, v.thumbnail,
               v.caption, v.summary, v.created_at, v.fts, v.fts_no_caption, v.video_key
        FROM videos v
        WHERE v.url IN (SELECT url FROM admin_playlist_items WHERE playlist_id IN (${list}))
        UNION ALL
        SELECT DISTINCT ON (pi.url)
               NULL::INTEGER AS id, pi.title, pi.url, pi.channel_name, pi.views, pi.date_published, pi.thumbnail,
               ''::TEXT AS caption, ''::TEXT AS summary, pi.added_at AS created_at,
               to_tsvector('simple', COALESCE(pi.title, '') || ' ' || COALESCE(pi.channel_name, '')) AS fts,
               to_tsvector('simple', COALESCE(pi.title, '') || ' ' || COALESCE(pi.channel_name, '')) AS fts_no_caption,
               'yt:' || pi.video_id AS video_key
        FROM admin_playlist_items pi
        WHERE pi.playlist_id IN (${list})
          AND NOT EXISTS (SELECT 1 FROM videos v2 WHERE v2.url = pi.url)
    ) AS videos`;
}
