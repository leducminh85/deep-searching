import { NextResponse } from 'next/server';
import { createClient } from '../../../utils/supabase/server';
import { queryVideos } from '../../../lib/localDb';
import { recordSiteEvent } from '../../../lib/siteMetrics';
import { localWallClock, validTimeZone } from '../../../lib/timeZone';
import { getPlaylistViewer } from '../../../lib/playlistAccess';
import { ensurePlaylistSchema, parsePlaylistScope, playlistVideosSource } from '../../../lib/playlistImports';

let _cachedData = null;
const EXPORT_BATCH_SIZE = 1000;
const isExportable = (video) => String(video?.['Channel Status'] || '').toLowerCase() !== 'copyright';

export async function GET(request) {
    const startedAt = Date.now();
    try {
        const { searchParams } = new URL(request.url);
        // /playlist page: the list is limited to the chosen imported playlists. Any signed-in
        // user may read it; an admin-only browser (no user session) may too.
        const playlistParam = searchParams.get('playlist');
        const isPlaylistScope = playlistParam !== null;
        let user = null;
        let supabase = null;
        if (isPlaylistScope) {
            user = await getPlaylistViewer();
        } else {
            supabase = await createClient();
            const { data: { user: authUser }, error: authError } = await supabase.auth.getUser();
            if (!authError) user = authUser;
        }
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        let videosSource = 'videos';
        if (isPlaylistScope) {
            await ensurePlaylistSchema();
            videosSource = playlistVideosSource(parsePlaylistScope(playlistParam));
        }

        // "Gộp video trùng": one row per situation. situation=<id> lists the videos of one of them.
        const groupSituations = searchParams.get('group') === '1';
        const situationParam = Number(searchParams.get('situation'));
        const situationId = Number.isSafeInteger(situationParam) && situationParam > 0 ? situationParam : null;
        const duplicatesOnly = searchParams.get('duplicates') === '1';
        // The videos of one situation are listed in full: the search and the filters only
        // pick which situations show, not which of their videos.
        const listFilter = (name) => (situationId === null ? searchParams.get(name) : null);

        const query = listFilter('q') || null;
        const isExport = searchParams.get('export') === 'json';
        const page = isExport ? 1 : parseInt(searchParams.get('page') || '1', 10);
        
        // GIỚI HẠN SIZE ĐỂ TRÁNH QUÁ TẢI (SIZE TỐI ĐA 100)
        const rawSize = parseInt(searchParams.get('size') || '20', 10);
        const pageSize = isExport ? EXPORT_BATCH_SIZE : Math.min(rawSize, 100);
        
        const sortBy = searchParams.get('sort') || 'date_published';
        const sortOrder = searchParams.get('order') || 'desc';
        const mode = listFilter('mode') || 'or';
        const advancedQuery = listFilter('advanced_query') || null;
        const minViews = listFilter('min_views') ? parseInt(listFilter('min_views'), 10) : null;
        const maxViews = listFilter('max_views') ? parseInt(listFilter('max_views'), 10) : null;
        const startDate = listFilter('start_date') || null;
        const endDate = listFilter('end_date') || null;
        const channels = listFilter('channels') || null;
        const profileId = searchParams.get('profile_id') || null;
        const hideUsed = listFilter('hide_used') === '1';

        const captionSearchParam = searchParams.get('caption_search');
        const captionSearch = captionSearchParam === '1';

        // Query video data từ LOCAL PostgreSQL
        const [data, total, errorInfo, searchMeta] = await getDataInternal(
            query, page, pageSize, sortBy, sortOrder, 
            mode, minViews, maxViews, startDate, endDate, channels, captionSearch,
            profileId, user.email, hideUsed, advancedQuery, videosSource, groupSituations, situationId, duplicatesOnly
        );

        if (errorInfo) {
            return NextResponse.json({ detail: errorInfo, data: [], total: 0 }, { status: 500 });
        }

        if (isExport) {
            // Stream every matching video, fetching the same query page by page so a large
            // export never sits in memory at once. Sort ties are stable across pages.
            const fetchPage = (n) => getDataInternal(
                query, n, EXPORT_BATCH_SIZE, sortBy, sortOrder,
                mode, minViews, maxViews, startDate, endDate, channels, captionSearch,
                profileId, user.email, hideUsed, advancedQuery, videosSource, groupSituations, situationId, duplicatesOnly
            );
            const toRow = (video) => JSON.stringify({
                title: video.Title || '',
                url: video.URL || '',
                summary: video.Summary || '',
            }, null, 2).replace(/^/gm, '  ');
            const encoder = new TextEncoder();
            const stream = new ReadableStream({
                async start(controller) {
                    try {
                        controller.enqueue(encoder.encode('['));
                        let rows = data;
                        let written = 0;
                        let fetched = 0;
                        for (let n = 1; rows.length > 0; ) {
                            // Copyright-flagged channels never go into an export file.
                            const allowed = rows.filter(isExportable);
                            const chunk = allowed.map((video, i) => `${written + i === 0 ? '\n' : ',\n'}${toRow(video)}`).join('');
                            if (chunk) controller.enqueue(encoder.encode(chunk));
                            written += allowed.length;
                            fetched += rows.length;
                            if (rows.length < EXPORT_BATCH_SIZE || fetched >= total) break;
                            n += 1;
                            const [next, , nextError] = await fetchPage(n);
                            if (nextError) throw new Error(nextError);
                            rows = next || [];
                        }
                        controller.enqueue(encoder.encode(written ? '\n]\n' : ']\n'));
                        controller.close();
                    } catch (err) {
                        controller.error(err);
                    }
                },
            });
            return new NextResponse(stream, {
                headers: {
                    'Content-Type': 'application/json; charset=utf-8',
                    'Content-Disposition': 'attachment; filename="videos-export.json"',
                    'Cache-Control': 'no-store',
                    'X-Total-Count': String(total),
                },
            });
        }

        const responsePayload = { data, total, page, page_size: pageSize };
        if (searchMeta) {
            responsePayload.search = searchMeta;
        }

        const response = NextResponse.json(responsePayload);

        // Ghi log lịch sử tìm kiếm vẫn dùng Supabase
        if (!isPlaylistScope && !duplicatesOnly && situationId === null && page === 1 && query && query.trim()) {
            logSearchHistory(supabase, query, mode, total, user?.email, validTimeZone(request.headers.get('x-user-timezone')));
        }
        if (!isPlaylistScope && situationId === null && page === 1 && ((query && query.trim()) || (advancedQuery && advancedQuery.trim()))) {
            recordSiteEvent({
                type: 'search',
                path: '/api/data',
                userEmail: user.email,
                query: (query && query.trim()) || advancedQuery,
                resultCount: total,
                durationMs: Date.now() - startedAt,
                statusCode: 200,
            });
        }

        return response;
    } catch (e) {
        return NextResponse.json({ detail: e.message }, { status: 500 });
    }
}

