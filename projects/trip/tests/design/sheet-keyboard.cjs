// 手機鍵盤打開時，底部面板裡正在輸入的欄位要在鍵盤上面。
// Playwright 沒有手機鍵盤，所以改 visualViewport 的高度再送出 resize，和鍵盤打開時相同：
//   先輕拉把手再放開，面板彈回原位之後也要有效
//   1. 點最上面、中間、最下面的欄位，再打開鍵盤：欄位看得到，也沒有超出面板的上緣
//   2. 鍵盤打開後換到其他欄位：每一個都看得到
//   3. 關閉鍵盤後，底部不留多的空間
//   4. 編輯帳目的「自訂匯率」：欄位也在浮在右下角的按鈕上面。捲動途中被打斷、之後畫面又移動（只送出 scroll），停下來以後仍然要看得到
//   5. 手指捲過內容以後不會捲回去；換到其他欄位時重新開始
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const SCREEN = 844;
const VISIBLE = SCREEN - 336;
(async () => {
    const b = await chromium.launch();
    const ctx = await b.newContext({ viewport: { width: 390, height: SCREEN }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + JSON.stringify(x) : ''));
    const keyboard = (open) =>
        page.evaluate((h) => {
            const v = window.visualViewport;
            if (h) Object.defineProperty(v, 'height', { configurable: true, get: () => h });
            else delete v.height;
            v.dispatchEvent(new Event('resize'));
        }, open ? VISIBLE : 0);
    const place = () =>
        page.evaluate(() => {
            const el = document.activeElement;
            const r = el.getBoundingClientRect();
            return { label: el.getAttribute('aria-label'), top: Math.round(r.top), bottom: Math.round(r.bottom), sheet: Math.round(document.querySelector('.sheet .body').getBoundingClientRect().top) };
        });
    const seen = (p) => p.top >= p.sheet && p.bottom <= VISIBLE - 8;
    const blur = () => page.evaluate(() => document.activeElement.blur());

    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    await page.locator('[data-drag-id="sensoji"]').tap();
    await page.waitForTimeout(900);
    await page.locator('.sheet').getByRole('button', { name: '編輯', exact: true }).first().tap();
    await page.waitForTimeout(900);
    const fields = page.locator('.sheet').locator('input:visible:not([type=checkbox]):not([type=radio]), textarea:visible');
    const n = await fields.count();
    report('編輯表單有欄位', n > 3, n);

    const cdp = await ctx.newCDPSession(page);
    const h = await page.locator('.sheet .handle').boundingBox();
    const [x, y] = [h.x + h.width / 2, h.y + h.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + i * 5 }] });
        await page.waitForTimeout(40);
    }
    await page.waitForTimeout(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(900);
    report('輕拉把手後面板還在', (await page.locator('.sheet').count()) === 1);

    for (const i of [0, Math.floor(n / 2), n - 1]) {
        await fields.nth(i).tap();
        await page.waitForTimeout(200);
        await keyboard(true);
        await page.waitForTimeout(700);
        const p = await place();
        report(`打開鍵盤：第 ${i + 1} 個欄位在鍵盤上面`, seen(p), p);
        await blur();
        await keyboard(false);
        await page.waitForTimeout(300);
    }

    await fields.nth(0).tap();
    await keyboard(true);
    await page.waitForTimeout(700);
    const hidden = [];
    for (let i = 1; i < n; i++) {
        await fields.nth(i).evaluate((el) => el.focus({ preventScroll: true }));
        await page.waitForTimeout(750);
        const p = await place();
        if (!seen(p)) hidden.push(p);
    }
    report('換到其他欄位：每一個都在鍵盤上面', hidden.length === 0, hidden);

    const room = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.sheet .body')).paddingBottom));
    const opened = await room();
    await blur();
    await keyboard(false);
    await page.waitForTimeout(300);
    const closed = await room();
    report('關閉鍵盤：底部不留多的空間', opened - closed === SCREEN - VISIBLE, { opened, closed });

    // 帳目的表單比較長，而且有浮在右下角的按鈕
    const pan = (y) =>
        page.evaluate((top) => {
            const v = window.visualViewport;
            if (top) Object.defineProperty(v, 'offsetTop', { configurable: true, get: () => top });
            else delete v.offsetTop;
            v.dispatchEvent(new Event('scroll'));
        }, y);
    const rate = page.locator('.sheet input[aria-label^="自訂匯率"]');
    const state = () =>
        page.evaluate(() => {
            const box = document.querySelector('.sheet .body');
            const r = document.activeElement.getBoundingClientRect();
            const v = window.visualViewport;
            return { top: Math.round(r.top), bottom: Math.round(r.bottom), sheet: Math.round(box.getBoundingClientRect().top), end: v.offsetTop + v.height, buttons: document.querySelector('.sheet [data-floating] > *, .sheet [data-floating]').getBoundingClientRect().height, scroll: Math.round(box.scrollTop) };
        });
    // 按鈕浮在鍵盤上面，所以欄位的下緣要在按鈕的上緣之上
    const clear = (s) => s.top >= s.sheet && s.bottom <= s.end - s.buttons;
    const openForm = async () => {
        await openTrip(page, process.argv[2] + '?layout=phone');
        await page.waitForTimeout(700);
        await page.locator('nav.tabbar button[aria-label="分帳"]').first().evaluate((el) => el.click());
        await page.waitForTimeout(700);
        await page.locator('.day .lr .hit', { hasText: 'JPY' }).first().evaluate((el) => el.click());
        await rate.waitFor();
        await page.waitForTimeout(900);
        await rate.evaluate((el) => el.focus({ preventScroll: true }));
        await page.waitForTimeout(450);
    };

    await openForm();
    await keyboard(true);
    await page.waitForTimeout(1200);
    const plain = await state();
    report('自訂匯率：在按鈕上面', clear(plain), plain);

    await openForm();
    // 和瀏覽器自己的捲動一樣：這裡的捲動開始以後，馬上停在原來的位置
    await page.evaluate(() => {
        const box = document.querySelector('.sheet .body');
        const from = box.scrollTop;
        window.cuts = 0;
        box.addEventListener('scroll', function cut() {
            if (Math.abs(box.scrollTop - from) < 2) return;
            box.removeEventListener('scroll', cut);
            window.cuts++;
            box.scrollTo({ top: from, behavior: 'instant' });
        });
    });
    await keyboard(true);
    await page.waitForTimeout(1500);
    const cut = await state();
    report('捲動被打斷：停下來以後再捲到按鈕上面', (await page.evaluate(() => window.cuts)) === 1 && clear(cut), cut);

    await openForm();
    await pan(80);
    await keyboard(true);
    await page.waitForTimeout(1200);
    const before = await state();
    await pan(0);
    await page.waitForTimeout(1200);
    const after = await state();
    report('畫面移動以後：欄位仍然在按鈕上面', clear(before) && clear(after), { before, after });

    // 手指往下滑，回到內容的上面（WebKit 沒有 CDP，所以用同樣的事件代替）
    const settled = await state();
    if (b.browserType().name() === 'chromium') {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300 }] });
        for (let i = 1; i <= 8; i++) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 300 + i * 15 }] });
            await page.waitForTimeout(30);
        }
        await page.waitForTimeout(150);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
        await page.evaluate(() => {
            const box = document.querySelector('.sheet .body');
            const touch = (type) => box.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: [{ clientY: 300 }] }));
            touch('touchstart');
            box.scrollBy({ top: -100, behavior: 'instant' });
            touch('touchend');
        });
    }
    const left = await state();
    await page.waitForTimeout(1500);
    const kept = await state();
    report('手指捲過以後不會捲回去', settled.scroll - kept.scroll > 60 && Math.abs(left.scroll - kept.scroll) <= 2, { settled: settled.scroll, left: left.scroll, kept: kept.scroll });
    await page.locator('.sheet .body').evaluate((el) => (el.scrollTop = 0));
    await page.locator('.sheet input[aria-label^="實扣金額"], .sheet textarea').first().evaluate((el) => el.focus({ preventScroll: true }));
    await page.waitForTimeout(1500);
    const next = await state();
    report('換到其他欄位：重新捲到按鈕上面', clear(next), next);

    report('沒有錯誤', errs.length === 0, errs);
    await b.close();
})();
