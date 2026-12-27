// 驗證 /trip/connect/ OAuth 授權頁：直接造訪導引、本機清單、手動貼上不存裝置、403 重試更新 handle、拒絕與本機程式標籤
const { chromium } = require('playwright');

(async () => {
    const rawBase = process.argv[2];
    const baseUrl = rawBase.endsWith('/') ? rawBase : rawBase + '/';
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };

    const EDIT_TRIP = {
        localId: 'tk27demo0001',
        title: '東京 5 天 4 夜',
        start: '2027-03-01',
        end: '2027-03-05',
        key: 'tk27demo0001.edt9demo8x2k123456',
        role: 'edit',
        updated: 1735000000000,
    };
    const VIEW_TRIP = {
        localId: 'ok27demo0003',
        title: '沖繩自駕',
        start: '2027-06-12',
        end: '2027-06-15',
        key: 'ok27demo0003.viw3demo9r6n123456',
        role: 'view',
        updated: 1734900000000,
    };
    const LOCAL_TRIP = {
        localId: 'local_only01',
        title: '僅存本機的行程',
        start: '2027-07-01',
        end: '2027-07-02',
        updated: 1734800000000,
    };
    const PASTED_ID = 'pastedtrip01';
    const PASTED_SECRET = 'pastedsecret1234567890';
    const PASTED_KEY = `${PASTED_ID}.${PASTED_SECRET}`;

    const REMOTE_CLIENT = { name: 'Claude', domain: 'claude.ai' };
    const REMOTE_REDIRECT = { host: 'app.example.com', local: false };
    const LOCAL_CLIENT = { name: 'Claude Code', domain: 'claude.ai' };
    const LOCAL_REDIRECT = { host: '127.0.0.1:54321', local: true };

    async function runSuite(label, contextOptions) {
        const ctx = await browser.newContext(contextOptions);
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errs.push(`${label}: ${e.message}`));

        await ctx.route('https://app.example.com/**', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'text/html; charset=utf-8',
                body: '<html><body>redirected</body></html>',
            });
        });
        await ctx.route('http://127.0.0.1:54321/**', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'text/html; charset=utf-8',
                body: '<html><body>local-redirected</body></html>',
            });
        });

        let getHandle = 'hnd-1';
        let getClient = REMOTE_CLIENT;
        let getRedirect = REMOTE_REDIRECT;
        let getScope = ['trip:read', 'trip:write', 'offline_access'];
        let postBodies = [];
        let postCount = 0;
        let roomRequests = [];

        await ctx.route('**/trip/api/**', async (route) => {
            const req = route.request();
            const url = new URL(req.url());

            if (url.pathname === '/trip/api/oauth/authorize' && req.method() === 'GET') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        handle: getHandle,
                        client: getClient,
                        redirect: getRedirect,
                        scope: getScope,
                    }),
                });
            }

            if (url.pathname === '/trip/api/oauth/authorize' && req.method() === 'POST') {
                const body = JSON.parse(req.postData() || '{}');
                postBodies.push(body);
                postCount += 1;
                if (!body.approve) {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({ redirect: 'https://app.example.com/callback?error=access_denied' }),
                    });
                }
                if (postCount === 1) {
                    return route.fulfill({
                        status: 403,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            handle: 'hnd-2',
                            client: REMOTE_CLIENT,
                            redirect: REMOTE_REDIRECT,
                            scope: getScope,
                            error: 'invalid_trip',
                            trips: [EDIT_TRIP.localId],
                        }),
                    });
                }
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ redirect: 'https://app.example.com/callback?code=ok' }),
                });
            }

            if (url.pathname === `/trip/api/room/${PASTED_ID}` || url.pathname === `/trip/api/room/${PASTED_ID}/info`) {
                roomRequests.push({
                    pathname: url.pathname,
                    search: url.search,
                    tripKey: req.headers()['x-trip-key'] || '',
                });
                if (req.headers()['x-trip-key'] !== PASTED_SECRET) {
                    return route.fulfill({
                        status: 403,
                        contentType: 'application/json',
                        body: JSON.stringify({ error: 'invalid key' }),
                    });
                }
                if (url.pathname.endsWith('/info')) {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({ title: '北海道雪祭', start: '2027-02-04', end: '2027-02-08' }),
                    });
                }
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ role: 'edit' }),
                });
            }

            return route.fulfill({ status: 404, body: 'not found' });
        });

        // 1. 直接造訪（沒有查詢參數）
        await page.goto(baseUrl + 'connect/');
        await page.waitForSelector('a[href="/trip/"]');
        const directText = await page.locator('main').innerText();
        const directHref = await page.locator('a[href="/trip/"]').getAttribute('href');
        report(
            `${label}: direct visit shows guide card and link to /trip/`,
            directText.includes('連接 AI 應用程式') && directHref === '/trip/',
            JSON.stringify({ directHref }),
        );

        // 在同網域先寫入本機旅程清單（不啟動編輯頁）
        await page.goto(baseUrl + 'trip.schema.json');
        await page.evaluate((entries) => {
            localStorage.setItem('trip-list', JSON.stringify(entries));
        }, [EDIT_TRIP, VIEW_TRIP, LOCAL_TRIP]);

        // 2. Ready 狀態（含 trip:write）
        getHandle = 'hnd-1';
        getClient = REMOTE_CLIENT;
        getRedirect = REMOTE_REDIRECT;
        getScope = ['trip:read', 'trip:write', 'offline_access'];
        postBodies = [];
        postCount = 0;
        roomRequests = [];
        await page.goto(baseUrl + 'connect/?response_type=code&client_id=https%3A%2F%2Fapp.example.com%2Fclient.json');
        await page.waitForSelector('[role="group"][aria-label="選擇要開放的雲端行程"]');
        const bodyText = await page.locator('main').innerText();
        const checkboxCount = await page.locator('input[type="checkbox"][name="consent-trips"]').count();
        const checkedCount = await page.locator('input[type="checkbox"][name="consent-trips"]:checked').count();
        const allowBtn = page.locator('button', { hasText: '允許連接' });
        const allowDisabledInitially = await allowBtn.isDisabled();
        const noLocalTag = !bodyText.includes('本機程式');
        const noPermBarInitially = (await page.locator('.perm-bar').count()) === 0;
        report(
            `${label}: ready state renders client info, 2 unchecked cloud trips, local footnote, no perm bar, and disabled button`,
            bodyText.includes('Claude 要求連接行程') &&
                bodyText.includes('claude.ai') &&
                bodyText.includes('1 份僅存本機的行程') &&
                checkboxCount === 2 &&
                checkedCount === 0 &&
                allowDisabledInitially &&
                noLocalTag &&
                noPermBarInitially,
            JSON.stringify({ checkboxCount, checkedCount, allowDisabledInitially, noLocalTag, noPermBarInitially }),
        );

        // 3. 手動貼上共用連結（不存到 localStorage，secret 只放在 x-trip-key header）
        await page.locator('#manual-key-input').fill(`https://tool.actcfx.net/trip/#/k/${PASTED_KEY}`);
        await page.locator('button', { hasText: /^\s*加入\s*$/ }).click();
        await page.waitForSelector('label:has-text("北海道雪祭")');
        const pastedChecked = await page.locator('label:has-text("北海道雪祭") input[type="checkbox"]').isChecked();
        const pastedText = await page.locator('label:has-text("北海道雪祭")').innerText();
        const storedAfterPaste = await page.evaluate(() => localStorage.getItem('trip-list') || '');
        const headersOk =
            roomRequests.length === 2 &&
            roomRequests.every((r) => r.tripKey === PASTED_SECRET && !r.pathname.includes(PASTED_SECRET) && !r.search.includes(PASTED_SECRET));
        report(
            `${label}: manual paste verifies via x-trip-key header without saving to localStorage`,
            pastedChecked && pastedText.includes('本次貼上') && !storedAfterPaste.includes(PASTED_ID) && headersOk,
            JSON.stringify({ pastedChecked, headersOk, roomRequests }),
        );

        // 4. 勾選東京（可編輯，切到可以修改）與沖繩（唯讀，不可出現權限列）→ 403 invalid_trip → 取消東京 → 使用新 handle 重送 trips
        await page.locator('label:has-text("東京 5 天 4 夜")').click();
        await page.locator('label:has-text("沖繩自駕")').click();
        await page.locator('.trip-slot', { hasText: '東京 5 天 4 夜' }).locator('.perm-bar button', { hasText: '可以修改' }).click();
        const viewSlotHasNoPerm = (await page.locator('.trip-slot', { hasText: '沖繩自駕' }).locator('.perm-bar').count()) === 0;
        const pastedSlotDefaultRead = await page.locator('.trip-slot', { hasText: '北海道雪祭' }).locator('.perm-bar button', { hasText: '只能讀取' }).getAttribute('aria-pressed');
        await page.locator('button', { hasText: '允許連接（3 個行程）' }).click();
        await page.waitForSelector('.cr-err');
        const errRowText = await page.locator('label:has-text("東京 5 天 4 夜")').innerText();
        await page.locator('label:has-text("東京 5 天 4 夜")').click();
        await page.locator('button', { hasText: '允許連接（2 個行程）' }).click();
        await page.waitForURL('https://app.example.com/callback?code=ok');
        const retryOk =
            postBodies.length === 2 &&
            postBodies[0].handle === 'hnd-1' &&
            postBodies[0].approve === true &&
            Array.isArray(postBodies[0].trips) &&
            postBodies[0].trips.length === 3 &&
            postBodies[0].trips.some((t) => t.key === EDIT_TRIP.key && t.perm === 'write') &&
            postBodies[0].trips.some((t) => t.key === VIEW_TRIP.key && t.perm === 'read') &&
            postBodies[0].trips.some((t) => t.key === PASTED_KEY && t.perm === 'read') &&
            postBodies[1].handle === 'hnd-2' &&
            postBodies[1].approve === true &&
            postBodies[1].trips.length === 2 &&
            postBodies[1].trips.some((t) => t.key === VIEW_TRIP.key && t.perm === 'read') &&
            postBodies[1].trips.some((t) => t.key === PASTED_KEY && t.perm === 'read');
        report(
            `${label}: per-trip read/write toggle, no perm bar on view trip, and 403 retry with fresh handle`,
            viewSlotHasNoPerm && pastedSlotDefaultRead === 'true' && errRowText.includes('無效或已失效') && retryOk && page.url() === 'https://app.example.com/callback?code=ok',
            JSON.stringify({ viewSlotHasNoPerm, pastedSlotDefaultRead, postBodies, finalUrl: page.url() }),
        );

        // 5. 拒絕流程
        getHandle = 'hnd-deny';
        postBodies = [];
        await page.goto(baseUrl + 'connect/?response_type=code&client_id=test');
        await page.waitForSelector('button:has-text("拒絕")');
        await page.locator('button', { hasText: '拒絕' }).click();
        await page.waitForURL('https://app.example.com/callback?error=access_denied');
        const denyOk =
            postBodies.length === 1 &&
            postBodies[0].handle === 'hnd-deny' &&
            postBodies[0].approve === false &&
            postBodies[0].keys === undefined &&
            postBodies[0].trips === undefined;
        report(
            `${label}: deny posts approve:false and redirects`,
            denyOk,
            JSON.stringify({ postBodies, finalUrl: page.url() }),
        );

        // 6. 純讀取 scope 與本機程式（redirect.local: true）
        getHandle = 'hnd-local';
        getClient = LOCAL_CLIENT;
        getRedirect = LOCAL_REDIRECT;
        getScope = ['trip:read', 'offline_access'];
        await page.goto(baseUrl + 'connect/?response_type=code&client_id=local');
        await page.waitForSelector('text=本機程式');
        await page.locator('label:has-text("東京 5 天 4 夜")').click();
        const readOnlyScopeNoPerm = (await page.locator('.perm-bar').count()) === 0;
        const localText = await page.locator('main').innerText();
        report(
            `${label}: read-only scope hides perm bar and local redirect shows 本機程式 tag`,
            readOnlyScopeNoPerm && localText.includes('Claude Code 要求讀取行程') && localText.includes('本機程式') && localText.includes('這台電腦上的程式'),
            JSON.stringify({ readOnlyScopeNoPerm }),
        );

        await ctx.close();
    }

    try {
        await runSuite('desktop', { viewport: { width: 1280, height: 860 } });
        await runSuite('phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        if (errs.length) failed++;
        console.log(errs.length ? errs : 'no page errors');
        if (failed) process.exit(1);
    } finally {
        await browser.close();
    }
})();
