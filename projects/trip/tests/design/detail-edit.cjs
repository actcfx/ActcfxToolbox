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
        const mapBtn = (label) => p.locator('.pane .map .nav button', { hasText: new RegExp(`^\\s*${label}\\s*$`) });
        const detail = p.locator('.pane .detail');

        await p.locator('.col [data-drag-id="sensoji"] .name').first().click({ position: { x: 8, y: 8 } });
        await detail.locator('h2').waitFor();
        await p.waitForTimeout(500);

        const navBefore = await navLink.count();
        report('desktop: view mode shows map nav button', navBefore === 1, `count=${navBefore}`);
        report('desktop: no horizontal overflow in view mode (1280px)', await noHorizOverflow(p));
        await shot(p, 'detail-edit-desktop-view-light.png');

        // 切換原地編輯：路線／導航隱藏、出現「預約」與「儲存／取消」
        await mapBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        await p.waitForTimeout(500);
        report('desktop: edit mode hides map nav button', (await navLink.count()) === 0);
        report('desktop: no horizontal overflow in edit mode (1280px)', await noHorizOverflow(p));

        // 預約 chip 切換保留時間，儲存後檢視模式顯示「保留 20 分」
        const bookChip = detail.locator('[data-keep="book"] button', { hasText: '預約' });
        await bookChip.click();
        await p.waitForTimeout(350);
        const holdInput = detail.locator('input[aria-label="保留時間"]');
        report('desktop: reservation chip toggles hold field', (await holdInput.count()) === 1);
        await holdInput.fill('20');
        await shot(p, 'detail-edit-desktop-edit-light.png');

        // 深色主題截圖
        await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
        await p.waitForTimeout(250);
        await shot(p, 'detail-edit-desktop-edit-dark.png');
        await p.evaluate(() => (document.documentElement.dataset.theme = 'light'));
        await p.waitForTimeout(150);

        // 子行程／備案原地展開收合 + 新增子行程自動 focus textarea
        const firstSub = detail.locator('[data-edit-part^="subs:"]').first();
        await firstSub.locator('.card').click();
        await p.waitForTimeout(350);
        const subFieldsOpen = (await firstSub.locator('.part').count()) === 1;
        await firstSub.locator('.card').click();
        await p.waitForTimeout(300);
        const subFieldsClosed = (await firstSub.locator('.part').count()) === 0;
        report('desktop: sub-item expands and collapses inline', subFieldsOpen && subFieldsClosed, `${subFieldsOpen}/${subFieldsClosed}`);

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
            const bkOpen = (await firstBackup.locator('.part').count()) === 1;
            await firstBackup.locator('.card').click();
            await p.waitForTimeout(250);
            report('desktop: backup expands and collapses inline', bkOpen && (await firstBackup.locator('.part').count()) === 0);
        }

        // 儲存後確認保留時間與導航恢復
        await mapBtn('儲存').click();
        await p.waitForTimeout(600);
        const rangeText = (await detail.locator('.range').innerText()).replace(/\s+/g, '');
        report('desktop: view mode displays hold duration after save', rangeText.includes('保留20分'), rangeText);
        report('desktop: map nav button restored after save', (await navLink.count()) === 1);

        // 取消編輯也恢復導航且不改名稱
        await mapBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        await detail.locator('textarea[aria-label="行程名稱"]').fill('臨時改名');
        await mapBtn('取消').click();
        await p.waitForTimeout(500);
        report('desktop: map nav restored after cancel', (await navLink.count()) === 1);
        report('desktop: cancel discards name change', (await detail.locator('h2').innerText()).trim() === '淺草寺');

        // 名稱欄位 Google Places 搜尋與選擇
        await mapBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        const nameIn = detail.locator('textarea[aria-label="行程名稱"]');
        await nameIn.fill('新宿');
        await p.locator('.pane .detail [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).waitFor();
        await p.locator('.pane .detail [role="listbox"] [role="option"]', { hasText: '新宿御苑' }).click();
        await p.waitForTimeout(500);
        report('desktop: picking suggestion fills name and address', (await nameIn.inputValue()) === '新宿御苑');
        await mapBtn('儲存').click();
        await p.waitForTimeout(600);
        report('desktop: picked place saved to detail', (await detail.locator('h2').innerText()).trim() === '新宿御苑');

        // 貼上 Maps URL 後立刻按儲存（等待進行中的 resolve 完成）
        await mapBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        const urlOk = 'https://www.google.com/maps/place/Meiji/@35.6764,139.6993,15z';
        await detail.locator('textarea[aria-label="行程名稱"]').fill(urlOk);
        await mapBtn('儲存').click();
        await p.waitForTimeout(900);
        const resolvedHeading = (await detail.locator('h2').innerText()).trim();
        report('desktop: save awaits in-flight Maps URL resolve', resolvedHeading === '明治神宮', resolvedHeading);

        // Maps URL resolve 失敗時，按儲存仍保留使用者輸入的文字
        await mapBtn('編輯').click();
        await p.locator('.pane .detail.editing').waitFor();
        const urlFail = 'https://www.google.com/maps/place/fail-case/@35.0,139.0,15z';
        await detail.locator('textarea[aria-label="行程名稱"]').fill(urlFail);
        await mapBtn('儲存').click();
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
        const mapBtn = (label) => p.locator('.sheet .map .nav button', { hasText: new RegExp(`^\\s*${label}\\s*$`) });
        const detail = p.locator('.sheet .detail');

        await p.locator('.daylist [data-drag-id="sensoji"]').click();
        await detail.locator('h2').waitFor();
        await p.waitForTimeout(550);

        if (captureMain) {
            report(`phone-${width}: view mode shows map nav button`, (await navLink.count()) === 1);
            report(`phone-${width}: no horizontal overflow in view mode`, await noHorizOverflow(p));
            await shot(p, `detail-edit-phone-${width}-view-light.png`);
        }

        await mapBtn('編輯').click();
        await p.locator('.sheet .detail.editing').waitFor();
        await p.waitForTimeout(500);
        report(`phone-${width}: edit mode hides map nav button`, (await navLink.count()) === 0);
        report(`phone-${width}: no horizontal overflow in edit mode`, await noHorizOverflow(p));
        await shot(p, `detail-edit-phone-${width}-edit-light.png`);

        if (captureMain) {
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
            await mapBtn('儲存').click();
            await p.waitForTimeout(600);
            report(`phone-${width}: picked place saved on phone`, (await detail.locator('h2').innerText()).trim() === '新宿御苑');
            report(`phone-${width}: map nav button restored after save`, (await navLink.count()) === 1);

            // 手機儲存等待進行中的 Maps URL resolve
            await mapBtn('編輯').click();
            await p.locator('.sheet .detail.editing').waitFor();
            await detail.locator('textarea[aria-label="行程名稱"]').fill('https://www.google.com/maps/place/Meiji/@35.6764,139.6993,15z');
            await mapBtn('儲存').click();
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
