const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Execute the real route with only the auth/database/framework boundaries mocked.
const routeSource = fs.readFileSync(path.join(__dirname, '../src/app/api/data/route.js'), 'utf8')
    .replace(/^import .+;\r?$/gm, '')
    .replace(/^export /gm, '');

async function testRoute() {
    let user = { email: 'export-test@example.com' };
    let queryOptions;
    let queryCount = 0;
    let historyCount = 0;
    let dbError = null;
    let rows = Array.from({ length: 1005 }, (_, i) => ({
        Title: `Tiêu đề ${i}: "AI", YouTube`, URL: `https://youtube.com/watch?v=${i}`,
        Summary: i === 0 ? 'Dòng một\nDòng hai, "trích dẫn"' : null,
        Caption: 'Do not export', Views: 100,
    }));
    const context = vm.createContext({
        URL, NextResponse: Response, console,
        createClient: async () => ({
            auth: { getUser: async () => ({ data: { user }, error: null }) },
            from: () => ({ insert: async () => { historyCount++; } }),
        }),
        queryVideos: async options => { queryCount++; queryOptions = options; return [rows, rows.length, dbError]; },
    });
    vm.runInContext(routeSource, context);
    const params = new URLSearchParams({
        export: 'json', page: '9', size: '999999', q: 'AI,YouTube', sort: 'relevance', order: 'asc',
        mode: 'advanced', advanced_query: JSON.stringify({ rootOperator: 'AND', groups: [{ operator: 'OR', terms: ['AI'] }] }),
        min_views: '10', max_views: '500', start_date: '2026-01-01', end_date: '2026-10-26',
        channels: 'Kênh A,Kênh B', profile_id: 'profile-1', hide_used: '1', caption_search: '1',
    });
    const request = () => new Request(`http://localhost/api/data?${params}`);
    let response = await context.GET(request());
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition'), /attachment.*\.json/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const output = await response.json();
    assert.equal(output.length, 1000);
    assert.deepEqual(output[0], { title: rows[0].Title, url: rows[0].URL, summary: rows[0].Summary });
    assert.equal(output[999].url, rows[999].URL);
    assert.equal(output[1].summary, '');
    assert.deepEqual(JSON.parse(JSON.stringify(queryOptions)), {
        query: 'AI,YouTube', page: 1, pageSize: 1000, sortBy: 'relevance', sortOrder: 'asc', mode: 'advanced',
        minViews: 10, maxViews: 500, startDate: '2026-01-01', endDate: '2026-10-26', channels: 'Kênh A,Kênh B',
        captionSearch: true, profileId: 'profile-1', userEmail: user.email, hideUsed: true,
        advancedQuery: params.get('advanced_query'),
    });
    assert.equal(historyCount, 0, 'export does not create search history');

    rows = rows.slice(0, 3);
    assert.equal((await (await context.GET(request())).json()).length, 3);
    rows = [];
    assert.deepEqual(await (await context.GET(request())).json(), []);
    dbError = 'Database unavailable';
    response = await context.GET(request());
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('content-disposition'), null);
    dbError = null;
    user = null;
    const countBefore = queryCount;
    assert.equal((await context.GET(request())).status, 401);
    assert.equal(queryCount, countBefore, 'unauthenticated export never queries the database');

    user = { email: 'export-test@example.com' };
    params.delete('export');
    params.set('page', '1');
    response = await context.GET(request());
    const regular = await response.json();
    assert.equal(queryOptions.pageSize, 100, 'regular list cap unchanged');
    assert.equal(regular.page_size, 100);
    assert(Array.isArray(regular.data));
    assert.equal(historyCount, 1, 'regular search still logs history');
}

async function testDownload() {
    const source = fs.readFileSync(path.join(__dirname, '../src/components/DataTable.jsx'), 'utf8');
    const start = source.indexOf('\n    const handleExport = async () => {');
    assert(start >= 0);
    const handler = source.slice(start, source.indexOf('\n    };', start) + 7);
    let requestedUrl;
    let downloads = 0;
    let fetchCount = 0;
    let status = 200;
    let release;
    let pending;
    const c = vm.createContext({
        loading: false, data: [{}], exportControllerRef: { current: null },
        displayedListUrlRef: { current: '/api/data?q=applied&sort=Views&order=asc&channels=ChannelA&profile_id=p1&hide_used=1&page=5' },
        window: { location: { origin: 'http://localhost:3001' } },
        URL, AbortController, Date, setTimeout: fn => fn(),
        setIsExporting: value => { c.exporting = value; }, setExportError: value => { c.error = value; },
        fetch: async (url, options) => {
            fetchCount++; requestedUrl = new URL(url);
            if (pending) await pending;
            if (options.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            return new Response('[]', { status });
        },
        document: {
            body: { appendChild() {} },
            createElement: () => ({ click() { downloads++; assert.match(this.download, /\.json$/); }, remove() {} }),
        },
    });
    vm.runInContext(handler + '\nthis.runExport = handleExport;', c);
    pending = new Promise(resolve => { release = resolve; });
    const first = c.runExport();
    assert.equal(c.exporting, true);
    await c.runExport();
    assert.equal(fetchCount, 1, 'double clicks do not start duplicate exports');
    c.displayedListUrlRef.current = '/api/data?q=later';
    release(); await first; pending = null;
    assert.equal(requestedUrl.searchParams.get('q'), 'applied', 'query snapshot stays fixed');
    for (const [key, value] of Object.entries({ page: '1', size: '1000', export: 'json', sort: 'Views', order: 'asc', channels: 'ChannelA', profile_id: 'p1', hide_used: '1' })) {
        assert.equal(requestedUrl.searchParams.get(key), value);
    }
    assert.equal(downloads, 1);
    assert.equal(c.exporting, false);
    assert.equal(c.exportControllerRef.current, null);
    for (status of [401, 500]) {
        await c.runExport();
        assert(c.error);
        assert.equal(downloads, 1, 'failed requests do not download error files');
        assert.equal(c.exporting, false);
    }
    const countBefore = fetchCount;
    c.loading = true; await c.runExport();
    c.loading = false; c.data = []; await c.runExport();
    assert.equal(fetchCount, countBefore, 'loading and empty lists cannot export');
}

(async () => {
    await testRoute();
    await testDownload();
    console.log('video-export tests passed (route limits/auth/filters/format and client download/snapshot/errors)');
})().catch(error => { console.error(error); process.exitCode = 1; });
