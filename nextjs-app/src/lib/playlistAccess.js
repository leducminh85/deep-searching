import { NextResponse } from 'next/server';
import { createClient } from '../utils/supabase/server';
import { isAdminRequest } from './adminAuth';

/**
 * Who may use the /playlist page and its /api/playlists routes: any signed-in user, or a
 * browser holding the admin cookie. Returns { email } (email is null for admin-only) or null.
 */
export async function getPlaylistViewer() {
    try {
        const supabase = await createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (user) return { email: user.email };
    } catch {
        // Fall through to the admin cookie.
    }
    return (await isAdminRequest()) ? { email: null } : null;
}

export async function requirePlaylistAccess() {
    if (await getPlaylistViewer()) return null;
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
