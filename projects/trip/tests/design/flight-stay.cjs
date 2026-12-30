// 驗證交通班次（班機、新幹線、三種顯示模式、跨日投影）與飯店新增流程與原地編輯（電腦與手機）：
// 三選項「＋ 加入行程」選單（行程 / 交通班次 / 飯店）、離線機場代碼與建議搜尋、同日雙卡片與點擊連接交通列、跨日 D1→D2 投影與從 D2 編輯、
// 新幹線鐵道欄位與座位、班機原地檢視／編輯／驗證／切換顯示模式、新增多日飯店、以及透過「住宿管理」檢視／編輯／刪除飯店
const { chromium } = require('playwright');
const confirmDelete = require('./lib/confirm.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const [, , baseUrl, outDir] = process.argv;
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };
    const shot = async (page, file) => {
        if (outDir) await page.screenshot({ path: `${outDir}/${file}` });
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
        await page.locator('.dayhead button, .day-pane > .fa button', { hasText: '＋ 加入行程' }).first().click();
        await page.waitForTimeout(120);
        const menu = page.locator('[role="menu"][aria-label="新增項目"]');
        await menu.waitFor({ state: 'visible', timeout: 3000 });
        if (optionLabel) {
            await menu.locator('[role="menuitem"]', { hasText: optionLabel }).click();
            await page.waitForTimeout(250);
        }
        return menu;
    }

    async function pickSelect(page, scope, ariaLabel, optionText) {
        await scope.locator(`button[aria-label="${ariaLabel}"]`).click();
        await page.waitForTimeout(100);
        await page.locator(`[role="listbox"][aria-label="${ariaLabel}"] [role="option"]`, { hasText: optionText }).first().click();
        await page.waitForTimeout(150);
    }

    const focusedInView = (loc) =>
        loc.evaluate((el) => {
            const box = el.closest('.tf');
            const hint = box?.querySelector('.hint');
            const seen = (node) => {
                if (!node) return false;
                const r = node.getBoundingClientRect();
                const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return !!top && (node === top || node.contains(top) || box.contains(top));
            };
            return [document.activeElement === el, seen(el), seen(hint)];
        });

    try {
        // 1. 電腦版
        const dCtx = await browser.newContext({ viewport: { width: 1500, height: 960 }, colorScheme: 'light' });
        const dp = await dCtx.newPage();
        dp.on('pageerror', (e) => errs.push('desktop: ' + e.message));
        await mockApi(dCtx);
        await openTrip(dp, baseUrl + '?layout=desktop');
        await dp.waitForTimeout(800);

        // 1a. 檢查三選項選單內容
        const menu = await openAddMenu(dp);
        const menuLabels = await menu.locator('[role="menuitem"]').allInnerTexts();
        report(
            'desktop: add button opens 3-option menu (行程 / 交通班次 / 飯店)',
            menuLabels.map((s) => s.trim()).join(',') === '行程,交通班次,飯店',
            JSON.stringify(menuLabels),
        );

        // 1b. 新增降落班機（離線機場搜尋羽田）與出發班機（直接輸入 TSA）
        await menu.locator('[role="menuitem"]', { hasText: '交通班次' }).click();
        await dp.waitForTimeout(250);
        const flHead = (await dp.locator('.pane .formbar h2').innerText()).trim();
        const dDetail = dp.locator('.pane .detail');
        await dDetail.locator('input[aria-label="航班號碼"]').fill('JL098');
        await dDetail.locator('input[aria-label="出發機場"]').fill('TPE');
        await dDetail.locator('input[aria-label="出發機場"]').blur();
        await dDetail.locator('input[aria-label="出發航廈"]').fill('T1');
        await dDetail.locator('input[aria-label="抵達機場"]').fill('羽田');
        await dp.waitForTimeout(150);
        await dDetail.locator('[role="listbox"][aria-label="機場建議"] [role="option"]', { hasText: 'HND 羽田機場' }).click();
        await dDetail.locator('input[aria-label="抵達航廈"]').fill('T3');
        await dp.waitForTimeout(200);
        await dp.locator('.pane .formbar button[aria-label="加入"]').click();
        await dp.waitForTimeout(450);

        await openAddMenu(dp, '交通班次');
        await dDetail.locator('.seg button', { hasText: /^出發$/ }).click();
        await dDetail.locator('input[aria-label="出發機場"]').fill('tsa');
        await dDetail.locator('input[aria-label="出發機場"]').blur();
        await dp.locator('.pane .formbar button[aria-label="加入"]').click();
        await dp.waitForTimeout(450);

        const d1Blocks = await dp.locator('.col .block .name').allInnerTexts();
        const d1Text = await dp.locator('.col').innerText();
        const nrtIdx = d1Blocks.findIndex((n) => n.includes('成田機場第 2 航廈'));
        const hndIdx = d1Blocks.findIndex((n) => n.includes('羽田機場第 3 航廈'));
        const checkinIdx = d1Blocks.findIndex((n) => n.includes('入住 淺草站前飯店'));
        const skytreeIdx = d1Blocks.findIndex((n) => n.includes('東京晴空塔'));
        const tsaIdx = d1Blocks.findIndex((n) => n.includes('松山機場'));
        report(
            'desktop: transit flight create converts names/route, places arrive at top and depart at bottom',
            flHead === '新增班機' &&
                hndIdx > nrtIdx &&
                hndIdx < checkinIdx &&
                tsaIdx > skytreeIdx &&
                tsaIdx === d1Blocks.length - 2 &&
                d1Text.includes('JL098') &&
                d1Text.includes('TPE → HND'),
            JSON.stringify({ flHead, d1Blocks, nrtIdx, hndIdx, checkinIdx, skytreeIdx, tsaIdx }),
        );

        // 1c. nrt 原地檢視與編輯：確認航線文字與 endpoint nowrap、驗證阻擋、切換模式、儲存／取消回檢視
        await dp.locator('[data-drag-id="nrt"] .name:visible').last().click();
        await dp.waitForTimeout(550);
        const nrtViewText = (await dDetail.innerText()).replace(/\s+/g, ' ');
        const endpointSingleLine = await dDetail.locator('.flightmeta .endpoint').evaluateAll((els) =>
            els.every((el) => el.getClientRects().length <= 1),
        );
        await shot(dp, 'desktop-flight-view.png');
        report(
            'desktop: nrt view shows flight number and unbroken route endpoints',
            nrtViewText.includes('JX800') &&
                nrtViewText.includes('桃園機場第 1 航廈 (TPE) → 成田機場第 2 航廈 (NRT)') &&
                endpointSingleLine,
            JSON.stringify({ nrtViewText, endpointSingleLine }),
        );

        await dDetail.locator('.closebar button[aria-label="編輯"]').click();
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(450);
        const editText = (await dDetail.innerText()).replace(/\s+/g, ' ');
        const hasSeg =
            (await dDetail.locator('.seg button', { hasText: /^出發$/ }).count()) === 1 &&
            (await dDetail.locator('.seg button', { hasText: /^抵達$/ }).count()) === 1 &&
            (await dDetail.locator('.seg button', { hasText: /^都顯示$/ }).count()) === 1;
        const hasNoPoolSubBackup =
            !editText.includes('移回景點池') && !editText.includes('子行程') && !editText.includes('備案');
        const hasArriveFields =
            (await dDetail.locator('button[aria-label="運具"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="航班號碼"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="座位"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="出發機場"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="出發航廈"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="抵達機場"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="抵達航廈"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="降落時間"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="入關時間"]').count()) === 1;
        report(
            'desktop: nrt edits in place with transit fields and without pool/subs/backups',
            hasSeg && hasNoPoolSubBackup && hasArriveFields,
            JSON.stringify({ hasSeg, hasNoPoolSubBackup, hasArriveFields }),
        );

        await dDetail.locator('.editbar button[aria-label="取消"]').click();
        await dp.waitForTimeout(450);
        report(
            'desktop: canceling flight edit returns to view mode',
            (await dp.locator('.pane .detail.editing').count()) === 0 && (await dDetail.count()) === 1,
        );

        // 驗證阻擋與切換模式
        await dDetail.locator('.closebar button[aria-label="編輯"]').click();
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(400);

        const toInput = dDetail.locator('input[aria-label="抵達機場"]');
        await toInput.fill('12');
        await toInput.blur();
        await dDetail.locator('.editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);
        const badAirportFocus = await focusedInView(toInput);
        report(
            'desktop: invalid airport code blocks save and focuses field',
            (await dp.locator('.pane .detail.editing').count()) === 1 && badAirportFocus.every(Boolean),
            JSON.stringify(badAirportFocus),
        );
        await toInput.fill('NRT');
        await toInput.blur();

        const clearMinInput = dDetail.locator('input[aria-label="入關時間"]');
        await clearMinInput.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('-5');
        await clearMinInput.blur();
        await dDetail.locator('.editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);
        const badClearFocus = await focusedInView(clearMinInput);
        report(
            'desktop: invalid 入關時間 blocks save and focuses field',
            (await dp.locator('.pane .detail.editing').count()) === 1 && badClearFocus.every(Boolean),
            JSON.stringify(badClearFocus),
        );
        await clearMinInput.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('60');
        await clearMinInput.blur();

        const arrTimeInput = dDetail.locator('input[aria-label="降落時間"]');
        await arrTimeInput.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.press('Backspace');
        await arrTimeInput.blur();
        await dDetail.locator('.editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);
        const badStartFocus = await focusedInView(arrTimeInput);
        report(
            'desktop: cleared 降落時間 blocks save and focuses field',
            (await dp.locator('.pane .detail.editing').count()) === 1 && badStartFocus.every(Boolean),
            JSON.stringify(badStartFocus),
        );
        await arrTimeInput.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('1215');
        await arrTimeInput.blur();

        await dDetail.locator('.seg button', { hasText: /^出發$/ }).click();
        await dp.waitForTimeout(250);
        const hasDepartFields =
            (await dDetail.locator('input[aria-label="起飛時間"]').count()) === 1 &&
            (await dDetail.locator('input[aria-label="提前到機場"]').count()) === 1;
        report('desktop: toggling flight to 出發 swaps time and lead fields', hasDepartFields);

        await dDetail.locator('.seg button', { hasText: /^抵達$/ }).click();
        await dp.waitForTimeout(250);
        await dDetail.locator('input[aria-label="航班號碼"]').fill('JX802');
        await dDetail.locator('input[aria-label="抵達航廈"]').fill('T3');
        await dDetail.locator('.editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(450);
        const nrtAfterSave = (await dDetail.innerText()).replace(/\s+/g, ' ');
        report(
            'desktop: valid flight edit saves, updates terminal/title, and returns to view mode',
            (await dp.locator('.pane .detail.editing').count()) === 0 &&
                nrtAfterSave.includes('成田機場第 3 航廈') &&
                nrtAfterSave.includes('JX802 · 桃園機場第 1 航廈 (TPE) → 成田機場第 3 航廈 (NRT)') &&
                nrtAfterSave.includes('12:15'),
            nrtAfterSave,
        );

        // 1d. 新幹線「都顯示」同日雙卡片 + 點擊連接交通列打開詳細資訊
        await openAddMenu(dp, '交通班次');
        await pickSelect(dp, dDetail, '運具', '新幹線');
        const railHead = (await dp.locator('.pane .formbar h2').innerText()).trim();
        await dDetail.locator('.seg button', { hasText: /^都顯示$/ }).click();
        await dp.waitForTimeout(200);
        await dDetail.locator('input[aria-label="路線"]').fill('東海道新幹線');
        await dDetail.locator('input[aria-label="車種"]').fill('のぞみ');
        await dDetail.locator('input[aria-label="車次"]').fill('25');
        await dDetail.locator('input[aria-label="車廂"]').fill('7');
        await dDetail.locator('input[aria-label="座位"]').fill('12E');
        await dDetail.locator('input[aria-label="出發站"]').fill('東京站');
        await dDetail.locator('input[aria-label="出發月台"]').fill('14 號月台');
        await dDetail.locator('input[aria-label="抵達站"]').fill('京都站');
        await dDetail.locator('input[aria-label="抵達月台"]').fill('11 號月台');
        const depTimeIn = dDetail.locator('input[aria-label="發車時間"]');
        await depTimeIn.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('0900');
        await depTimeIn.blur();
        const arrTimeIn = dDetail.locator('input[aria-label="抵達時間"]');
        await arrTimeIn.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('1115');
        await arrTimeIn.blur();
        await dp.waitForTimeout(250);
        await shot(dp, 'desktop-shinkansen-edit-light.png');
        await dp.emulateMedia({ colorScheme: 'dark' });
        await dp.waitForTimeout(200);
        await shot(dp, 'desktop-shinkansen-edit-dark.png');
        await dp.emulateMedia({ colorScheme: 'light' });
        await dp.waitForTimeout(150);
        await dp.locator('.pane .formbar button[aria-label="加入"]').click();
        await dp.waitForTimeout(500);

        const railLegBtn = dp.locator('.col button.travel[title="查看班次詳細資訊"]').first();
        await railLegBtn.scrollIntoViewIfNeeded();
        await dp.waitForTimeout(200);
        await shot(dp, 'desktop-both-same-day.png');
        const d1RailText = await dp.locator('.col').innerText();
        await railLegBtn.click();
        await dp.waitForTimeout(450);
        const railViewText = (await dDetail.innerText()).replace(/\s+/g, ' ');
        report(
            'desktop: shinkansen same-day both renders dual cards and clicking transit leg bar opens detail',
            railHead === '新增新幹線' &&
                d1RailText.includes('東京站 14 號月台') &&
                d1RailText.includes('京都站 11 號月台') &&
                d1RailText.includes('7 號車 12E') &&
                d1RailText.includes('2 小時 15 分') &&
                railViewText.includes('東海道新幹線 のぞみ 25') &&
                railViewText.includes('7 號車 12E'),
            JSON.stringify({ railHead, railViewText }),
        );

        // 1e. 跨日「都顯示」（D1 23:30 → D2 03:45），切到 D2 確認投影卡片並從 D2 編輯
        await openAddMenu(dp, '交通班次');
        await dDetail.locator('.seg button', { hasText: /^都顯示$/ }).click();
        await dp.waitForTimeout(200);
        await dDetail.locator('input[aria-label="航班號碼"]').fill('MM860');
        await dDetail.locator('input[aria-label="出發機場"]').fill('TPE');
        await dDetail.locator('input[aria-label="出發機場"]').blur();
        await dDetail.locator('input[aria-label="抵達機場"]').fill('HND');
        await dDetail.locator('input[aria-label="抵達機場"]').blur();
        await pickSelect(dp, dDetail, '出發日期', 'D1');
        await pickSelect(dp, dDetail, '抵達日期', 'D2');
        const mmDep = dDetail.locator('input[aria-label="起飛時間"]');
        await mmDep.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('2330');
        await mmDep.blur();
        const mmArr = dDetail.locator('input[aria-label="降落時間"]');
        await mmArr.click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('0345');
        await mmArr.blur();
        await dp.waitForTimeout(200);
        await dp.locator('.pane .formbar button[aria-label="加入"]').click();
        await dp.waitForTimeout(500);

        await dp.locator('nav.dates button', { hasText: 'D2' }).click();
        await dp.waitForTimeout(500);
        const d2CrossText = await dp.locator('.col').innerText();
        await dp.locator('.col .block .name', { hasText: '羽田機場' }).first().click();
        await dp.waitForTimeout(450);
        await shot(dp, 'desktop-both-cross-day-d2.png');
        await dDetail.locator('.closebar button[aria-label="編輯"]').click();
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(300);
        await dDetail.locator('input[aria-label="座位"]').fill('14C');
        await dDetail.locator('.editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(450);
        const d2Blocks = await dp.locator('.col .block .name').allInnerTexts();
        const mmIdx = d2Blocks.findIndex((n) => n.includes('羽田機場'));
        const hotelAmIdx = d2Blocks.findIndex((n) => n.includes('淺草站前飯店'));
        const mmEditedView = (await dDetail.innerText()).replace(/\s+/g, ' ');
        report(
            'desktop: cross-day both projects arrival before morning hotel on D2, avoids duplicate range time, and edits from D2',
            mmIdx >= 0 &&
                mmIdx < hotelAmIdx &&
                d2CrossText.includes('羽田機場') &&
                d2CrossText.includes('MM860') &&
                d2CrossText.includes('3/1 23:30 起飛') &&
                mmEditedView.includes('3/1 23:30 → 3/2 03:45') &&
                mmEditedView.includes('飛行3 小時 15 分') &&
                !mmEditedView.includes('3/1 23:30 起飛') &&
                mmEditedView.includes('座位 14C'),
            JSON.stringify({ mmIdx, hotelAmIdx, d2CrossSnippet: d2CrossText.slice(0, 260), mmEditedView }),
        );

        // 1e-2. desktop: hotel-am / hotel-pm / 入住 in-place editing + screenshots
        await dp.locator('nav.dates button', { hasText: 'D2' }).click();
        await dp.waitForTimeout(450);
        await dp.locator('.col .block', { hasText: '出發' }).filter({ hasText: '淺草站前飯店' }).first().locator('.name').click();
        await dp.waitForTimeout(350);
        await dDetail.locator('.closebar button[aria-label="編輯"]').click();
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(350);
        const dHotelAmText = (await dDetail.innerText()).replace(/\s+/g, ' ');
        const dHotelAmNoFooter = (await dDetail.locator('.footer').count()) === 0;
        const dHotelAmHasStart = (await dDetail.locator('input[aria-label="出發時間"]').count()) === 1;
        await shot(dp, 'desktop-hotel-am-edit.png');
        await dDetail.locator('.editbar button[aria-label="取消"]').click();
        await dp.waitForTimeout(350);

        await dp.locator('.col .block', { hasText: '抵達' }).filter({ hasText: '淺草站前飯店' }).last().locator('.name').click();
        await dp.waitForTimeout(350);
        await dDetail.locator('.closebar button[aria-label="編輯"]').click();
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(350);
        const dHotelPmVal = await dDetail.locator('input[aria-label="飯店抵達時間"]').inputValue();
        const dHotelPmDisabled = await dDetail.locator('input[aria-label="飯店抵達時間"]').isDisabled();
        const dHotelPmNoFooter = (await dDetail.locator('.footer').count()) === 0;
        await dDetail.locator('.editbar button[aria-label="取消"]').click();
        await dp.waitForTimeout(350);

        await dp.locator('nav.dates button', { hasText: 'D1' }).click();
        await dp.waitForTimeout(450);
        await dp.locator('[data-drag-id="in1"] .name:visible').last().click();
        await dp.waitForTimeout(450);
        await dDetail.locator('.closebar button[aria-label="編輯"]').click();
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(350);
        const dCheckinText = (await dDetail.innerText()).replace(/\s+/g, ' ');
        const dCheckinHasDeleteOnly =
            !dCheckinText.includes('移回景點池') &&
            dCheckinText.includes('刪除行程') &&
            !dCheckinText.includes('子行程') &&
            !dCheckinText.includes('備案');
        await shot(dp, 'desktop-checkin-edit.png');
        await dDetail.locator('.editbar button[aria-label="取消"]').click();
        await dp.waitForTimeout(350);

        report(
            'desktop: hotel-am, hotel-pm, and checkin edit in place with expected fields and footer buttons',
            dHotelAmHasStart &&
                dHotelAmNoFooter &&
                !dHotelAmText.includes('子行程') &&
                !dHotelAmText.includes('備案') &&
                dHotelPmDisabled &&
                dHotelPmNoFooter &&
                dHotelPmVal.includes('自動計算') &&
                dCheckinText.includes('飯店名稱') &&
                dCheckinHasDeleteOnly,
            JSON.stringify({ dHotelAmHasStart, dHotelAmNoFooter, dHotelPmDisabled, dHotelPmNoFooter, dHotelPmVal, dCheckinHasDeleteOnly }),
        );

        // 1f. 從首頁建立空白的 3 日旅程，新增 2 晚飯店與 StaySheet 檢查
        await dp.locator('header button[aria-label="回到旅程清單"]').click();
        await dp.locator('.home button', { hasText: '新旅程' }).click();
        const form = dp.locator('[role="dialog"]');
        await form.locator('input[aria-label="旅程名稱"]').fill('京都測試三日');
        for (const [label, digits] of [['出發日期', '20270401'], ['結束日期', '20270403']]) {
            await form.locator(`input[aria-label="${label}"]`).click();
            await dp.waitForTimeout(100);
            await dp.keyboard.press('ControlOrMeta+a');
            await dp.keyboard.type(digits);
            await dp.keyboard.press('Enter');
        }
        await form.locator('button', { hasText: /^\s*建立\s*$/ }).click();
        await dp.waitForTimeout(600);

        await openAddMenu(dp, '飯店');
        const stayHead = (await dp.locator('.pane .formbar h2').innerText()).trim();
        await dp.locator('.pane .stayform textarea[aria-label="飯店名稱"]').fill('河原町');
        await dp.waitForTimeout(550);
        await dp.locator('.pane .stayform [role="listbox"] [role="option"]', { hasText: '河原町測試飯店' }).click();
        await dp.waitForTimeout(450);
        await pickSelect(dp, dp.locator('.pane .stayform'), '退房日期', 'D3');
        await dp.emulateMedia({ colorScheme: 'dark' });
        await dp.waitForTimeout(200);
        await shot(dp, 'desktop-stay-create-dark.png');
        await dp.emulateMedia({ colorScheme: 'light' });
        await dp.waitForTimeout(150);
        await dp.locator('.pane .formbar button[aria-label="加入"]').click();
        await dp.waitForTimeout(500);

        const d1StayText = await dp.locator('.col').innerText();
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
                d1StayText.includes('入住 河原町測試飯店') &&
                d1StayText.includes('抵達') &&
                d2Text.includes('出發') &&
                d2Text.includes('抵達') &&
                d3Text.includes('河原町測試飯店') &&
                d3Text.includes('辦理退房 15 分') &&
                checkoutCountD3 <= 2,
            JSON.stringify({ stayHead, checkoutCountD3 }),
        );

        await dp.locator('header button', { hasText: '更多' }).click();
        await dp.waitForTimeout(200);
        await dp.locator('.morecard', { hasText: '住宿管理' }).click();
        await dp.waitForTimeout(250);
        const stayModal = dp.locator('[data-modal="true"]');
        const listInitial = await stayModal.innerText();
        await stayModal.locator('[aria-label="編輯 河原町測試飯店"]').click();
        await dp.waitForTimeout(200);
        await shot(dp, 'desktop-staysheet-edit.png');
        const staySheetEditHasTools =
            (await stayModal.locator('.head button[aria-label="取消"]').count()) === 1 &&
            (await stayModal.locator('.head button[aria-label="儲存"]').count()) === 1 &&
            (await stayModal.locator('button', { hasText: '刪除飯店' }).count()) === 1;
        await stayModal.locator('textarea[aria-label="飯店名稱"]').fill('河原町更名飯店');
        await pickSelect(dp, stayModal, '退房日期', 'D2');
        await stayModal.locator('.head button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);
        const afterShorten = (await stayModal.innerText()) + (await dp.locator('.noticebar').innerText());
        const pageHasNoReminder = !(await stayModal.innerText()).includes('未安排住宿');

        await stayModal.locator('button', { hasText: '＋ 新增飯店' }).click();
        await dp.waitForTimeout(200);
        await stayModal.locator('textarea[aria-label="飯店名稱"]').fill('重疊測試旅館');
        await stayModal.locator('.head button[aria-label="加入"]').click();
        await dp.waitForTimeout(300);
        const afterOverlap = await dp.locator('.noticebar').innerText();

        await stayModal.locator('[aria-label="刪除 重疊測試旅館"]').click();
        const askedDesktop = await confirmDelete(dp);
        await dp.waitForTimeout(250);
        const afterDelete = await stayModal.innerText();

        await dp.locator('[role="dialog"][aria-label="住宿管理"] [aria-label="關閉"]').click();
        await dp.waitForTimeout(200);
        await dp.locator('header button', { hasText: '行程' }).first().click();
        await dp.waitForTimeout(450);
        const d3AfterShorten = await dp.locator('.col').innerText();

        report(
            'desktop: StaySheet uses DetailTools + 刪除飯店, shows nights/warnings, and updates timeline on edit/delete',
            staySheetEditHasTools &&
                askedDesktop === '刪除「重疊測試旅館」？' &&
                listInitial.includes('2 晚') &&
                afterShorten.includes('河原町更名飯店') &&
                afterShorten.includes('尚有 1 晚未安排住宿') &&
                pageHasNoReminder &&
                afterOverlap.includes('住宿日期重疊') &&
                !afterDelete.includes('重疊測試旅館') &&
                !d3AfterShorten.includes('辦理退房 15 分'),
        );
        await dCtx.close();

        // 2. 手機版（390x844）
        const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'light' });
        const mp = await mCtx.newPage();
        mp.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await mockApi(mCtx);
        await openTrip(mp, baseUrl + '?layout=phone');
        await mp.waitForTimeout(800);

        // 手機三選項選單 + 新增班機
        const pMenu = await openAddMenu(mp);
        const pMenuLabels = await pMenu.locator('[role="menuitem"]').allInnerTexts();
        await pMenu.locator('[role="menuitem"]', { hasText: '交通班次' }).click();
        await mp.waitForTimeout(250);
        const pFlHead = (await mp.locator('.sheet .formtitle').innerText()).trim();
        const pDetail = mp.locator('.sheet .detail');
        await pDetail.locator('input[aria-label="航班號碼"]').fill('JL098');
        await pDetail.locator('input[aria-label="出發機場"]').fill('TPE');
        await pDetail.locator('input[aria-label="出發機場"]').blur();
        await pDetail.locator('input[aria-label="出發航廈"]').fill('T1');
        await pDetail.locator('input[aria-label="抵達機場"]').fill('羽田');
        await mp.waitForTimeout(150);
        await pDetail.locator('[role="listbox"][aria-label="機場建議"] [role="option"]', { hasText: 'HND 羽田機場' }).click();
        await pDetail.locator('input[aria-label="抵達航廈"]').fill('T3');
        await mp.waitForTimeout(200);
        await mp.locator('.sheet .fa button', { hasText: '加入' }).click();
        await mp.waitForTimeout(450);
        const pAfterFlight = await mp.locator('.daylist').innerText();

        // 手機 nrt 原地檢視與編輯
        await mp.locator('[data-drag-id="nrt"] .name:visible').last().click();
        await mp.waitForTimeout(550);
        const pNrtView = (await pDetail.innerText()).replace(/\s+/g, ' ');
        await mp.locator('.sheet .fa button[aria-label="編輯"]').click();
        await mp.locator('.sheet .detail.editing').waitFor();
        await mp.waitForTimeout(400);

        const pToInput = pDetail.locator('input[aria-label="抵達機場"]');
        await pToInput.fill('12');
        await pToInput.blur();
        await mp.locator('.sheet .fa button', { hasText: '儲存' }).click();
        await mp.waitForTimeout(300);
        const pBlocked = (await mp.locator('.sheet .detail.editing').count()) === 1;
        await pToInput.fill('NRT');
        await pToInput.blur();
        await pDetail.locator('.seg button', { hasText: /^出發$/ }).click();
        await mp.waitForTimeout(200);
        const pHasDepart =
            (await pDetail.locator('input[aria-label="起飛時間"]').count()) === 1 &&
            (await pDetail.locator('input[aria-label="提前到機場"]').count()) === 1;
        await pDetail.locator('.seg button', { hasText: /^抵達$/ }).click();
        await mp.waitForTimeout(200);
        await pDetail.locator('input[aria-label="航班號碼"]').fill('JX804');
        await mp.locator('.sheet .fa button', { hasText: '儲存' }).click();
        await mp.waitForTimeout(450);
        const pAfterSave = (await pDetail.innerText()).replace(/\s+/g, ' ');
        await mp.locator('.sheet .fa button[aria-label="編輯"]').click();
        await mp.locator('.sheet .detail.editing').waitFor();
        await mp.waitForTimeout(350);
        await mp.locator('.sheet .fa button', { hasText: '取消' }).click();
        await mp.waitForTimeout(350);
        const pAfterCancel = (await mp.locator('.sheet .detail.editing').count()) === 0 && (await pDetail.count()) === 1;
        await mp.locator('.sheet').evaluate(() => {
            const btn = document.querySelector('[role="dialog"] button[aria-label="關閉"]') || document.querySelector('.scrim');
            if (btn) btn.click();
        });
        await mp.waitForTimeout(350);

        report(
            'phone: nrt in-place view/edit validates, toggles arrive/depart, saves, and cancels back to view',
            pMenuLabels.map((s) => s.trim()).join(',') === '行程,交通班次,飯店' &&
                pNrtView.includes('JX800') &&
                pNrtView.includes('桃園機場第 1 航廈 (TPE) → 成田機場第 2 航廈 (NRT)') &&
                pBlocked &&
                pHasDepart &&
                pAfterSave.includes('JX804') &&
                pAfterCancel,
            JSON.stringify({ pMenuLabels, pBlocked, pHasDepart, pAfterCancel }),
        );

        // 手機新增同日新幹線「都顯示」並截圖深色編輯表單與雙卡片
        await openAddMenu(mp, '交通班次');
        await pickSelect(mp, pDetail, '運具', '新幹線');
        await pDetail.locator('.seg button', { hasText: /^都顯示$/ }).click();
        await mp.waitForTimeout(200);
        await pDetail.locator('input[aria-label="路線"]').fill('東海道新幹線');
        await pDetail.locator('input[aria-label="車種"]').fill('のぞみ');
        await pDetail.locator('input[aria-label="車次"]').fill('25');
        await pDetail.locator('input[aria-label="車廂"]').fill('7');
        await pDetail.locator('input[aria-label="座位"]').fill('12E');
        await pDetail.locator('input[aria-label="出發站"]').fill('東京站');
        await pDetail.locator('input[aria-label="抵達站"]').fill('京都站');
        const pDepIn = pDetail.locator('input[aria-label="發車時間"]');
        await pDepIn.click();
        await mp.keyboard.press('Control+a');
        await mp.keyboard.type('0900');
        await pDepIn.blur();
        const pArrIn = pDetail.locator('input[aria-label="抵達時間"]');
        await pArrIn.click();
        await mp.keyboard.press('Control+a');
        await mp.keyboard.type('1115');
        await pArrIn.blur();
        await mp.emulateMedia({ colorScheme: 'dark' });
        await mp.waitForTimeout(250);
        await shot(mp, 'phone-shinkansen-edit-dark.png');
        await mp.emulateMedia({ colorScheme: 'light' });
        await mp.waitForTimeout(150);
        await mp.locator('.sheet .fa button', { hasText: '加入' }).click();
        await mp.waitForTimeout(500);

        const pRailLeg = mp.locator('.daylist button.travel[title="查看班次詳細資訊"]').first();
        await pRailLeg.scrollIntoViewIfNeeded();
        await mp.waitForTimeout(200);
        await shot(mp, 'phone-both-same-day.png');
        await pRailLeg.click();
        await mp.waitForTimeout(450);
        const pRailView = (await pDetail.innerText()).replace(/\s+/g, ' ');
        await mp.locator('.sheet').evaluate(() => {
            const btn = document.querySelector('[role="dialog"] button[aria-label="關閉"]') || document.querySelector('.scrim');
            if (btn) btn.click();
        });
        await mp.locator('.sheet').waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
        await mp.waitForTimeout(350);
        await mp.evaluate(() => window.scrollTo(0, 0));
        await mp.waitForTimeout(250);

        // 手機新增飯店 + 住宿管理刪除
        await openAddMenu(mp, '飯店');
        const pStayHead = (await mp.locator('.sheet .formtitle').innerText()).trim();
        await mp.locator('.sheet .stayform textarea[aria-label="飯店名稱"]').fill('手機測試飯店');
        await mp.emulateMedia({ colorScheme: 'dark' });
        await mp.waitForTimeout(250);
        await shot(mp, 'phone-stay-create-dark.png');
        await mp.emulateMedia({ colorScheme: 'light' });
        await mp.waitForTimeout(150);
        await mp.locator('.sheet .fa button', { hasText: '加入' }).click();
        await mp.waitForTimeout(450);
        const pAfterStay = await mp.locator('.daylist').innerText();

        // 手機 D2 hotel-am 原地編輯截圖與儲存驗證
        await mp.locator('nav.dates button', { hasText: 'D2' }).click();
        await mp.waitForTimeout(450);
        await mp.locator('.daylist .block').first().locator('.name').click();
        await mp.waitForTimeout(450);
        await mp.locator('.sheet .fa button[aria-label="編輯"]').click();
        await mp.locator('.sheet .detail.editing').waitFor();
        await mp.waitForTimeout(350);
        const pHotelAmText = (await pDetail.innerText()).replace(/\s+/g, ' ');
        const pHotelAmOk =
            pHotelAmText.includes('飯店名稱') &&
            (await pDetail.locator('input[aria-label="出發時間"]').count()) === 1 &&
            (await pDetail.locator('.footer').count()) === 0;
        await shot(mp, 'phone-hotel-am-edit.png');
        await mp.locator('.sheet .fa button', { hasText: '取消' }).click();
        await mp.waitForTimeout(300);
        await mp.locator('.sheet').evaluate(() => {
            const btn = document.querySelector('[role="dialog"] button[aria-label="關閉"]') || document.querySelector('.scrim');
            if (btn) btn.click();
        });
        await mp.locator('.sheet').waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
        await mp.waitForTimeout(300);

        await mp.locator('nav button', { hasText: '更多' }).click();
        await mp.waitForTimeout(250);
        await mp.locator('.morecard', { hasText: '住宿管理' }).click();
        await mp.waitForTimeout(300);
        const pStaySheet = await mp.locator('.sheet').innerText();
        await mp.locator('.sheet [aria-label="刪除 手機測試飯店"]').click();
        const askedPhone = await confirmDelete(mp);
        await mp.waitForTimeout(250);
        const pStaySheetAfterDel = await mp.locator('.sheet').innerText();

        report(
            'phone: add transit (flight + shinkansen both), click leg bar, hotel-am in-place, add hotel, and manage/delete stays',
            pFlHead === '新增班機' &&
                pAfterFlight.includes('羽田機場第 3 航廈') &&
                pAfterFlight.includes('JL098') &&
                pRailView.includes('東海道新幹線 のぞみ 25') &&
                pRailView.includes('7 號車 12E') &&
                pHotelAmOk &&
                pStayHead === '新增飯店' &&
                pAfterStay.includes('入住 手機測試飯店') &&
                pStaySheet.includes('手機測試飯店') &&
                askedPhone === '刪除「手機測試飯店」？' &&
                !pStaySheetAfterDel.includes('手機測試飯店'),
            JSON.stringify({ pFlHead, pStayHead, pHotelAmOk, pRailView }),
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
