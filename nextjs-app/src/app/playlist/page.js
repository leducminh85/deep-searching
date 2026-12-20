import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '../../utils/supabase/server';
import { getActiveProfile } from '../../lib/usageProfiles';
import PlaylistPageClient from './PlaylistPageClient';

// Reached only by typing /playlist: no link points here. Like the home page, the active
// profile is read on the server so the first list fetch already applies it.
export default async function PlaylistPage() {
    const supabase = await createClient();
    let user = null;
    try {
        const result = await supabase.auth.getUser();
        if (!result.error) user = result.data.user;
    } catch {
        // Treated as signed out.
    }
    if (!user) redirect('/login');

    let initialProfile = null;
    try {
        initialProfile = await getActiveProfile(user.email);
    } catch (err) {
        console.warn('[playlist] Unable to load active profile:', err?.message || err);
    }
    const groupSituations = (await cookies()).get('groupSituations')?.value === 'true';
    return <PlaylistPageClient initialProfile={initialProfile} initialGroupSituations={groupSituations} />;
}
