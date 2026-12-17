import { NextResponse } from 'next/server';
import { requirePlaylistAccess } from '../../../lib/playlistAccess';
import { addPlaylist, listPlaylists, syncPlaylist } from '../../../lib/playlistImports';

export async function GET() {
    const unauthorized = await requirePlaylistAccess();
    if (unauthorized) return unauthorized;
    try {
        return NextResponse.json({ playlists: await listPlaylists() });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể tải danh sách playlist' }, { status: 500 });
    }
}

/** Adds one or more playlist links (newline/space separated) and imports each one now. */
export async function POST(request) {
    const unauthorized = await requirePlaylistAccess();
    if (unauthorized) return unauthorized;
    try {
        const body = await request.json();
        const links = String(body.url || body.urls || '').split(/[\s,]+/).filter(Boolean);
        if (!links.length) {
            return NextResponse.json({ error: 'Vui lòng nhập link playlist' }, { status: 400 });
        }
        const results = [];
        for (const link of links) {
            try {
                const playlist = await addPlaylist(link);
                const synced = await syncPlaylist(playlist.id);
                results.push({ url: link, ok: true, id: playlist.id, items: synced.items });
            } catch (err) {
                results.push({ url: link, ok: false, error: err.message });
            }
        }
        return NextResponse.json({ results, playlists: await listPlaylists() });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể thêm playlist' }, { status: err.status || 500 });
    }
}
