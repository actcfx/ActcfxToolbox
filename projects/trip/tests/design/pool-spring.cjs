// 景點池拖進行程（新的行為）：
//   手機：拖到分頁列的「行程」、日期列的 D3 上停一下就按下去；左邊緣 D1 → 總覽 → 景點池；總覽放進手指下面的那一天
//   電腦：從景點池往右拖到行程表（單日、總覽），放開就加進那一天；其他行程的時間不變（只插入）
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
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const tab = () => page.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
    const dayOn = () => page.locator('.page:not(.off) nav.dates [aria-pressed="true"]').innerText();
    const marker = () => page.evaluate(() => { const m = document.querySelector('[data-drop-slot]'); return m && m.style.display !== 'none' ? Math.round(m.getBoundingClientRect().top) : null; });
    const hint = () => page.evaluate(() => { const h = [...document.querySelectorAll('body *')].find((e) => e.style.zIndex === '61'); return h && h.style.opacity === '1' ? h.textContent.trim() : null; });
    let x = 0, y = 0;
    const moveTo = async (nx, ny, steps = 10) => { for (let i = 1; i <= steps; i++) { await touch('touchMove', x + ((nx - x) * i) / steps, y + ((ny - y) * i) / steps); await page.waitForTimeout(16); } x = nx; y = ny; };
    const center = async (sel) => { const r = await page.locator(sel).first().boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const lift = async (name) => {
        await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
        await page.waitForTimeout(600);
        // 先捲到畫面中間，卡片才不會被底部的分頁列蓋住
        await page.locator(`.placelist [data-drag-id="${name}"]`).evaluate((e) => e.scrollIntoView({ block: 'center' }));
        const c = await page.locator(`.placelist [data-drag-id="${name}"]`).boundingBox();
        x = c.x + 120; y = c.y + c.height / 2;
        await touch('touchStart', x, y);
        await page.waitForTimeout(600);
    };

    // 1. 拖到右邊行程圖示展開成天數，停在 D3 上 0.35 秒 → 行程頁 D3
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await page.waitForTimeout(300);
    await page.locator('nav.dates button', { hasText: 'D1' }).dispatchEvent('click');
    await page.waitForTimeout(500);
    await lift('墨田水族館');
    const rp = await page.locator('.dock.right .pill').boundingBox();
    await moveTo(rp.x + rp.width / 2, rp.y + rp.height / 2);
    await page.waitForTimeout(180);
    const d3b = await page.locator('.dock.right [data-dock-day="2"]').boundingBox();
    await moveTo(d3b.x + d3b.width / 2, d3b.y + d3b.height / 2, 2);
    await page.waitForTimeout(50);
    const d3Hot = await page.evaluate(() => ({
        on: !!document.querySelector('.dock.right [data-dock-day="2"]')?.classList.contains('on'),
        tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
    }));
    report('hovering dock D3 highlights it before 0.35s switch', d3Hot.on && d3Hot.tab === '景點', JSON.stringify(d3Hot));
    await page.waitForTimeout(500);
    report('…then switches to trip D3 after 0.35s, still dragging', (await tab()) === '行程' && (await dayOn()).startsWith('D3'), (await tab()) + ' ' + (await dayOn()));
    await page.screenshot({ path: `${out}/spring-tab.png` });
    await moveTo(200, 500);
    await page.waitForTimeout(500);
    report('dashed box shown in D3', (await marker()) !== null);
    // 2. 拖到左邊景點池圖示上停 0.35 秒 → 回到景點池（原本的列表還在）
    const lp = await page.locator('.dock.left .pill').boundingBox();
    await moveTo(lp.x + lp.width / 2, lp.y + lp.height / 2);
    await page.waitForTimeout(600);
    report('dwelling 0.35s on left dock switches back to pool', (await tab()) === '景點', await tab());
    await moveTo(200, 500, 4);
    await page.waitForTimeout(300);
    report('back in the pool: the original list again (box shown)', (await marker()) !== null);
    // 3. 再從右邊捷徑跳到 D1，經由日期列切到「總覽」，放進手指下面的那一天（D2 的第一個行程前面）
    const rp2 = await page.locator('.dock.right .pill').boundingBox();
    await moveTo(rp2.x + rp2.width / 2, rp2.y + rp2.height / 2);
    await page.waitForTimeout(180);
    const d1b = await page.locator('.dock.right [data-dock-day="0"]').boundingBox();
    await moveTo(d1b.x + d1b.width / 2, d1b.y + d1b.height / 2);
    await page.waitForTimeout(600);
    let [tx, ty] = await center('.page:not(.off) nav.dates button:has-text("總覽")');
    await moveTo(tx, ty);
    await page.waitForTimeout(800);
    await moveTo(200, 500, 4);
    await page.waitForTimeout(300);
    report('dock → D1 then hovering 總覽 chip → overview', (await tab()) === '行程' && (await dayOn()).startsWith('總覽'), await dayOn());
    const d2 = page.locator('.dayblock[data-day="1"] [data-drag-id]').first();
    await d2.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const r2 = await d2.boundingBox();
    const firstId = await d2.getAttribute('data-drag-id');
    const timesBefore = await page.evaluate(() => [...document.querySelectorAll('.dayblock[data-day="1"] [data-drag-id]')].map((e) => e.dataset.dragId + '@' + (e.querySelector('.time')?.textContent.trim() || '')));
    await moveTo(200, r2.y + 8);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/spring-overview.png` });
    await touch('touchEnd');
    await page.waitForTimeout(1000);
    const after = await page.evaluate(() => [...document.querySelectorAll('.dayblock[data-day="1"] [data-drag-id]')].map((e) => e.dataset.dragId + '@' + (e.querySelector('.time')?.textContent.trim() || '') + '@' + (e.textContent.includes('墨田水族館') ? 'X' : '')));
    const ix = after.findIndex((t) => t.endsWith('X'));
    report('overview: dropped into D2 (the day under the finger) before its first item', ix !== -1 && after[ix + 1]?.startsWith(firstId + '@'), JSON.stringify(after));
    const keep = timesBefore.every((t) => after.some((a) => a.startsWith(t + '@')));
    report('flexible items after it are pushed later', !keep && after.findIndex((t) => t.startsWith(firstId + '@')) === ix + 1, JSON.stringify(timesBefore));

    // 4. 電腦：從景點池往右拖到行程表
    const dp = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    dp.on('pageerror', (e) => errs.push(e.message));
    await openTrip(dp, process.argv[2] + '?layout=desktop');
    await dp.waitForTimeout(800);
    const times = () => dp.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].map((e) => e.dataset.dragId + '@' + (e.querySelector('.time')?.textContent.trim() || '')));
    const t0 = await times();
    const a = await dp.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    const s = await dp.locator('.col [data-drag-id="sensoji"]').boundingBox();
    const from = [a.x + 60, a.y + a.height / 2];
    const to = [s.x + 100, s.y + 8];
    await dp.mouse.move(...from);
    await dp.mouse.down();
    for (let i = 1; i <= 20; i++) { await dp.mouse.move(from[0] + ((to[0] - from[0]) * i) / 20, from[1] + ((to[1] - from[1]) * i) / 20); await dp.waitForTimeout(16); }
    await dp.waitForTimeout(600);
    const m = await dp.evaluate(() => { const m = document.querySelector('[data-drop-slot]'); return m && m.style.display !== 'none' ? !!m.closest('.col') || !!m.parentElement.querySelector('.col') : null; });
    report('desktop: dragging from the pool over the timeline shows the box there', !!m, String(m));
    await dp.screenshot({ path: `${out}/desktop-pool-to-col.png` });
    await dp.mouse.up();
    await dp.waitForTimeout(1000);
    const t1 = await times();
    const iu = t1.findIndex((t) => t.startsWith('add-'));
    const is = t1.findIndex((t) => t.startsWith('sensoji@'));
    const name = iu === -1 ? '' : await dp.locator('.col [data-drag-id^="add-"]').first().innerText();
    report('desktop: 上野公園 added right before 淺草寺', iu !== -1 && iu === is - 1 && name.includes('上野公園'), JSON.stringify(t1));
    // 入住（in1）在加入的行程前面，時間不變；淺草寺、晴空塔往後推
    // 入住（in1）在加入的行程前面，時間不變；淺草寺往後推（班機也可以拖，所以也在清單裡）
    const tOf = (arr, id) => (arr.find((t) => t.startsWith(id + '@')) || '');
    report('desktop: items before keep their times, items after are pushed later', tOf(t1, 'in1') === tOf(t0, 'in1') && tOf(t1, 'sensoji') !== tOf(t0, 'sensoji'), JSON.stringify(t0) + ' -> ' + JSON.stringify(t1));
    report('desktop: 上野公園 moved out of the pool (lifted = removed)', (await dp.locator('.placelist [data-drag-id="上野公園"]').count()) === 0);
    // 拖到地圖上放開：不加
    const n0 = (await times()).length;
    const c = await dp.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    await dp.mouse.move(c.x + 60, c.y + c.height / 2);
    await dp.mouse.down();
    for (let i = 1; i <= 20; i++) { await dp.mouse.move(c.x + 60 + (1450 - c.x - 60) * i / 20, c.y + c.height / 2); await dp.waitForTimeout(16); }
    await dp.waitForTimeout(400);
    await dp.mouse.up();
    await dp.waitForTimeout(900);
    report('desktop: dropping on the map adds nothing', (await times()).length === n0);
    report('desktop: nothing left hidden', await dp.evaluate(() => ![...document.querySelectorAll('.card.shell, .block')].some((e) => e.style.visibility === 'hidden' || e.style.transform)));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
