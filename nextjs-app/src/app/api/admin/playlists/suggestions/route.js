import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../../lib/adminAuth';
import { getSuggestions, preloadSuggestionIndex } from '../../../../../lib/localDb';

/**
 * Keyword suggestions for the admin playlist tab: ?q= returns live suggestions like
 * /api/suggestions, no q returns the preload index like /api/suggestions/preload.
 */
export async function GET(request) {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;
    const query = (new URL(request.url).searchParams.get('q') || '').trim();
    try {
        if (query) return NextResponse.json({ suggestions: await getSuggestions(query) });
        return NextResponse.json(await preloadSuggestionIndex(), {
            headers: { 'Cache-Control': 'private, max-age=300' },
        });
    } catch {
        return NextResponse.json(query ? { suggestions: [] } : { keywords: [], channels: [] });
    }
}