let searchHistoryHasLocalTime = true;

function isMissingColumnError(error) {
    const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ').toLowerCase();
    return text.includes('user_timezone') || text.includes('created_at_local');
}

/**
 * created_at stays an absolute UTC timestamp; user_timezone + created_at_local store the
 * user's own zone and wall-clock time (needs supabase/search_history_user_timezone.sql).
 */
async function logSearchHistory(supabase, query, mode, totalCount, email, timeZone) {
    if (!supabase) return;
    try {
        const keywords = query.split(',').map(k => k.trim()).filter(k => k);
        const row = {
            full_query: query,
            keywords: keywords,
            search_mode: mode,
            results_count: totalCount,
            user_email: email,
        };

        if (timeZone && searchHistoryHasLocalTime) {
            const { error } = await supabase.from('search_history').insert([{
                ...row,
                user_timezone: timeZone,
                created_at_local: localWallClock(new Date(), timeZone),
            }]);
            if (!error) return;
            if (!isMissingColumnError(error)) throw error;
            searchHistoryHasLocalTime = false;
            console.warn('search_history is missing user_timezone/created_at_local; run supabase/search_history_user_timezone.sql');
        }

        const { error } = await supabase.from('search_history').insert([row]);
        if (error) throw error;
    } catch (err) {
        console.error('❌ Failed to log search history:', err);
    }
}

export async function getDataInternal(
    query,
    page,
    pageSize,
    sortBy,
    sortOrder,
    mode,
    minViews,
    maxViews,
    startDate,
    endDate,
    channels,
    captionSearch,
    profileId = null,
    userEmail = null,
    hideUsed = false,
    advancedQuery = null,
    videosSource = 'videos',
    groupSituations = false,
    situationId = null,
    duplicatesOnly = false
) {
    // Dùng LOCAL PostgreSQL cho video data
    return await queryVideos({
        query,
        page,
        pageSize,
        sortBy,
        sortOrder,
        mode,
        minViews,
        maxViews,
        startDate,
        endDate,
        channels,
        captionSearch,
        profileId,
        userEmail,
        hideUsed,
        advancedQuery,
        videosSource,
        groupSituations,
        situationId,
        duplicatesOnly,
    });
}
