// 分帳頁的兩欄（電腦）：
//   1. 拖動中間的邊界、用鍵盤或按兩下調整寬度，有最小和最大寬度；重新整理後一樣，行程頁的寬度不變；視窗變小時只限制顯示的寬度
//   2. 花費明細和景點池、結算和行程表的留白相同，不管欄位多寬
//   3. 結算排成一欄或兩欄，看結算區塊實際的寬度；手機沒有分隔線
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const [, , baseUrl, out] = process.argv;
    const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await offline(ctx);
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, baseUrl + '?layout=desktop');
    await p.waitForTimeout(900);
    const tab = async (t) => {
        await p.locator('header button', { hasText: t }).first().dispatchEvent('click');
        await p.waitForTimeout(700);
    };
    const pool = p.locator('[role="separator"][aria-label="調整景點池的寬度"]');
    const money = p.locator('[role="separator"][aria-label="調整花費明細的寬度"]');
    const widthOf = (sel) => p.locator(sel).first().evaluate((e) => Math.round(e.getBoundingClientRect().width));
    const LIST = '[aria-label="花費明細"].panel';
    const SETTLE = '[aria-label="結算"].panel';
    const drag = async (split, dx) => {
        const b = await split.boundingBox();
        await p.mouse.move(b.x + b.width / 2, b.y + 200);
        await p.mouse.down();
        await p.mouse.move(b.x + b.width / 2 + dx, b.y + 200, { steps: 8 });
        await p.mouse.up();
        await p.waitForTimeout(200);
    };
    const near = (a, b, d = 1) => Math.abs(a - b) <= d;

    // 欄位的留白：標題、按鈕、第一張卡片和欄位邊緣的距離
    const measure = (root, scroll, next, card, name) =>
        p.evaluate(
            ([root, scroll, next, card, name]) => {
                const col = document.querySelector(root);
                const box = col.getBoundingClientRect();
                const s = document.querySelector(scroll);
                s.scrollTop = 0;
                const r = (q) => col.querySelector(q).getBoundingClientRect();
                const round = (x) => Math.round(x * 10) / 10;
                const [title, button] = [r('.sidehead h2'), r('.sidehead button')];
                const cards = [...col.querySelectorAll(card)];
                const [a, b] = cards.map((e) => e.getBoundingClientRect());
                const text = cards[0].querySelector(name).getBoundingClientRect();
                const res = {
                    titleX: round(title.left - box.left), titleY: round(title.top - box.top), titleH: round(title.height), rowRight: round(box.right - button.right), buttonY: round(button.top - box.top), buttonH: round(button.height),
                    next: round(r(next).top - button.bottom), cardL: round(a.left - box.left), cardR: round(box.right - a.right), gap: round(b.top - a.bottom), innerX: round(text.left - a.left), innerY: round(text.top - a.top),
                };
                // 捲到最下面：最後一張卡片和欄位下緣的距離（內容不夠高時沒有這個距離，先把欄位變矮）
                const old = s.style.maxHeight;
                s.style.maxHeight = '300px';
                s.scrollTop = 99999;
                res.bottom = Math.round(s.getBoundingClientRect().bottom - cards.at(-1).getBoundingClientRect().bottom);
                res.scrollbar = s.offsetWidth - s.clientWidth;
                s.scrollTop = 0;
                s.style.maxHeight = old;
                return res;
            },
            [root, scroll, next, card, name],
        );
    const poolBox = () => measure('.pool', '.poolscroll', '.tf', '.placelist .card', '.ntext');
    const listBox = () => measure(LIST, '.splitwrap .sidecol', '.day', '.day .lr', '.name');

    try {
        // ── 留白 ──
        const boxes = {};
        const poolStart = await widthOf('.pool');
        for (const [where, dx] of [['default', 0], ['narrowest', -900], ['widest', 900]]) {
            await tab('行程');
            if (dx) await drag(pool, dx);
            boxes[where] = { poolW: await widthOf('.pool'), pool: await poolBox() };
            await tab('分帳');
            if (dx) await drag(money, dx);
            Object.assign(boxes[where], { listW: await widthOf(LIST), list: await listBox() });
            if (out && dx) await p.screenshot({ path: `${out}/money-columns-1440-${where}.png` });
        }
        const first = JSON.stringify(boxes.default.pool);
        for (const [where, b] of Object.entries(boxes)) report(`padding, ${where}: 花費明細 is the same as 景點池`, JSON.stringify(b.pool) === first && JSON.stringify(b.list) === first, b);
        await tab('行程');
        const main = await p.evaluate(() => {
            const box = document.querySelector('.timeline').getBoundingClientRect();
            const [h, b] = ['.timeline .dayhead > .titlecol', '.timeline .dayhead button'].map((q) => document.querySelector(q).getBoundingClientRect());
            return { left: h.left - box.left, right: box.right - b.right, top: parseFloat(getComputedStyle(document.querySelector('.timeline .dayhead')).paddingTop), bottom: parseFloat(getComputedStyle(document.querySelector('.timeline .scroll')).paddingBottom) };
        });
        await tab('分帳');
        const settle = await p.evaluate((sel) => {
            const box = document.querySelector(sel).getBoundingClientRect();
            const [h, b] = ['.hero', '.set button'].map((q) => document.querySelector(q).getBoundingClientRect());
            return { left: h.left - box.left, right: box.right - b.right, top: h.top - box.top, bottom: parseFloat(getComputedStyle(document.querySelector('.settle')).paddingBottom) };
        }, SETTLE);
        // 地圖的左邊有 1px 的框線
        report('padding: 結算 is the same as the timeline', Object.keys(main).every((k) => near(main[k], settle[k])), { main, settle });

        // ── 調整寬度 ──
        await money.dblclick();
        await p.waitForTimeout(200);
        const total = await widthOf('.box');
        const start = await widthOf(LIST);
        report('width: double click returns to the default', near(start, Math.min(400, Math.max(320, total * 0.28))), { total, start });
        await drag(money, 60);
        report('width: the edge follows the mouse', near(await widthOf(LIST), start + 60), await widthOf(LIST));
        report('width: limits', boxes.narrowest.listW === 320 && boxes.widest.listW === 640, { min: boxes.narrowest.listW, max: boxes.widest.listW });
        await money.focus();
        await p.keyboard.press('ArrowRight');
        await p.keyboard.press('ArrowRight');
        await p.keyboard.press('ArrowLeft');
        const kept = await widthOf(LIST);
        report('width: the arrow keys move it by 16px', near(kept, start + 76), { kept, value: await money.getAttribute('aria-valuenow') });

        // 結算的左右兩半看實際的寬度
        const columns = () => p.locator('.settle .cols').evaluate((e) => (getComputedStyle(e).display === 'grid' ? getComputedStyle(e).gridTemplateColumns.split(' ').length : 1));
        const fits = async () => ({ w: await widthOf(SETTLE), n: await columns() });
        await p.setViewportSize({ width: 1200, height: 900 });
        await p.waitForTimeout(300);
        const seen = [];
        const b = await money.boundingBox();
        await p.mouse.move(b.x + 6, b.y + 200);
        await p.mouse.down();
        for (let x = 250; x <= 700; x += 30) {
            await p.mouse.move(x, b.y + 200);
            await p.waitForTimeout(60);
            seen.push(await fits());
        }
        await p.mouse.up();
        report('settlement: one or two columns by its own width, also while dragging', seen.some((s) => s.n === 1) && seen.some((s) => s.n === 2) && seen.every((s) => s.n === (s.w >= 760 ? 2 : 1)), seen);

        // ── 記住寬度 ──
        await p.setViewportSize({ width: 1440, height: 900 });
        await p.waitForTimeout(300);
        await drag(money, 900);
        const wide = await widthOf(LIST);
        await p.setViewportSize({ width: 1024, height: 768 });
        await p.waitForTimeout(400);
        const small = { list: await widthOf(LIST), settle: await widthOf(SETTLE) };
        report('width: a smaller window limits it', small.settle >= 400 && small.list >= 320, small);
        const cut = () =>
            p.evaluate(([l, s]) => {
                const inside = (sel, q) => [...document.querySelectorAll(sel + ' ' + q)].filter((e) => e.getBoundingClientRect().right > document.querySelector(sel).getBoundingClientRect().right - 8 || e.scrollWidth > e.clientWidth + 1).length;
                return inside(l, '.value') + inside(l, 'button[aria-label^="刪除"]') + inside(s, '.value') + inside(s, '.flow button');
            }, [LIST, SETTLE]);
        report('1024, widest: amounts and buttons are not cut', (await cut()) === 0);
        if (out) await p.screenshot({ path: `${out}/money-columns-1024-widest.png` });
        await p.setViewportSize({ width: 1440, height: 900 });
        await p.waitForTimeout(400);
        report('width: a larger window brings it back', (await widthOf(LIST)) === wide, { wide, now: await widthOf(LIST) });
        await p.reload();
        await p.locator('header button', { hasText: '分帳' }).first().waitFor();
        await p.waitForTimeout(900);
        await tab('分帳');
        report('width: kept after a reload', (await widthOf(LIST)) === wide, await widthOf(LIST));
        await p.setViewportSize({ width: 1024, height: 768 });
        await p.waitForTimeout(300);
        await drag(money, -900);
        report('1024, narrowest: amounts and buttons are not cut', (await widthOf(LIST)) === 320 && (await cut()) === 0, await widthOf(LIST));
        if (out) await p.screenshot({ path: `${out}/money-columns-1024-narrowest.png` });
        await p.setViewportSize({ width: 1440, height: 900 });
        await tab('行程');
        await pool.dblclick();
        await p.waitForTimeout(200);
        report('width: 行程 has its own width', (await widthOf('.pool')) === poolStart, { before: poolStart, now: await widthOf('.pool') });
    } catch (e) {
        report('no exception', false, e.message.slice(0, 700));
    }
    report('no page errors', errs.length === 0, errs);
    await ctx.close();

    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await offline(phone);
    const q = await phone.newPage();
    await openTrip(q, baseUrl + '?layout=phone');
    await q.waitForTimeout(800);
    await q.locator('nav.tabbar button[aria-label="分帳"]').dispatchEvent('click');
    await q.waitForTimeout(800);
    report('phone: no separator', (await q.locator('.splitwrap').count()) === 1 && (await q.locator('[role="separator"]').count()) === 0);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
