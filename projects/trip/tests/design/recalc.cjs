// 改變行程後重新計算交通和時間；手動調整過的時間、交通是固定的（藍色），交通沒跟著重算時旁邊出現提示；行程卡拖回景點池
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const errs = [];
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    p.on('pageerror', (e) => errs.push(e.message));
    await offline(p);
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    await p.locator('nav.dates button', { hasText: 'D3' }).click();
    await p.waitForTimeout(700);
    const color = (sel) => p.locator(sel).first().evaluate((e) => getComputedStyle(e).color);
    const blue = await p.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--accent-text)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    report('manually adjusted time (入住 15:00) is blue', (await color('.col [data-drag-id="in2"] .time')) === blue);
    const travels = () => p.evaluate(() => [...document.querySelectorAll('.col .block')].map((bk) => { const t = bk.querySelector('.travel'); return t ? (t.textContent.replace(/\s+/g, ' ').trim() + (t.classList.contains('pinned') ? ' [pinned]' : '') + (bk.querySelector('.kept') ? ' [hint]' : '')) : ''; }).filter(Boolean));
    const t0 = await travels();
    report('manually adjusted travel (一蘭 步行 5 分) is blue', t0.some((t) => t.includes('5 分 [pinned]')), JSON.stringify(t0));
    // 按在卡片左邊的文字上：右邊滑過時有新增、複製這些按鈕，從按鈕開始不會拖曳
    const GRAB = 100;
    const drag = async (from, to, below) => {
        const a = await p.locator(from).boundingBox();
        const t = await p.locator(to).boundingBox();
        const y1 = below ? t.y + t.height - 6 : t.y + 6;
        await p.mouse.move(a.x + GRAB, a.y + a.height / 2);
        await p.mouse.down();
        for (let i = 1; i <= 15; i++) { await p.mouse.move(a.x + GRAB + ((t.x - a.x) * i) / 15, a.y + a.height / 2 + ((y1 - a.y - a.height / 2) * i) / 15); await p.waitForTimeout(16); }
        await p.waitForTimeout(500);
        await p.mouse.up();
        await p.waitForTimeout(900);
    };
    const times = () => p.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].map((e) => e.dataset.dragId + '@' + [...e.querySelectorAll('.time')].map((x) => x.textContent.trim()).filter(Boolean).join('/')));
    // 一蘭拉麵拖到入住前面：一蘭的前一個換了，但交通是手動的 → 不變、旁邊出現提示；入住的時間固定（15:00）
    const before = await times();
    await drag('.col [data-drag-id="ichiran"]', '.col [data-drag-id="in2"]', false);
    const after = await times();
    const t1 = await travels();
    await p.screenshot({ path: `${out}/recalc-kept.png` });
    report('order changed: 一蘭 before 入住', after[0].startsWith('ichiran@'), JSON.stringify(before) + ' -> ' + JSON.stringify(after));
    report('一蘭 is flexible: its time is recomputed (moved earlier)', after[0] !== before[1], after[0]);
    report('入住 keeps 15:00 (manually adjusted = fixed)', after[1].includes('15:00'), after[1]);
    report('manual travel kept (步行 5 分) with a hint beside it', t1.some((t) => t.includes('5 分 [pinned] [hint]')), JSON.stringify(t1));
    report('入住 travel recomputed (was 大眾運輸 30 分)', !t1.some((t) => t.includes('30 分')), JSON.stringify(t1));
    // 保留：提示消失，交通還是手動的
    // 提示只有一個「!」：點開才出現重新計算、保留
    await p.locator('.col .kept .bang').click();
    await p.waitForTimeout(200);
    await p.locator('.col .kept button', { hasText: '保留' }).click();
    await p.waitForTimeout(400);
    const t2 = await travels();
    report('保留: hint gone, travel still manual', !t2.some((t) => t.includes('[hint]')) && t2.some((t) => t.includes('5 分 [pinned]')), JSON.stringify(t2));
    // 拖回原本的順序：和原本一樣，沒有改變，不提示
    await drag('.col [data-drag-id="ichiran"]', '.col [data-drag-id="in2"]', true);
    const t3a = await travels();
    report('dragged back to the original order: original travel, no hint', JSON.stringify(t3a) === JSON.stringify(t0), JSON.stringify(t3a));
    // 再改一次（從景點池加一個到一蘭前面）：一蘭的前一個又換了 → 又出現提示；重新計算：交通換成算出來的，不是藍色
    await drag('.placelist [data-drag-id="上野公園"]', '.col [data-drag-id="ichiran"]', false);
    const t3 = await travels();
    report('changed again: the hint shows again', t3.some((t) => t.includes('[hint]')), JSON.stringify(t3));
    await p.locator('.col .kept .bang').click();
    await p.waitForTimeout(200);
    await p.locator('.col .kept button', { hasText: '重新計算' }).click();
    await p.waitForTimeout(400);
    const t4 = await travels();
    report('重新計算: travel recomputed, no longer manual, no hint', !t4.some((t) => t.includes('[pinned]') || t.includes('[hint]')) && !t4.some((t) => t.includes('步行 5 分')), JSON.stringify(t4));
    // 行程卡拖回景點池
    const n0 = await p.locator('.placelist [data-drag-id]').count();
    await drag('.col [data-drag-id="ichiran"]', '.placelist [data-drag-id="淺草寺"]', false);
    const pool = await p.evaluate(() => [...document.querySelectorAll('.placelist [data-drag-id]')].map((e) => e.dataset.dragId));
    report('desktop: trip card dropped into the pool → removed from the day, pool order updated', !(await times()).some((t) => t.startsWith('ichiran@')) && pool[0] === '一蘭拉麵 新宿' && pool.length === n0, JSON.stringify(pool));

    // 手機：行程卡拖到分頁列的「景點」上停一下 → 景點頁，放進景點池（原本不在景點池的地點會加進去）
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    await offline(ctx);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    let x = 0, y = 0;
    const moveTo = async (nx, ny, steps = 10) => { for (let i = 1; i <= steps; i++) { await touch('touchMove', x + ((nx - x) * i) / steps, y + ((ny - y) * i) / steps); await page.waitForTimeout(16); } x = nx; y = ny; };
    const c = await page.locator('.daylist [data-drag-id="skytree"]').boundingBox();
    x = c.x + 200; y = c.y + c.height / 2;
    await touch('touchStart', x, y);
    await page.waitForTimeout(600);
    const lp = await page.locator('.dock.left .pill').boundingBox();
    await moveTo(lp.x + lp.width / 2, lp.y + lp.height / 2);
    await page.waitForTimeout(1150);
    const tab = await page.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
    report('phone: trip card hovering left dock opens the pool (same as pool cards)', tab === '景點', tab);
    const f = await page.locator('.page:not(.off) .placelist [data-drag-id]').first().boundingBox();
    await moveTo(200, f.y + 6);
    await page.waitForTimeout(600);
    await touch('touchEnd');
    await page.waitForTimeout(1000);
    const pp = await page.evaluate(() => [...document.querySelectorAll('.page:not(.off) .placelist [data-drag-id]')].map((e) => e.dataset.dragId));
    report('phone: 東京晴空塔 dropped at the top of the pool', pp[0] === '東京晴空塔', JSON.stringify(pp));
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    report('phone: and removed from D1', (await page.locator('.daylist [data-drag-id="skytree"]').count()) === 0);
    report('phone: nothing left hidden', await page.evaluate(() => ![...document.querySelectorAll('.block, .card.shell')].some((e) => e.style.transform || e.style.visibility === 'hidden')));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
