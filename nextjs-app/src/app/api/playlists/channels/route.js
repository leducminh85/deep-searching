import { NextResponse } from 'next/server';
import { requirePlaylistAccess } from '../../../../lib/playlistAccess';
import { getPool } from '../../../../lib/localDb';
import { ensurePlaylistSchema, parsePlaylistScope, playlistVideosSource } from '../../../../lib/playlistImports';

/** Channel names in the scoped playlists, for the channel filter of the /playlist page. */
export async function GET(request) {
    const unauthorized = await requirePlaylistAccess();
    if (unauthorized) return unauthorized;
    try {
        await ensurePlaylistSchema();
        const ids = parsePlaylistScope(new URL(request.url).searchParams.get('playlist'));
        if (!ids.length) return NextResponse.json([]);
        const result = await getPool().query(`
            SELECT btrim(videos.channel_name) AS channel_name,
                   MAX(NULLIF(cs.channel_thumbnail, '')) AS channel_thumbnail
            FROM ${playlistVideosSource(ids)}
            LEFT JOIN channel_sources cs ON lower(btrim(cs.channel_name)) = lower(btrim(videos.channel_name))
            WHERE COALESCE(btrim(videos.channel_name), '') <> ''
            GROUP BY btrim(videos.channel_name)
            ORDER BY btrim(videos.channel_name)
        `);
        return NextResponse.json(result.rows);
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể tải danh sách kênh' }, { status: 500 });
    }
}
