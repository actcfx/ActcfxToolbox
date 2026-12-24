// 手機長按拖移改變順序（真正的觸控事件）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone&debug=drag');
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const order = () => page.evaluate(() => [...document.querySelectorAll('.page:not(.off) [data-drag-id]')].map((e) => e.dataset.dragId));
    const names = () => page.evaluate(() => [...document.querySelectorAll('.page:not(.off) [data-drag-id]')].map((e) => e.querySelector('.ntext')?.textContent + ' ' + e.querySelector('.time')?.textContent.trim()));
    const o0 = await order();
    // 飯店不能拖；班機可以拖（固定時間）
    report('draggable cards marked (no hotel; flight is draggable)', o0.length >= 2 && o0.includes('nrt') && !o0.some((x) => x.startsWith('hotel')), JSON.stringify(o0));

    // 短按（不到 0.45 秒）：不會浮起來
    let box = await page.locator('[data-drag-id="sensoji"]').boundingBox();
    await touch('touchStart', box.x + 150, box.y + box.height / 2);
    await page.waitForTimeout(200);
    await touch('touchEnd');
    await page.waitForTimeout(300);
    report('short press does not lift', (await page.locator('body > [style*="position: fixed"][style*="z-index: 60"]').count()) === 0);
    report('short press opens the detail as usual', (await page.locator('.sheet').count()) === 1);
    await page.reload();
    await page.waitForTimeout(800);

    // 按住後馬上移動：當作捲動，不浮起來
    // 長按 0.6 秒：浮起來，往下拖到最後
    box = await page.locator('[data-drag-id="sensoji"]').boundingBox();
    const x = box.x + 150, y = box.y + box.height / 2;
    await touch('touchStart', x, y);
    await page.waitForTimeout(600);
    const lifted = await page.evaluate(() => [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'));
    report('long press lifts the card', lifted);
    const last = await page.locator('.page:not(.off) .block:not(.hidden) [data-drag-id]').last().boundingBox();
    const ty = last.y + last.height - 4;
    for (let i = 1; i <= 15; i++) { await touch('touchMove', x, y + ((ty - y) * i) / 15); await page.waitForTimeout(16); }
    const reflowCheck = await page.evaluate(() => {
        const items = [...document.querySelectorAll('.page:not(.off) .daylist > div')];
        const anims = items.flatMap((el) => el.getAnimations());
        const maxKf = anims.reduce((m, a) => Math.max(m, a.effect?.getKeyframes?.().length || 0), 0);
        return { count: anims.length, maxKf };
    });
    report('mobile reflow uses native <=2 keyframe WAAPI', reflowCheck.count > 0 && reflowCheck.maxKf <= 2, JSON.stringify(reflowCheck));
    await page.screenshot({ path: process.argv[3] + '/reorder-drag.png' });
    await touch('touchEnd');
    await page.waitForTimeout(900);
    const o1 = await order();
    report('drop moves it to the end', o1[o1.length - 1] === 'sensoji' && o1.length === o0.length, JSON.stringify(o1));
    report('no sheet opened after drop', (await page.locator('.sheet').count()) === 0);
    report('ghost removed, card visible', (await page.evaluate(() => [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60' || e.style.zIndex === '59'))) === false && (await page.locator('[data-drag-id="sensoji"] > *').first().evaluate((e) => getComputedStyle(e).opacity)) === '1');
    console.log('  order now:', JSON.stringify(await names()));
    // 往左滑還是可以用
    box = await page.locator('[data-drag-id="sensoji"]').boundingBox();
    await touch('touchStart', box.x + box.width - 30, box.y + box.height / 2);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', box.x + box.width - 30 - i * 15, box.y + box.height / 2); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(700);
    const tx = await page.locator('[data-drag-id="sensoji"]').evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m41));
    report('swipe left still works after reorder', tx === -192, tx);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
