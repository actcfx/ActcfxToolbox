// 當天已有相同行程的提示、同地點不合併卡片並顯示不帶時間的虛線、手機從景點池拖過去後移出景點池、電腦與手機的複製卡片按鈕
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const errs = [];

    // 1. 電腦：加入當天已有的行程時提示、放開後不合併卡片且中間有虛線、複製行程與複製景點
    const dp = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
    dp.on('pageerror', (e) => errs.push(e.message));
    await openTrip(dp, process.argv[2] + '?layout=desktop');
    await dp.waitForTimeout(800);

    // 1a. 從景點池拖 淺草寺 到 D1 的 淺草寺 下方
    const poolSensoji = await dp.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    const daySensoji = await dp.locator('.col [data-drag-id="sensoji"]').boundingBox();
    await dp.mouse.move(poolSensoji.x + 80, poolSensoji.y + poolSensoji.height / 2);
    await dp.mouse.down();
    await dp.mouse.move(daySensoji.x + 150, daySensoji.y + daySensoji.height - 6, { steps: 20 });
    await dp.waitForTimeout(600);
    const slotLabel = await dp.locator('.col [data-drop-slot]').getAttribute('data-label');
    report('desktop: duplicate place shows hint in + slot', (slotLabel || '').includes('這一天已有 淺草寺'), JSON.stringify(slotLabel));
    await dp.screenshot({ path: `${out}/dup-hint-desktop.png` });
    await dp.mouse.up();
    await dp.waitForTimeout(900);

    const sensojiBlocks = await dp.evaluate(() =>
        [...document.querySelectorAll('.col .block')]
            .filter((bk) => bk.querySelector('.ntext')?.textContent?.trim() === '淺草寺')
            .map((bk) => ({
                id: bk.querySelector('[data-drag-id]')?.getAttribute('data-drag-id'),
                hasTravel: !!bk.querySelector('.travelrow .travel'),
                travelText: bk.querySelector('.travelrow .travel')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
            })),
    );
    const skytreeTravel = await dp.evaluate(() => {
        const sk = [...document.querySelectorAll('.col .block')].find((bk) => bk.querySelector('[data-drag-id="skytree"]'));
        return sk?.querySelector('.travelrow .travel')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    });
    report('desktop: 淺草寺 moved out of pool', (await dp.locator('.placelist [data-drag-id="淺草寺"]').count()) === 0);
    report(
        'desktop: 2 separate 淺草寺 cards with dotted line (no text) between them',
        sensojiBlocks.length === 2 && sensojiBlocks[1].hasTravel && sensojiBlocks[1].travelText === '' && skytreeTravel.length > 0,
        JSON.stringify({ sensojiBlocks, skytreeTravel }),
    );
    await dp.screenshot({ path: `${out}/dup-dropped-desktop.png` });

    // 1b. 電腦複製按鈕：飯店沒有複製按鈕；複製行程與複製景點都加在原卡片下方
    const hotelCopyCount = await dp.locator('.col .card.desk:not([data-drag-id]) [aria-label^="複製"]').count();
    report('desktop: hotel card has no copy button', hotelCopyCount === 0);

    const origCard = dp.locator('.col [data-drag-id="sensoji"]');
    await origCard.hover();
    await dp.waitForTimeout(200);
    await origCard.locator('[aria-label="複製行程"]').click();
    await dp.waitForTimeout(500);
    const colIdsAfterCopy = await dp.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].map((e) => e.getAttribute('data-drag-id')));
    const iOrig = colIdsAfterCopy.indexOf('sensoji');
    const copyId = colIdsAfterCopy[iOrig + 1] || '';
    const copyTravelText = await dp.evaluate((id) => {
        const bk = document.querySelector(`.col [data-drag-id="${id}"]`)?.closest('.block');
        return bk?.querySelector('.travelrow .travel')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    }, copyId);
    report(
        'desktop: copy button inserts duplicate card right below with blank dotted line',
        copyId.startsWith('copy-') && copyTravelText === '',
        JSON.stringify({ colIdsAfterCopy, copyTravelText }),
    );
    await dp.locator(`.col [data-drag-id="${copyId}"]`).click();
    await dp.waitForTimeout(400);
    const detTitle = await dp.locator('.detail h2').innerText();
    const detTags = await dp.locator('.detail .tags .tag').allInnerTexts();
    report('desktop: clicking copied card opens detail with origin tags', detTitle === '淺草寺' && detTags.includes('景點') && detTags.includes('必去'), JSON.stringify({ detTitle, detTags }));
    await dp.locator('.pane .detail .closebar button[aria-label="關閉詳細資訊"]').click();
    await dp.waitForTimeout(300);

    // 景點池複製：複製 上野公園 後變成 2 張，拖走 1 張還留 1 張
    const uenoPool = dp.locator('.placelist [data-drag-id="上野公園"]');
    await uenoPool.hover();
    await dp.waitForTimeout(200);
    await uenoPool.locator('[aria-label="複製景點"]').click();
    await dp.waitForTimeout(400);
    const poolUenoIds = await dp.evaluate(() =>
        [...document.querySelectorAll('.placelist [data-drag-id]')]
            .filter((e) => e.querySelector('.ntext')?.textContent?.trim() === '上野公園')
            .map((e) => e.getAttribute('data-drag-id')),
    );
    report('desktop: pool copy inserts duplicate card directly below', poolUenoIds.length === 2 && poolUenoIds[0] === '上野公園' && poolUenoIds[1].startsWith('pool-'), JSON.stringify(poolUenoIds));

    const u1 = await dp.locator(`.placelist [data-drag-id="${poolUenoIds[0]}"]`).boundingBox();
    const sk = await dp.locator('.col [data-drag-id="skytree"]').boundingBox();
    await dp.mouse.move(u1.x + 80, u1.y + u1.height / 2);
    await dp.mouse.down();
    await dp.mouse.move(sk.x + 120, sk.y + 8, { steps: 18 });
    await dp.waitForTimeout(500);
    await dp.mouse.up();
    await dp.waitForTimeout(800);
    const poolUenoLeft = await dp.locator(`.placelist [data-drag-id="${poolUenoIds[1]}"]`).count();
    report('desktop: dragging one pool copy leaves the other copy in pool', poolUenoLeft === 1 && (await dp.locator('.placelist [data-drag-id="上野公園"]').count()) === 0);

    // 2. 手機：提示、拖過去後移出景點池、往左滑出 複製/編輯/刪除 並點擊複製
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    let px = 0;
    let py = 0;
    const moveTo = async (nx, ny, steps = 10) => {
        for (let i = 1; i <= steps; i++) {
            await touch('touchMove', px + ((nx - px) * i) / steps, py + ((ny - py) * i) / steps);
            await page.waitForTimeout(16);
        }
        px = nx;
        py = ny;
    };

    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    const pc = await page.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    px = pc.x + 120;
    py = pc.y + pc.height / 2;
    await touch('touchStart', px, py);
    await page.waitForTimeout(600);
    const rp = await page.locator('.dock.right .pill').boundingBox();
    await moveTo(rp.x + rp.width / 2, rp.y + rp.height / 2);
    await page.waitForTimeout(250);
    const d1b = await page.locator('.dock.right [data-dock-day="0"]').boundingBox();
    await moveTo(d1b.x + d1b.width / 2, d1b.y + d1b.height / 2, 2);
    await page.waitForTimeout(1150);
    const ps = await page.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
    await moveTo(200, ps.y + ps.height - 4);
    await page.waitForTimeout(500);
    const phLabel = await page.locator('.daylist [data-drop-slot]').getAttribute('data-label');
    report('phone: duplicate place shows hint in + slot', (phLabel || '').includes('這一天已有 淺草寺'), JSON.stringify(phLabel));
    await touch('touchEnd');
    await page.waitForTimeout(900);

    const phBlocks = await page.evaluate(() =>
        [...document.querySelectorAll('.daylist .block')]
            .filter((bk) => bk.querySelector('.ntext')?.textContent?.trim() === '淺草寺')
            .map((bk) => ({
                hasTravel: !!bk.querySelector('.travelrow .travel'),
                travelText: bk.querySelector('.travelrow .travel')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
            })),
    );
    report('phone: 2 separate 淺草寺 cards with blank dotted line', phBlocks.length === 2 && phBlocks[1].hasTravel && phBlocks[1].travelText === '', JSON.stringify(phBlocks));

    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    report('phone: 淺草寺 moved out of pool', (await page.locator('.page:not(.off) .placelist [data-drag-id="淺草寺"]').count()) === 0);

    // 往左滑開 複製 / 編輯 / 刪除 並點擊複製
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    const sr = await page.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
    await touch('touchStart', sr.x + sr.width - 30, sr.y + sr.height / 2);
    for (let i = 1; i <= 12; i++) {
        await touch('touchMove', sr.x + sr.width - 30 - i * 12, sr.y + sr.height / 2);
        await page.waitForTimeout(16);
    }
    await touch('touchEnd');
    await page.waitForTimeout(600);
    const swTx = await page.locator('.daylist [data-drag-id="sensoji"]').evaluate((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).m41));
    const swBtns = await page.locator('.daylist .group', { hasText: '淺草寺' }).first().locator('.acts:not(.lead) .sw').allInnerTexts();
    report('phone: swipe left opens 複製 / 編輯 / 刪除 (-192px)', swTx === -192 && JSON.stringify(swBtns.map((s) => s.trim())) === JSON.stringify(['複製', '編輯', '刪除']), JSON.stringify({ swTx, swBtns }));
    await page.screenshot({ path: `${out}/copy-swipe-phone.png` });

    await page.locator('.daylist .group', { hasText: '淺草寺' }).first().locator('.acts .sw.copy').click();
    await page.waitForTimeout(500);
    const phIdsAfterCopy = await page.evaluate(() => [...document.querySelectorAll('.daylist [data-drag-id]')].map((e) => e.getAttribute('data-drag-id')));
    const phOrig = phIdsAfterCopy.indexOf('sensoji');
    report('phone: tapping 複製 adds duplicate card right below', phOrig !== -1 && (phIdsAfterCopy[phOrig + 1] || '').startsWith('copy-'), JSON.stringify(phIdsAfterCopy));

    // 手機飯店：沒有複製按鈕（還是 -72px）
    const hotelSr = page.locator('.daylist .sr:not(:has([data-drag-id]))').first();
    await hotelSr.scrollIntoViewIfNeeded();
    await page.evaluate(() => scrollBy(0, 140));
    await page.waitForTimeout(200);
    const hBox = await hotelSr.boundingBox();
    await touch('touchStart', hBox.x + hBox.width - 30, hBox.y + hBox.height / 2);
    for (let i = 1; i <= 10; i++) {
        await touch('touchMove', hBox.x + hBox.width - 30 - i * 10, hBox.y + hBox.height / 2);
        await page.waitForTimeout(16);
    }
    await touch('touchEnd');
    await page.waitForTimeout(600);
    const hTx = await hotelSr.locator('.slide').evaluate((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).m41));
    const hCopy = await hotelSr.locator('.acts .sw.copy').count();
    report('phone: hotel swipe has no copy button (-72px)', hTx === -72 && hCopy === 0, JSON.stringify({ hTx, hCopy }));

    // 手機景點池複製
    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    const pu = await page.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    await touch('touchStart', pu.x + pu.width - 30, pu.y + pu.height / 2);
    for (let i = 1; i <= 12; i++) {
        await touch('touchMove', pu.x + pu.width - 30 - i * 12, pu.y + pu.height / 2);
        await page.waitForTimeout(16);
    }
    await touch('touchEnd');
    await page.waitForTimeout(600);
    await page.locator('.placelist .sr', { hasText: '上野公園' }).first().locator('.acts .sw.copy').click();
    await page.waitForTimeout(500);
    const phPoolUeno = await page.evaluate(() =>
        [...document.querySelectorAll('.placelist [data-drag-id]')]
            .filter((e) => e.querySelector('.ntext')?.textContent?.trim() === '上野公園')
            .map((e) => e.getAttribute('data-drag-id')),
    );
    report('phone: pool copy inserts duplicate card right below', phPoolUeno.length === 2 && phPoolUeno[0] === '上野公園' && phPoolUeno[1].startsWith('pool-'), JSON.stringify(phPoolUeno));

    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
