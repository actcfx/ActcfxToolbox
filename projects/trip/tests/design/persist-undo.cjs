// 驗證本機 IndexedDB 持久化與單步復原／重做（按鈕與快捷鍵），涵蓋桌面版與手機版
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };

    try {
        // 1. 桌面版：初期無復原步驟、池拖到行程一步復原／重做、編輯與 Ctrl+Z、重新整理後保留
        const dCtx = await browser.newContext({ viewport: { width: 1500, height: 960 } });
        const dp = await dCtx.newPage();
        dp.on('pageerror', (e) => errs.push('desktop: ' + e.message));
        await openTrip(dp, baseUrl + '?layout=desktop');
        await dp.waitForTimeout(800);

        const undoBtn = dp.locator('header.top button[aria-label="復原"]');
        const redoBtn = dp.locator('header.top button[aria-label="重做"]');
        report('desktop: Undo/Redo start disabled on clean trip', (await undoBtn.isDisabled()) && (await redoBtn.isDisabled()));

        const look = (l) => l.evaluate((e) => ({ opacity: +getComputedStyle(e).opacity, x: e.getBoundingClientRect().x }));
        const undoOff = await look(undoBtn);
        const redoOff = await look(redoBtn);

        // 從景點池拖「合羽橋道具街」到 D1 晴空塔前面
        const poolCard = await dp.locator('.placelist [data-drag-id="合羽橋道具街"]').boundingBox();
        const skytree = await dp.locator('.col [data-drag-id="skytree"]').boundingBox();
        await dp.mouse.move(poolCard.x + 80, poolCard.y + poolCard.height / 2);
        await dp.mouse.down();
        await dp.mouse.move(skytree.x + 150, skytree.y + 8, { steps: 18 });
        await dp.waitForTimeout(450);
        await dp.mouse.up();
        await dp.waitForTimeout(900);

        const addedId = await dp.evaluate(() => {
            const el = [...document.querySelectorAll('.col [data-drag-id]')].find((x) => (x.getAttribute('data-drag-id') || '').startsWith('add-'));
            return el?.getAttribute('data-drag-id') || '';
        });
        const poolGone1 = (await dp.locator('.placelist [data-drag-id="合羽橋道具街"]').count()) === 0;
        report('desktop: dragging pool card into D1 enables Undo', !!addedId && poolGone1 && !(await undoBtn.isDisabled()), JSON.stringify({ addedId, poolGone1 }));

        const undoOn = await look(undoBtn);
        report('desktop: disabled Undo/Redo stay in place and are clearly faded', undoOff.opacity === 0.28 && redoOff.opacity === 0.28 && undoOn.opacity === 1 && undoOn.x === undoOff.x, JSON.stringify({ undoOff, redoOff, undoOn }));

        // 按「復原」：應一步移除 D1 項目並放回景點池
        await undoBtn.click();
        await dp.waitForTimeout(300);
        const undoneIds = await dp.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].map((x) => x.getAttribute('data-drag-id')));
        const poolBack = (await dp.locator('.placelist [data-drag-id="合羽橋道具街"]').count()) === 1;
        report('desktop: Undo restores pool card and removes timeline item in 1 step', !undoneIds.some((x) => x.startsWith('add-')) && poolBack && (await undoBtn.isDisabled()) && !(await redoBtn.isDisabled()), JSON.stringify(undoneIds));

        // 按「重做」：應重新排入 D1
        await redoBtn.click();
        await dp.waitForTimeout(900);
        const redoneIds = await dp.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].map((x) => x.getAttribute('data-drag-id')));
        const poolGone2 = (await dp.locator('.placelist [data-drag-id="合羽橋道具街"]').count()) === 0;
        report('desktop: Redo reapplies pool-to-day move', redoneIds.some((x) => x.startsWith('add-')) && poolGone2);

        // 編輯「淺草寺」停留時間並測試全域 Ctrl+Z / Ctrl+Shift+Z（同時確認搜尋輸入框內不會誤觸全域復原）
        await dp.locator('.col [data-drag-id="sensoji"] [aria-label="編輯行程"]').click({ force: true });
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(200);
        const durIn = dp.locator('.pane .detail.editing input[aria-label="停留時間"]');
        await durIn.click();
        await durIn.fill('45');
        await dp.locator('.pane .detail .editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);
        const stayAfterSave = await dp.locator('.col [data-drag-id="sensoji"]').innerText();
        report('desktop: edited stay 45m saved', stayAfterSave.includes('停留 45 分'));

        const searchIn = dp.locator('aside.pool input[type="search"]');
        await searchIn.click();
        await searchIn.fill('淺草');
        await dp.keyboard.press('Control+z');
        await dp.waitForTimeout(200);
        const still45WhileInInput = (await dp.locator('.col [data-drag-id="sensoji"]').innerText()).includes('停留 45 分');
        report('desktop: Ctrl+Z inside search input does not undo trip store', still45WhileInInput);
        await searchIn.fill('');
        await searchIn.blur();

        await dp.keyboard.press('Control+z');
        await dp.waitForTimeout(250);
        const stayAfterCtrlZ = await dp.locator('.col [data-drag-id="sensoji"]').innerText();
        await dp.keyboard.press('Control+Shift+z');
        await dp.waitForTimeout(250);
        const stayAfterCtrlShiftZ = await dp.locator('.col [data-drag-id="sensoji"]').innerText();
        report('desktop: Ctrl+Z and Ctrl+Shift+Z undo/redo edit', stayAfterCtrlZ.includes('1 小時 30 分') && stayAfterCtrlShiftZ.includes('45 分'), JSON.stringify({ stayAfterCtrlZ, stayAfterCtrlShiftZ }));

        // 等待 IndexedDB 寫入完成後重新整理頁面
        await dp.waitForTimeout(400);
        await dp.reload();
        await dp.waitForTimeout(900);

        const persistedStay = (await dp.locator('.col [data-drag-id="sensoji"]').innerText()).includes('停留 45 分');
        const persistedPoolGone = (await dp.locator('.placelist [data-drag-id="合羽橋道具街"]').count()) === 0;
        const persistedAdded = (await dp.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].some((x) => (x.getAttribute('data-drag-id') || '').startsWith('add-'))));
        report('desktop: edits and pool-to-day move persist across reload', persistedStay && persistedPoolGone && persistedAdded, JSON.stringify({ persistedStay, persistedPoolGone, persistedAdded }));
        await dCtx.close();

        // 2. 手機版：編輯後復原／重做按鈕與重載保留
        const pCtx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
        const mp = await pCtx.newPage();
        mp.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await openTrip(mp, baseUrl + '?layout=phone');
        await mp.waitForTimeout(800);

        const pUndo = mp.locator('header.bar button[aria-label="復原"]');
        const pRedo = mp.locator('header.bar button[aria-label="重做"]');
        report('phone: Undo/Redo start disabled', (await pUndo.isDisabled()) && (await pRedo.isDisabled()));

        await mp.locator('.daylist [data-drag-id="sensoji"]').click();
        await mp.waitForTimeout(400);
        await mp.locator('.sheet .detail .closebar button[aria-label="編輯"]').click();
        await mp.locator('.sheet .detail.editing').waitFor();
        await mp.waitForTimeout(250);
        await mp.locator('.sheet .detail.editing input[aria-label="停留時間"]').fill('50');
        await mp.locator('.sheet .detail .editbar button[aria-label="儲存"]').click();
        await mp.waitForTimeout(300);
        await mp.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await mp.waitForTimeout(550);

        const pStay50 = (await mp.locator('.daylist [data-drag-id="sensoji"]').innerText()).includes('停留 50 分');
        await pUndo.click();
        await mp.waitForTimeout(250);
        const pStayUndone = (await mp.locator('.daylist [data-drag-id="sensoji"]').innerText()).includes('1 小時 30 分');
        await pRedo.click();
        await mp.waitForTimeout(250);
        const pStayRedone = (await mp.locator('.daylist [data-drag-id="sensoji"]').innerText()).includes('50 分');
        report('phone: Undo/Redo buttons revert and reapply edit', pStay50 && pStayUndone && pStayRedone);

        await mp.waitForTimeout(400);
        await mp.reload();
        await mp.waitForTimeout(900);
        const pPersisted = (await mp.locator('.daylist [data-drag-id="sensoji"]').innerText()).includes('停留 50 分');
        report('phone: edited item persists across reload', pPersisted);
        await pCtx.close();

        if (errs.length) failed++;
        console.log(errs.length ? errs : 'no page errors');
        if (failed) process.exit(1);
    } finally {
        await browser.close();
    }
})();
