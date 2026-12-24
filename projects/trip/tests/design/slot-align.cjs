// 換頁後（新的頁面還在滑進來）虛線框的左右要和卡片對齊；虛線框是行程卡的變種（TripCard placeholder）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    let A = { x: 0, y: 0 };
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const moveA = async (nx, ny, steps = 8) => { for (let i = 1; i <= steps; i++) { await send('touchMove', [{ x: A.x + ((nx - A.x) * i) / steps, y: A.y + ((ny - A.y) * i) / steps, id: 1 }]); await page.waitForTimeout(16); } A = { x: nx, y: ny }; };
    // 虛線框和這一頁的卡片（照版面算，不管 page-in 的 transform）：左右差多少
    const align = () => page.evaluate(() => {
        const m = document.querySelector('[data-drop-slot]');
        const c = document.querySelector('.page:not(.off) .page-in [data-drag-id]') || document.querySelector('.page:not(.off) .placelist [data-drag-id]');
        if (!m || !c) return null;
        const mr = m.getBoundingClientRect(), cr = c.getBoundingClientRect();
        const anim = getComputedStyle(c.closest('.page-in') || c).transform;
        // 頁面還在滑進來時，卡片在畫面上多移了 tx：虛線框放在滑完後的位置，所以差 = -tx
        // 放的位置是列表裡的一項，和卡片一起滑進來：任何時候都和卡片對齊
        return { dl: Math.round(mr.left - cr.left), dw: Math.round(mr.width - cr.width), cls: m.className.includes('placeholder'), anim };
    });
    const c = await page.locator('.daylist [data-drag-id="skytree"]').boundingBox();
    A = { x: c.x + 200, y: c.y + c.height / 2 };
    await send('touchStart', [{ x: A.x, y: A.y, id: 1 }]);
    await page.waitForTimeout(600);
    const a0 = await align();
    report('box is a TripCard placeholder, aligned with the cards', a0 && a0.cls && a0.dl === 0 && a0.dw === 0, JSON.stringify(a0));
    const dayOn = () => page.locator('nav.dates [aria-pressed="true"]').innerText();
    // 停在日期列的 D2 上換天：滑進來的時候和滑完都對齊
    const d2 = await page.locator('nav.dates button', { hasText: 'D2' }).boundingBox();
    await moveA(d2.x + d2.width / 2, d2.y + d2.height / 2);
    for (let i = 0; i < 20 && !(await dayOn()).startsWith('D2'); i++) await page.waitForTimeout(40);
    await page.waitForTimeout(40);
    const mid = [];
    for (let i = 0; i < 8; i++) { mid.push(await align()); await page.waitForTimeout(45); }
    await moveA(200, 420);
    await page.waitForTimeout(500);
    const a1 = await align();
    report('date strip D2: box aligned with the cards while the page slides in (it is part of the list)', (await dayOn()).startsWith('D2') && mid.filter(Boolean).length > 0 && mid.filter(Boolean).every((m) => m.dl === 0 && m.dw === 0), JSON.stringify(mid.map((m) => m && m.dl + '/' + m.anim.slice(0, 22))));
    report('…and after', a1 && a1.dl === 0 && a1.dw === 0, JSON.stringify(a1));
    await page.screenshot({ path: `${out}/slot-align.png` });
    // 換回 D1
    const d1 = await page.locator('nav.dates button', { hasText: 'D1' }).boundingBox();
    await moveA(d1.x + d1.width / 2, d1.y + d1.height / 2);
    for (let i = 0; i < 20 && !(await dayOn()).startsWith('D1'); i++) await page.waitForTimeout(40);
    await page.waitForTimeout(60);
    const a2 = await align();
    await moveA(200, 420);
    await page.waitForTimeout(600);
    const a3 = await align();
    report('date strip D1: aligned during and after', (await dayOn()).startsWith('D1') && a2 && a3 && a2.dl === 0 && a3.dl === 0, JSON.stringify([a2, a3]));
    await moveA(200, 420);
    await send('touchEnd', []);
    await page.waitForTimeout(900);
    report('box removed after drop', (await page.locator('[data-drop-slot]').count()) === 0);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
