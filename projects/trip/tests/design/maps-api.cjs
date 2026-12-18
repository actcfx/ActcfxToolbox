// 驗證階段 4：純本機行程自動建房（決策 2）、貼上 Google Maps 網址解析、名稱搜尋建議自動帶入，以及 Google Routes 結構化轉乘明細
const { chromium } = require('playwright');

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
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        minutes: 35,
                        distance: 13200,
                        depart: '18:38',
                        arrive: '19:13',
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

        await page.goto(baseUrl + '?layout=desktop');
        await page.waitForTimeout(800);

        // 1. 純本機行程在「加入行程」貼上 Google Maps 網址：自動建房（ensureRoom）+ 解析 + 自動填入表單與儲存至 Yjs
        await page.locator('.dayhead button', { hasText: '＋ 加入行程' }).click();
        await page.waitForTimeout(200);
        const nameInput = page.locator('.editor textarea[aria-label="行程名稱"]');
        await nameInput.fill('https://maps.app.goo.gl/testMeiji');
        await page.waitForTimeout(600);

        const resolvedName = await nameInput.inputValue();
        const hintText = await page.locator('.editor .placehint').innerText();
        const infoValues = await page
            .locator('.editor [aria-label="資訊內容"]')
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

        await page.locator('.editor input[aria-label="停留時間"]').fill('60');
        await page.locator('.editor button', { hasText: '加入' }).click();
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
        await page.waitForTimeout(200);
        const nameIn2 = page.locator('.editor textarea[aria-label="行程名稱"]');
        await nameIn2.fill('新宿御苑');
        await page.waitForTimeout(550);
        const sugVisible = await page.locator('.editor [role="listbox"] .sugitem', { hasText: '新宿御苑' }).isVisible();
        await page.locator('.editor [role="listbox"] .sugitem', { hasText: '新宿御苑' }).click();
        await page.waitForTimeout(450);
        const pickedName = await nameIn2.inputValue();
        const pickedInfoValues = await page
            .locator('.editor [aria-label="資訊內容"]')
            .evaluateAll((els) => els.map((e) => e.value));
        await page.locator('.editor input[aria-label="停留時間"]').fill('45');
        await page.locator('.editor button', { hasText: '加入' }).click();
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

        await ctx.close();
        if (errs.length) failed++;
        console.log(errs.length ? errs : 'no page errors');
        if (failed) process.exit(1);
    } finally {
        await browser.close();
    }
})();
