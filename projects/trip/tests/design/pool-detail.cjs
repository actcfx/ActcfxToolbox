// 景點池的卡片打開地點的詳細內容：手機在底部面板，電腦在行程資訊的位置；編輯離開後回到詳細內容；唯讀時沒有編輯
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    let failed = 0;
    const errs = [];
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const device = async (kind) => {
        const ctx = await browser.newContext(kind === 'phone' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(`${kind}: ${e.message}`));
        return p;
    };
    const names = (list) => list.evaluateAll((b) => b.map((e) => e.getAttribute('aria-label') ?? e.textContent.trim()));

    try {
        // ── 手機 ──
        const m = await device('phone');
        await openTrip(m, `${baseUrl}?layout=phone`);
        const wait = (ms = 900) => m.waitForTimeout(ms);
        await wait();
        await m.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
        await wait();
        await m.locator('.placelist [data-drag-id="淺草寺"]').tap();
        await wait();
        const sheet = m.locator('.sheet');
        const buttons = () => names(sheet.locator('.fa button'));
        const text = await sheet.locator('.detail').innerText();
        report('phone: a tap on the card opens the detail', (await sheet.locator('h2').innerText()) === '淺草寺' && text.includes('停留') && (await buttons()).join() === '關閉,編輯', { text: text.slice(0, 80), buttons: await buttons() });
        report('phone: the detail has no time and no parts', (await sheet.locator('[data-keep="start"]').count()) === 0 && (await sheet.locator('[data-part]').count()) === 0);
        await sheet.locator('.fa button[aria-label="編輯"]').tap();
        await wait();
        await sheet.locator('input[aria-label="停留時間"]').fill('75');
        await sheet.locator('.fa').getByRole('button', { name: '儲存', exact: true }).tap();
        await wait();
        report('phone: 儲存 returns to the detail with the new value', (await buttons()).join() === '關閉,編輯' && (await sheet.locator('[data-keep="duration"]').innerText()).replace(/\s/g, '').includes('1小時15分'), await buttons());
        await sheet.locator('.fa button[aria-label="編輯"]').tap();
        await wait();
        await sheet.locator('.fa').getByRole('button', { name: '取消', exact: true }).tap();
        await wait();
        report('phone: 取消 returns to the detail', (await buttons()).join() === '關閉,編輯');
        await sheet.locator('.fa button[aria-label="關閉"]').tap();
        await wait();
        report('phone: 關閉 closes the sheet', (await sheet.count()) === 0);
        await m.context().close();

        // ── 電腦 ──
        const p = await device('desktop');
        await openTrip(p, `${baseUrl}?layout=desktop`);
        const rest = (ms = 700) => p.waitForTimeout(ms);
        await rest();
        const card = (id) => p.locator(`.placelist [data-drag-id="${id}"]`);
        const beside = p.locator('.beside[data-beside="pool"]');
        const title = () => beside.locator('h2').innerText();
        const click = async (loc) => {
            await loc.click({ position: { x: 24, y: 18 } });
            await rest();
        };
        await click(card('淺草寺'));
        report('desktop: a click on the card opens the detail beside the list', (await title()) === '淺草寺' && (await beside.locator('.closebar button').count()) === 2, await names(beside.locator('.closebar button')));
        await click(card('上野公園'));
        report('desktop: another card replaces it', (await title()) === '上野公園');
        await beside.locator('.closebar button[aria-label="編輯"]').click();
        await rest();
        const editing = await beside.locator('.detail.editing').count();
        await beside.locator('.editbar button[aria-label="取消"], .formbar button[aria-label="取消"]').first().click();
        await rest();
        report('desktop: 編輯 opens the form, 取消 returns to the detail', editing === 1 && (await title()) === '上野公園' && (await beside.locator('.detail.editing').count()) === 0, { editing });
        await click(p.locator('.col [data-drag-id="sensoji"]'));
        report('desktop: a click on an item shows the item on the right and closes the pool detail', (await p.locator('.pane h2').innerText()) === '淺草寺' && (await p.locator('.pane [data-part]').count()) > 0 && (await beside.count()) === 0);
        await click(card('上野公園'));
        await click(card('上野公園'));
        report('desktop: a second click closes the detail', (await beside.count()) === 0);
        await click(card('上野公園'));
        await beside.locator('.closebar button[aria-label="關閉詳細資訊"]').click();
        await rest();
        report('desktop: 關閉 closes the detail', (await beside.count()) === 0);
        await p.context().close();

        // ── 唯讀 ──
        const Y = await import('yjs');
        const map = (o) => new Y.Map(Object.entries(o));
        const doc = new Y.Doc();
        const root = doc.getMap('trip');
        root.set('schemaVersion', 2);
        root.set('trip', map({ title: '唯讀', start: '2027-03-01', end: '2027-03-01', timezone: 'Asia/Tokyo', currency: 'JPY' }));
        root.set('days', Y.Array.from([map({ date: '2027-03-01', items: new Y.Array() })]));
        root.set('places', Y.Array.from([map({ id: 'p1', name: '唯讀公園' })]));
        root.set('pool', Y.Array.from([map({ id: 'x1', place: 'p1' })]));
        const state = Buffer.from(Y.encodeStateAsUpdate(doc));
        for (const kind of ['phone', 'desktop']) {
            const r = await device(kind);
            await r.context().route('**/trip/api/room/viewonly1234**', (route) =>
                new URL(route.request().url()).pathname.endsWith('/state')
                    ? route.fulfill({ status: 200, contentType: 'application/octet-stream', body: state })
                    : route.fulfill({ status: 200, contentType: 'application/json', body: '{"role":"view"}' }),
            );
            await r.context().routeWebSocket(/\/trip\/api\/room\//, () => {});
            await r.goto(`${baseUrl}?layout=${kind}#/k/viewonly1234.viewsecret1234567890`);
            await r.waitForTimeout(1500);
            if (kind === 'phone') {
                await r.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
                await r.waitForTimeout(900);
            }
            await r.locator('.placelist .card', { hasText: '唯讀公園' }).click({ position: { x: 24, y: 18 } });
            await r.waitForTimeout(900);
            const box = r.locator(kind === 'phone' ? '.sheet' : '.beside[data-beside="pool"]');
            const list = await names(box.locator('.fa button, .closebar button'));
            report(`read-only ${kind}: the detail opens without 編輯`, (await box.locator('h2').innerText()) === '唯讀公園' && list.join() === (kind === 'phone' ? '關閉' : '關閉詳細資訊'), list);
            await r.context().close();
        }
    } catch (e) {
        report('no exception', false, e.message.slice(0, 700));
    }
    report('no page errors', errs.length === 0, errs);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
