import { redirect } from 'next/navigation';
import { createClient } from '../../utils/supabase/server';
import { getActiveProfile } from '../../lib/usageProfiles';
import DuplicatePageClient from './DuplicatePageClient';

// Reached only by typing /duplicate: no link points here. Lists every situation that
// several videos share, laid out like the home page, with tools to fix wrong groups.
export default async function DuplicatePage() {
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
        console.warn('[duplicate] Unable to load active profile:', err?.message || err);
    }
    return <DuplicatePageClient initialProfile={initialProfile} />;
}
