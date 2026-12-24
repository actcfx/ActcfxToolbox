// 手機換頁與換日期改成短距離 8px 水平滑動搭配淡入淡出（原生兩端點 <=2 關鍵影格轉場）、放下動畫時間與 MOVE_MS 一致、手動深色模式的變數正確
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const errs = [];

    // 1. 手機：切換分頁和切換日期時為短距離 8px 水平滑動搭配淡入淡出、不超過 2 個關鍵影格，頂欄和日期列不動
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);

    const sampleSlide = async (scopeSel, itemSel) => page.evaluate(([scopeSel, itemSel]) => {
        const items = [...document.querySelectorAll(`${scopeSel} > ${itemSel}`)];
        const enter = items.find((e) => !e.classList.contains('leaving') && !e.classList.contains('off'));
        const leave = items.find((e) => e.classList.contains('leaving'));
        const tx = (e) => (e ? Math.round(new DOMMatrix(getComputedStyle(e).transform).m41) : null);
        const op = (e) => (e ? Number(parseFloat(getComputedStyle(e).opacity).toFixed(3)) : null);
        const anims = [...(enter?.getAnimations() || []), ...(leave?.getAnimations() || [])];
        const maxKf = anims.reduce((m, a) => Math.max(m, a.effect?.getKeyframes?.().length || 0), 0);
        const head = document.querySelector('.head')?.getBoundingClientRect();
        const dates = document.querySelector('.page:not(.off):not(.leaving) nav.dates')?.getBoundingClientRect();
        return {
            enterTx: tx(enter),
            leaveTx: tx(leave),
            enterOp: op(enter),
            leaveOp: op(leave),
            maxKf,
            headTop: head ? Math.round(head.top) : null,
            headLeft: head ? Math.round(head.left) : null,
            datesLeft: dates ? Math.round(dates.left) : null,
        };
    }, [scopeSel, itemSel]);

    const tabOrder = ['景點', '行程', '地圖', '分帳', '更多'];
    let curTab = '行程';
    for (const nextTab of ['景點', '地圖', '分帳', '更多', '行程']) {
        const dir = tabOrder.indexOf(nextTab) > tabOrder.indexOf(curTab) ? 1 : -1;
        await page.locator(`nav.tabbar button[aria-label="${nextTab}"]`).dispatchEvent('click');
        await page.waitForTimeout(90);
        const mid = await sampleSlide('.tab-stage', '.page');
        const okDir = dir > 0
            ? mid.enterTx > 0 && mid.enterTx <= 40 && mid.leaveTx < 0 && mid.leaveTx >= -40
            : mid.enterTx < 0 && mid.enterTx >= -40 && mid.leaveTx > 0 && mid.leaveTx <= 40;
        const okOp = mid.enterOp > 0 && mid.enterOp < 1 && mid.leaveOp >= 0 && mid.leaveOp < 0.95;
        const okKf = mid.maxKf <= 2;
        const okHead = mid.headTop === 0 && mid.headLeft === 0;
        report(`tab ${curTab} → ${nextTab}: short horizontal slide with fade & <=2 keyframes, fixed head`, okDir && okOp && okKf && okHead, JSON.stringify(mid));
        if (curTab === '行程' && nextTab === '景點') await page.screenshot({ path: `${out}/phone-tab-slide-mid.png` });
        curTab = nextTab;
        await page.waitForTimeout(900);
    }

    const tabSettled = await page.evaluate(() => {
        const e = document.querySelector('.tab-stage > .page:not(.leaving):not(.off)');
        if (!e) return null;
        const cs = getComputedStyle(e);
        return {
            tr: e.style.transform,
            op: e.style.opacity,
            trans: e.style.transition,
            wc: e.style.willChange,
            z: e.style.zIndex,
            csOp: cs.opacity,
            csTr: cs.transform,
        };
    });
    report(
        'tab switch settled: inline styles cleaned up completely',
        !!tabSettled && tabSettled.tr === '' && tabSettled.op === '' && tabSettled.trans === '' && tabSettled.wc === '' && tabSettled.z === '' && tabSettled.csOp === '1' && tabSettled.csTr === 'none',
        JSON.stringify(tabSettled),
    );

    // 1b. 快速來回打斷切換分頁：同一節點再次離場時須使用最新的反向 dir，結束後不殘留 leaving、內聯樣式或 pointer-events: none
    await page.locator('nav.tabbar button[aria-label="地圖"]').dispatchEvent('click');
    await page.waitForTimeout(900);
    await page.locator('nav.tabbar button[aria-label="更多"]').dispatchEvent('click');
    await page.waitForTimeout(100);
    await page.locator('nav.tabbar button[aria-label="地圖"]').dispatchEvent('click');
    await page.waitForTimeout(100);
    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(90);
    const midInterrupt = await sampleSlide('.tab-stage', '.page');
    await page.waitForTimeout(650);
    const settled = await page.evaluate(() => {
        const pages = [...document.querySelectorAll('.tab-stage > .page')];
        return pages.map((e) => ({
            leaving: e.classList.contains('leaving'),
            pe: getComputedStyle(e).pointerEvents,
            op: getComputedStyle(e).opacity,
            tr: getComputedStyle(e).transform,
            styleOp: e.style.opacity,
            styleTr: e.style.transform,
            styleTrans: e.style.transition,
            hasPool: !!e.querySelector('.placelist'),
        }));
    });
    report(
        'rapid tab interrupt: second slideOut uses fresh reverse dir with fade, <=2 keyframes, and cleans up on settle',
        midInterrupt.enterTx < 0 && midInterrupt.enterTx >= -40 && midInterrupt.leaveTx > 0 && midInterrupt.leaveTx <= 40 && midInterrupt.enterOp > 0 && midInterrupt.enterOp < 1 && midInterrupt.leaveOp < 1 && midInterrupt.maxKf <= 2 && settled.length === 1 && !settled[0].leaving && settled[0].pe !== 'none' && settled[0].op === '1' && settled[0].tr === 'none' && settled[0].styleOp === '' && settled[0].styleTr === '' && settled[0].styleTrans === '' && settled[0].hasPool,
        JSON.stringify({ midInterrupt, settled }),
    );
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await page.waitForTimeout(650);

    // 2. 手機：切換日期（D1 → D2 → D1 → 總覽）短距離水平滑動搭配淡入淡出、不超過 2 個關鍵影格、頂欄和日期列不動
    const dayChecks = [
        ['D2', 1, 'D1 → D2'],
        ['D1', -1, 'D2 → D1'],
        ['總覽', -1, 'D1 → 總覽'],
    ];
    for (const [label, dir, desc] of dayChecks) {
        await page.locator('nav.dates button', { hasText: label }).dispatchEvent('click');
        await page.waitForTimeout(90);
        const mid = await sampleSlide('.day-stage', '.day-pane');
        const okDir = dir > 0
            ? mid.enterTx > 0 && mid.enterTx <= 40 && mid.leaveTx < 0 && mid.leaveTx >= -40
            : mid.enterTx < 0 && mid.enterTx >= -40 && mid.leaveTx > 0 && mid.leaveTx <= 40;
        const okOp = mid.enterOp > 0 && mid.enterOp < 1 && mid.leaveOp >= 0 && mid.leaveOp < 0.95;
        const okKf = mid.maxKf <= 2;
        const okChrome = mid.headTop === 0 && mid.headLeft === 0 && mid.datesLeft === 0;
        report(`day ${desc}: short horizontal slide with fade & <=2 keyframes, fixed head & dates`, okDir && okOp && okKf && okChrome, JSON.stringify(mid));
        if (label === 'D2') await page.screenshot({ path: `${out}/phone-day-slide-mid.png` });
        await page.waitForTimeout(900);
    }

    // 3. 電腦：放下（land、growIn）的動畫時間和拖起（MOVE_MS = 0.3s × MOTION_SCALE 1.5 = 0.45s）一致；手動深色模式變數存在
    const dp = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    dp.on('pageerror', (e) => errs.push(e.message));
    await openTrip(dp, process.argv[2] + '?layout=desktop');
    await dp.waitForTimeout(800);

    // 3a. land（景點池排序）：約 0.47s 完成（< 0.62s）
    const a = await dp.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    const t = await dp.locator('.placelist [data-drag-id="一蘭拉麵 新宿"]').boundingBox();
    await dp.mouse.move(a.x + 100, a.y + a.height / 2);
    await dp.mouse.down();
    await dp.mouse.move(a.x + 100, t.y + t.height / 2, { steps: 20 });
    await dp.waitForTimeout(900);
    const tLandStart = Date.now();
    await dp.mouse.up();
    let landMs = 0;
    for (let i = 0; i < 40; i++) {
        const hasGhost = await dp.evaluate(() => [...document.querySelectorAll('body > *')].some((e) => e.style.zIndex === '60'));
        if (!hasGhost) {
            landMs = Date.now() - tLandStart;
            break;
        }
        await dp.waitForTimeout(25);
    }
    report('desktop land duration matches MOVE_MS (~450ms, < 825ms)', landMs >= 300 && landMs < 825, `${landMs}ms`);
    await dp.waitForTimeout(300);

    // 3b. growIn（景點池拖進行程表）：約 0.45s + 50ms 完成收尾（< 900ms）
    const p = await dp.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    const s = await dp.locator('.col [data-drag-id="sensoji"]').boundingBox();
    await dp.mouse.move(p.x + 80, p.y + p.height / 2);
    await dp.mouse.down();
    for (let i = 1; i <= 20; i++) {
        await dp.mouse.move(p.x + 80 + ((s.x + 100 - p.x - 80) * i) / 20, p.y + p.height / 2 + ((s.y + 8 - p.y - p.height / 2) * i) / 20);
        await dp.waitForTimeout(16);
    }
    await dp.waitForTimeout(500);
    const tGrowStart = Date.now();
    await dp.mouse.up();
    let growMs = 0;
    for (let i = 0; i < 40; i++) {
        const done = await dp.evaluate(() => {
            const card = document.querySelector('.col [data-drag-id^="add-"]');
            const rows = card?.closest('.rows');
            const time = card?.querySelector('.time');
            if (!rows || !time) return false;
            return rows.style.clipPath === '' && time.style.transition === '' && time.style.opacity === '' && (!!card.querySelector('.row.tload') || getComputedStyle(time).opacity === '1');
        });
        if (done) {
            growMs = Date.now() - tGrowStart;
            break;
        }
        await dp.waitForTimeout(25);
    }
    report('desktop growIn duration matches MOVE_MS (< 900ms)', growMs >= 300 && growMs < 900, `${growMs}ms`);

    // 3c. 手動切換深色模式（data-theme="dark"）的變數
    const dark = await dp.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        const st = getComputedStyle(document.documentElement);
        return {
            chipOn: st.getPropertyValue('--chip-on').trim(),
            shadow: st.getPropertyValue('--card-shadow').trim(),
            lift: st.getPropertyValue('--card-lift').trim(),
            float: st.getPropertyValue('--card-float').trim(),
        };
    });
    const isDarkShadow = (v) => v.includes('rgba(0, 0, 0') || v.includes('#000');
    report(
        'dark theme tokens set --chip-on and dark shadows',
        dark.chipOn === '#3a3a3c' && isDarkShadow(dark.shadow) && isDarkShadow(dark.lift) && isDarkShadow(dark.float),
        JSON.stringify(dark),
    );

    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
