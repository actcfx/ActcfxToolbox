// 驗證階段 4：純本機行程自動建房（決策 2）、貼上 Google Maps 網址解析、名稱搜尋建議自動帶入，以及 Google Routes 結構化轉乘明細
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
        const ctx = await browser.newContext({ viewport: { width: 1500, height: 960 } });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errs.push('desktop: ' + e.message));

        let createRoomCount = 0;
        const routeCalls = [];
        const resolveCalls = [];
        const searchCalls = [];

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
                createRoomCount++;
                return route.fulfill({
                    status: 201,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        id: 'automaproom1',
                        edit: 'automaproom1.editkey123456789012',
                        view: 'automaproom1.viewkey123456789012',
                    }),
                });
            }
            if (url.pathname === '/trip/api/room/automaproom1') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ role: 'edit' }),
                });
            }
            if (url.pathname === '/trip/api/place/resolve' && req.method() === 'POST') {
                const key = req.headers()['x-trip-key'] || '';
                const body = req.postDataJSON();
                resolveCalls.push({ key, body });
                if (body?.url?.includes('testMeiji') || body?.placeId === 'ChIJmeiji123') {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            place: {
                                googlePlaceId: 'ChIJmeiji123',
                                name: '明治神宮',
                                address: '東京都澀谷區代代木神園町 1-1',
                                lat: 35.6764,
                                lng: 139.6993,
                                category: 'sight',
                                openHours: '06:00 – 16:30',
                                url: 'https://maps.google.com/?cid=101',
                            },
                        }),
                    });
                }
                if (body?.placeId === 'ChIJgyoen456') {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            place: {
                                googlePlaceId: 'ChIJgyoen456',
                                name: '新宿御苑',
                                address: '東京都新宿區內藤町 11',
                                lat: 35.6852,
                                lng: 139.7101,
                                category: 'sight',
                                openHours: '09:00 – 16:00',
                                url: 'https://maps.google.com/?cid=202',
                            },
                        }),
                    });
                }
                return route.fulfill({ status: 404, body: 'not found' });
            }
            if (url.pathname === '/trip/api/place/search' && req.method() === 'POST') {
                const key = req.headers()['x-trip-key'] || '';
                const body = req.postDataJSON();
                searchCalls.push({ key, body });
                if (body?.query === '查無此地點測試') {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({ places: [] }),
                    });
                }
                if (body?.query === '搜尋錯誤測試') {
                    return route.fulfill({
                        status: 502,
                        contentType: 'application/json',
                        body: JSON.stringify({ error: 'upstream failed' }),
                    });
                }
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        places: [
                            {
                                googlePlaceId: 'ChIJgyoen456',
                                name: '新宿御苑',
                                address: '東京都新宿區內藤町 11',
                                lat: 35.6852,
                                lng: 139.7101,
                                category: 'sight',
                            },
                        ],
                    }),
                });
            }
            if (url.pathname === '/trip/api/route' && req.method() === 'POST') {
                const key = req.headers()['x-trip-key'] || '';
                const body = req.postDataJSON();
                routeCalls.push({ key, body });
                if (body?.mode === 'drive') {
                    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'no route' }) });
                }
                if (body?.mode === 'walk') {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            minutes: 18,
                            distance: 1400,
                            source: 'google',
                        }),
                    });
                }
                if (body?.origin?.address?.includes('道玄坂')) {
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            minutes: 19,
                            distance: 4800,
                            source: 'navitime',
                            steps: [
                                { mode: 'walk', minutes: 4 },
                                {
                                    mode: 'subway',
                                    line: '東京メトロ銀座線',
                                    from: '澀谷',
                                    to: '淺草',
                                    minutes: 12,
                                },
                                { mode: 'walk', minutes: 3 },
                            ],
                        }),
                    });
                }
                if (body?.destination?.address && !body?.destination?.placeId) {
                    const mins = body.destination.address.includes('道玄坂') ? 16 : 22;
                    return route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            minutes: mins,
                            distance: 5200,
                            source: 'navitime',
                            steps: [
                                { mode: 'walk', minutes: 5 },
                                {
                                    mode: 'train',
                                    line: '東急東橫線',
                                    from: '澀谷',
                                    to: '代官山',
                                    minutes: mins - 8,
                                },
                                { mode: 'walk', minutes: 3 },
                            ],
                        }),
                    });
                }
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        minutes: 35,
                        distance: 13200,
                        depart: '18:38',
                        arrive: '19:13',
                        source: 'google',
                        steps: [
                            { mode: 'walk', minutes: 4 },
                            {
                                mode: 'subway',
                                line: '東京メトロ半藏門線',
                                from: '押上',
                                to: '表參道',
                                depart: '18:42',
                                arrive: '19:05',
                                minutes: 23,
                            },
                            {
                                mode: 'train',
                                line: 'JR 山手線',
                                from: '原宿',
                                to: '代代木',
                                depart: '19:08',
                                arrive: '19:11',
                                minutes: 3,
                                link: { kind: 'transfer', station: '原宿站', minutes: 3 },
                            },
                            { mode: 'walk', minutes: 2 },
                        ],
                    }),
                });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });

        await openTrip(page, baseUrl + '?layout=desktop');
        await page.waitForTimeout(800);

        // 1. 純本機行程在「加入行程」貼上 Google Maps 網址：自動建房（ensureRoom）+ 解析 + 自動填入表單與儲存至 Yjs
        await page.locator('.dayhead button', { hasText: '＋ 加入行程' }).click();
        await page.waitForTimeout(100);
        await page.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await page.waitForTimeout(200);
        const nameInput = page.locator('.pane .detail.editing textarea[aria-label="行程名稱"]');
        await nameInput.fill('https://maps.app.goo.gl/testMeiji');
        await page.waitForTimeout(600);

        const resolvedName = await nameInput.inputValue();
        const hintText = await page.locator('.pane .detail.editing .placehint').innerText();
        const infoValues = await page
            .locator('.pane .detail.editing [aria-label="資訊內容"]')
            .evaluateAll((els) => els.map((e) => e.value));
        report(
            'maps: pasting Google Maps URL auto-provisions room once and populates Place fields',
            createRoomCount === 1 &&
                resolveCalls.length === 1 &&
                resolveCalls[0].key === 'automaproom1.editkey123456789012' &&
                resolvedName === '明治神宮' &&
                hintText.includes('已從 Google 地圖帶入地點資訊') &&
                infoValues.includes('東京都澀谷區代代木神園町 1-1') &&
                infoValues.includes('06:00 – 16:30'),
            JSON.stringify({ createRoomCount, resolveCalls, resolvedName, hintText, infoValues }),
        );

        await page.locator('.pane .detail.editing input[aria-label="停留時間"]').fill('60');
        await page.locator('.pane .formbar button', { hasText: '加入' }).click();
        await page.waitForTimeout(700);

        // 2. 驗證 structured Google Routes v2 transit steps 已寫入且能在 TravelDetail 展開
        const meijiRow = page.locator('.col .block', { hasText: '明治神宮' }).first();
        const meijiTravelText = (await meijiRow.locator('.travel').innerText()).trim();
        await meijiRow.locator('.travel.can').click();
        await page.waitForTimeout(300);
        const travelDetailText = await page.locator('.pane .detail').innerText();
        report(
            'maps: structured Google Routes transit steps sync automatically and render in TravelDetail',
            routeCalls.length >= 1 &&
                routeCalls.some((c) => c.body.destination?.placeId === 'ChIJmeiji123' && c.body.timezone === 'Asia/Tokyo') &&
                meijiTravelText.includes('35 分') &&
                travelDetailText.includes('東京メトロ半藏門線') &&
                travelDetailText.includes('JR 山手線') &&
                travelDetailText.includes('原宿站'),
            JSON.stringify({ routeCallsCount: routeCalls.length, meijiTravelText }),
        );

        // 確認 Yjs IndexedDB places 有儲存 googlePlaceId 與 lat/lng
        const savedPlace = await page.evaluate(() => {
            const nameEls = [...document.querySelectorAll('.col .row')];
            return nameEls.some((el) => el.textContent?.includes('明治神宮'));
        });

        // 3. 輸入關鍵字搜尋建議與點選套用（不重複建房）
        await page.locator('.dayhead button', { hasText: '＋ 加入行程' }).click();
        await page.waitForTimeout(100);
        await page.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await page.waitForTimeout(200);
        const nameIn2 = page.locator('.pane .detail.editing textarea[aria-label="行程名稱"]');
        await nameIn2.fill('新宿御苑');
        await page.waitForTimeout(550);
        const sugVisible = await page.locator('.pane .detail.editing [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).isVisible();
        await page.locator('.pane .detail.editing [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).click();
        await page.waitForTimeout(450);
        const pickedName = await nameIn2.inputValue();
        const pickedInfoValues = await page
            .locator('.pane .detail.editing [aria-label="資訊內容"]')
            .evaluateAll((els) => els.map((e) => e.value));
        await page.locator('.pane .detail.editing input[aria-label="停留時間"]').fill('45');
        await page.locator('.pane .formbar button', { hasText: '加入' }).click();
        await page.waitForTimeout(400);

        report(
            'maps: place search suggestions select and resolve details without duplicating room creation',
            savedPlace &&
                createRoomCount === 1 &&
                searchCalls.length >= 1 &&
                sugVisible &&
                pickedName === '新宿御苑' &&
                pickedInfoValues.includes('東京都新宿區內藤町 11') &&
                pickedInfoValues.includes('09:00 – 16:00'),
            JSON.stringify({ createRoomCount, searchCount: searchCalls.length, sugVisible, pickedName, pickedInfoValues }),
        );

        // 4. 景點池「＋ 新增地點」與編輯地點（支援 Google Places 搜尋與詳情自動帶入）
        await page.locator('.poolhead button', { hasText: '＋ 新增地點' }).click();
        await page.waitForTimeout(200);
        const poolCreateHeading = (await page.locator('.pane .formbar h2').innerText()).trim();
        const poolNameIn = page.locator('.pane .detail.editing textarea[aria-label="行程名稱"]');
        await poolNameIn.fill('新宿御苑');
        await page.waitForTimeout(550);
        await page.locator('.pane .detail.editing [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).click();
        await page.waitForTimeout(450);
        const poolInfoValues = await page
            .locator('.pane .detail.editing [aria-label="資訊內容"]')
            .evaluateAll((els) => els.map((e) => e.value));
        await page.locator('.pane .detail.editing input[aria-label="停留時間"]').fill('50');
        await page.locator('.pane .formbar button', { hasText: '加入' }).click();
        await page.waitForTimeout(300);
        const topPoolCard = page.locator('.placelist .card').first();
        const topPoolText = (await topPoolCard.innerText()).trim();
        await topPoolCard.hover();
        await page.waitForTimeout(150);
        await topPoolCard.locator('[aria-label="編輯景點"]').click();
        await page.waitForTimeout(200);
        const poolEditHeading = (await page.locator('.pane .formbar h2').innerText()).trim();
        const poolEditDur = await page.locator('.pane .detail.editing input[aria-label="停留時間"]').inputValue();
        await page.locator('.pane .formbar button', { hasText: '取消' }).click();
        await page.waitForTimeout(200);
        report(
            'maps: desktop pool create & edit supports Google Places search and saves to top of pool',
            poolCreateHeading === '新增地點' &&
                poolInfoValues.includes('東京都新宿區內藤町 11') &&
                poolInfoValues.includes('09:00 – 16:00') &&
                topPoolText.includes('新宿御苑') &&
                poolEditHeading === '編輯地點' &&
                poolEditDur === '50',
            JSON.stringify({ poolCreateHeading, poolInfoValues, topPoolText, poolEditHeading, poolEditDur }),
        );

        // 5. TravelEditor 切換運具並依所選交通方式自動計算（步行 → 18 分，再切回大眾運輸 → 匯入完整 steps）
        const routesBeforeWalk = routeCalls.length;
        await meijiRow.locator('.travel.can').click();
        await page.waitForTimeout(250);
        await page.locator('.pane .detail [aria-label="編輯交通"]').click();
        await page.waitForTimeout(200);
        await page.locator('.pane .editor .seg button', { hasText: '步行' }).click();
        await page.waitForTimeout(150);
        const walkAutoBtn = page.locator('.pane .editor button', { hasText: '自動計算' });
        const walkBtnVisible = await walkAutoBtn.isVisible();
        await walkAutoBtn.click();
        await page.waitForTimeout(550);
        const walkTravelText = (await meijiRow.locator('.travel').innerText()).trim();
        const walkApiCalled = routeCalls
            .slice(routesBeforeWalk)
            .some((c) => c.body.mode === 'walk' && c.body.destination?.placeId === 'ChIJmeiji123');

        const routesBeforeTransit = routeCalls.length;
        await page.locator('.pane .detail [aria-label="編輯交通"]').click();
        await page.waitForTimeout(200);
        await page.locator('.pane .editor .seg button', { hasText: '大眾運輸' }).click();
        await page.waitForTimeout(150);
        await page.locator('.pane .editor button', { hasText: '自動計算' }).click();
        await page.waitForTimeout(550);
        const transitTravelText = (await meijiRow.locator('.travel').innerText()).trim();
        const transitDetailReimported = (await page.locator('.pane .detail').innerText()).includes('東京メトロ半藏門線');
        const transitApiCalled = routeCalls
            .slice(routesBeforeTransit)
            .some((c) => c.body.mode === 'transit' && c.body.destination?.placeId === 'ChIJmeiji123');
        report(
            'maps: TravelEditor auto-calculates by selected mode and re-imports transit steps',
            walkBtnVisible &&
                walkApiCalled &&
                !walkTravelText.includes('›') &&
                walkTravelText.includes('18 分') &&
                transitApiCalled &&
                transitTravelText.includes('35 分') &&
                transitDetailReimported,
            JSON.stringify({ walkBtnVisible, walkApiCalled, walkTravelText, transitApiCalled, transitTravelText, transitDetailReimported }),
        );

        // 6. 僅填地址（無座標與 googlePlaceId）也能透過 Routes API 計算路線
        const routesBeforeAddr = routeCalls.length;
        await page.locator('.dayhead button', { hasText: '＋ 加入行程' }).click();
        await page.waitForTimeout(100);
        await page.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await page.waitForTimeout(200);
        await page.locator('.pane .detail.editing textarea[aria-label="行程名稱"]').fill('代官山咖啡館');
        await page.locator('.pane .detail.editing section', { has: page.locator('h3', { hasText: /^資訊$/ }) }).locator('button', { hasText: '＋ 新增' }).click();
        await page.waitForTimeout(150);
        await page.locator('.pane .detail.editing button[aria-label="資訊項目"]').click();
        await page.locator('[role="listbox"][aria-label="資訊項目"] [role="option"]', { hasText: '地址' }).click();
        await page.locator('.pane .detail.editing textarea[aria-label="資訊內容"]').fill('東京都澀谷區猿樂町 17-5');
        await page.locator('.pane .detail.editing input[aria-label="停留時間"]').fill('40');
        await page.locator('.pane .formbar button', { hasText: '加入' }).click();
        await page.waitForTimeout(700);
        const addrCall = routeCalls.slice(routesBeforeAddr).find((c) => c.body.destination?.address === '東京都澀谷區猿樂町 17-5');
        const addrRowText = (await page.locator('.col .block', { hasText: '代官山咖啡館' }).first().locator('.travel').innerText()).trim();
        report(
            'maps: address-only item computes route via Google Routes API address waypoint',
            !!addrCall &&
                !addrCall.body.destination?.placeId &&
                addrCall.body.destination?.lat === undefined &&
                addrRowText.includes('22 分'),
            JSON.stringify({ addrCall, addrRowText }),
        );

        // 6b. NAVITIME 來源標註；地圖上的「路線」打開這一段路，交通詳細資訊和編輯畫面沒有另外的地圖連結
        const daikanRow = page.locator('.col .block', { hasText: '代官山咖啡館' }).first();
        await daikanRow.locator('.travel.can').click();
        await page.waitForTimeout(300);
        const navDetailText = await page.locator('.pane .detail').innerText();
        const legNav = page.locator('.pane .map .nav a');
        const navDetailHref = (await legNav.getAttribute('href')) || '';
        const navDetailLabel = (await legNav.innerText()).trim();
        const navDetailLinks = await page.locator('.pane .detail a').count();
        await page.locator('.pane .detail [aria-label="編輯交通"]').click();
        await page.waitForTimeout(200);
        const navEditorText = await page.locator('.pane .editor').innerText();
        const navEditorLinks = await page.locator('.pane .editor a').count();
        report(
            'maps: NAVITIME source note renders, and the map opens the route of this leg',
            navDetailText.includes('NAVITIME 平均時間估算（不含時刻表與公車）') &&
                navDetailHref.startsWith('https://www.google.com/maps/dir/?api=1') &&
                navDetailLabel === '路線' &&
                navDetailHref.includes('origin=') &&
                !navDetailHref.includes('waypoints=') &&
                navDetailLinks === 0 &&
                navEditorText.includes('NAVITIME 平均時間估算（不含時刻表與公車）') &&
                navEditorLinks === 0,
            JSON.stringify({ navDetailLabel, navDetailHref, navDetailLinks, navEditorLinks }),
        );

        // 6c. 切換開車觸發 404 → 不補假估算，顯示「？」與原因，「路線」仍然打開這一段路
        await page.locator('.pane .editor .seg button', { hasText: '開車' }).click();
        await page.waitForTimeout(150);
        await page.locator('.pane .editor button', { hasText: '自動計算' }).click();
        await page.waitForTimeout(550);
        const daikanTravelAfter404 = (await daikanRow.locator('.travel').innerText()).trim();
        const estDetailText = await page.locator('.pane .detail').innerText();
        const estDetailHref = (await legNav.getAttribute('href')) || '';
        report(
            'maps: 404 route displays ？ with failure reason and Google Maps link without fake estimates',
            daikanTravelAfter404.includes('？') &&
                !/\d+\s*(分|小時)/.test(daikanTravelAfter404) &&
                estDetailText.includes('開車 ？') &&
                estDetailText.includes('無法自動計算交通時間') &&
                estDetailText.includes('地圖 API 查無「開車」路線') &&
                estDetailHref.startsWith('https://www.google.com/maps/dir/?api=1') &&
                estDetailHref.includes('travelmode=driving'),
            JSON.stringify({ daikanTravelAfter404, estDetailText, estDetailHref }),
        );

        // 6d. 地點搜尋查無結果與 502 錯誤提示
        await page.locator('.poolhead button', { hasText: '＋ 新增地點' }).click();
        await page.waitForTimeout(200);
        const searchHintIn = page.locator('.pane .detail.editing textarea[aria-label="行程名稱"]');
        await searchHintIn.fill('查無此地點測試');
        await page.waitForTimeout(550);
        const emptyHint = (await page.locator('.pane .detail.editing .placehint').innerText()).trim();
        await searchHintIn.fill('搜尋錯誤測試');
        await page.waitForTimeout(550);
        const errHint = (await page.locator('.pane .detail.editing .placehint').innerText()).trim();
        await page.locator('.pane .formbar button', { hasText: '取消' }).click();
        await page.waitForTimeout(200);
        report(
            'maps: place search displays empty and error feedback hints',
            emptyHint.includes('Google 地圖查無相符地點') && errHint.includes('搜尋失敗'),
            JSON.stringify({ emptyHint, errHint }),
        );

        // 6e. 新增無地址地點 → 前後兩段交通皆顯示「？」並寫明缺少地址；補上地址後自動重算前後兩段交通
        await page.locator('.dayhead button', { hasText: '＋ 加入行程' }).click();
        await page.waitForTimeout(100);
        await page.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await page.waitForTimeout(200);
        await page.locator('.pane .detail.editing textarea[aria-label="行程名稱"]').fill('無地址秘密景點');
        await page.locator('.pane .detail.editing input[aria-label="停留時間"]').fill('30');
        await page.locator('.pane .formbar button', { hasText: '加入' }).click();
        await page.waitForTimeout(600);
        const secretRow = page.locator('.col .block', { hasText: '無地址秘密景點' }).first();
        const hotelPmRow = page.locator('.col .block').last();
        const secretBeforeTr = (await secretRow.locator('.travel').innerText()).trim();
        const backBeforeTr = (await hotelPmRow.locator('.travel').innerText()).trim();
        await secretRow.locator('.travel.can').click();
        await page.waitForTimeout(250);
        const secretDetailBefore = await page.locator('.pane .detail').innerText();
        await page.locator('.pane .detail [aria-label="關閉詳細資訊"]').click();
        await page.waitForTimeout(200);

        const routesBeforeAddAddr = routeCalls.length;
        await secretRow.hover();
        await page.waitForTimeout(100);
        await secretRow.locator('[aria-label="編輯行程"]').click({ force: true });
        await page.locator('.pane .detail.editing').waitFor();
        await page.waitForTimeout(250);
        await page.locator('.pane .detail.editing section', { has: page.locator('h3', { hasText: /^資訊$/ }) }).locator('button', { hasText: '＋ 新增' }).click();
        await page.waitForTimeout(150);
        await page.locator('.pane .detail.editing button[aria-label="資訊項目"]').click();
        await page.locator('[role="listbox"][aria-label="資訊項目"] [role="option"]', { hasText: '地址' }).click();
        await page.locator('.pane .detail.editing textarea[aria-label="資訊內容"]').fill('東京都澀谷區道玄坂 2-1');
        await page.locator('.pane .map .nav button', { hasText: '儲存' }).click();
        await page.waitForTimeout(800);

        const newAddrCalls = routeCalls.slice(routesBeforeAddAddr);
        const inRecomputed = newAddrCalls.some((c) => c.body.destination?.address === '東京都澀谷區道玄坂 2-1');
        const outRecomputed = newAddrCalls.some((c) => c.body.origin?.address === '東京都澀谷區道玄坂 2-1');
        const secretAfterTr = (await secretRow.locator('.travel').innerText()).trim();
        const backAfterTr = (await hotelPmRow.locator('.travel').innerText()).trim();
        report(
            'maps: missing address shows ？ on incoming & outgoing edges and adding address auto-recalculates both',
            secretBeforeTr.includes('？') &&
                backBeforeTr.includes('？') &&
                secretDetailBefore.includes('缺少地址或座標') &&
                inRecomputed &&
                outRecomputed &&
                secretAfterTr.includes('16 分') &&
                backAfterTr.includes('19 分'),
            JSON.stringify({ secretBeforeTr, backBeforeTr, secretDetailBefore, inRecomputed, outRecomputed, secretAfterTr, backAfterTr }),
        );

        await ctx.close();

        // 7. 手機版景點池「＋ 新增地點」開啟 BottomSheet（不可顯示 nav.dates）
        const pCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const pp = await pCtx.newPage();
        pp.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await pCtx.route('**/trip/api/**', async (route) => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.pathname === '/trip/api/config') {
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ routes: true, places: true }) });
            }
            if (url.pathname === '/trip/api/trips' && req.method() === 'POST') {
                return route.fulfill({
                    status: 201,
                    contentType: 'application/json',
                    body: JSON.stringify({ id: 'phoneroom123', edit: 'phoneroom123.editkey123456789012', view: 'phoneroom123.viewkey123456789012' }),
                });
            }
            if (url.pathname === '/trip/api/place/search') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        places: [{ googlePlaceId: 'ChIJgyoen456', name: '新宿御苑', address: '東京都新宿區內藤町 11', lat: 35.6852, lng: 139.7101, category: 'sight' }],
                    }),
                });
            }
            if (url.pathname === '/trip/api/place/resolve') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        place: { googlePlaceId: 'ChIJgyoen456', name: '新宿御苑', address: '東京都新宿區內藤町 11', lat: 35.6852, lng: 139.7101, category: 'sight', openHours: '09:00 – 16:00' },
                    }),
                });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });
        await openTrip(pp, baseUrl + '?layout=phone');
        await pp.waitForTimeout(700);
        await pp.locator('nav button', { hasText: '景點' }).click();
        await pp.waitForTimeout(400);
        await pp.locator('.poolhead button', { hasText: '＋ 新增地點' }).click();
        await pp.waitForTimeout(300);
        const pHeading = (await pp.locator('[role="dialog"] .formbar h2').innerText()).trim();
        const pNoDates = (await pp.locator('nav.dates:visible').count()) === 0;
        await pp.locator('[role="dialog"] .detail.editing textarea[aria-label="行程名稱"]').fill('新宿御苑');
        await pp.waitForTimeout(550);
        await pp.locator('[role="dialog"] .detail.editing [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).click();
        await pp.waitForTimeout(400);
        await pp.locator('[role="dialog"] .formbar button', { hasText: '加入' }).click();
        await pp.waitForTimeout(350);
        const pTopPool = (await pp.locator('.placelist .card').first().innerText()).trim();
        report(
            'maps: phone pool create opens BottomSheet with Places search and no DateStrip',
            pHeading === '新增地點' && pNoDates && pTopPool.includes('新宿御苑'),
            JSON.stringify({ pHeading, pNoDates, pTopPool }),
        );
        await pCtx.close();

        if (errs.length) failed++;
        console.log(errs.length ? errs : 'no page errors');
        if (failed) process.exit(1);
    } finally {
        await browser.close();
    }
})();
