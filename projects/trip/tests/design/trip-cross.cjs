// 行程卡拖到別天：手機（另一隻手指點日期、左右邊緣、拖到日期上、總覽的別天）、電腦（總覽的別一欄）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const errs = [];
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    let A = { x: 0, y: 0 };
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const moveA = async (nx, ny, steps = 10) => { for (let i = 1; i <= steps; i++) { await send('touchMove', [{ x: A.x + ((nx - A.x) * i) / steps, y: A.y + ((ny - A.y) * i) / steps, id: 1 }]); await page.waitForTimeout(16); } A = { x: nx, y: ny }; };
    const dayOn = () => page.locator('nav.dates [aria-pressed="true"]').innerText();
    const marker = () => page.evaluate(() => { const m = document.querySelector('[data-drop-slot]'); return !!m && m.style.display !== 'none'; });
    const ids = () => page.evaluate(() => [...document.querySelectorAll('.daylist [data-drag-id]')].map((e) => e.dataset.dragId + '@' + (e.querySelector('.time')?.textContent.trim() || '')));
    const pick = async (label) => { await page.locator('nav.dates button', { hasText: label }).dispatchEvent('click'); await page.waitForTimeout(600); };
    const lift = async (id) => { const c = await page.locator(`.daylist [data-drag-id="${id}"]`).boundingBox(); A = { x: c.x + 200, y: c.y + c.height / 2 }; await send('touchStart', [{ x: A.x, y: A.y, id: 1 }]); await page.waitForTimeout(600); };

    // 1. 另一隻手指點 D2：拖移不會斷，放進 D2
    await pick('D2');
    const d2before = await ids();
    await pick('D1');
    await lift('sensoji');
    report('long press lifts 淺草寺', await marker());
    await send('touchStart', [{ x: A.x, y: A.y, id: 1 }, { x: 250, y: 115, id: 2 }]);
    await page.locator('nav.dates button', { hasText: 'D2' }).dispatchEvent('click');
    await send('touchEnd', [{ x: 250, y: 115, id: 2 }]);
    await page.waitForTimeout(800);
    report('second finger switched to D2; still dragging', (await dayOn()).startsWith('D2') && (await marker()), await dayOn());
    const first = await page.locator('.daylist [data-drag-id]').first().boundingBox();
    await moveA(200, first.y + 6);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/cross-d2.png` });
    await send('touchEnd', [{ x: A.x, y: A.y, id: 1 }]);
    await page.waitForTimeout(1000);
    const d2 = await ids();
    report('淺草寺 moved to the top of D2', d2[0]?.startsWith('sensoji@'), JSON.stringify(d2));
    // 彈性行程往後推（前一個結束 + 交通），預定（午餐）的時間不變；原本前面的行程不會被自動刪除，預定只顯示「來不及」（不顯示「+N」）
    const at = (arr, id) => (arr.find((t) => t.startsWith(id + '@')) || '').split('@')[1];
    const lunchWarns = (await page.locator('.page:not(.off):not(.leaving) .daylist [data-drag-id="lunch"] .warn').allInnerTexts()).map((s) => s.trim());
    const hasGapAfter = await page.locator('.page:not(.off):not(.leaving) .daylist .gaprow').count();
    report('D2: untagged items stay un-cut with recomputed times, gap removed, lunch keeps time and shows only 來不及', hasGapAfter === 0 && at(d2, 'ueno') !== '' && at(d2, 'ueno') !== at(d2before, 'ueno') && at(d2, 'ameyoko') !== '' && at(d2, 'ameyoko') !== at(d2before, 'ameyoko') && at(d2, 'lunch') === at(d2before, 'lunch') && lunchWarns.length === 1 && lunchWarns[0] === '來不及', JSON.stringify({ d2before, d2, lunchWarns, hasGapAfter }));
    await pick('D1');
    report('淺草寺 gone from D1', !(await ids()).some((t) => t.startsWith('sensoji@')), JSON.stringify(await ids()));

    // 2. 側邊捷徑與日期列：行程頁左邊出現景點池圖示；日期列可切 D2 → 總覽；拖到左邊圖示上會高亮
    await lift('skytree');
    const docks0 = await page.evaluate(() => ({ left: !!document.querySelector('.dock.left .pill'), right: !!document.querySelector('.dock.right .pill') }));
    report('trip page shows left pool dock only', docks0.left && !docks0.right, JSON.stringify(docks0));
    const d2c = await page.locator('nav.dates button', { hasText: 'D2' }).boundingBox();
    await moveA(d2c.x + d2c.width / 2, d2c.y + d2c.height / 2);
    await page.waitForTimeout(800);
    report('hovering D2 chip → D2', (await dayOn()).startsWith('D2'), await dayOn());
    const ovc = await page.locator('nav.dates button', { hasText: '總覽' }).boundingBox();
    await moveA(ovc.x + ovc.width / 2, ovc.y + ovc.height / 2);
    await page.waitForTimeout(800);
    report('hovering 總覽 chip → 總覽', (await dayOn()).startsWith('總覽'), await dayOn());
    const lp = await page.locator('.dock.left .pill').boundingBox();
    await moveA(lp.x + lp.width / 2, lp.y + lp.height / 2, 2);
    await page.waitForTimeout(120);
    const crossDock = await page.evaluate(() => ({
        poolOn: !!document.querySelector('.dock.left .pill.on'),
        day: document.querySelector('.page:not(.off) nav.dates [aria-pressed="true"]')?.textContent?.trim() || '',
    }));
    report('hovering left dock highlights pool icon before 0.35s switch', crossDock.poolOn && crossDock.day.startsWith('總覽'), JSON.stringify(crossDock));
    // 3. 總覽：放進手指下面的 D3
    await moveA(200, 500, 4);
    const d3 = page.locator('.dayblock[data-day="2"] [data-drag-id]').first();
    const d3id = await d3.getAttribute('data-drag-id');
    for (let i = 0; i < 40; i++) { const r = await d3.boundingBox(); if (r.y > 300 && r.y < 600) break; await moveA(200, 800, 2); await page.waitForTimeout(60); }
    await moveA(200, 500, 6);
    await page.waitForTimeout(200);
    // D3 的標題列不會讓開：手指放在標題列下緣再往下一點（第一個行程的中線上面）
    const h3 = await page.locator('.dayblock[data-day="2"] .dayhead').boundingBox();
    await moveA(200, h3.y + h3.height + 8);
    await page.waitForTimeout(600);
    await send('touchEnd', [{ x: A.x, y: A.y, id: 1 }]);
    await page.waitForTimeout(1000);
    const ov3 = await page.evaluate(() => [...document.querySelectorAll('.dayblock[data-day="2"] [data-drag-id]')].map((e) => e.dataset.dragId));
    report('overview: 晴空塔 dropped into D3 before its first item', ov3[0] === 'skytree' && ov3[1] === d3id, JSON.stringify(ov3));
    report('nothing left shifted or hidden', await page.evaluate(() => ![...document.querySelectorAll('.block, .card.shell')].some((e) => e.style.transform || e.style.visibility === 'hidden')));

    // 4. 拖到日期列的 D1 上停一下（D4 的按鈕在畫面外面一半，手指會碰到右邊緣）
    await pick('D2');
    await lift('ueno');
    const chip = await page.locator('nav.dates button', { hasText: 'D1' }).boundingBox();
    await moveA(chip.x + chip.width / 2, chip.y + chip.height / 2);
    await page.waitForTimeout(900);
    report('hovering the D1 chip switches to D1', (await dayOn()).startsWith('D1'), await dayOn());
    await moveA(200, 420);
    await page.waitForTimeout(500);
    await send('touchEnd', [{ x: A.x, y: A.y, id: 1 }]);
    await page.waitForTimeout(1000);
    report('上野公園 now in D1', (await ids()).some((t) => t.startsWith('ueno@')), JSON.stringify(await ids()));

    // 5. 電腦：總覽把 D1 的入住後的行程拖到 D2 那一欄
    const dp = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    dp.on('pageerror', (e) => errs.push(e.message));
    await openTrip(dp, process.argv[2] + '?layout=desktop');
    await dp.waitForTimeout(800);
    await dp.locator('nav.dates button', { hasText: '總覽' }).click();
    await dp.waitForTimeout(800);
    const a = await dp.locator('.column[data-day="0"] [data-drag-id="sensoji"]').boundingBox();
    const t = await dp.locator('.column[data-day="1"] [data-drag-id]').first().boundingBox();
    await dp.mouse.move(a.x + 60, a.y + a.height / 2);
    await dp.mouse.down();
    for (let i = 1; i <= 20; i++) { await dp.mouse.move(a.x + 60 + (t.x + 60 - a.x - 60) * i / 20, a.y + a.height / 2 + (t.y + 6 - a.y - a.height / 2) * i / 20); await dp.waitForTimeout(16); }
    await dp.waitForTimeout(600);
    await dp.screenshot({ path: `${out}/cross-desktop.png` });
    await dp.mouse.up();
    await dp.waitForTimeout(1000);
    const c2 = await dp.evaluate(() => [...document.querySelectorAll('.column[data-day="1"] [data-drag-id]')].map((e) => e.dataset.dragId));
    const c1 = await dp.evaluate(() => [...document.querySelectorAll('.column[data-day="0"] [data-drag-id]')].map((e) => e.dataset.dragId));
    report('desktop overview: 淺草寺 moved to the top of D2', c2[0] === 'sensoji' && !c1.includes('sensoji'), JSON.stringify({ c1, c2 }));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
