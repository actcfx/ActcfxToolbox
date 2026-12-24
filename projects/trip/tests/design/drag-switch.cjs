// 手機：拖景點的時候，另一隻手指換頁（點「行程」分頁、點日期），卡片繼續跟著第一隻手指；靠近右邊緣時出現提示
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
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    // 第一隻手指（id 1）按住卡片；第二隻手指（id 2）
    let A = { x: 0, y: 0 };
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const moveA = async (nx, ny, steps = 10) => { for (let i = 1; i <= steps; i++) { await send('touchMove', [{ x: A.x + ((nx - A.x) * i) / steps, y: A.y + ((ny - A.y) * i) / steps, id: 1 }]); await page.waitForTimeout(16); } A = { x: nx, y: ny }; };
    const tab = () => page.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
    const dayOn = () => page.locator('.page:not(.off) nav.dates [aria-pressed="true"]').innerText();
    const ghostY = () => page.evaluate(() => { const g = [...document.querySelectorAll('body *')].find((e) => e.style.zIndex === '60'); return g ? Math.round(g.getBoundingClientRect().top + g.getBoundingClientRect().height / 2) : null; });
    const dockRight = () => page.evaluate(() => { const p = document.querySelector('.dock.right .pill'); return p ? { exp: p.classList.contains('exp'), days: document.querySelectorAll('.dock.right [data-dock-day]').length } : null; });
    const marker = () => page.evaluate(() => !!document.querySelector('[data-drop-slot]'));

    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    // 先捲到畫面中間，卡片才不會被底部的分頁列蓋住
    await page.locator('.placelist [data-drag-id="墨田水族館"]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const c = await page.locator('.placelist [data-drag-id="墨田水族館"]').boundingBox();
    A = { x: c.x + 120, y: c.y + c.height / 2 };
    await send('touchStart', [{ x: A.x, y: A.y, id: 1 }]);
    await page.waitForTimeout(600);
    // 移到右邊行程圖示上：展開成所有天數
    const rp = await page.locator('.dock.right .pill').boundingBox();
    await moveA(rp.x + rp.width / 2, rp.y + rp.height / 2);
    await page.waitForTimeout(300);
    const d1 = await dockRight();
    report('moving onto right dock expands into all days', !!d1 && d1.exp && d1.days === 5, JSON.stringify(d1));
    await page.screenshot({ path: `${out}/drag-hint.png` });
    // 移開捷徑：縮回行程圖示
    await moveA(200, A.y);
    await page.waitForTimeout(300);
    const d2 = await dockRight();
    report('moving away collapses the dock', !!d2 && !d2.exp, JSON.stringify(d2));
    // 第二隻手指點「行程」分頁（模擬：第二隻手指按下、放開，分頁被點到）
    await send('touchStart', [{ x: A.x, y: A.y, id: 1 }, { x: 150, y: 820, id: 2 }]);
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await send('touchEnd', [{ x: 150, y: 820, id: 2 }]);
    await page.waitForTimeout(500);
    report('second finger switched to 行程; still dragging', (await tab()) === '行程' && (await marker()), await tab());
    // 第一隻手指繼續拖：卡片跟著、虛線框在行程表裡
    const s = await page.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
    await moveA(200, s.y + 10);
    await page.waitForTimeout(500);
    const gy = await ghostY();
    report('card keeps following the first finger (up/down)', gy !== null && Math.abs(gy - A.y) < 4, `ghost center ${gy}, finger ${Math.round(A.y)}`);
    await moveA(300, A.y);
    await page.waitForTimeout(200);
    const gx = await page.evaluate(() => { const g = [...document.querySelectorAll('body *')].find((e) => e.style.zIndex === '60'); return g ? Math.round(g.getBoundingClientRect().left) : null; });
    await moveA(200, A.y);
    await page.waitForTimeout(200);
    const gx2 = await page.evaluate(() => { const g = [...document.querySelectorAll('body *')].find((e) => e.style.zIndex === '60'); return g ? Math.round(g.getBoundingClientRect().left) : null; });
    report('card follows left/right too', gx !== null && gx2 !== null && Math.abs(gx - gx2 - 100) < 6, `ghost left ${gx} -> ${gx2} (finger moved 100px)`);
    // 第二隻手指點 D2
    await send('touchStart', [{ x: A.x, y: A.y, id: 1 }, { x: 250, y: 115, id: 2 }]);
    await page.locator('nav.dates button', { hasText: 'D2' }).dispatchEvent('click');
    await send('touchEnd', [{ x: 250, y: 115, id: 2 }]);
    await page.waitForTimeout(800);
    const on = await page.locator('nav.dates [aria-pressed="true"]').innerText();
    report('second finger switched to D2; still dragging', on.startsWith('D2') && (await marker()), on);
    // 在 D2 放到上野公園前面
    const u = await page.locator('.daylist [data-drag-id="ueno"]').boundingBox().catch(() => null);
    const first = u ?? (await page.locator('.daylist [data-drag-id]').first().boundingBox());
    await moveA(200, first.y + 6);
    await page.waitForTimeout(500);
    await send('touchEnd', [{ x: A.x, y: A.y, id: 1 }]);
    await page.waitForTimeout(1000);
    const names = await page.evaluate(() => [...document.querySelectorAll('.daylist [data-drag-id]')].map((e) => (e.querySelector('.ntext') || e).textContent.trim().slice(0, 8)));
    report('dropped into D2 at the top', names[0] && names[0].includes('墨田水族館'), JSON.stringify(names));
    report('dock removed after drop', (await page.locator('.dock').count()) === 0);
    // 停在右邊天數 0.35 秒：先高亮進度條，滿 0.35 秒切換到那一天（在景點池）
    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    const c2 = await page.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    A = { x: c2.x + 120, y: c2.y + c2.height / 2 };
    await send('touchStart', [{ x: A.x, y: A.y, id: 1 }]);
    await page.waitForTimeout(600);
    const rp2 = await page.locator('.dock.right .pill').boundingBox();
    await moveA(rp2.x + rp2.width / 2, rp2.y + rp2.height / 2);
    await page.waitForTimeout(180);
    const d1b = await page.locator('.dock.right [data-dock-day="0"]').boundingBox();
    await moveA(d1b.x + d1b.width / 2, d1b.y + d1b.height / 2, 2);
    await page.waitForTimeout(50);
    const hot = await page.evaluate(() => {
        const el = document.querySelector('.dock.right [data-dock-day="0"]');
        const tab = document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label');
        return { on: !!el?.classList.contains('on'), prog: !!el?.querySelector('.prog'), tab };
    });
    report('hovering D1 highlights it with progress before 0.35s switch', hot.on && hot.prog && hot.tab === '景點', JSON.stringify(hot));
    await page.waitForTimeout(500);
    report('dwelling 0.35s on D1 switches to 行程 D1 while still dragging', (await tab()) === '行程' && (await dayOn()).startsWith('D1'), (await tab()) + ' ' + (await dayOn()));
    await send('touchEnd', []);
    await page.waitForTimeout(800);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
