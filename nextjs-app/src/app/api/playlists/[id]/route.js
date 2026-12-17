import { NextResponse } from 'next/server';
import { requirePlaylistAccess } from '../../../../lib/playlistAccess';
import { deletePlaylist, listPlaylists, syncPlaylist } from '../../../../lib/playlistImports';

/** Re-imports the playlist from YouTube now. */
export async function POST(_request, { params }) {
    const unauthorized = await requirePlaylistAccess();
    if (unauthorized) return unauthorized;
    const { id } = await params;
    try {
        const result = await syncPlaylist(Number(id));
        return NextResponse.json({ ...result, playlists: await listPlaylists() });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể cập nhật playlist' }, { status: 500 });
    }
}

export async function DELETE(_request, { params }) {
    const unauthorized = await requirePlaylistAccess();
    if (unauthorized) return unauthorized;
    const { id } = await params;
    try {
        await deletePlaylist(Number(id));
        return NextResponse.json({ playlists: await listPlaylists() });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể xoá playlist' }, { status: 500 });
    }
}
