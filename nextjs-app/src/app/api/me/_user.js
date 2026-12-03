import { NextResponse } from 'next/server';
import { createClient } from '../../../utils/supabase/server';

/** Returns the signed-in user's e-mail, or a 401 response. */
export async function requireUserEmail() {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user?.email) {
        return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
    }
    return { email: user.email.toLowerCase() };
}

export function errorResponse(err, fallback, status = 500) {
    return NextResponse.json({ error: err?.message || fallback }, { status });
}
