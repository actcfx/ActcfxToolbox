// 手機長按拖移：放的位置用虛線框（和被拖的卡片一樣大），後面的卡片往下讓開；放開後回到原位、順序改變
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
    const box = () => page.evaluate(() => { const m = document.querySelector('[data-drop-slot]'); if (!m) return null; const r = m.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) }; });
    for (const [name, tab, from, to, sel] of [['trip', null, '入住 淺草站前飯店', '東京晴空塔', '[data-drag-id="in1"]'], ['place', '景點', '淺草寺', '合羽橋道具街', '[data-drag-id="淺草寺"]']]) {
        if (tab) { await page.locator(`nav.tabbar button[aria-label="${tab}"]`).dispatchEvent('click'); await page.waitForTimeout(600); }
        const a = await page.locator(sel).boundingBox();
        const tgt = await page.locator('[data-drag-id]', { hasText: to }).first().boundingBox();
        const x = a.x + 200, y = a.y + a.height / 2, ty = tgt.y + tgt.height * 0.75;
        await touch('touchStart', x, y);
        await page.waitForTimeout(600);
        const b0 = await box();
        report(`${name}: dashed box appears, same size as the card`, !!b0 && Math.abs(b0.h - a.height) < 1 && Math.abs(b0.w - a.width) < 1, JSON.stringify(b0) + ` card ${Math.round(a.width)}x${Math.round(a.height)}`);
        for (let i = 1; i <= 12; i++) { await touch('touchMove', x, y + ((ty - y) * i) / 12); await page.waitForTimeout(16); }
        await page.waitForTimeout(600);
        const b1 = await box();
        // 讓開：目標卡片往下移了
        const moved = await page.locator('[data-drag-id]', { hasText: to }).first().boundingBox();
        report(`${name}: box moved below ${to}, cards after it made room`, !!b1 && b1.top > b0.top && b1.top >= Math.round(moved.y + moved.height) - 1, `box ${JSON.stringify(b1)}, ${to} bottom ${Math.round(moved.y + moved.height)}`);
        // 框沒有蓋到別的卡片
        // 框沒有蓋到別的卡片（包括不能拖的飯店）
        const overlap = await page.evaluate((b1) => [...document.querySelectorAll('.rows, .sr')].some((e) => { if (e.closest('[style*="z-index: 60"]')) return false; const r = e.getBoundingClientRect(); const dim = e.querySelector('[data-drag-id] > *'); if (dim && dim.style.opacity === '0.3') return false; return r.bottom > b1.top + 1 && r.top < b1.top + b1.h - 1; }), b1);
        report(`${name}: the box does not cover other cards`, !overlap);
        await page.screenshot({ path: process.argv[3] + `/reorder-box-${name}.png` });
        await touch('touchEnd');
        await page.waitForTimeout(900);
        const left = await page.evaluate(() => [...document.querySelectorAll('.block, .sr')].filter((e) => e.style.transform).length);
        report(`${name}: after drop no card is left shifted, box removed`, left === 0 && !(await box()), `shifted ${left}`);
    }
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
