// 刪除行程時前後兩段交通時間融合動畫，以及串接地圖服務前的「計算中」等待狀態：電腦（單日、景點池加入、快速連刪、第一筆／最後一筆邊界、總覽）與手機（深色模式全滑刪除接續融合與計算中、景點池維持原刪除收合）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const confirmDelete = require('./lib/confirm.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const errs = [];

    const installMockRoutes = async (target, roomId) => {
        await target.route('**/trip/api/**', async (route) => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.pathname === '/trip/api/config') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ routes: true, places: true }),
                });
            }
            if (url.pathname === '/trip/api/trips' && req.method() === 'POST') {
                return route.fulfill({
                    status: 201,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        id: roomId,
                        edit: `${roomId}.editkey123456789012`,
                        view: `${roomId}.viewkey123456789012`,
                    }),
                });
            }
            if (url.pathname === `/trip/api/room/${roomId}`) {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ role: 'edit' }),
                });
            }
            if (url.pathname === '/trip/api/route' && req.method() === 'POST') {
                await new Promise((r) => setTimeout(r, 700));
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ minutes: 20, distance: 12000, source: 'google' }),
                });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });
    };

    // 1. 電腦：D1 刪除中間行程（in1）、檢查融合進行中 -> 計算中 -> 計算完成後的更新狀態
    const dp = await b.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2 });
    dp.on('pageerror', (e) => errs.push(e.message));
    await installMockRoutes(dp, 'mergedesk001');
    await openTrip(dp, process.argv[2] + '?layout=desktop');
    await dp.waitForTimeout(800);

    const sensojiOld = await dp.evaluate(() => {
        const bk = [...document.querySelectorAll('.col .block')].find((x) => x.querySelector('[data-drag-id="sensoji"]'));
        return bk?.querySelector('.travelrow .travel .compact')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    });
    const in1Card = dp.locator('.col [data-drag-id="in1"]');
    await in1Card.hover();
    await dp.waitForTimeout(100);
    await in1Card.locator('[aria-label="刪除行程"]').click({ force: true });
    await confirmDelete(dp, '刪除', { wait: false });
    await dp.waitForTimeout(120);

    const mid = await dp.evaluate(() => {
        const col = document.querySelector('.col[data-day="0"]');
        const m = col?.querySelector('[data-travel-merge]');
        const br = m?.querySelector('[data-merge-bridge]');
        const t1 = m?.querySelector('[data-merge-t1]');
        const t2 = m?.querySelector('[data-merge-t2]');
        const brH = br ? br.getBoundingClientRect().height : 0;
        const t2Y = t2 ? new DOMMatrix(getComputedStyle(t2).transform).m42 : 0;
        return { hasM: !!m, hasBr: !!br, brH, hasT1: !!t1, hasT2: !!t2, t2Y };
    });
    report(
        'desktop D1 delete: bridge, t1, and upward-moving t2 appear mid-merge',
        mid.hasM && mid.hasBr && mid.brH > 0 && mid.hasT1 && mid.hasT2 && mid.t2Y < -5,
        JSON.stringify(mid),
    );
    if (out) await dp.screenshot({ path: `${out}/delete-merge-desktop-mid.png` });

    // 等融合遮罩退場（約 530ms），在 700ms 非同步查詢回傳前驗證「計算中」與時間等待態
    for (let i = 0; i < 40; i++) {
        if ((await dp.locator('.col [data-travel-merge]').count()) === 0) break;
        await dp.waitForTimeout(20);
    }
    const loadingState = await dp.evaluate(() => {
        const leftover = document.querySelectorAll('.col [data-travel-merge]').length;
        const bk = [...document.querySelectorAll('.col .block')].find((x) => x.querySelector('[data-drag-id="sensoji"]'));
        const loading = bk?.querySelector('.travelrow .travel .compact.loading');
        const spin = loading?.querySelector('.spin');
        const rowTload = !!bk?.querySelector('.row.tload');
        return {
            leftover,
            hasLoading: !!loading,
            hasSpin: !!spin,
            loadingText: loading?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
            rowTload,
        };
    });
    report(
        'desktop D1 delete: shows 計算中 and time loading after merge before route resolves',
        loadingState.leftover === 0 && loadingState.hasLoading && loadingState.hasSpin && loadingState.loadingText.includes('計算中') && loadingState.rowTload,
        JSON.stringify(loadingState),
    );
    if (out) await dp.screenshot({ path: `${out}/travel-loading-desktop.png` });

    // 等待非同步路線回傳完成後：計算中消失，更新為新的交通與時間
    await dp.waitForTimeout(550);
    const end = await dp.evaluate(() => {
        const loadingLeft = document.querySelectorAll('.col .travel .compact.loading, .col .row.tload').length;
        const in1Left = document.querySelectorAll('.col [data-drag-id="in1"]').length;
        const bk = [...document.querySelectorAll('.col .block')].find((x) => x.querySelector('[data-drag-id="sensoji"]'));
        const compact = bk?.querySelector('.travelrow .travel .compact');
        const travel = bk?.querySelector('.travelrow .travel');
        const time = bk?.querySelector('.row .time')?.textContent?.trim() ?? '';
        const cs = compact ? getComputedStyle(compact) : null;
        return {
            loadingLeft,
            in1Left,
            text: compact?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
            time,
            op: cs?.opacity ?? '',
            filter: cs?.filter ?? '',
            borderLeftColor: travel ? getComputedStyle(travel).borderLeftColor : '',
        };
    });
    report(
        'desktop D1 delete: 計算中 resolves into crisp updated travel and time',
        end.loadingLeft === 0 && end.in1Left === 0 && end.text !== sensojiOld && end.text.length > 0 && end.time === '13:20' && end.op === '1' && end.filter === 'none',
        JSON.stringify({ sensojiOld, ...end }),
    );
    if (out) await dp.screenshot({ path: `${out}/delete-merge-desktop-end.png` });

    // 1b. 電腦從景點池拖入新景點（上野公園）：未取得時間前顯示時間骨架與計算中，回傳後補上時間與交通
    const poolUeno = await dp.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    const skytreeBox = await dp.locator('.col [data-drag-id="skytree"]').boundingBox();
    await dp.mouse.move(poolUeno.x + 80, poolUeno.y + poolUeno.height / 2);
    await dp.mouse.down();
    await dp.mouse.move(skytreeBox.x + 150, skytreeBox.y + 8, { steps: 18 });
    await dp.waitForTimeout(450);
    await dp.mouse.up();
    await dp.waitForTimeout(120);
    const poolDropLoading = await dp.evaluate(() => {
        const added = [...document.querySelectorAll('.col [data-drag-id]')].find((el) => (el.getAttribute('data-drag-id') || '').startsWith('add-'));
        const bk = added?.closest('.block');
        return {
            id: added?.getAttribute('data-drag-id') ?? '',
            hasSkel: !!added?.querySelector('.tskel'),
            hasLoading: !!bk?.querySelector('.travel .compact.loading'),
        };
    });
    report(
        'desktop pool drop: shows 計算中 and time skeleton while fetching',
        !!poolDropLoading.id && poolDropLoading.hasSkel && poolDropLoading.hasLoading,
        JSON.stringify(poolDropLoading),
    );
    await dp.waitForTimeout(900);
    const poolDropDone = await dp.evaluate((id) => {
        const added = document.querySelector(`.col [data-drag-id="${id}"]`);
        const bk = added?.closest('.block');
        const tText = added?.querySelector('.row .time')?.textContent?.trim() ?? '';
        const trText = bk?.querySelector('.travel .compact')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
        return {
            skelLeft: document.querySelectorAll('.col .tskel, .col .compact.loading').length,
            tText,
            trText,
        };
    }, poolDropLoading.id);
    report(
        'desktop pool drop: resolves skeleton and 計算中 to computed time and travel',
        poolDropDone.skelLeft === 0 && /^\d{2}:\d{2}$/.test(poolDropDone.tText) && poolDropDone.trText.length > 0 && !poolDropDone.trText.includes('計算中'),
        JSON.stringify(poolDropDone),
    );

    // 2. 電腦 D2：快速連刪兩筆（ueno -> ameyoko）仍能正確清理並讓 lunch 交通正常顯示
    await dp.getByRole('button', { name: 'D2 3/2（二）', exact: true }).click();
    await dp.waitForTimeout(600);
    await dp.locator('.col [data-drag-id="ueno"]').hover();
    await dp.waitForTimeout(80);
    await dp.locator('.col [data-drag-id="ueno"] [aria-label="刪除行程"]').click({ force: true });
    await confirmDelete(dp);
    await dp.waitForTimeout(120);
    await dp.locator('.col [data-drag-id="ameyoko"]').hover();
    await dp.locator('.col [data-drag-id="ameyoko"] [aria-label="刪除行程"]').click({ force: true });
    await confirmDelete(dp);
    // 兩次刪除的動畫（時間都乘上 MOTION_SCALE 1.5）全部播完再檢查
    await dp.waitForTimeout(1400);
    const d2Res = await dp.evaluate(() => {
        const leftover = document.querySelectorAll('.col [data-travel-merge], .col .compact.loading, .col .row.tload').length;
        const rem = [...document.querySelectorAll('.col [data-drag-id]')].map((x) => x.getAttribute('data-drag-id'));
        const lunchC = document.querySelector('.col [data-drag-id="lunch"]')?.closest('.block')?.querySelector('.travel .compact');
        const cs = lunchC ? getComputedStyle(lunchC) : null;
        return { leftover, rem, op: cs?.opacity ?? '', filter: cs?.filter ?? '' };
    });
    report(
        'desktop D2 rapid double delete: cleans up and leaves lunch travel crisp',
        d2Res.leftover === 0 && !d2Res.rem.includes('ueno') && !d2Res.rem.includes('ameyoko') && d2Res.op === '1' && d2Res.filter === 'none',
        JSON.stringify(d2Res),
    );

    // 3. 電腦邊界刪除：D1 第一筆（nrt）與 D4 最後一筆（flight）、以及總覽模式（D3 ichiran）
    await dp.getByRole('button', { name: 'D1 3/1（一）', exact: true }).click();
    await dp.waitForTimeout(600);
    await dp.locator('.col [data-drag-id="nrt"]').hover();
    await dp.locator('.col [data-drag-id="nrt"] [aria-label="刪除行程"]').click({ force: true });
    await confirmDelete(dp);
    await dp.waitForTimeout(1000);
    const nrtLeftover = await dp.locator('.col [data-travel-merge], .col .compact.loading').count();
    const nrtLeft = await dp.locator('.col [data-drag-id="nrt"]').count();
    report('desktop edge delete: first item nrt cleans up', nrtLeftover === 0 && nrtLeft === 0, JSON.stringify({ nrtLeftover, nrtLeft }));

    await dp.getByRole('button', { name: 'D5 3/5（五）', exact: true }).click();
    await dp.waitForTimeout(600);
    await dp.locator('.col [data-drag-id="flight"]').hover();
    await dp.locator('.col [data-drag-id="flight"] [aria-label="刪除行程"]').click({ force: true });
    await confirmDelete(dp);
    await dp.waitForTimeout(1000);
    const flLeftover = await dp.locator('.col [data-travel-merge], .col .compact.loading').count();
    const flLeft = await dp.locator('.col [data-drag-id="flight"]').count();
    report('desktop edge delete: last item flight cleans up', flLeftover === 0 && flLeft === 0, JSON.stringify({ flLeftover, flLeft }));

    await dp.getByRole('button', { name: '總覽', exact: true }).click();
    await dp.waitForTimeout(600);
    const ovCard = dp.locator('.column[data-day="2"] [data-drag-id="ichiran"]');
    await ovCard.hover();
    await dp.waitForTimeout(80);
    await ovCard.locator('[aria-label="刪除行程"]').click({ force: true });
    await confirmDelete(dp);
    await dp.waitForTimeout(100);
    const ovMid = await dp.locator('.column[data-day="2"] [data-travel-merge]').count();
    await dp.waitForTimeout(1000);
    const ovEnd = await dp.locator('.column[data-day="2"] [data-travel-merge], .column[data-day="2"] .compact.loading').count();
    report('desktop overview delete runs and cleans merge overlay', ovMid === 1 && ovEnd === 0 && (await ovCard.count()) === 0, JSON.stringify({ ovMid, ovEnd }));

    // 4. 手機（深色模式）：全滑刪除接續融合動畫 -> 計算中 -> 計算完成；景點池卡片仍正常刪除
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    await installMockRoutes(ctx, 'mergephone01');
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });

    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const swipeFull = async (loc) => {
        const box = await loc.boundingBox();
        const sx = box.x + box.width - 20;
        const sy = box.y + box.height / 2;
        await touch('touchStart', sx, sy);
        for (let i = 1; i <= 12; i++) {
            await touch('touchMove', sx - (300 * i) / 12, sy);
            await page.waitForTimeout(16);
        }
        await touch('touchEnd');
    };

    await swipeFull(page.locator('.daylist [data-drag-id="in1"]'));
    await confirmDelete(page, '刪除', { wait: false });
    let appeared = false;
    for (let i = 0; i < 40; i++) {
        if ((await page.locator('.daylist [data-travel-merge]').count()) > 0) {
            appeared = true;
            break;
        }
        await page.waitForTimeout(25);
    }
    await page.waitForTimeout(110);
    const pMid = await page.evaluate(() => {
        const m = document.querySelector('.daylist [data-travel-merge]');
        const br = m?.querySelector('[data-merge-bridge]');
        const t1 = m?.querySelector('[data-merge-t1]');
        const t2 = m?.querySelector('[data-merge-t2]');
        const t2Y = t2 ? new DOMMatrix(getComputedStyle(t2).transform).m42 : 0;
        return { hasM: !!m, hasBr: !!br, hasT1: !!t1, hasT2: !!t2, t2Y };
    });
    report(
        'phone dark-mode full-swipe triggers merge overlay mid-animation',
        appeared && pMid.hasM && pMid.hasBr && pMid.hasT1 && pMid.hasT2 && pMid.t2Y < -5,
        JSON.stringify({ appeared, ...pMid }),
    );
    if (out) await page.screenshot({ path: `${out}/delete-merge-phone-mid.png` });

    for (let i = 0; i < 40; i++) {
        if ((await page.locator('.daylist [data-travel-merge]').count()) === 0) break;
        await page.waitForTimeout(20);
    }
    const pLoad = await page.evaluate(() => {
        const leftover = document.querySelectorAll('.daylist [data-travel-merge]').length;
        const bk = [...document.querySelectorAll('.daylist .block')].find((x) => x.querySelector('[data-drag-id="sensoji"]'));
        const loading = bk?.querySelector('.travelrow .travel .compact.loading');
        const rowTload = !!bk?.querySelector('.row.tload');
        return {
            leftover,
            hasLoading: !!loading,
            loadingText: loading?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
            rowTload,
        };
    });
    report(
        'phone dark-mode delete shows 計算中 after merge finishes',
        pLoad.leftover === 0 && pLoad.hasLoading && pLoad.loadingText.includes('計算中') && pLoad.rowTload,
        JSON.stringify(pLoad),
    );
    if (out) await page.screenshot({ path: `${out}/travel-loading-phone-dark.png` });

    await page.waitForTimeout(550);
    const pEnd = await page.evaluate(() => {
        const loadingLeft = document.querySelectorAll('.daylist .travel .compact.loading, .daylist .row.tload').length;
        const in1Left = document.querySelectorAll('.daylist [data-drag-id="in1"]').length;
        const compact = document.querySelector('.daylist [data-drag-id="sensoji"]')?.closest('.block')?.querySelector('.travel .compact');
        const cs = compact ? getComputedStyle(compact) : null;
        return { loadingLeft, in1Left, text: compact?.textContent?.replace(/\s+/g, ' ').trim() ?? '', op: cs?.opacity ?? '', filter: cs?.filter ?? '' };
    });
    report(
        'phone full-swipe delete completes 計算中 and updates sensoji travel',
        pEnd.loadingLeft === 0 && pEnd.in1Left === 0 && pEnd.op === '1' && pEnd.filter === 'none' && pEnd.text.length > 0 && !pEnd.text.includes('計算中'),
        JSON.stringify(pEnd),
    );
    if (out) await page.screenshot({ path: `${out}/delete-merge-phone-end.png` });

    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(700);
    await swipeFull(page.locator('.placelist [data-drag-id="上野公園"]'));
    await confirmDelete(page);
    await page.waitForTimeout(900);
    const uenoLeft = await page.locator('.placelist [data-drag-id="上野公園"]').count();
    report('phone pool card delete still collapses and removes item', uenoLeft === 0, uenoLeft);

    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
