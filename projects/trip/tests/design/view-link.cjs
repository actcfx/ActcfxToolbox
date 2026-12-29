// 驗證共用面板的唯讀連結：可以編輯的裝置打開面板時自動取得，版面不跳動；失敗時可以重試；小字靠右
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');

const ID = 'viewlink1234';
const EDIT = 'editsecret1234567890';
const VIEW = 'sharedviewsecret1234';
const OLD_VIEW = 'randomviewsecret1234';
const SCREENS = [
    { layout: 'desktop', width: 1500, height: 960 },
    { layout: 'phone', width: 390, height: 844 },
    { layout: 'phone', width: 360, height: 780 },
    { layout: 'phone', width: 320, height: 700 },
];

(async () => {
    const baseUrl = process.argv[2];
    const out = process.argv[3];
    const Y = await import('yjs');
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };

    const doc = new Y.Doc();
    const root = doc.getMap('trip');
    root.set('schemaVersion', 2);
    root.set('trip', new Y.Map(Object.entries({ title: '唯讀連結測試', start: '2027-03-01', end: '2027-03-01', timezone: 'Asia/Tokyo', currency: 'JPY' })));
    root.set('settlement', new Y.Map([['currency', 'TWD']]));
    root.set('days', Y.Array.from([new Y.Map([['date', '2027-03-01'], ['items', new Y.Array()]])]));
    const state = Buffer.from(Y.encodeStateAsUpdate(doc));

    const ok = (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ view: `${ID}.${VIEW}` }) });
    const serverError = (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server error"}' });
    const right = (v, view = VIEW) =>
        v['可編輯連結']?.endsWith(`#/k/${ID}.${EDIT}`) && v['唯讀連結']?.endsWith(`#/k/${ID}.${view}`) && v['行事曆訂閱網址']?.endsWith(`/trip/api/cal/${ID}.${view}.ics`);

    /** 開一台裝置。server.answer 決定取得唯讀 key 時的回應，server.posts 是收到的請求 */
    async function device({ layout, width, height }, colorScheme, title) {
        const phone = layout === 'phone';
        const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, colorScheme });
        await offline(ctx);
        const server = { answer: ok, posts: [] };
        await ctx.route(`**/trip/api/room/${ID}**`, async (route) => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.pathname.endsWith('/view-key')) {
                server.posts.push({ method: req.method(), key: req.headers()['x-trip-key'], query: url.search });
                return server.answer(route);
            }
            const role = { [EDIT]: 'edit', [VIEW]: 'view', [OLD_VIEW]: 'view' }[url.searchParams.get('k')];
            if (!role) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"invalid key"}' });
            if (url.pathname.endsWith('/state')) return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: state });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role }) });
        });
        await ctx.routeWebSocket(/\/trip\/api\/room\//, () => {});
        const p = await ctx.newPage();
        p.on('pageerror', (e) => errs.push(title + e.message));
        const card = p.locator('.linkscard');
        return {
            ctx, p, card, server,
            open: (secret) => p.goto(`${baseUrl}?layout=${layout}#/k/${ID}.${secret}`),
            share: async () => {
                await p.getByRole('button', { name: '共用', exact: true }).click();
                await card.waitFor();
                await p.waitForTimeout(600);
            },
            values: () => card.locator('input').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('aria-label'), e.value]))),
            boxes: () => card.locator('.linkrow').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.height].map(Math.round).join('+'); }).join()),
            loaded: () => p.waitForFunction((v) => document.querySelector('.linkscard input[aria-label="唯讀連結"]')?.value.endsWith(v), VIEW, { timeout: 5000 }).catch(() => {}),
        };
    }

    try {
        for (const screen of SCREENS) for (const colorScheme of ['light', 'dark']) {
            const name = `${screen.layout}-${screen.width}-${colorScheme}`;
            const title = `${name}: `;
            const d = await device(screen, colorScheme, title);
            const { p, card, server } = d;
            const shot = (part) => out && p.screenshot({ path: `${out}/view-link-${part}-${name}.png` });

            // 載入中：還沒有網址，但是每一列的位置已經固定
            let release;
            const wait = new Promise((r) => (release = r));
            server.answer = async (route) => (await wait, ok(route));
            await d.open(EDIT);
            await d.share();
            const loading = await d.values();
            const before = await d.boxes();
            const disabled = await card.locator('button').evaluateAll((els) => els.map((e) => e.disabled).join());
            report(
                title + 'while loading, the read-only and calendar rows are empty and cannot be copied',
                loading['可編輯連結']?.endsWith(EDIT) && loading['唯讀連結'] === '' && loading['行事曆訂閱網址'] === '' && disabled === 'false,true,true',
                JSON.stringify({ loading, disabled }),
            );
            await shot('loading');
            release();
            await d.loaded();
            const after = await d.boxes();
            report(title + 'the links appear without a button and the rows do not move', right(await d.values()) && before === after && (await card.locator('button:disabled').count()) === 0, JSON.stringify({ before, after }));
            report(
                title + 'one request, with the key in the header only',
                server.posts.length === 1 && server.posts[0].method === 'POST' && server.posts[0].key === EDIT && server.posts[0].query === '',
                JSON.stringify(server.posts),
            );

            const texts = await card.locator('.linkmeta').evaluateAll((els) => els.map((el) => {
                const range = document.createRange();
                range.selectNodeContents(el.querySelector('span'));
                const lines = [...range.getClientRects()];
                const box = el.getBoundingClientRect();
                const strong = el.querySelector('strong').getBoundingClientRect();
                return { gap: Math.max(...lines.map((r) => Math.abs(box.right - r.right))), sameLine: lines.length === 1 && lines[0].top < strong.bottom && lines[0].bottom > strong.top, text: el.querySelector('span').innerText };
            }));
            report(title + 'the descriptions are at the right edge', texts.length === 3 && texts.every((t) => t.gap < 1.5), JSON.stringify(texts));
            if (screen.width >= 360) report(title + 'the calendar description is on the title line', texts[2].sameLine && texts[2].text === '可用 Apple 或 Google 日曆訂閱');
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
            report(title + 'no sideways overflow', overflow <= 0, String(overflow));
            await shot('ready');
            await d.ctx.close();

            // 失敗與重試
            const f = await device(screen, colorScheme, title);
            f.server.answer = serverError;
            await f.open(EDIT);
            await f.share();
            const alert = f.card.locator('[role="alert"]');
            const retry = f.card.getByRole('button', { name: '重試', exact: true });
            const first = (await alert.innerText()).trim();
            const labels = Object.keys(await f.values()).join();
            if (out) await f.p.screenshot({ path: `${out}/view-link-error-${name}.png` });
            f.server.answer = (route) => route.abort();
            await retry.click();
            await f.card.locator('[role="alert"]', { hasText: '無法連線' }).waitFor({ timeout: 3000 }).catch(() => {});
            const second = (await alert.innerText()).trim();
            report(title + 'a failure shows the reason and no calendar row', first === '讀取失敗（500）' && second === '無法連線，請稍後再試' && labels === '可編輯連結', JSON.stringify({ first, second, labels }));
            f.server.answer = ok;
            await retry.click();
            await f.loaded();
            report(title + 'retry gets the links', right(await f.values()) && !(await alert.count()) && f.server.posts.length === 3, String(f.server.posts.length));
            await f.ctx.close();
        }

        // 已經有其他唯讀 key 的裝置
        for (const screen of SCREENS.slice(0, 2)) {
            const title = `${screen.layout}, other read-only key: `;
            const d = await device(screen, 'light', title);
            await d.open(EDIT);
            await d.share();
            await d.loaded();
            const setOld = () => d.p.evaluate(([id, old, now]) => {
                for (const k of Object.keys(localStorage)) {
                    const v = localStorage.getItem(k);
                    if (v.includes(now)) localStorage.setItem(k, v.replaceAll(now, old));
                }
                return Object.values(localStorage).some((v) => v.includes(`${id}.${old}`));
            }, [ID, OLD_VIEW, VIEW]);
            const stored = await setOld();
            d.server.answer = serverError;
            await d.p.reload();
            await d.share();
            report(title + 'the known link stays when the request fails, without an error', stored && right(await d.values(), OLD_VIEW) && !(await d.card.locator('[role="alert"]').count()), JSON.stringify(await d.values()));

            let release;
            const wait = new Promise((r) => (release = r));
            d.server.answer = async (route) => (await wait, ok(route));
            await d.p.reload();
            await d.share();
            const known = right(await d.values(), OLD_VIEW);
            const before = await d.boxes();
            release();
            await d.loaded();
            report(title + 'the known link shows at once and changes to the shared link', known && right(await d.values()) && before === (await d.boxes()), JSON.stringify(await d.values()));
            await d.ctx.close();
        }

        // 只能查看的裝置
        const v = await device(SCREENS[0], 'light', 'viewer: ');
        await v.open(OLD_VIEW);
        await v.share();
        const seen = await v.values();
        report(
            'viewer: keeps its own link and sends no request',
            Object.keys(seen).join() === '唯讀連結,行事曆訂閱網址' && Object.values(seen).every((s) => s.includes(OLD_VIEW)) && v.server.posts.length === 0,
            JSON.stringify(seen),
        );
        await v.ctx.close();

        // 匯入與匯出：不打開共用面板也會取得唯讀 key，取得以前沒有「複製訂閱網址」
        for (const screen of SCREENS.slice(0, 2)) {
            const title = `${screen.layout}, data sheet: `;
            const d = await device(screen, 'light', title);
            let release;
            const wait = new Promise((r) => (release = r));
            d.server.answer = async (route) => (await wait, ok(route));
            await d.open(EDIT);
            await d.p.getByRole(screen.layout === 'phone' ? 'tab' : 'button', { name: '更多' }).or(d.p.getByRole('button', { name: '更多' })).first().click();
            await d.p.getByRole('button', { name: /匯入與匯出/ }).first().click();
            const copy = d.p.getByRole('button', { name: '複製訂閱網址' });
            await d.p.waitForTimeout(700);
            const hidden = (await copy.count()) === 0;
            await d.p.evaluate(() => {
                window.copied = '';
                Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => void (window.copied = t) } });
            });
            release();
            await copy.waitFor({ timeout: 5000 }).catch(() => {});
            await copy.click({ timeout: 3000 }).catch(() => {});
            const copied = await d.p.evaluate(() => window.copied);
            report(title + 'the copy button appears with the read-only key', hidden && copied.endsWith(`/trip/api/cal/${ID}.${VIEW}.ics`) && d.server.posts.length === 1, JSON.stringify({ hidden, copied }));
            await d.ctx.close();
        }

        if (errs.length) failed++;
        console.log(errs.length ? errs : 'no page errors');
        if (failed) process.exit(1);
    } finally {
        await browser.close();
    }
})();
