// 手機景點卡：長按拖移改變順序（真正的觸控事件）；往左滑還是可以用。
// 也檢查分頁列的順序（景點、行程、地圖、分帳、更多）和每一頁最上面都有頂欄
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));

    // 分頁列的順序、預設是行程
    const tabs = await page.evaluate(() => [...document.querySelectorAll('nav.tabbar button')].map((b) => b.getAttribute('aria-label')));
    report('tab order: 景點 first, then 行程', JSON.stringify(tabs) === JSON.stringify(['景點', '行程', '地圖', '分帳', '更多']), JSON.stringify(tabs));
    const cur = await page.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
    report('opens on 行程', cur === '行程', cur);
    // 每一頁最上面都有頂欄（行程頁另外有日期列）
    for (const t of ['景點', '地圖', '分帳', '更多', '行程']) {
        await page.locator(`nav.tabbar button[aria-label="${t}"]`).dispatchEvent('click');
        await page.waitForTimeout(400);
        const h = await page.evaluate(() => {
            const head = document.querySelector('.head');
            return head ? { top: Math.round(head.getBoundingClientRect().top), title: !!head.querySelector('h1, .title, [class*="title"]'), dates: !!document.querySelector('.page:not(.off):not(.leaving) nav.dates') } : null;
        });
        report(`${t}: top bar at the top${t === '行程' ? ' with dates' : ''}`, !!h && h.top === 0 && h.dates === (t === '行程'), JSON.stringify(h));
        if (t === '地圖') await page.screenshot({ path: process.argv[3] + '/phone-map-head.png' });
    }

    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(700);
    const order = () => page.evaluate(() => [...document.querySelectorAll('.placelist [data-drag-id]')].map((e) => e.dataset.dragId));
    const o0 = await order();
    report('place cards are draggable', o0.length >= 5, JSON.stringify(o0));
    // 長按淺草寺，拖到合羽橋道具街下面
    const a = await page.locator('[data-drag-id="淺草寺"]').boundingBox();
    const t = await page.locator('[data-drag-id="合羽橋道具街"]').boundingBox();
    const x = a.x + 150, y = a.y + a.height / 2, ty = t.y + t.height * 0.8;
    await touch('touchStart', x, y);
    await page.waitForTimeout(600);
    const lifted = await page.evaluate(() => [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'));
    report('long press lifts the place card', lifted);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', x, y + ((ty - y) * i) / 12); await page.waitForTimeout(16); }
    await page.screenshot({ path: process.argv[3] + '/place-reorder.png' });
    await touch('touchEnd');
    await page.waitForTimeout(900);
    const o1 = await order();
    report('dropped below 合羽橋道具街', o1.indexOf('淺草寺') === o1.indexOf('合羽橋道具街') + 1, JSON.stringify(o1));
    const visible = await page.locator('[data-drag-id="淺草寺"] > *').first().evaluate((e) => getComputedStyle(e).opacity);
    const ghost = await page.evaluate(() => [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'));
    report('ghost removed and card visible', !ghost && visible === '1', `ghost ${ghost}, opacity ${visible}`);
    // 往左滑還是可以用
    const c = await page.locator('.sr', { hasText: '東京晴空塔' }).boundingBox();
    await touch('touchStart', c.x + c.width - 30, c.y + c.height / 2);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', c.x + c.width - 30 - i * 12, c.y + c.height / 2); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(700);
    const tx = await page.locator('[data-drag-id="東京晴空塔"]').evaluate((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).m41));
    report('swipe left still works', tx === -192, tx);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
