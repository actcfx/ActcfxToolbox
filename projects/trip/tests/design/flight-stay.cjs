// 驗證班機與飯店新增流程（電腦與手機）：三選項「＋ 加入行程」選單、機場搜尋、新增降落／起飛班機、新增多日飯店、以及透過「住宿管理」檢視／編輯／刪除飯店與缺漏重疊提示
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

    async function mockApi(ctx) {
        await ctx.route('**/trip/api/**', async (route) => {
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
                        id: 'flightstayroom1',
                        edit: 'flightstayroom1.editkey123456789012',
                        view: 'flightstayroom1.viewkey123456789012',
                    }),
                });
            }
            if (url.pathname === '/trip/api/room/flightstayroom1') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ role: 'edit' }),
                });
            }
            if (url.pathname === '/trip/api/place/search' && req.method() === 'POST') {
                const body = req.postDataJSON() || {};
                const q = body.query || '';
                if (q.includes('羽田')) {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            places: [
                                {
                                    googlePlaceId: 'ChIJhnd3',
                                    name: '羽田機場第 3 航廈',
                                    address: '東京都大田區羽田空港 2-6-5',
                                    lat: 35.5444,
                                    lng: 139.7676,
                                    category: 'transport',
                                },
                            ],
                        }),
                    });
                }
                if (q.includes('河原町')) {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            places: [
                                {
                                    googlePlaceId: 'ChIJkawaramachi',
                                    name: '河原町測試飯店',
                                    address: '京都府京都市中京區河原町通',
                                    lat: 35.0037,
                                    lng: 135.7681,
                                    category: 'hotel',
                                },
                            ],
                        }),
                    });
                }
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ places: [] }),
                });
            }
            if (url.pathname === '/trip/api/place/resolve') {
                const body = req.postDataJSON() || {};
                if (body.placeId === 'ChIJhnd3') {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            place: {
                                googlePlaceId: 'ChIJhnd3',
                                name: '羽田機場第 3 航廈',
                                address: '東京都大田區羽田空港 2-6-5',
                                lat: 35.5444,
                                lng: 139.7676,
                                category: 'transport',
                            },
                        }),
                    });
                }
                if (body.placeId === 'ChIJkawaramachi') {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            place: {
                                googlePlaceId: 'ChIJkawaramachi',
                                name: '河原町測試飯店',
                                address: '京都府京都市中京區河原町通',
                                lat: 35.0037,
                                lng: 135.7681,
                                category: 'hotel',
                            },
                        }),
                    });
                }
                return route.fulfill({ status: 404, body: JSON.stringify({ error: 'not found' }) });
            }
            if (url.pathname === '/trip/api/route') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ minutes: 20, distance: 8500, source: 'google' }),
                });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });
    }

    async function openAddMenu(page, optionLabel) {
        await page.locator('.dayhead button', { hasText: '＋ 加入行程' }).first().click();
        await page.waitForTimeout(120);
        const menu = page.locator('[role="menu"][aria-label="新增項目"]');
        await menu.waitFor({ state: 'visible', timeout: 3000 });
        if (optionLabel) {
            await menu.locator('[role="menuitem"]', { hasText: optionLabel }).click();
            await page.waitForTimeout(200);
        }
        return menu;
    }

    try {
        // 1. 電腦版
        const dCtx = await browser.newContext({ viewport: { width: 1500, height: 960 } });
        const dp = await dCtx.newPage();
        dp.on('pageerror', (e) => errs.push('desktop: ' + e.message));
        await mockApi(dCtx);
        await openTrip(dp, baseUrl + '?layout=desktop');
        await dp.waitForTimeout(800);

        // 1a. 檢查三選項選單內容
        const menu = await openAddMenu(dp);
        const menuLabels = await menu.locator('[role="menuitem"]').allInnerTexts();
        report(
            'desktop: add button opens 3-option menu (行程 / 班機 / 飯店)',
            menuLabels.map((s) => s.trim()).join(',') === '行程,班機,飯店',
            JSON.stringify(menuLabels),
        );

        // 1b. 新增降落班機（搜尋羽田機場）與起飛班機，驗證插入順序（降落在最上方、起飛在最下方）
        await menu.locator('[role="menuitem"]', { hasText: '班機' }).click();
        await dp.waitForTimeout(200);
        const flHead = (await dp.locator('.pane .editor h2').innerText()).trim();
        await dp.locator('.pane .editor textarea[aria-label="機場名稱"]').fill('羽田機場');
        await dp.waitForTimeout(550);
        await dp.locator('.pane .editor [role="listbox"] [role="option"]', { hasText: '羽田機場第 3 航廈' }).click();
        await dp.waitForTimeout(450);
        await dp.locator('.pane .editor button', { hasText: '加入' }).click();
        await dp.waitForTimeout(400);

        await openAddMenu(dp, '班機');
        await dp.locator('.pane .editor .seg button', { hasText: '起飛' }).click();
        await dp.locator('.pane .editor textarea[aria-label="機場名稱"]').fill('松山機場');
        await dp.locator('.pane .editor button', { hasText: '加入' }).click();
        await dp.waitForTimeout(400);

        const d1Blocks = await dp.locator('.col .block .name').allInnerTexts();
        const nrtIdx = d1Blocks.findIndex((n) => n.includes('成田機場第 2 航廈'));
        const hndIdx = d1Blocks.findIndex((n) => n.includes('羽田機場第 3 航廈'));
        const checkinIdx = d1Blocks.findIndex((n) => n.includes('入住 淺草站前飯店'));
        const skytreeIdx = d1Blocks.findIndex((n) => n.includes('東京晴空塔'));
        const tsaIdx = d1Blocks.findIndex((n) => n.includes('松山機場'));
        report(
            'desktop: flight create supports airport search and places arrive at top and depart at bottom',
            flHead === '新增班機' &&
                hndIdx > nrtIdx &&
                hndIdx < checkinIdx &&
                tsaIdx > skytreeIdx &&
                tsaIdx === d1Blocks.length - 2,
            JSON.stringify({ flHead, d1Blocks, nrtIdx, hndIdx, checkinIdx, skytreeIdx, tsaIdx }),
        );

        // 1c. 從首頁建立空白的 3 日旅程（2027-04-01 至 2027-04-03），新增 2 晚飯店
        await dp.locator('header button[aria-label="回到旅程清單"]').click();
        await dp.locator('.home button', { hasText: '新旅程' }).click();
        const form = dp.locator('[role="dialog"]');
        await form.locator('input[aria-label="旅程名稱"]').fill('京都測試三日');
        for (const [label, digits] of [['出發日期', '20270401'], ['結束日期', '20270403']]) {
            await form.locator(`input[aria-label="${label}"]`).click();
            // 點欄位後，下一個畫面才會選取全部的字
            await dp.waitForTimeout(100);
            await dp.keyboard.press('ControlOrMeta+a');
            await dp.keyboard.type(digits);
            await dp.keyboard.press('Enter');
        }
        await form.locator('button', { hasText: /^\s*建立\s*$/ }).click();
        await dp.waitForTimeout(600);

        await openAddMenu(dp, '飯店');
        const stayHead = (await dp.locator('.pane .editor h2').innerText()).trim();
        await dp.locator('.pane .editor textarea[aria-label="飯店名稱"]').fill('河原町');
        await dp.waitForTimeout(550);
        await dp.locator('.pane .editor [role="listbox"] [role="option"]', { hasText: '河原町測試飯店' }).click();
        await dp.waitForTimeout(450);
        await dp.locator('.pane .editor button[aria-label="退房日期"]').click();
        await dp.locator('[role="listbox"][aria-label="退房日期"] [role="option"]', { hasText: 'D3' }).click();
        await dp.locator('.pane .editor button', { hasText: '加入' }).click();
        await dp.waitForTimeout(500);

        const d1Text = await dp.locator('.col').innerText();
        await dp.locator('nav.dates button', { hasText: 'D2' }).click();
        await dp.waitForTimeout(450);
        const d2Text = await dp.locator('.col').innerText();
        await dp.locator('nav.dates button', { hasText: 'D3' }).click();
        await dp.waitForTimeout(450);
        const d3Text = await dp.locator('.col').innerText();
        const checkoutCountD3 = (d3Text.match(/退房/g) || []).length;
        report(
            'desktop: creating 2-night hotel adds checkin on D1, anchors on D2/D3, and no duplicate checkout item',
            stayHead === '新增飯店' &&
                d1Text.includes('入住 河原町測試飯店') &&
                d1Text.includes('抵達') &&
                d2Text.includes('出發') &&
                d2Text.includes('抵達') &&
                d3Text.includes('河原町測試飯店') &&
                d3Text.includes('辦理退房 15 分') &&
                checkoutCountD3 <= 2,
            JSON.stringify({ stayHead, d1Text, d2Text, d3Text, checkoutCountD3 }),
        );

        // 1d. 透過「更多 → 住宿管理」檢視 2 晚、縮短成 D1→D2 觸發缺漏警告、再新增重疊住宿觸發重疊警告、最後刪除
        await dp.locator('header button', { hasText: '更多' }).click();
        await dp.waitForTimeout(200);
        await dp.locator('.morecard', { hasText: '住宿管理' }).click();
        await dp.waitForTimeout(250);
        const stayModal = dp.locator('[data-modal="true"]');
        const listInitial = await stayModal.innerText();

        await stayModal.locator('[aria-label="編輯 河原町測試飯店"]').click();
        await dp.waitForTimeout(200);
        await stayModal.locator('textarea[aria-label="飯店名稱"]').fill('河原町更名飯店');
        await stayModal.locator('button[aria-label="退房日期"]').click();
        await dp.locator('[role="listbox"][aria-label="退房日期"] [role="option"]', { hasText: 'D2' }).click();
        await stayModal.locator('button', { hasText: '儲存' }).click();
        await dp.waitForTimeout(300);
        const afterShorten = await stayModal.innerText();

        await stayModal.locator('button', { hasText: '＋ 新增飯店' }).click();
        await dp.waitForTimeout(200);
        await stayModal.locator('textarea[aria-label="飯店名稱"]').fill('重疊測試旅館');
        await stayModal.locator('button', { hasText: '加入' }).click();
        await dp.waitForTimeout(300);
        const afterOverlap = await stayModal.innerText();

        await stayModal.locator('[aria-label="刪除 重疊測試旅館"]').click();
        await dp.waitForTimeout(150);
        await stayModal.locator('button', { hasText: '確定刪除' }).click();
        await dp.waitForTimeout(250);
        const afterDelete = await stayModal.innerText();

        await dp.locator('[role="dialog"][aria-label="住宿管理"] [aria-label="關閉"]').click();
        await dp.waitForTimeout(200);
        await dp.locator('header button', { hasText: '行程' }).first().click();
        await dp.waitForTimeout(450);
        const d3AfterShorten = await dp.locator('.col').innerText();

        report(
            'desktop: StaySheet shows nights, missing-night warning, overlap warning, and updates timeline on edit/delete',
            listInitial.includes('2 晚') &&
                afterShorten.includes('河原町更名飯店') &&
                afterShorten.includes('尚有 1 晚未安排住宿') &&
                afterOverlap.includes('住宿日期重疊') &&
                !afterDelete.includes('重疊測試旅館') &&
                !d3AfterShorten.includes('辦理退房 15 分'),
            JSON.stringify({ listInitial, afterShorten, afterOverlap, afterDelete, d3AfterShorten }),
        );
        await dCtx.close();

        // 2. 手機版（390x844）
        const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const mp = await mCtx.newPage();
        mp.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await mockApi(mCtx);
        await openTrip(mp, baseUrl + '?layout=phone');
        await mp.waitForTimeout(800);

        // 手機新增班機
        await openAddMenu(mp, '班機');
        const pFlHead = (await mp.locator('.sheet .editor h2').innerText()).trim();
        await mp.locator('.sheet .editor textarea[aria-label="機場名稱"]').fill('松山機場');
        await mp.locator('.sheet .editor button', { hasText: '加入' }).click();
        await mp.waitForTimeout(450);
        const pAfterFlight = await mp.locator('.daylist').innerText();

        // 手機新增飯店
        await openAddMenu(mp, '飯店');
        const pStayHead = (await mp.locator('.sheet .editor h2').innerText()).trim();
        await mp.locator('.sheet .editor textarea[aria-label="飯店名稱"]').fill('手機測試飯店');
        await mp.locator('.sheet .editor button', { hasText: '加入' }).click();
        await mp.waitForTimeout(450);
        const pAfterStay = await mp.locator('.daylist').innerText();

        // 手機「更多 → 住宿管理」
        await mp.locator('nav button', { hasText: '更多' }).click();
        await mp.waitForTimeout(250);
        await mp.locator('.morecard', { hasText: '住宿管理' }).click();
        await mp.waitForTimeout(300);
        const pStaySheet = await mp.locator('.sheet').innerText();
        await mp.locator('.sheet [aria-label="刪除 手機測試飯店"]').click();
        await mp.waitForTimeout(150);
        await mp.locator('.sheet button', { hasText: '確定刪除' }).click();
        await mp.waitForTimeout(250);
        const pStaySheetAfterDel = await mp.locator('.sheet').innerText();

        report(
            'phone: add flight, add hotel, and manage/delete stays via BottomSheet',
            pFlHead === '新增班機' &&
                pAfterFlight.includes('松山機場') &&
                pStayHead === '新增飯店' &&
                pAfterStay.includes('入住 手機測試飯店') &&
                pStaySheet.includes('手機測試飯店') &&
                !pStaySheetAfterDel.includes('手機測試飯店'),
            JSON.stringify({ pFlHead, pStayHead, hasFlight: pAfterFlight.includes('松山機場'), hasStay: pAfterStay.includes('入住 手機測試飯店') }),
        );
        await mCtx.close();

        if (errs.length) {
            failed += errs.length;
            console.log('PAGE ERRORS:', errs);
        } else {
            console.log('no page errors');
        }
    } finally {
        await browser.close();
    }
    process.exit(failed ? 1 : 0);
})();
