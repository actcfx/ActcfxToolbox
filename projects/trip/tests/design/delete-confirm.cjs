// 刪除前的確認、滑開的按鈕什麼時候有作用、面板後面的按鈕顏色
//   1. 刪除按鈕、滑出來的刪除、滑到底、編輯表單的刪除都先問；取消、Esc、背景都不刪除，卡片回到原位；下面的面板不關閉
//   2. 滑開的按鈕只有在卡片停在打開的位置才有作用：手指還在滑、動畫還沒停、收起來時點不到，也不能取得游標
//   3. 底部面板或對話框打開時，頁面上的黃色按鈕變成灰色，面板上的按鈕維持黃色；關閉後恢復。電腦的側欄沒有蓋住頁面，顏色不變
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');
const confirmDelete = require('./lib/confirm.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    let failed = 0;
    const errs = [];
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const open = async (layout, options) => {
        const ctx = await browser.newContext(options);
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(`${layout}: ${e.message}`));
        await openTrip(p, `${baseUrl}?layout=${layout}`);
        await p.waitForTimeout(800);
        return p;
    };
    const dialogOf = (p) => p.locator('[role="dialog"][aria-label^="刪除「"]');
    const focused = (p) => p.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent.trim());
    /** 黃色按鈕的底色和文字對比 */
    const colors = (p, sel) =>
        p.locator(sel).evaluateAll((list) => {
            const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            const rgb = (v) => {
                c.clearRect(0, 0, 1, 1);
                c.fillStyle = v;
                c.fillRect(0, 0, 1, 1);
                return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
            };
            const lum = (v) => {
                const [r, g, b] = v.map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            return list.map((e) => {
                const cs = getComputedStyle(e);
                const [bg, fg] = [rgb(cs.backgroundColor), rgb(cs.color)];
                const [a, b] = [lum(bg), lum(fg)].sort((x, y) => y - x);
                return { gray: Math.max(...bg) - Math.min(...bg) <= 12, contrast: Math.round(((a + 0.05) / (b + 0.05)) * 10) / 10 };
            });
        });
    const allGray = (list) => list.length > 0 && list.every((x) => x.gray && x.contrast >= 4.5);
    const allYellow = (list) => list.length > 0 && list.every((x) => !x.gray);

    try {
        // ── 電腦 ──
        const p = await open('desktop', { viewport: { width: 1440, height: 900 } });
        const wait = (ms = 500) => p.waitForTimeout(ms);
        const count = () => p.locator('.placelist [data-drag-id]').count();
        const card = p.locator('.placelist .card', { hasText: '上野公園' }).first();
        const ask = async () => {
            await card.hover();
            await card.locator('[aria-label="刪除景點"]').click();
            await dialogOf(p).waitFor();
            await wait();
        };
        const n = await count();
        await ask();
        report('desktop: the delete button asks, the focus is on 取消', (await dialogOf(p).getAttribute('aria-label')) === '刪除「上野公園」？' && (await focused(p)) === '取消' && (await count()) === n, await focused(p));
        const page = 'header .btn.primary, .side .btn.primary, .col .btn.primary';
        const behind = await colors(p, page);
        report('desktop: a dialog turns the yellow buttons gray', allGray(behind), behind);
        await p.keyboard.press('Escape');
        await wait();
        report('desktop: Escape cancels, the focus returns, the buttons are yellow again', (await dialogOf(p).count()) === 0 && (await count()) === n && (await focused(p)) === '刪除景點' && allYellow(await colors(p, page)), await focused(p));
        await ask();
        await p.mouse.click(5, 450);
        await wait();
        report('desktop: a click on the backdrop cancels', (await dialogOf(p).count()) === 0 && (await count()) === n);
        await ask();
        await confirmDelete(p);
        await wait(1000);
        const left = await count();
        await p.locator('header button[aria-label="復原"]').click();
        await wait();
        report('desktop: 刪除 deletes, 復原 brings the card back', left === n - 1 && (await count()) === n, { left });

        // 側欄的詳細內容沒有蓋住頁面；編輯表單的刪除也要問，取消後表單還在
        await p.locator('.col [data-drag-id="sensoji"]').click({ position: { x: 90, y: 20 } });
        await wait();
        report('desktop: the side panel does not change the buttons', allYellow(await colors(p, page)));
        await p.locator('.pane .closebar button[aria-label="編輯"]').click();
        await wait();
        const del = p.locator('.pane button', { hasText: '刪除行程' });
        await del.click();
        await confirmDelete(p, '取消');
        await wait();
        report('desktop: 取消 keeps the item and its open form', (await p.locator('.pane .detail.editing').count()) === 1 && (await p.locator('.col [data-drag-id="sensoji"]').count()) === 1);
        await del.click();
        await confirmDelete(p);
        await wait(1200);
        report('desktop: 刪除 in the form deletes the item', (await p.locator('.col [data-drag-id="sensoji"]').count()) === 0);
        await p.context().close();

        // ── 手機 ──
        const m = await open('phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const rest = (ms = 900) => m.waitForTimeout(ms);
        const cdp = await m.context().newCDPSession(m);
        const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
        const slideTo = async (x, y, from, to, steps = 10) => {
            for (let i = 1; i <= steps; i++) {
                await touch('touchMove', x + from + ((to - from) * i) / steps, y);
                await m.waitForTimeout(16);
            }
        };
        const row = m.locator('.daylist .sr', { has: m.locator('[data-drag-id="sensoji"]') });
        const x = () => row.locator('.slide').evaluate((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).m41));
        const start = async () => {
            const b = await row.boundingBox();
            const at = [b.x + b.width - 20, b.y + 24];
            await touch('touchStart', ...at);
            return at;
        };
        const delAt = async () => {
            const b = await row.locator('.sw.del').boundingBox();
            return [b.x + Math.min(b.width, 390 - b.x) / 2, b.y + b.height / 2];
        };
        const untouched = async () => (await dialogOf(m).count()) === 0 && (await row.count()) === 1;
        const reach = () => row.locator('.sw').evaluateAll((list) => list.filter((e) => { e.focus(); return document.activeElement === e; }).length);

        report('swipe, closed: the hidden buttons cannot get the focus', (await reach()) === 0 && (await x()) === 0);

        // 手指停在一半（刪除按鈕只露出一部分以前，先露出的是複製和編輯）：點不到
        let [sx, sy] = await start();
        await slideTo(sx, sy, 0, -170);
        await rest(150);
        const half = await x();
        const spot = await delAt();
        await m.mouse.click(...spot);
        await rest(300);
        const heldFocus = await reach();
        report('swipe, partly open and held: a tap on 刪除 does nothing', half < -120 && half > -192 && (await untouched()) && heldFocus === 0, { half, heldFocus });
        // 放開後的打開動畫：還沒停就點
        await touch('touchEnd');
        const [ax, ay] = await delAt();
        await m.touchscreen.tap(ax, ay);
        const at = await x();
        await rest(300);
        report('swipe, open animation: a tap on 刪除 does nothing', (await untouched()), { at });
        await rest();

        // 停好以後：可以按，取消後卡片回到原位
        if ((await x()) !== -192) {
            [sx, sy] = await start();
            await slideTo(sx, sy, 0, -170);
            await touch('touchEnd');
            await rest();
        }
        report('swipe, settled: the whole button is visible and can get the focus', (await x()) === -192 && (await reach()) === 3, await x());
        await m.touchscreen.tap(...(await delAt()));
        await dialogOf(m).waitFor();
        report('swipe, settled: 刪除 asks', (await dialogOf(m).getAttribute('aria-label')) === '刪除「淺草寺」？');
        await confirmDelete(m, '取消');
        await rest();
        report('swipe: 取消 closes the row and keeps the item', (await x()) === 0 && (await untouched()), await x());

        // 收回的動畫：按鈕還看得到，也不能按
        [sx, sy] = await start();
        await slideTo(sx, sy, 0, -170);
        await touch('touchEnd');
        await rest();
        const open1 = await delAt();
        await m.touchscreen.tap(60, sy);
        await m.touchscreen.tap(...open1);
        await rest();
        report('swipe, close animation: a tap on 刪除 does nothing', (await x()) === 0 && (await untouched()), await x());

        // 超過按鈕但沒有到底：只打開，不問
        [sx, sy] = await start();
        await slideTo(sx, sy, 0, -230);
        await rest(120);
        await touch('touchEnd');
        await rest();
        report('swipe below the full threshold: opens the row, no question', (await x()) === -192 && (await untouched()), await x());
        await m.touchscreen.tap(60, sy);
        await rest();

        // 滑到底：問，取消後回到原位；再滑一次並確認
        const full = async () => {
            [sx, sy] = await start();
            await slideTo(sx, sy, 0, -310, 14);
            await touch('touchEnd');
            await dialogOf(m).waitFor();
            await rest(500);
        };
        await full();
        const held = await x();
        await m.keyboard.press('Escape');
        await rest();
        report('full swipe: asks, and Escape puts the card back', held < -300 && (await x()) === 0 && (await untouched()), { held, x: await x() });
        await full();
        await confirmDelete(m);
        await rest(1500);
        report('full swipe: 刪除 deletes the item', (await row.count()) === 0);

        // 面板後面的按鈕變成灰色，面板上的維持黃色
        const topBtn = 'header .ib.primary';
        const add = '.fa:not(.sheet *) .btn.floating';
        report('phone: the page buttons are yellow', allYellow(await colors(m, topBtn)) && allYellow(await colors(m, add)));
        await m.locator('.daylist [data-drag-id="skytree"]').tap();
        await rest();
        const under = { top: await colors(m, topBtn), add: await colors(m, add), own: await colors(m, '.sheet .fa .ib.primary') };
        report('phone: an open sheet turns them gray, its own button stays yellow', allGray(under.top) && allGray(under.add) && allYellow(under.own), under);
        await m.locator('.sheet .fa button[aria-label="編輯"]').tap();
        await rest();
        const own = await colors(m, '.sheet .fa .btn.floating');
        await m.locator('.sheet').getByRole('button', { name: '刪除行程', exact: true }).tap();
        await dialogOf(m).waitFor();
        const top = await m.evaluate(() => !!document.elementFromPoint(195, 422)?.closest('[data-modal]') );
        await confirmDelete(m, '取消');
        await rest();
        report('phone: the dialog is above the sheet, and 取消 keeps the form', allYellow(own) && top && (await m.locator('.sheet .detail.editing').count()) === 1, { top });
        await m.locator('.sheet .fa').getByRole('button', { name: '取消', exact: true }).tap();
        await rest();
        await m.locator('.sheet .fa button[aria-label="關閉"]').tap();
        await rest();
        report('phone: they are yellow again after the sheet closes', allYellow(await colors(m, topBtn)) && allYellow(await colors(m, add)));

        // 旅程清單：建立旅程的表單打開時，「＋ 新旅程」變成灰色
        await m.goto(`${baseUrl}?layout=phone`);
        await m.locator('.home .lr').first().waitFor();
        await rest();
        const newTrip = '.home .btn.floating';
        const before = await colors(m, newTrip);
        await m.locator(newTrip).tap();
        await rest();
        const during = await colors(m, newTrip);
        await m.touchscreen.tap(200, 30);
        await rest();
        report('phone, trip list: the new trip button is gray behind the form', allYellow(before) && allGray(during) && allYellow(await colors(m, newTrip)), during);
        await m.context().close();
    } catch (e) {
        report('no exception', false, e.message.slice(0, 700));
    }
    report('no page errors', errs.length === 0, errs);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
