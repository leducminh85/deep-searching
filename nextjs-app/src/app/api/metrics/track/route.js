import { createClient } from '../../../../utils/supabase/server';
import { recordSiteEvent } from '../../../../lib/siteMetrics';

export const runtime = 'nodejs';

const VISITOR_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/;

export async function POST(request) {
    let payload = {};
    try {
        payload = JSON.parse(await request.text());
    } catch {
        return new Response(null, { status: 204 });
    }

    const path = String(payload?.path || '').split('?')[0];
    if (!path.startsWith('/') || path.startsWith('/admin') || path.startsWith('/api')) {
        return new Response(null, { status: 204 });
    }

    let userEmail = null;
    try {
        const supabase = await createClient();
        const { data } = await supabase.auth.getUser();
        userEmail = data?.user?.email || null;
    } catch {
        // Anonymous pageview (e.g. login page).
    }

    const visitorId = VISITOR_ID_PATTERN.test(String(payload?.visitor_id || '')) ? payload.visitor_id : null;
    recordSiteEvent({ type: 'pageview', path, userEmail, visitorId });

    return new Response(null, { status: 204 });
}
