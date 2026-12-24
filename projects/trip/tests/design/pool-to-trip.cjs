// 手機：從景點池長按景點，拖到右邊緣停一下切到行程頁，手指不放開接著拖：選位置、拖到右邊緣換下一天、再拖回左邊緣換回來，放開加進那一天
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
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
    const tab = () => page.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
    const dayOn = () => page.locator('.page:not(.off) nav.dates [aria-pressed="true"]').innerText();
    const marker = () => page.evaluate(() => { const m = document.querySelector('[data-drop-slot]'); return m ? Math.round(m.getBoundingClientRect().top) : null; });
    let x = 0, y = 0;
    const moveTo = async (nx, ny, steps = 10) => { for (let i = 1; i <= steps; i++) { await touch('touchMove', x + ((nx - x) * i) / steps, y + ((ny - y) * i) / steps); await page.waitForTimeout(16); } x = nx; y = ny; };

    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    const c = await page.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    x = c.x + 120; y = c.y + c.height / 2;
    await touch('touchStart', x, y);
    await page.waitForTimeout(600);
    report('long press lifts the place card', (await marker()) !== null);
    // 移到右邊行程圖示展開成天數，再停在 D1 上 1 秒切換到行程 D1
    const rp = await page.locator('.dock.right .pill').boundingBox();
    await moveTo(rp.x + rp.width / 2, rp.y + rp.height / 2);
    await page.waitForTimeout(250);
    const d1b = await page.locator('.dock.right [data-dock-day="0"]').boundingBox();
    await moveTo(d1b.x + d1b.width / 2, d1b.y + d1b.height / 2);
    await page.waitForTimeout(1150);
    report('dwelling 1s on dock D1 switches to the trip tab', (await tab()) === '行程' && (await dayOn()).startsWith('D1'), (await tab()) + ' ' + (await dayOn()));
    report('still dragging (dashed box shown in the trip list)', (await marker()) !== null);
    // 先移到清單下方（淺草寺還沒被讓開的位置），再移到淺草寺上面讓它往下讓開
    await moveTo(200, 720);
    await page.waitForTimeout(300);
    const s = await page.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
    await moveTo(200, s.y + 10);
    await page.waitForTimeout(600);
    const m1 = await marker();
    const s2 = await page.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
    report('dashed box before 淺草寺, 淺草寺 moved down to make room', m1 !== null && s2.y > s.y + 40 && m1 < s2.y, `box ${m1}, 淺草寺 ${Math.round(s.y)} -> ${Math.round(s2.y)}`);
    await page.screenshot({ path: `${out}/pool-to-trip-d1.png` });
    // 日期列：停在 D2 切換到 D2，再停在 D1 切換回 D1
    const c2 = await page.locator('.page:not(.off) nav.dates button', { hasText: 'D2' }).boundingBox();
    await moveTo(c2.x + c2.width / 2, c2.y + c2.height / 2);
    await page.waitForTimeout(800);
    const d2 = await dayOn();
    await moveTo(200, 500);
    await page.waitForTimeout(100);
    report('hovering D2 chip in the trip tab → next day (D2)', d2.startsWith('D2'), d2);
    const c1 = await page.locator('.page:not(.off) nav.dates button', { hasText: 'D1' }).boundingBox();
    await moveTo(c1.x + c1.width / 2, c1.y + c1.height / 2);
    await page.waitForTimeout(800);
    await moveTo(200, 500, 4);
    const d1 = await dayOn();
    report('hovering D1 chip → previous day (D1)', d1.startsWith('D1'), d1);
    // 放到入住和淺草寺之間
    const s3 = await page.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
    await moveTo(200, s3.y + 10);
    await page.waitForTimeout(600);
    await touch('touchEnd');
    await page.waitForTimeout(1000);
    const ids = await page.evaluate(() => [...document.querySelectorAll('.page:not(.off) .daylist [data-drag-id]')].map((e) => e.textContent.replace(/\s+/g, ' ').trim().slice(0, 18)));
    const iu = ids.findIndex((t) => t.includes('上野公園'));
    const is = ids.findIndex((t) => t.includes('淺草寺'));
    report('dropped: 上野公園 added to D1 right before 淺草寺', iu !== -1 && iu === is - 1, JSON.stringify(ids));
    report('no card left shifted or hidden, box removed', (await marker()) === null && (await page.evaluate(() => ![...document.querySelectorAll('.block, .card.shell')].some((e) => e.style.transform || e.style.visibility === 'hidden'))));
    await page.screenshot({ path: `${out}/pool-to-trip-dropped.png` });
    // 已經移過去了：景點池裡不再有上野公園
    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    report('pool moved 上野公園 out (lifted = moved)', (await page.locator('.page:not(.off) .placelist [data-drag-id="上野公園"]').count()) === 0);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
