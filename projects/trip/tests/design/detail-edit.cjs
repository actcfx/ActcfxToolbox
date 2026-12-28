// 原地詳細頁檢視／編輯：切換動畫、保留時間、子行程／備案原地展開、地圖路線／導航隱藏、地點搜尋與 Maps URL 解析（含手機 BottomSheet 不裁切與儲存等待）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');

(async () => {
    const [, , baseUrl, out] = process.argv;
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || !extra ? '' : '  ' + extra));
    };

    const shot = async (p, file) => {
        if (out) await p.screenshot({ path: `${out}/${file}` });
    };
    const noHorizOverflow = (p) =>
        p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

    async function mockPlaces(target, opts = {}) {
        await target.route('**/trip/api/config', (route) =>
            route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ routes: true, places: true, jpTransit: false }) }),
        );
        await target.route('**/trip/api/trips', (route) =>
            route.fulfill({
                status: 201,
                contentType: 'application/json',
                body: JSON.stringify({ id: 'detailroom1', edit: 'detailroom1.editkey123456789012', view: 'detailroom1.viewkey123456789012' }),
            }),
        );
        await target.route(/maps\.googleapis\.com/, (route) => route.abort());
        await target.route('**/trip/api/place/search', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            if ((body.query || '').includes('新宿')) {
                await route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        places: [
                            { googlePlaceId: 'gp-shinjuku', name: '新宿御苑', address: '東京都新宿區內藤町 11', lat: 35.6852, lng: 139.71, category: 'sight' },
                            { googlePlaceId: 'gp-shinjuku-2', name: '新宿西口回憶橫丁', address: '東京都新宿區西新宿 1-2', lat: 35.693, lng: 139.6995, category: 'food' },
                        ],
                    }),
                });
                return;
            }
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ places: [] }) });
        });
        await target.route('**/trip/api/place/resolve', async (route) => {
            const body = JSON.parse(route.request().postData() || '{}');
            const delay = opts.resolveDelayMs ?? 0;
            if (delay > 0) await new Promise((r) => setTimeout(r, delay));
            if (body.url && body.url.includes('fail')) {
                await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'boom' }) });
                return;
            }
            if (body.placeId === 'gp-shinjuku') {
                await route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        place: {
                            googlePlaceId: 'gp-shinjuku',
                            name: '新宿御苑',
                            address: '東京都新宿區內藤町 11',
                            openHours: '09:00–16:30',
                            lat: 35.6852,
                            lng: 139.71,
                            category: 'sight',
                        },
                    }),
                });
                return;
            }
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    place: {
                        googlePlaceId: 'gp-resolved-url',
                        name: '明治神宮',
                        address: '東京都澀谷區代代木神園町 1-1',
                        openHours: '06:00–17:00',
                        lat: 35.6764,
                        lng: 139.6993,
                        category: 'sight',
                    },
                }),
            });
        });
    }

    async function runDesktop() {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
        const p = await ctx.newPage();
        p.setDefaultTimeout(8000);
        p.on('pageerror', (e) => errs.push('desktop: ' + e.message));
        await mockPlaces(ctx, { resolveDelayMs: 280 });
        await openTrip(p, `${baseUrl}?layout=desktop`);
        await p.waitForTimeout(700);

        const navLink = p.locator('.pane .map .nav a');
        const mapToolBtns = p.locator('.pane .map .nav button');
        const detail = p.locator('.pane .detail');
        const detailBtn = (label) => detail.locator(`.closebar button[aria-label="${label}"], .editbar button[aria-label="${label}"]`);
        const readGlass = (sel) =>
            p.evaluate((s) => {
                const t = document.querySelector(s);
                const bg = t?.querySelector('.glass.bg');
                if (!t || !bg) return { ok: false, reason: 'missing' };
                const cs = getComputedStyle(bg);
                return {
                    ok: true,
                    hasGlass: t.classList.contains('glass'),
                    bgOpacity: cs.opacity,
                    backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter || '',
                };
            }, sel);

        await p.locator('.col [data-drag-id="sensoji"] .name').first().click({ position: { x: 8, y: 8 } });
        await detail.locator('h2').waitFor();
        await p.waitForTimeout(500);

        const navBefore = await navLink.count();
        report('desktop: view mode shows map nav button and no tool buttons on map', navBefore === 1 && (await mapToolBtns.count()) === 0, `nav=${navBefore}`);
        const viewChecks = await p.evaluate(() => {
            const d = document.querySelector('.pane .detail');
            const bar = d?.querySelector('.closebar');
            const h2 = d?.querySelector('h2');
            const dash = d?.querySelector('[data-keep="dash"][data-after]');
            const dur = d?.querySelector('[data-keep="duration"]');
            const btns = bar ? [...bar.querySelectorAll('button')].map((b) => b.getBoundingClientRect()) : [];
            const h2TextRects = [];
            if (h2) {
                const range = document.createRange();
                range.selectNodeContents(h2);
                h2TextRects.push(...range.getClientRects());
            }
            const titleRects = [...(d?.querySelectorAll('.title .tags .tag, .title .range') || [])].map((e) => e.getBoundingClientRect()).concat(h2TextRects);
            const overlap = btns.some((b) => titleRects.some((t) => b.left < t.right - 0.5 && b.right > t.left + 0.5 && b.top < t.bottom - 0.5 && b.bottom > t.top + 0.5));
            return {
                hasBar: !!bar,
                hasDashAfter: !!dash,
                durText: (dur?.textContent || '').replace(/\s+/g, ' ').trim(),
                overlap,
                btnLeft: btns.length ? Math.min(...btns.map((b) => b.left)) : null,
                h2Right: h2TextRects.length ? Math.max(...h2TextRects.map((t) => t.right)) : null,
            };
        });
        report('desktop: view mode renders closebar without overlapping title, data-after dash, and durText stay', viewChecks.hasBar && viewChecks.hasDashAfter && viewChecks.durText === '停留1 小時 30 分' && !viewChecks.overlap || (viewChecks.hasBar && viewChecks.hasDashAfter && viewChecks.durText.replace(/\s+/g, '') === '停留1小時30分' && !viewChecks.overlap), JSON.stringify(viewChecks));
        report('desktop: no horizontal overflow in view mode (1280px)', await noHorizOverflow(p));
        await shot(p, 'detail-edit-desktop-view-light.png');
        // 條件毛玻璃：檢視模式在頂端不顯示玻璃，捲動讓內容在後方時顯示玻璃
        const dViewGlass0 = await readGlass('.pane .detail .closebar .tools');
        await p.evaluate(() => { document.querySelector('.pane .detailscroll').scrollTop = 240; });
        await p.waitForTimeout(550);
        const dViewGlass240 = await readGlass('.pane .detail .closebar .tools');
        await shot(p, 'detail-edit-desktop-view-glass-light.png');
        await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
        await p.waitForTimeout(200);
        await shot(p, 'detail-edit-desktop-view-glass-dark.png');
        await p.evaluate(() => {
            document.documentElement.dataset.theme = 'light';
            document.querySelector('.pane .detailscroll').scrollTop = 0;
        });
        await p.waitForTimeout(550);
        console.log('DESKTOP_VIEW_GLASS', JSON.stringify({ at0: dViewGlass0, at240: dViewGlass240 }));
        report(
            'desktop: view mode glass capsule hidden at top and shown when scrolled',
            dViewGlass0.ok && !dViewGlass0.hasGlass && dViewGlass0.bgOpacity === '0' && dViewGlass240.ok && dViewGlass240.hasGlass && dViewGlass240.bgOpacity === '1' && dViewGlass240.backdropFilter.includes('blur('),
            JSON.stringify({ at0: dViewGlass0, at240: dViewGlass240 }),
        );

        // 切換原地編輯：地圖「導航」維持顯示、出現「預約」與「儲存／取消」
        await detailBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        await p.waitForTimeout(500);
        report('desktop: edit mode keeps map nav button and renders editbar in detail', (await navLink.count()) === 1 && (await detail.locator('.editbar').count()) === 1 && (await mapToolBtns.count()) === 0);
        report('desktop: no horizontal overflow in edit mode (1280px)', await noHorizOverflow(p));

        // 預約 chip 切換保留時間，高度不變且垂直置中
        const bookRowBefore = await detail.locator('.bookrow').evaluate((r) => {
            const br = r.getBoundingClientRect();
            const chip = r.querySelector('[data-keep="book"]')?.getBoundingClientRect();
            return { h: Math.round(br.height * 100) / 100, centerDiff: chip ? Math.abs((chip.top + chip.height / 2) - (br.top + br.height / 2)) : 99 };
        });
        const bookChip = detail.locator('[data-keep="book"] button', { hasText: '預約' });
        await bookChip.click();
        await p.waitForTimeout(450);
        const holdInput = detail.locator('input[aria-label="保留時間"]');
        const bookRowAfter = await detail.locator('.bookrow').evaluate((r) => {
            const br = r.getBoundingClientRect();
            const chip = r.querySelector('[data-keep="book"]')?.getBoundingClientRect();
            return { h: Math.round(br.height * 100) / 100, centerDiff: chip ? Math.abs((chip.top + chip.height / 2) - (br.top + br.height / 2)) : 99 };
        });
        report('desktop: reservation chip toggles hold field with constant height and centered button', (await holdInput.count()) === 1 && Math.abs(bookRowBefore.h - bookRowAfter.h) <= 0.5 && bookRowBefore.centerDiff <= 1 && bookRowAfter.centerDiff <= 1, JSON.stringify({ bookRowBefore, bookRowAfter }));
        await holdInput.fill('20');

        // 項目 5、6 與項目 7：info/note short SelectField 向下箭頭、選項圖示、刪除按鈕在輸入框外
        const infoLineCheck = await detail.evaluate(() => {
            const line = document.querySelector('.pane .detail section[data-keep="info"] .line');
            const fill = line?.querySelector('.fill')?.getBoundingClientRect();
            const del = line?.querySelector('.del')?.getBoundingClientRect();
            const chev = line?.querySelector('.sel.short .chev');
            return {
                hasLine: !!line,
                delOutside: !!fill && !!del && del.left >= fill.right - 0.5,
                gap: fill && del ? Math.round((del.left - fill.right) * 10) / 10 : null,
                hasChev: !!chev,
            };
        });
        report('desktop: info row has short SelectField chevron and delete button outside input', infoLineCheck.hasLine && infoLineCheck.delOutside && infoLineCheck.hasChev, JSON.stringify(infoLineCheck));
        if (infoLineCheck.hasLine) {
            await detail.locator('section[data-keep="info"] .line button[aria-label="資訊項目"]').first().click();
            await p.waitForTimeout(200);
            const menuIconCount = await p.locator('[role="listbox"][aria-label="資訊項目"] [role="option"] .optico svg').count();
            report('desktop: info kind menu shows option icons', menuIconCount > 0, `icons=${menuIconCount}`);
            await p.keyboard.press('Escape');
            await p.waitForTimeout(150);
        }

        // 捲動後 .editbar .tools 留在捲動可視區內，且條件顯示毛玻璃膠囊
        await p.evaluate(() => { document.querySelector('.pane .detailscroll').scrollTop = 0; });
        await p.waitForTimeout(550);
        const dEditGlass0 = await readGlass('.pane .detail .editbar .tools');
        await p.evaluate(() => { document.querySelector('.pane .detailscroll').scrollTop = 240; });
        await p.waitForTimeout(550);
        const dEditGlass240 = await readGlass('.pane .detail .editbar .tools');
        const stickyCheck = await p.evaluate(() => {
            const sc = document.querySelector('.pane .detailscroll');
            const tools = sc?.querySelector('.editbar .tools');
            const bar = sc?.querySelector('.editbar');
            if (!sc || !tools || !bar) return { ok: false };
            const sr = sc.getBoundingClientRect();
            const borderTop = parseFloat(getComputedStyle(sc).borderTopWidth) || 0;
            const tr = tools.getBoundingClientRect();
            const br = bar.getBoundingClientRect();
            const innerTop = sr.top + borderTop;
            const toolsTop = Math.round((tr.top - innerTop) * 10) / 10;
            const barTop = Math.round((br.top - innerTop) * 10) / 10;
            const rightGap = Math.round((sr.right - tr.right) * 10) / 10;
            return { ok: toolsTop >= -0.5 && rightGap >= 0 && barTop <= 12, toolsTop, barTop, rightGap };
        });
        console.log('DESKTOP_EDIT_GLASS', JSON.stringify({ stickyCheck, at0: dEditGlass0, at240: dEditGlass240 }));
        report('desktop: editbar tools stay inside scrollport when scrolled', stickyCheck.ok, JSON.stringify(stickyCheck));
        report(
            'desktop: edit mode glass capsule hidden at top and shown when scrolled',
            dEditGlass0.ok && !dEditGlass0.hasGlass && dEditGlass0.bgOpacity === '0' && dEditGlass240.ok && dEditGlass240.hasGlass && dEditGlass240.bgOpacity === '1' && dEditGlass240.backdropFilter.includes('blur('),
            JSON.stringify({ at0: dEditGlass0, at240: dEditGlass240 }),
        );
        await shot(p, 'detail-edit-desktop-edit-glass-light.png');
        await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
        await p.waitForTimeout(250);
        await shot(p, 'detail-edit-desktop-edit-glass-dark.png');
        await p.evaluate(() => {
            document.documentElement.dataset.theme = 'light';
            document.querySelector('.pane .detailscroll').scrollTop = 0;
        });
        await p.waitForTimeout(250);
        await shot(p, 'detail-edit-desktop-edit-light.png');

        // 深色主題截圖
        await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
        await p.waitForTimeout(250);
        await shot(p, 'detail-edit-desktop-edit-dark.png');
        await p.evaluate(() => (document.documentElement.dataset.theme = 'light'));
        await p.waitForTimeout(150);

        // 子行程／備案原地變形為 PartFields（不重複顯示卡片）+ 新增子行程自動 focus textarea
        const firstSub = detail.locator('[data-edit-part^="subs:"]').first();
        await firstSub.locator('.card').click();
        await p.waitForTimeout(350);
        const subFieldsOpen = (await firstSub.locator('.part').count()) === 1 && (await firstSub.locator('.card').count()) === 0;
        await firstSub.locator('button[aria-label="收起"]').click();
        await p.waitForTimeout(300);
        const subFieldsClosed = (await firstSub.locator('.part').count()) === 0 && (await firstSub.locator('.card').count()) === 1;
        report('desktop: sub-item morphs in place between card and PartFields', subFieldsOpen && subFieldsClosed, `${subFieldsOpen}/${subFieldsClosed}`);

        await detail.locator('[data-keep="add-subs"] button').click();
        await p.waitForTimeout(350);
        const focusedNewSub = await p.evaluate(() => {
            const el = document.activeElement;
            return !!el && el.tagName === 'TEXTAREA' && !!el.closest('[data-edit-part^="subs:"]');
        });
        report('desktop: add sub focuses new inline textarea', focusedNewSub);

        const firstBackup = detail.locator('[data-edit-part^="backups:"]').first();
        if (await firstBackup.count()) {
            await firstBackup.locator('.card').click();
            await p.waitForTimeout(300);
            const bkOpen = (await firstBackup.locator('.part').count()) === 1 && (await firstBackup.locator('.card').count()) === 0;
            await firstBackup.locator('button[aria-label="收起"]').click();
            await p.waitForTimeout(250);
            report('desktop: backup morphs in place between card and PartFields', bkOpen && (await firstBackup.locator('.part').count()) === 0 && (await firstBackup.locator('.card').count()) === 1);
        }

        // 儲存後確認保留時間與導航恢復
        await detailBtn('儲存').click();
        await p.waitForTimeout(600);
        const rangeText = (await detail.locator('.range').innerText()).replace(/\s+/g, '');
        report('desktop: view mode displays hold duration after save', rangeText.includes('保留20分'), rangeText);
        report('desktop: map nav button restored after save', (await navLink.count()) === 1);

        // 取消編輯也保留導航且不改名稱
        await detailBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        await detail.locator('textarea[aria-label="行程名稱"]').fill('臨時改名');
        await detailBtn('取消').click();
        await p.waitForTimeout(500);
        report('desktop: map nav stays visible after cancel', (await navLink.count()) === 1);
        report('desktop: cancel discards name change', (await detail.locator('h2').innerText()).trim() === '淺草寺');

        // 捲動位置回歸：多個起始 scrollTop 各做 3 輪「編輯 → 取消」（以 DOM .click() 觸發避免 Playwright 自動捲動），漂移須 <= 1px
        const desktopDriftResults = [];
        let desktopDriftOk = true;
        for (const startScroll of [10, 40, 80, 120, 200]) {
            await p.evaluate((y) => {
                const sc = document.querySelector('.pane .detailscroll');
                sc.scrollTop = y;
            }, startScroll);
            await p.waitForTimeout(150);
            const initial = await p.evaluate(() => document.querySelector('.pane .detailscroll').scrollTop);
            const cycles = [];
            for (let c = 0; c < 3; c++) {
                await p.evaluate(() => {
                    document.querySelector('.pane .detail .closebar button[aria-label="編輯"]')?.click();
                });
                await p.waitForTimeout(650);
                const mid = await p.evaluate(() => document.querySelector('.pane .detailscroll').scrollTop);
                await p.evaluate(() => {
                    document.querySelector('.pane .detail .editbar button[aria-label="取消"]')?.click();
                });
                await p.waitForTimeout(650);
                const after = await p.evaluate(() => document.querySelector('.pane .detailscroll').scrollTop);
                const drift = Math.round((after - initial) * 100) / 100;
                if (Math.abs(drift) > 1) desktopDriftOk = false;
                cycles.push({ mid, after, drift });
            }
            desktopDriftResults.push({ startScroll, initial, cycles });
        }
        console.log('DESKTOP_DRIFT', JSON.stringify(desktopDriftResults));
        report('desktop: repeated edit/cancel keeps scrollTop drift <= 1px', desktopDriftOk, JSON.stringify(desktopDriftResults));

        // 從行程卡筆型圖示直接進入編輯，取消與儲存皆回到檢視模式
        await detail.locator('[aria-label="關閉詳細資訊"]').click();
        await p.waitForTimeout(400);
        await p.locator('.col [data-drag-id="sensoji"] [aria-label="編輯行程"]').click({ force: true });
        await p.locator('.pane .detail.editing').waitFor();
        await p.waitForTimeout(400);
        await detailBtn('取消').click();
        await p.waitForTimeout(500);
        const penCancelView = (await p.locator('.pane .detail h2').count()) === 1 && (await p.locator('.pane .detail.editing').count()) === 0;
        await detail.locator('[aria-label="關閉詳細資訊"]').click();
        await p.waitForTimeout(400);
        await p.locator('.col [data-drag-id="sensoji"] [aria-label="編輯行程"]').click({ force: true });
        await p.locator('.pane .detail.editing').waitFor();
        await p.waitForTimeout(400);
        await detailBtn('儲存').click();
        await p.waitForTimeout(500);
        const penSaveView = (await p.locator('.pane .detail h2').count()) === 1 && (await p.locator('.pane .detail.editing').count()) === 0;
        report('desktop: card pen icon edit returns to view mode on both cancel and save', penCancelView && penSaveView, JSON.stringify({ penCancelView, penSaveView }));

        // 名稱欄位 Google Places 搜尋與選擇
        await detailBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        const nameIn = detail.locator('textarea[aria-label="行程名稱"]');
        await nameIn.fill('新宿');
        await p.locator('.pane .detail [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).waitFor();
        await p.locator('.pane .detail [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).click();
        await p.waitForTimeout(500);
        report('desktop: picking suggestion fills name and address', (await nameIn.inputValue()) === '新宿御苑');
        await detailBtn('儲存').click();
        await p.waitForTimeout(600);
        report('desktop: picked place saved to detail', (await detail.locator('h2').innerText()).trim() === '新宿御苑');

        // 貼上 Maps URL 後立刻按儲存（等待進行中的 resolve 完成）
        await detailBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        const urlOk = 'https://www.google.com/maps/place/Meiji/@35.6764,139.6993,15z';
        await detail.locator('textarea[aria-label="行程名稱"]').fill(urlOk);
        await detailBtn('儲存').click();
        await p.waitForTimeout(900);
        const resolvedHeading = (await detail.locator('h2').innerText()).trim();
        report('desktop: save awaits in-flight Maps URL resolve', resolvedHeading === '明治神宮', resolvedHeading);

        // Maps URL resolve 失敗時，按儲存仍保留使用者輸入的文字
        await detailBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        const urlFail = 'https://www.google.com/maps/place/fail-case/@35.0,139.0,15z';
        await detail.locator('textarea[aria-label="行程名稱"]').fill(urlFail);
        await detailBtn('儲存').click();
        await p.waitForTimeout(900);
        const failedHeading = (await detail.locator('h2').innerText()).trim();
        report('desktop: failed Maps URL resolve still saves typed text', failedHeading === urlFail, failedHeading);

        await ctx.close();
    }

    async function runPhone(width, captureMain) {
        const ctx = await browser.newContext({
            viewport: { width, height: 844 },
            isMobile: true,
            hasTouch: true,
            colorScheme: 'light',
        });
        const p = await ctx.newPage();
        p.setDefaultTimeout(8000);
        p.on('pageerror', (e) => errs.push(`phone-${width}: ` + e.message));
        await mockPlaces(ctx, { resolveDelayMs: 220 });
        await openTrip(p, `${baseUrl}?layout=phone`);
        await p.waitForTimeout(700);

        const navLink = p.locator('.sheet .map .nav a');
        const mapToolBtns = p.locator('.sheet .map .nav button');
        const detail = p.locator('.sheet .detail');
        const detailBtn = (label) => detail.locator(`.closebar button[aria-label="${label}"], .editbar button[aria-label="${label}"]`);
        const readGlass = (sel) =>
            p.evaluate((s) => {
                const t = document.querySelector(s);
                const bg = t?.querySelector('.glass.bg');
                if (!t || !bg) return { ok: false, reason: 'missing' };
                const cs = getComputedStyle(bg);
                return {
                    ok: true,
                    hasGlass: t.classList.contains('glass'),
                    bgOpacity: cs.opacity,
                    backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter || '',
                };
            }, sel);

        await p.locator('.daylist [data-drag-id="sensoji"]').click();
        await detail.locator('h2').waitFor();
        await p.waitForTimeout(550);

        if (captureMain) {
            report(`phone-${width}: view mode shows map nav button and no tool buttons on map`, (await navLink.count()) === 1 && (await mapToolBtns.count()) === 0);
            const pViewChecks = await p.evaluate(() => {
                const d = document.querySelector('.sheet .detail');
                const bar = d?.querySelector('.closebar');
                const dur = d?.querySelector('[data-keep="duration"]');
                const dash = d?.querySelector('[data-keep="dash"][data-after]');
                const btns = bar ? [...bar.querySelectorAll('button')].map((b) => b.getBoundingClientRect()) : [];
                const h2 = d?.querySelector('h2');
                const h2TextRects = [];
                if (h2) {
                    const range = document.createRange();
                    range.selectNodeContents(h2);
                    h2TextRects.push(...range.getClientRects());
                }
                const titleRects = [...(d?.querySelectorAll('.title .tags .tag, .title .range') || [])].map((e) => e.getBoundingClientRect()).concat(h2TextRects);
                const overlap = btns.some((b) => titleRects.some((t) => b.left < t.right - 0.5 && b.right > t.left + 0.5 && b.top < t.bottom - 0.5 && b.bottom > t.top + 0.5));
                return { hasBar: !!bar, hasDash: !!dash, durText: (dur?.textContent || '').replace(/\s+/g, ''), overlap };
            });
            report(`phone-${width}: view mode closebar clear, dash data-after, durText stay`, pViewChecks.hasBar && pViewChecks.hasDash && pViewChecks.durText === '停留1小時30分' && !pViewChecks.overlap, JSON.stringify(pViewChecks));
            report(`phone-${width}: no horizontal overflow in view mode`, await noHorizOverflow(p));
            await shot(p, `detail-edit-phone-${width}-view-light.png`);
            // 手機檢視模式條件毛玻璃：0 與 60（只捲掉部分地圖）無玻璃，260 顯示玻璃
            const pViewGlass0 = await readGlass('.sheet .detail .closebar .tools');
            await p.evaluate(() => { document.querySelector('.sheet .body').scrollTop = 60; });
            await p.waitForTimeout(550);
            const pViewGlass60 = await readGlass('.sheet .detail .closebar .tools');
            await p.evaluate(() => { document.querySelector('.sheet .body').scrollTop = 260; });
            await p.waitForTimeout(550);
            const pViewGlass260 = await readGlass('.sheet .detail .closebar .tools');
            await shot(p, `detail-edit-phone-${width}-view-glass.png`);
            await p.evaluate(() => { document.querySelector('.sheet .body').scrollTop = 0; });
            await p.waitForTimeout(550);
            console.log(`PHONE_${width}_VIEW_GLASS`, JSON.stringify({ at0: pViewGlass0, at60: pViewGlass60, at260: pViewGlass260 }));
            report(
                `phone-${width}: view mode glass capsule hidden at 0/60 and shown at 260`,
                pViewGlass0.ok && !pViewGlass0.hasGlass && pViewGlass0.bgOpacity === '0' && pViewGlass60.ok && !pViewGlass60.hasGlass && pViewGlass60.bgOpacity === '0' && pViewGlass260.ok && pViewGlass260.hasGlass && pViewGlass260.bgOpacity === '1' && pViewGlass260.backdropFilter.includes('blur('),
                JSON.stringify({ at0: pViewGlass0, at60: pViewGlass60, at260: pViewGlass260 }),
            );
        }

        await detailBtn('編輯').click();
        await p.locator('.sheet .detail.editing').waitFor();
        await p.waitForTimeout(500);
        report(`phone-${width}: edit mode keeps map nav button and renders editbar`, (await navLink.count()) === 1 && (await detail.locator('.editbar').count()) === 1 && (await mapToolBtns.count()) === 0);
        report(`phone-${width}: no horizontal overflow in edit mode`, await noHorizOverflow(p));
        const pDelCheck = await p.evaluate(() => {
            const line = document.querySelector('.sheet .detail section[data-keep="info"] .line');
            const fill = line?.querySelector('.fill')?.getBoundingClientRect();
            const del = line?.querySelector('.del')?.getBoundingClientRect();
            return { hasLine: !!line, delOutside: !!fill && !!del && del.left >= fill.right - 0.5, gap: fill && del ? Math.round((del.left - fill.right) * 10) / 10 : null };
        });
        report(`phone-${width}: info delete button is outside input`, pDelCheck.hasLine && pDelCheck.delOutside, JSON.stringify(pDelCheck));
        await p.evaluate(() => { document.querySelector('.sheet .body').scrollTop = 0; });
        await p.waitForTimeout(550);
        const pEditGlass0 = await readGlass('.sheet .detail .editbar .tools');
        await p.evaluate(() => { document.querySelector('.sheet .body').scrollTop = 60; });
        await p.waitForTimeout(550);
        const pEditGlass60 = await readGlass('.sheet .detail .editbar .tools');
        await p.evaluate(() => { document.querySelector('.sheet .body').scrollTop = 260; });
        await p.waitForTimeout(550);
        const pEditGlass260 = await readGlass('.sheet .detail .editbar .tools');
        const pStickyCheck = await p.evaluate(() => {
            const sc = document.querySelector('.sheet .body');
            const tools = sc?.querySelector('.editbar .tools');
            const bar = sc?.querySelector('.editbar');
            if (!sc || !tools || !bar) return { ok: false };
            const sr = sc.getBoundingClientRect();
            const tr = tools.getBoundingClientRect();
            const br = bar.getBoundingClientRect();
            const toolsTop = Math.round((tr.top - sr.top) * 10) / 10;
            const barTop = Math.round((br.top - sr.top) * 10) / 10;
            const rightGap = Math.round((sr.right - tr.right) * 10) / 10;
            return { ok: toolsTop >= -0.5 && rightGap >= 0 && barTop <= 12, toolsTop, barTop, rightGap };
        });
        console.log(`PHONE_${width}_EDIT_GLASS`, JSON.stringify({ pStickyCheck, at0: pEditGlass0, at60: pEditGlass60, at260: pEditGlass260 }));
        report(`phone-${width}: editbar tools stay inside scrollport when scrolled`, pStickyCheck.ok, JSON.stringify(pStickyCheck));
        report(
            `phone-${width}: edit mode glass capsule hidden at 0/60 and shown at 260`,
            pEditGlass0.ok && !pEditGlass0.hasGlass && pEditGlass0.bgOpacity === '0' && pEditGlass60.ok && !pEditGlass60.hasGlass && pEditGlass60.bgOpacity === '0' && pEditGlass260.ok && pEditGlass260.hasGlass && pEditGlass260.bgOpacity === '1' && pEditGlass260.backdropFilter.includes('blur('),
            JSON.stringify({ at0: pEditGlass0, at60: pEditGlass60, at260: pEditGlass260 }),
        );
        await shot(p, `detail-edit-phone-${width}-edit-glass.png`);
        if (captureMain) {
            await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
            await p.waitForTimeout(250);
            await shot(p, `detail-edit-phone-${width}-edit-glass-dark.png`);
            await p.evaluate(() => (document.documentElement.dataset.theme = 'light'));
            await p.waitForTimeout(150);
        }
        await p.evaluate(() => { document.querySelector('.sheet .body').scrollTop = 0; });
        await p.waitForTimeout(250);
        await shot(p, `detail-edit-phone-${width}-edit-light.png`);

        if (captureMain) {
            // 手機 BottomSheet 捲動位置回歸：scrollTop 180 / 280 各做 3 輪「編輯 → 取消」（DOM .click()）
            await p.evaluate(() => {
                document.querySelector('.sheet .detail .editbar button[aria-label="取消"]')?.click();
            });
            await p.waitForTimeout(650);
            const phoneDriftResults = [];
            let phoneDriftOk = true;
            for (const startScroll of [180, 280]) {
                await p.evaluate((y) => {
                    const sc = document.querySelector('.sheet .body');
                    sc.scrollTop = y;
                }, startScroll);
                await p.waitForTimeout(150);
                const initial = await p.evaluate(() => document.querySelector('.sheet .body').scrollTop);
                const cycles = [];
                for (let c = 0; c < 3; c++) {
                    await p.evaluate(() => {
                        document.querySelector('.sheet .detail .closebar button[aria-label="編輯"]')?.click();
                    });
                    await p.waitForTimeout(650);
                    const mid = await p.evaluate(() => document.querySelector('.sheet .body').scrollTop);
                    await p.evaluate(() => {
                        document.querySelector('.sheet .detail .editbar button[aria-label="取消"]')?.click();
                    });
                    await p.waitForTimeout(650);
                    const after = await p.evaluate(() => document.querySelector('.sheet .body').scrollTop);
                    const drift = Math.round((after - initial) * 100) / 100;
                    if (Math.abs(drift) > 1) phoneDriftOk = false;
                    cycles.push({ mid, after, drift });
                }
                phoneDriftResults.push({ startScroll, initial, cycles });
            }
            console.log(`PHONE_${width}_DRIFT`, JSON.stringify(phoneDriftResults));
            report(`phone-${width}: repeated edit/cancel keeps scrollTop drift <= 1px`, phoneDriftOk, JSON.stringify(phoneDriftResults));
            await p.evaluate(() => {
                const sc = document.querySelector('.sheet .body');
                sc.scrollTop = 0;
                document.querySelector('.sheet .detail .closebar button[aria-label="編輯"]')?.click();
            });
            await p.locator('.sheet .detail.editing').waitFor();
            await p.waitForTimeout(550);

            await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
            await p.waitForTimeout(250);
            await shot(p, `detail-edit-phone-${width}-edit-dark.png`);
            await p.evaluate(() => (document.documentElement.dataset.theme = 'light'));
            await p.waitForTimeout(150);

            // 名稱搜尋下拉選單在 BottomSheet 內不可被裁切
            const nameIn = detail.locator('textarea[aria-label="行程名稱"]');
            await nameIn.fill('新宿');
            const listbox = detail.locator('[role="listbox"]');
            await listbox.waitFor();
            await p.waitForTimeout(300);
            const unclipped = await p.evaluate(() => {
                const lb = document.querySelector('.sheet .detail [role="listbox"]');
                const body = document.querySelector('.sheet .body');
                if (!lb || !body) return { ok: false, reason: 'missing' };
                lb.scrollIntoView({ block: 'nearest' });
                const lr = lb.getBoundingClientRect();
                const br = body.getBoundingClientRect();
                const clipped = lr.left < br.left - 1 || lr.right > br.right + 1 || lr.height < 40;
                return { ok: !clipped, lr: { l: lr.left, r: lr.right, h: lr.height, t: lr.top, b: lr.bottom }, br: { l: br.left, r: br.right, t: br.top, b: br.bottom } };
            });
            report(`phone-${width}: Places dropdown is visible and unclipped in BottomSheet`, unclipped.ok, JSON.stringify(unclipped));
            await shot(p, 'detail-edit-phone-places-sheet.png');

            await listbox.locator('[role="option"]', { hasText: '新宿御苑' }).click();
            await p.waitForTimeout(500);
            await detailBtn('儲存').click();
            await p.waitForTimeout(600);
            report(`phone-${width}: picked place saved on phone`, (await detail.locator('h2').innerText()).trim() === '新宿御苑');
            report(`phone-${width}: map nav button restored after save`, (await navLink.count()) === 1);

            // 手機儲存等待進行中的 Maps URL resolve
            await detailBtn('編輯').click();
            await p.locator('.sheet .detail.editing').waitFor();
            await detail.locator('textarea[aria-label="行程名稱"]').fill('https://www.google.com/maps/place/Meiji/@35.6764,139.6993,15z');
            await detailBtn('儲存').click();
            await p.waitForTimeout(900);
            const phoneResolved = (await detail.locator('h2').innerText()).trim();
            report(`phone-${width}: save awaits in-flight Maps URL resolve`, phoneResolved === '明治神宮', phoneResolved);
        }

        await ctx.close();
    }

    try {
        await runDesktop();
        await runPhone(390, true);
        await runPhone(360, false);
    } catch (e) {
        report('no exception', false, e.message);
    }
    report('no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
