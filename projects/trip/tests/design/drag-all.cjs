// 拖移改變順序：電腦（滑鼠）和手機（長按）。檢查卡片不會疊在一起、原本的位置收起來、虛線框在空出來的地方；
// 也檢查手機在卡片以外的地方左右滑會換日期
const { chromium } = require('playwright');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const errs = [];
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    // 看得到的卡片（.rows、景點卡）有沒有互相重疊，或和虛線框重疊
    const overlaps = (page, scope) => page.evaluate((scope) => {
        const vis = (e) => { for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).visibility === 'hidden') return false; return true; };
        const boxes = [...document.querySelectorAll(scope)].filter((e) => vis(e) && !e.closest('[style*="z-index: 60"]')).map((e) => e.getBoundingClientRect());
        const m = document.querySelector('[data-drop-slot]');
        if (m) boxes.push(m.getBoundingClientRect());
        let n = 0;
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], c = boxes[j];
            if (a.bottom - 1 > c.top && c.bottom - 1 > a.top && a.right - 1 > c.left && c.right - 1 > a.left) n++;
        }
        return { n, marker: !!m };
    }, scope);

    // 電腦：行程表、景點池
    const page = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(process.argv[2] + '?layout=desktop');
    await page.waitForTimeout(800);
    const order = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel + ' [data-drag-id]')].map((e) => e.dataset.dragId), sel);
    for (const [name, list, from, to] of [['desktop timeline', '.col', 'sensoji', 'in1'], ['desktop pool', '.placelist', '淺草寺', '合羽橋道具街']]) {
        const o0 = await order(list);
        const a = await page.locator(`${list} [data-drag-id="${from}"]`).boundingBox();
        const t = await page.locator(`${list} [data-drag-id="${to}"]`).boundingBox();
        const up = t.y < a.y;
        const ty = up ? t.y + 6 : t.y + t.height - 6;
        await page.mouse.move(a.x + 150, a.y + a.height / 2);
        await page.mouse.down();
        for (let i = 1; i <= 15; i++) { await page.mouse.move(a.x + 150, a.y + a.height / 2 + ((ty - a.y - a.height / 2) * i) / 15); await page.waitForTimeout(16); }
        await page.waitForTimeout(600);
        const ov = await overlaps(page, list + ' .rows, ' + list + ' .card.shell');
        report(`${name}: dragging shows the dashed box, nothing overlaps`, ov.marker && ov.n === 0, JSON.stringify(ov));
        await page.screenshot({ path: `${out}/drag-${name.replace(' ', '-')}.png` });
        await page.mouse.up();
        await page.waitForTimeout(900);
        const o1 = await order(list);
        const ok = up ? o1.indexOf(from) === o1.indexOf(to) - 1 : o1.indexOf(from) === o1.indexOf(to) + 1;
        report(`${name}: order changed`, ok, `${JSON.stringify(o0)} -> ${JSON.stringify(o1)}`);
        report(`${name}: no detail opened by the drop`, (await page.locator('.detail').count()) === 0);
    }
    // 電腦：一般的點擊還是打開資訊（沒有變成拖動）
    await page.locator('.col .rows [role=button]', { hasText: '東京晴空塔' }).first().click();
    await page.waitForTimeout(500);
    report('desktop: plain click still opens the detail', (await page.locator('.detail h2').count()) === 1);

    // 手機：先捲下去，再把晴空塔往上拖（和截圖一樣），不能疊在一起
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const ph = await ctx.newPage();
    ph.on('pageerror', (e) => errs.push(e.message));
    await ph.goto(process.argv[2] + '?layout=phone');
    await ph.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(ph);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await ph.evaluate(() => scrollTo(0, 250));
    await ph.waitForTimeout(300);
    const a = await ph.locator('[data-drag-id="skytree"]').boundingBox();
    const t = await ph.locator('[data-drag-id="in1"]').boundingBox();
    const x = a.x + 200, y = a.y + a.height / 2;
    await touch('touchStart', x, y);
    await ph.waitForTimeout(600);
    for (let i = 1; i <= 15; i++) { await touch('touchMove', x, y + ((t.y + 4 - y) * i) / 15); await ph.waitForTimeout(16); }
    await ph.waitForTimeout(600);
    const ov = await overlaps(ph, '.rows');
    report('phone (scrolled): drag up, nothing overlaps', ov.marker && ov.n === 0, JSON.stringify(ov));
    await ph.screenshot({ path: `${out}/drag-phone-scrolled.png` });
    await touch('touchEnd');
    await ph.waitForTimeout(900);
    const po = await ph.evaluate(() => [...document.querySelectorAll('[data-drag-id]')].map((e) => e.dataset.dragId));
    report('phone: skytree moved before in1', po.indexOf('skytree') === po.indexOf('in1') - 1, JSON.stringify(po));
    report('phone: no card left hidden', await ph.evaluate(() => ![...document.querySelectorAll('.block')].some((e) => e.style.visibility === 'hidden')));

    // 手機：在卡片以外的地方左右滑換日期
    await ph.evaluate(() => scrollTo(0, 0));
    await ph.waitForTimeout(300);
    const on = () => ph.locator('nav.dates [aria-pressed="true"]').innerText();
    const swipeAt = async (x0, y0, dx) => { await touch('touchStart', x0, y0); for (let i = 1; i <= 8; i++) { await touch('touchMove', x0 + (dx * i) / 8, y0 + 2); await ph.waitForTimeout(16); } await touch('touchEnd'); await ph.waitForTimeout(800); };
    const head = await ph.locator('.content .dayhead').first().boundingBox();
    await swipeAt(120, head.y + head.height / 2, -150);
    report('phone: swipe left on blank area → next day (D2)', (await on()).startsWith('D2'), await on());
    const h2 = await ph.locator('.content .dayhead').first().boundingBox();
    await swipeAt(120, h2.y + h2.height / 2, 150);
    await swipeAt(120, h2.y + h2.height / 2, 150);
    report('phone: swipe right twice → overview', (await on()).startsWith('總覽'), await on());
    // 從卡片開始左右滑：是往左滑出編輯和刪除，不換日期
    await ph.getByRole('button', { name: /^D1/ }).tap();
    await ph.waitForTimeout(800);
    const c = await ph.locator('[data-drag-id="sensoji"]').boundingBox();
    await swipeAt(c.x + c.width - 30, c.y + c.height / 2, -150);
    report('phone: swipe on a card does not change the day', (await on()).startsWith('D1'), await on());
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
