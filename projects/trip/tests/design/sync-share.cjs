// 驗證階段 3：首頁的旅程切換與建立刪除、共用與身分設定、快照預覽與還原（含復原）、唯讀模式防護、無效連結回復與同步中的狀態卡
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const Y = await import('yjs');
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };

    try {
        // 1. 桌面版：首頁的旅程切換、建立空白旅程與移除
        const dCtx = await browser.newContext({ viewport: { width: 1500, height: 960 } });
        const dp = await dCtx.newPage();
        dp.on('pageerror', (e) => errs.push('desktop: ' + e.message));
        await openTrip(dp, baseUrl + '?layout=desktop');
        await dp.waitForTimeout(800);

        // 先從 IndexedDB 擷取初始範例行程的完整 Yjs 二進位狀態，供後續快照測試與唯讀種子使用
        const initialUpdates = await dp.evaluate(async () => {
            const entries = JSON.parse(localStorage.getItem('trip-list') || '[]');
            const id = entries[0]?.localId;
            if (!id) return [];
            return await new Promise((resolve) => {
                const req = indexedDB.open('trip:' + id);
                req.onsuccess = () => {
                    const db = req.result;
                    const tx = db.transaction('updates', 'readonly');
                    const getAll = tx.objectStore('updates').getAll();
                    getAll.onsuccess = () => {
                        db.close();
                        resolve(getAll.result.map((u) => Array.from(new Uint8Array(u))));
                    };
                };
            });
        });
        const snapBin = Buffer.from(Y.mergeUpdates(initialUpdates.map((a) => new Uint8Array(a))));

        await dp.locator('header.top button[aria-label="回到旅程清單"]').click();
        await dp.waitForTimeout(250);
        const homeRows = await dp.locator('.home .lr').allInnerTexts();
        report('desktop: back button goes to the home page with the Tokyo trip', homeRows.length === 1 && homeRows[0].includes('東京五日遊'), JSON.stringify(homeRows));

        const empty = await dp.locator('.home .lr').evaluateAll((els) => els.filter((e) => e.offsetHeight - e.querySelector('.line').offsetHeight > 1).length);
        report('desktop: rows have no empty space below when nothing is open', empty === 0, `rows=${empty}`);

        await dp.locator('.home button', { hasText: '新旅程' }).click();
        await dp.waitForTimeout(250);
        await dp.locator('[role="dialog"] input[aria-label="旅程名稱"]').fill('京都二日行');
        const typeDate = async (label, digits) => {
            await dp.locator(`[role="dialog"] input[aria-label="${label}"]`).click();
            // 點欄位後，下一個畫面才會選取全部的字
            await dp.waitForTimeout(100);
            await dp.keyboard.press('ControlOrMeta+a');
            await dp.keyboard.type(digits);
            await dp.keyboard.press('Enter');
        };
        await typeDate('出發日期', '20270410');
        await typeDate('結束日期', '20270409');
        const create = dp.locator('[role="dialog"] button', { hasText: /^\s*建立\s*$/ });
        report(
            'desktop: an end date before the start shows the error on the field and blocks creation',
            (await dp.locator('[role="dialog"] .field', { hasText: '不可早於出發日期' }).count()) > 0 && (await create.isDisabled()),
        );
        await typeDate('結束日期', '20270411');
        await create.click();
        await dp.waitForTimeout(600);

        const newTitle = (await dp.locator('header.top h1').innerText()).trim();
        const newDayTabs = await dp.locator('nav.dates button').allInnerTexts();
        const newHash = await dp.evaluate(() => location.hash);
        report(
            'desktop: create blank 2-day trip updates title, D1-D2, and #/t/ hash',
            newTitle === '京都二日行' && newDayTabs.some((t) => t.includes('D2')) && !newDayTabs.some((t) => t.includes('D3')) && /^#\/t\/local_/.test(newHash),
            JSON.stringify({ newTitle, newDayTabs, newHash }),
        );

        await dp.locator('header.top button[aria-label="回到旅程清單"]').click();
        await dp.waitForTimeout(250);
        await dp.locator('.home .lr .hit', { hasText: '東京五日遊' }).click();
        await dp.waitForTimeout(600);
        const backTitle = (await dp.locator('header.top h1').innerText()).trim();
        report('desktop: switch back to Tokyo trip', backTitle === '東京五日遊');

        await dp.locator('header.top button[aria-label="回到旅程清單"]').click();
        await dp.waitForTimeout(250);
        await dp.locator('.home button[aria-label="移除 京都二日行"]').click();
        await dp.waitForTimeout(150);
        await dp.locator('.home button', { hasText: '移除旅程' }).click();
        await dp.waitForTimeout(350);
        const countAfterDel = await dp.locator('.home .lr').count();
        report('desktop: deleting secondary trip removes it cleanly', countAfterDel === 1, `count=${countAfterDel}`);
        await dp.locator('.home .lr .hit').click();
        await dp.waitForTimeout(600);

        // 2. 共用與同步面板（mock API）+ 身分切換 + 複製連結回饋 + AI 授權管理
        const editGrants = [
            { id: 'grant-claude', client: 'Claude', host: 'claude.ai', created: Date.now() - 86400000 * 5, used: Date.now() - 3600000, role: 'edit', perm: 'write' },
            { id: 'grant-cursor', client: 'Cursor', host: 'cursor.sh', created: Date.now() - 86400000 * 2, used: null, role: 'view', perm: 'read' },
        ];
        const editGrantAuthChecks = [];
        let snapshotListMode = 'ok';
        let snapshotDocMode = 'ok';
        let snapshotCount = 1;
        let revokeGrantMode = 'ok';
        const makeSnapshots = (count) =>
            Array.from({ length: count }, (_, i) => {
                const id = count - i;
                return {
                    id,
                    at: Date.now() - 600000 - i * 60000,
                    size: snapBin.byteLength,
                    summary: id === 1 ? '華：初始行程' : `華：快照 #${id}`,
                };
            });
        const fulfillMode = (route, mode) => {
            if (mode === 'abort') return route.abort('internetdisconnected');
            if (mode === '403') return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'forbidden' }) });
            if (mode === '429') return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'rate limited' }) });
            return null;
        };
        await dCtx.route('**/trip/api/**', async (route) => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.pathname === '/trip/api/trips' && req.method() === 'POST') {
                return route.fulfill({
                    status: 201,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        id: 'tripdemo1234',
                        edit: 'tripdemo1234.editsecret1234567890',
                        view: 'tripdemo1234.viewsecret1234567890',
                    }),
                });
            }
            if (url.pathname === '/trip/api/room/tripdemo1234') {
                const k = url.searchParams.get('k');
                if (k === 'editsecret1234567890') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'edit' }) });
                if (k === 'viewsecret1234567890') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'view' }) });
                return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'invalid key' }) });
            }
            if (url.pathname === '/trip/api/room/tripdemo1234/grants' && req.method() === 'GET') {
                const okHeader = req.headers()['x-trip-key'] === 'editsecret1234567890';
                const noQueryKey = !url.searchParams.has('k');
                editGrantAuthChecks.push({ method: 'GET', okHeader, noQueryKey });
                if (!okHeader || !noQueryKey) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'invalid key' }) });
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(editGrants) });
            }
            if (url.pathname.startsWith('/trip/api/room/tripdemo1234/grants/') && req.method() === 'DELETE') {
                const okHeader = req.headers()['x-trip-key'] === 'editsecret1234567890';
                const noQueryKey = !url.searchParams.has('k');
                const targetId = decodeURIComponent(url.pathname.slice('/trip/api/room/tripdemo1234/grants/'.length));
                editGrantAuthChecks.push({ method: 'DELETE', targetId, okHeader, noQueryKey });
                if (!okHeader || !noQueryKey) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'invalid key' }) });
                const mockErr = fulfillMode(route, revokeGrantMode);
                if (mockErr) return mockErr;
                const idx = editGrants.findIndex((g) => g.id === targetId);
                if (idx < 0) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) });
                editGrants.splice(idx, 1);
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
            }
            if (url.pathname === '/trip/api/room/tripdemo1234/snapshots') {
                const mockErr = fulfillMode(route, snapshotListMode);
                if (mockErr) return mockErr;
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify(makeSnapshots(snapshotCount)),
                });
            }
            if (/^\/trip\/api\/room\/tripdemo1234\/snapshots\/\d+$/.test(url.pathname)) {
                const mockErr = fulfillMode(route, snapshotDocMode);
                if (mockErr) return mockErr;
                return route.fulfill({
                    status: 200,
                    contentType: 'application/octet-stream',
                    body: snapBin,
                });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });

        await dp.locator('header.top button', { hasText: '共用' }).click();
        await dp.waitForTimeout(250);
        const showsLocalStatus = (await dp.locator('[role="dialog"] .statuscard').innerText()).includes('僅儲存在這台裝置');
        await dp.locator('[role="dialog"] button', { hasText: '開啟雲端同步與共用' }).click();
        await dp.waitForTimeout(500);

        const editUrl = await dp.locator('[role="dialog"] input[aria-label="可編輯連結"]').inputValue();
        const viewUrl = await dp.locator('[role="dialog"] input[aria-label="唯讀連結"]').inputValue();
        const calUrl = await dp.locator('[role="dialog"] input[aria-label="行事曆訂閱網址"]').inputValue();
        const sharedHash = await dp.evaluate(() => location.hash);
        report(
            'desktop: ShareSheet creates room, displays edit/view/calendar URLs and updates hash',
            showsLocalStatus &&
                editUrl.includes('#/k/tripdemo1234.editsecret1234567890') &&
                viewUrl.includes('#/k/tripdemo1234.viewsecret1234567890') &&
                calUrl.includes('/trip/api/cal/tripdemo1234.viewsecret1234567890.ics') &&
                sharedHash === '#/k/tripdemo1234.editsecret1234567890',
            JSON.stringify({ editUrl, viewUrl, calUrl, sharedHash }),
        );

        // 文字替換時四周要有留白：Safari 播放模糊時只畫文字框內的部分，沒有留白時中文字的上下會被切掉
        const copyBtn = dp.locator('[role="dialog"] .linkrow button').first();
        const copyH = (await copyBtn.boundingBox()).height;
        const swap = await copyBtn.evaluate(async (el) => {
            const size = (e) => parseFloat(getComputedStyle(e).fontSize);
            el.click();
            for (let i = 0; i < 60 && !el.querySelector('[aria-hidden]'); i++) await new Promise((r) => setTimeout(r, 4));
            return { h: el.offsetHeight, room: [...el.querySelectorAll('.t')].map((e) => +(e.offsetHeight / size(e)).toFixed(2)) };
        });
        report('desktop: label swap keeps room around the text and the button height', swap.room.length === 2 && swap.room.every((r) => r > 1.5) && swap.h === copyH, JSON.stringify(swap));
        await dp.waitForTimeout(150);
        const copiedShown = (await dp.locator('[role="dialog"] .linkrow button').first().innerText()).includes('已複製');
        await dp.locator('[role="dialog"] .idcard button', { hasText: '華' }).click();
        const whoMember = (await dp.locator('[role="dialog"] .idcard').innerText()).includes('目前顯示：華');
        await dp.locator('[role="dialog"] .idcard input[aria-label="自訂顯示名稱"]').fill('旅人測試');
        await dp.locator('[role="dialog"] .idcard button', { hasText: '套用' }).click();
        const whoNick = (await dp.locator('[role="dialog"] .idcard').innerText()).includes('目前顯示：旅人測試');
        await dp.locator('[role="dialog"] .idcard button', { hasText: '華' }).click();
        report('desktop: copy button and identity selection/nickname work', copiedShown && whoMember && whoNick, JSON.stringify({ copiedShown, whoMember, whoNick }));

        const shareText = await dp.locator('[role="dialog"]').innerText();
        const shareClean =
            !shareText.includes('已連接的 AI 應用程式') &&
            !shareText.includes('MCP 端點') &&
            !shareText.includes('開發者選項');
        await dp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await dp.waitForTimeout(200);

        await dp.locator('header.top button', { hasText: '更多' }).click();
        await dp.waitForTimeout(300);
        const devHiddenInitially = (await dp.locator('.morecard', { hasText: '開發者選項' }).count()) === 0;
        const verBtn = dp.locator('.morebox .appver');
        for (let i = 0; i < 4; i++) await verBtn.click();
        await dp.waitForTimeout(100);
        const devHiddenAfter4 = (await dp.locator('.morecard', { hasText: '開發者選項' }).count()) === 0;
        await verBtn.click();
        await dp.waitForTimeout(150);
        const devUnlocked = (await dp.locator('.morecard', { hasText: '開發者選項' }).count()) === 1;
        const devPersisted = await dp.evaluate(() => localStorage.getItem('trip-dev-mode') === '1');
        await dp.locator('.morecard', { hasText: '開發者選項' }).click();
        await dp.locator('[role="dialog"] .devsheet .grantlist .lr', { hasText: 'Claude' }).waitFor({ timeout: 3000 }).catch(() => {});
        const devWarnText = await dp.locator('[role="dialog"] .devsheet .warnbar').innerText();
        const devWarnOk = devWarnText.includes('僅供開發者') && !devWarnText.includes('實驗中');
        const grantsSecText = await dp.locator('[role="dialog"] .devsheet .grantcard').innerText();
        const mcpUrl = await dp.locator('[role="dialog"] input[aria-label="MCP 端點"]').inputValue();
        const showsBothGrants =
            grantsSecText.includes('Claude') &&
            grantsSecText.includes('Cursor') &&
            grantsSecText.includes('可修改') &&
            grantsSecText.includes('只能讀取') &&
            grantsSecText.includes('可編輯連結') &&
            grantsSecText.includes('唯讀連結');
        const claudeRow = dp.locator('[role="dialog"] .devsheet .grantlist .lr', { hasText: 'Claude' });
        await claudeRow.locator('button', { hasText: '撤銷' }).click();
        await dp.waitForTimeout(150);
        const singleCancel = (await claudeRow.locator('button', { hasText: '取消' }).count()) === 1;
        await claudeRow.locator('button', { hasText: '撤銷授權' }).click();
        await dp.waitForTimeout(300);
        const grantsAfterRevoke = await dp.locator('[role="dialog"] .devsheet .grantcard').innerText();
        const getAuthOk = editGrantAuthChecks.some((c) => c.method === 'GET' && c.okHeader && c.noQueryKey);
        const delAuthOk = editGrantAuthChecks.some((c) => c.method === 'DELETE' && c.targetId === 'grant-claude' && c.okHeader && c.noQueryKey);
        report(
            'desktop: ShareSheet omits MCP controls; 5 taps on version unlock DeveloperSheet (saved in localStorage) with warning, grants, MCP endpoint, and revoke via x-trip-key header',
            shareClean &&
                devHiddenInitially &&
                devHiddenAfter4 &&
                devUnlocked &&
                devPersisted &&
                devWarnOk &&
                mcpUrl.includes('/trip/api/mcp') &&
                showsBothGrants &&
                singleCancel &&
                !grantsAfterRevoke.includes('Claude') &&
                grantsAfterRevoke.includes('Cursor') &&
                getAuthOk &&
                delAuthOk,
            JSON.stringify({ shareClean, devHiddenInitially, devHiddenAfter4, devUnlocked, devPersisted, devWarnOk, mcpUrl, showsBothGrants, singleCancel, claudeRemoved: !grantsAfterRevoke.includes('Claude'), cursorKept: grantsAfterRevoke.includes('Cursor'), getAuthOk, delAuthOk, editGrantAuthChecks }),
        );

        await dp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await dp.waitForTimeout(200);
        await dp.locator('header.top button', { hasText: '行程' }).click();
        await dp.waitForTimeout(300);

        // 3. 快照歷史、差異預覽、還原與單步復原
        await dp.locator('.col [data-drag-id="sensoji"] [aria-label="編輯行程"]').click({ force: true });
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(200);
        const durIn = dp.locator('.pane .detail.editing input[aria-label="停留時間"]');
        await durIn.click();
        await durIn.fill('45');
        await dp.locator('.pane .detail .editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);
        const editedStay = (await dp.locator('.col [data-drag-id="sensoji"]').innerText()).includes('停留 45 分');

        await dp.locator('header.top button', { hasText: '共用' }).click();
        await dp.waitForTimeout(200);
        await dp.locator('[role="dialog"] button', { hasText: '查看快照歷史與還原' }).click();
        await dp.waitForTimeout(350);

        await dp.locator('[role="dialog"] .snapbtn', { hasText: '#1' }).click();
        await dp.waitForTimeout(350);
        const diffText = await dp.locator('[role="dialog"] .diffbox').innerText();
        await dp.locator('[role="dialog"] button', { hasText: '還原這個版本' }).click();
        await dp.waitForTimeout(150);
        await dp.locator('[role="dialog"] button', { hasText: '還原快照' }).click();
        await dp.waitForTimeout(400);
        const restoreNotice = (await dp.locator('[role="dialog"] .history').innerText()).includes('已還原至快照 #1');
        await dp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await dp.waitForTimeout(250);

        const restoredStay = (await dp.locator('.col [data-drag-id="sensoji"]').innerText()).includes('停留 1 小時 30 分');
        await dp.locator('header.top button[aria-label="復原"]').click();
        await dp.waitForTimeout(250);
        const undoneRestoreStay = (await dp.locator('.col [data-drag-id="sensoji"]').innerText()).includes('停留 45 分');
        report(
            'desktop: HistorySheet diff preview + snapshot restore + 1-step undo work',
            editedStay && diffText.includes('淺草寺') && restoreNotice && restoredStay && undoneRestoreStay,
            JSON.stringify({ editedStay, diffHasSensoji: diffText.includes('淺草寺'), restoreNotice, restoredStay, undoneRestoreStay }),
        );

        // 3b. 錯誤訊息驗證：快照清單、差異預覽、還原快照、首次讀取失敗空狀態、30 份快照捲動位置，以及開發者選項撤銷授權
        const waitErrText = async (page, sel, expected) => {
            try {
                await page.waitForFunction(
                    ([s, exp]) => [...document.querySelectorAll(s)].some((el) => (el.textContent || '').trim() === exp),
                    [sel, expected],
                    { timeout: 3000 },
                );
                return expected;
            } catch {
                return ((await page.locator(sel).first().textContent().catch(() => '')) || '').trim();
            }
        };
        const inScrollView = async (errLocator) =>
            errLocator.first().evaluate((el) => {
                const rect = el.getBoundingClientRect();
                let sc = el.parentElement;
                while (sc && sc !== document.documentElement) {
                    const oy = getComputedStyle(sc).overflowY;
                    if (oy === 'auto' || oy === 'scroll') break;
                    sc = sc.parentElement;
                }
                const box = sc ? sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
                const visTop = Math.max(0, box.top);
                const visBottom = Math.min(window.innerHeight, box.bottom);
                return {
                    ok: rect.height > 0 && rect.top >= visTop - 0.5 && rect.bottom <= visBottom + 0.5,
                    rect: { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) },
                    vis: { top: Math.round(visTop), bottom: Math.round(visBottom), innerHeight: window.innerHeight },
                };
            });
        const toolbarAboveScrollView = async (toolbarLocator) =>
            toolbarLocator.evaluate((el) => {
                const rect = el.getBoundingClientRect();
                let sc = el.parentElement;
                while (sc && sc !== document.documentElement) {
                    const oy = getComputedStyle(sc).overflowY;
                    if (oy === 'auto' || oy === 'scroll') break;
                    sc = sc.parentElement;
                }
                const box = sc ? sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
                return { above: rect.bottom <= box.top + 0.5, toolbarBottom: Math.round(rect.bottom), scrollTop: Math.round(box.top) };
            });

        await dp.locator('header.top button', { hasText: '共用' }).click();
        await dp.waitForTimeout(200);
        await dp.locator('[role="dialog"] button', { hasText: '查看快照歷史與還原' }).click();
        await dp.locator('[role="dialog"] .snapbtn', { hasText: '#1' }).waitFor({ timeout: 3000 });

        const listCases = [
            ['403', '目前連結沒有檢視快照的權限，請改用可編輯連結開啟。'],
            ['429', '請求過於頻繁，請稍候一分鐘再重新整理。'],
            ['abort', '目前離線，連上網路後請重新整理。'],
        ];
        const listResults = {};
        for (const [mode, expected] of listCases) {
            snapshotListMode = mode;
            await dp.locator('[role="dialog"] .history .toolbar button', { hasText: '重新整理' }).click();
            listResults[mode] = await waitErrText(dp, '[role="dialog"] .history > .err', expected);
        }
        snapshotListMode = 'ok';
        await dp.locator('[role="dialog"] .history .toolbar button', { hasText: '重新整理' }).click();
        await dp.locator('[role="dialog"] .snapbtn', { hasText: '#1' }).waitFor({ timeout: 3000 });
        report(
            'desktop: HistorySheet list errors explain cause and next step for 403, 429, offline',
            listCases.every(([mode, expected]) => listResults[mode] === expected),
            JSON.stringify(listResults),
        );

        const diffCases = [
            ['403', '目前連結沒有讀取快照的權限，請改用可編輯連結開啟。'],
            ['429', '請求過於頻繁，請稍候一分鐘再試。'],
            ['abort', '目前離線，連上網路後再點選快照檢視差異。'],
        ];
        const diffResults = {};
        let diffTopClear = true;
        for (const [mode, expected] of diffCases) {
            snapshotDocMode = mode;
            await dp.locator('[role="dialog"] .snapbtn', { hasText: '#1' }).click();
            diffResults[mode] = await waitErrText(dp, '[role="dialog"] .snapcard.selected .diffbox .err', expected);
            if ((await dp.locator('[role="dialog"] .history > .err').count()) !== 0) diffTopClear = false;
            // 收合快照，讓下一輪重新觸發讀取
            await dp.locator('[role="dialog"] .snapbtn', { hasText: '#1' }).click();
        }
        report(
            'desktop: HistorySheet diff errors show inside .diffbox (not top) for 403, 429, offline',
            diffTopClear && diffCases.every(([mode, expected]) => diffResults[mode] === expected),
            JSON.stringify({ diffResults, diffTopClear }),
        );

        snapshotDocMode = 'ok';
        await dp.locator('[role="dialog"] .snapbtn', { hasText: '#1' }).click();
        await dp.locator('[role="dialog"] .diffbox button', { hasText: '還原這個版本' }).waitFor({ timeout: 3000 });
        await dp.locator('[role="dialog"] .diffbox button', { hasText: '還原這個版本' }).click();
        await dp.locator('[role="dialog"] button', { hasText: '還原快照' }).waitFor({ timeout: 3000 });

        const restoreCases = [
            ['403', '目前連結沒有還原快照的權限，請改用可編輯連結開啟。'],
            ['429', '請求過於頻繁，請稍候一分鐘再試。'],
            ['abort', '目前離線，連上網路後再還原快照。'],
        ];
        const restoreResults = {};
        let restoreTopClear = true;
        for (const [mode, expected] of restoreCases) {
            snapshotDocMode = mode;
            await dp.locator('[role="dialog"] button', { hasText: '還原快照' }).click();
            restoreResults[mode] = await waitErrText(dp, '[role="dialog"] .snapcard.selected .diffbox .err', expected);
            if ((await dp.locator('[role="dialog"] .history > .err').count()) !== 0) restoreTopClear = false;
        }
        snapshotDocMode = 'ok';
        report(
            'desktop: HistorySheet restore errors show inside .diffbox (not top) for 403, 429, offline',
            restoreTopClear && restoreCases.every(([mode, expected]) => restoreResults[mode] === expected),
            JSON.stringify({ restoreResults, restoreTopClear }),
        );

        // 首次讀取清單即失敗：不可同時顯示「目前還沒有伺服器快照」
        await dp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await dp.locator('[role="dialog"]').waitFor({ state: 'detached', timeout: 3000 });
        snapshotListMode = '403';
        await dp.locator('header.top button', { hasText: '共用' }).click();
        await dp.waitForTimeout(200);
        await dp.locator('[role="dialog"] button', { hasText: '查看快照歷史與還原' }).click();
        const firstErr = await waitErrText(dp, '[role="dialog"] .history > .err', '目前連結沒有檢視快照的權限，請改用可編輯連結開啟。');
        const firstText = await dp.locator('[role="dialog"] .history').innerText();
        const firstEmptyCount = await dp.locator('[role="dialog"] .history .emptycard').count();
        report(
            'desktop: HistorySheet initial list failure hides empty-snapshots card',
            firstErr === '目前連結沒有檢視快照的權限，請改用可編輯連結開啟。' && !firstText.includes('目前還沒有伺服器快照') && firstEmptyCount === 0,
            JSON.stringify({ firstErr, hasEmptyCopy: firstText.includes('目前還沒有伺服器快照'), firstEmptyCount }),
        );
        snapshotListMode = 'ok';
        await dp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await dp.locator('[role="dialog"]').waitFor({ state: 'detached', timeout: 3000 });

        // 電腦版 30 個快照：捲到第 25 個（#6）時，差異與還原錯誤訊息都在可視範圍內
        snapshotCount = 30;
        snapshotDocMode = 'ok';
        await dp.locator('header.top button', { hasText: '共用' }).click();
        await dp.waitForTimeout(200);
        await dp.locator('[role="dialog"] button', { hasText: '查看快照歷史與還原' }).click();
        await dp.waitForFunction(() => document.querySelectorAll('[role="dialog"] .snapcard').length === 30, null, { timeout: 3000 });
        const dCard25 = dp.locator('[role="dialog"] .snapcard').nth(24);
        await dCard25.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await dp.waitForTimeout(100);
        const dToolbarOut = await toolbarAboveScrollView(dp.locator('[role="dialog"] .history .toolbar'));

        snapshotDocMode = '429';
        await dCard25.locator('.snapbtn').click();
        const dDiffErr = await waitErrText(dp, '[role="dialog"] .snapcard.selected .diffbox .err', '請求過於頻繁，請稍候一分鐘再試。');
        const dDiffTopClear = (await dp.locator('[role="dialog"] .history > .err').count()) === 0;
        const dDiffVis = await inScrollView(dp.locator('[role="dialog"] .snapcard.selected .diffbox .err'));

        await dCard25.locator('.snapbtn').click();
        snapshotDocMode = 'ok';
        await dCard25.locator('.snapbtn').click();
        await dCard25.locator('.diffbox button', { hasText: '還原這個版本' }).waitFor({ timeout: 3000 });
        await dCard25.locator('.diffbox button', { hasText: '還原這個版本' }).click();
        await dCard25.locator('.diffbox button', { hasText: '還原快照' }).waitFor({ timeout: 3000 });
        snapshotDocMode = 'abort';
        await dCard25.locator('.diffbox button', { hasText: '還原快照' }).click();
        const dRestoreErr = await waitErrText(dp, '[role="dialog"] .snapcard.selected .diffbox .err', '目前離線，連上網路後再還原快照。');
        const dRestoreTopClear = (await dp.locator('[role="dialog"] .history > .err').count()) === 0;
        const dRestoreVis = await inScrollView(dp.locator('[role="dialog"] .snapcard.selected .diffbox .err'));
        report(
            'desktop: 30 snapshots keeps diff (429) and restore (offline) errors visible inside scroll view at #25',
            dToolbarOut.above &&
                dDiffErr === '請求過於頻繁，請稍候一分鐘再試。' &&
                dDiffTopClear &&
                dDiffVis.ok &&
                dRestoreErr === '目前離線，連上網路後再還原快照。' &&
                dRestoreTopClear &&
                dRestoreVis.ok,
            JSON.stringify({ dToolbarOut, dDiffErr, dDiffTopClear, dDiffVis, dRestoreErr, dRestoreTopClear, dRestoreVis }),
        );
        snapshotDocMode = 'ok';
        snapshotCount = 1;

        await dp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await dp.waitForTimeout(250);
        await dp.locator('header.top button', { hasText: '更多' }).click();
        await dp.waitForTimeout(250);
        await dp.locator('.morecard', { hasText: '開發者選項' }).click();
        const cursorRowErr = dp.locator('[role="dialog"] .devsheet .grantlist .lr', { hasText: 'Cursor' });
        await cursorRowErr.waitFor({ timeout: 3000 });
        await cursorRowErr.locator('button', { hasText: '撤銷' }).click();
        await cursorRowErr.locator('button', { hasText: '撤銷授權' }).waitFor({ timeout: 3000 });

        const revokeCases = [
            ['403', '目前連結沒有撤銷這筆授權的權限，請改用可編輯連結開啟。'],
            ['429', '請求過於頻繁，請稍候一分鐘再試。'],
            ['abort', '目前離線，連上網路後再撤銷授權。'],
        ];
        const revokeResults = {};
        for (const [mode, expected] of revokeCases) {
            revokeGrantMode = mode;
            await cursorRowErr.locator('button', { hasText: '撤銷授權' }).click();
            revokeResults[mode] = await waitErrText(dp, '[role="dialog"] .devsheet .grantask .err', expected);
        }
        revokeGrantMode = 'ok';
        const cursorStillListed = (await cursorRowErr.count()) === 1;
        report(
            'desktop: DeveloperSheet revoke errors explain cause and next step for 403, 429, offline and keep grant row',
            revokeCases.every(([mode, expected]) => revokeResults[mode] === expected) && cursorStillListed,
            JSON.stringify({ revokeResults, cursorStillListed }),
        );
        await dCtx.close();

        // 3c. 手機版 30 個快照：捲到第 25 個（#6）時，差異與還原錯誤訊息都在 .sheet 可視範圍內
        const editPhoneCtx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
        const pep = await editPhoneCtx.newPage();
        pep.on('pageerror', (e) => errs.push('phone-edit: ' + e.message));
        let phoneDocMode = 'ok';
        await editPhoneCtx.route('**/trip/api/**', async (route) => {
            const url = new URL(route.request().url());
            if (url.pathname === '/trip/api/room/tripdemo1234') {
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'edit' }) });
            }
            if (url.pathname === '/trip/api/room/tripdemo1234/state') {
                return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: snapBin });
            }
            if (url.pathname === '/trip/api/room/tripdemo1234/snapshots') {
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(makeSnapshots(30)) });
            }
            if (/^\/trip\/api\/room\/tripdemo1234\/snapshots\/\d+$/.test(url.pathname)) {
                const mockErr = fulfillMode(route, phoneDocMode);
                if (mockErr) return mockErr;
                return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: snapBin });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });
        await pep.goto(baseUrl + 'trip.schema.json');
        await pep.evaluate(async (arr) => {
            await new Promise((resolve, reject) => {
                const req = indexedDB.open('trip:tripdemo1234', 1);
                req.onupgradeneeded = () => {
                    req.result.createObjectStore('updates', { autoIncrement: true });
                    req.result.createObjectStore('custom');
                };
                req.onsuccess = () => {
                    const db = req.result;
                    const tx = db.transaction('updates', 'readwrite');
                    tx.objectStore('updates').add(new Uint8Array(arr));
                    tx.oncomplete = () => {
                        db.close();
                        resolve();
                    };
                    tx.onerror = () => reject(tx.error);
                };
                req.onerror = () => reject(req.error);
            });
        }, Array.from(snapBin));
        await pep.goto(baseUrl + '?layout=phone#/k/tripdemo1234.editsecret1234567890');
        await pep.waitForTimeout(800);
        await pep.locator('nav.tabbar button[aria-label="更多"]').click();
        await pep.locator('.morecard', { hasText: '變更紀錄與快照還原' }).waitFor({ timeout: 3000 });
        await pep.locator('.morecard', { hasText: '變更紀錄與快照還原' }).click();
        await pep.waitForFunction(() => document.querySelectorAll('.sheet .snapcard').length === 30, null, { timeout: 3000 });
        // 等待 BottomSheet 進場動畫結束（400ms × 1.5 = 600ms），避免捲動位置在動畫結束時偏移
        await pep.waitForTimeout(700);

        const pCard25 = pep.locator('.sheet .snapcard').nth(24);
        await pCard25.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await pep.waitForTimeout(100);
        const pToolbarOut = await toolbarAboveScrollView(pep.locator('.sheet .history .toolbar'));

        phoneDocMode = '429';
        await pCard25.locator('.snapbtn').click();
        const pDiffErr = await waitErrText(pep, '.sheet .snapcard.selected .diffbox .err', '請求過於頻繁，請稍候一分鐘再試。');
        const pDiffTopClear = (await pep.locator('.sheet .history > .err').count()) === 0;
        const pDiffVis = await inScrollView(pep.locator('.sheet .snapcard.selected .diffbox .err'));

        await pCard25.locator('.snapbtn').click();
        phoneDocMode = 'ok';
        await pCard25.locator('.snapbtn').click();
        await pCard25.locator('.diffbox button', { hasText: '還原這個版本' }).waitFor({ timeout: 3000 });
        await pCard25.locator('.diffbox button', { hasText: '還原這個版本' }).click();
        await pCard25.locator('.diffbox button', { hasText: '還原快照' }).waitFor({ timeout: 3000 });
        phoneDocMode = 'abort';
        await pCard25.locator('.diffbox button', { hasText: '還原快照' }).click();
        const pRestoreErr = await waitErrText(pep, '.sheet .snapcard.selected .diffbox .err', '目前離線，連上網路後再還原快照。');
        const pRestoreTopClear = (await pep.locator('.sheet .history > .err').count()) === 0;
        const pRestoreVis = await inScrollView(pep.locator('.sheet .snapcard.selected .diffbox .err'));
        report(
            'phone: 30 snapshots keeps diff (429) and restore (offline) errors visible inside .sheet scroll view at #25',
            pToolbarOut.above &&
                pDiffErr === '請求過於頻繁，請稍候一分鐘再試。' &&
                pDiffTopClear &&
                pDiffVis.ok &&
                pRestoreErr === '目前離線，連上網路後再還原快照。' &&
                pRestoreTopClear &&
                pRestoreVis.ok,
            JSON.stringify({ pToolbarOut, pDiffErr, pDiffTopClear, pDiffVis, pRestoreErr, pRestoreTopClear, pRestoreVis }),
        );
        await editPhoneCtx.close();

        // 4. 唯讀模式（桌面版 + 手機版）
        const roCtx = await browser.newContext({ viewport: { width: 1500, height: 960 } });
        const rp = await roCtx.newPage();
        rp.on('pageerror', (e) => errs.push('desktop-ro: ' + e.message));
        let snapshotRequests = 0;
        const roGrants = [
            { id: 'grant-ro-cursor', client: 'Cursor', host: 'cursor.sh', created: Date.now() - 86400000 * 2, used: Date.now() - 3600000, role: 'view', perm: 'read' },
        ];
        const roGrantAuthChecks = [];
        await roCtx.route('**/trip/api/**', async (route) => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.pathname === '/trip/api/room/readonlytrip1') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ role: url.searchParams.get('k') === 'viewsecret1234567890' ? 'view' : 'denied' }),
                });
            }
            if (url.pathname === '/trip/api/room/readonlytrip1/grants' && req.method() === 'GET') {
                const okHeader = req.headers()['x-trip-key'] === 'viewsecret1234567890';
                const noQueryKey = !url.searchParams.has('k');
                roGrantAuthChecks.push({ method: 'GET', okHeader, noQueryKey });
                if (!okHeader || !noQueryKey) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'invalid key' }) });
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(roGrants) });
            }
            if (url.pathname.startsWith('/trip/api/room/readonlytrip1/grants/') && req.method() === 'DELETE') {
                const okHeader = req.headers()['x-trip-key'] === 'viewsecret1234567890';
                const noQueryKey = !url.searchParams.has('k');
                const targetId = decodeURIComponent(url.pathname.slice('/trip/api/room/readonlytrip1/grants/'.length));
                roGrantAuthChecks.push({ method: 'DELETE', targetId, okHeader, noQueryKey });
                if (!okHeader || !noQueryKey) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'invalid key' }) });
                const idx = roGrants.findIndex((g) => g.id === targetId);
                if (idx < 0) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) });
                roGrants.splice(idx, 1);
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
            }
            if (url.pathname === '/trip/api/room/readonlytrip1/state') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/octet-stream',
                    body: snapBin,
                });
            }
            if (url.pathname.startsWith('/trip/api/room/readonlytrip1/snapshots')) {
                snapshotRequests++;
                return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'need edit key' }) });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });

        // 先寫入本機資料：用同一個網域、但不會開啟 App 的檔案（元件目錄在入口網站，開發時是另一個埠號）
        await rp.goto(baseUrl + 'trip.schema.json');
        await rp.evaluate(async (arr) => {
            await new Promise((resolve, reject) => {
                const req = indexedDB.open('trip:readonlytrip1', 1);
                req.onupgradeneeded = () => {
                    req.result.createObjectStore('updates', { autoIncrement: true });
                    req.result.createObjectStore('custom');
                };
                req.onsuccess = () => {
                    const db = req.result;
                    const tx = db.transaction('updates', 'readwrite');
                    tx.objectStore('updates').add(new Uint8Array(arr));
                    tx.oncomplete = () => {
                        db.close();
                        resolve();
                    };
                    tx.onerror = () => reject(tx.error);
                };
                req.onerror = () => reject(req.error);
            });
        }, Array.from(snapBin));

        await rp.goto(baseUrl + '?layout=desktop#/k/readonlytrip1.viewsecret1234567890');
        await rp.waitForTimeout(800);

        const roTagVisible = (await rp.locator('header.top').innerText()).includes('唯讀');
        const roUndoGone = (await rp.locator('header.top button[aria-label="復原"]').count()) === 0;
        const roAddBtnsGone =
            (await rp.locator('button', { hasText: '＋ 加入行程' }).count()) === 0 &&
            (await rp.locator('button', { hasText: '＋ 新增地點' }).count()) === 0;
        const roNoDragIds = (await rp.locator('[data-drag-id]').count()) === 0;
        const roNoCardActions =
            (await rp.locator('[aria-label="編輯行程"]').count()) === 0 &&
            (await rp.locator('[aria-label="刪除行程"]').count()) === 0;

        await rp.locator('.col .row', { hasText: '淺草寺' }).first().click();
        await rp.waitForTimeout(250);
        const roDetailOpen = (await rp.locator('.pane .detail h2').innerText()).includes('淺草寺');
        const roDetailNoEdit = (await rp.locator('.pane .detail button[aria-label="編輯"]').count()) === 0;

        await rp.locator('.col .travel.can').first().click();
        await rp.waitForTimeout(250);
        const roTravelDetailNoEdit = (await rp.locator('.pane .detail [aria-label="編輯交通"]').count()) === 0;

        await rp.locator('header.top button', { hasText: '共用' }).click();
        await rp.waitForTimeout(250);
        const roNoEditUrl = (await rp.locator('[role="dialog"] input[aria-label="可編輯連結"]').count()) === 0;
        const roHasViewUrl = (await rp.locator('[role="dialog"] input[aria-label="唯讀連結"]').count()) === 1;
        // 快照只有可編輯的 key 可以讀取：共用面板沒有快照的按鈕，從「更多」打開時只有操作紀錄
        const roNoSnapshotButton = (await rp.locator('[role="dialog"] button', { hasText: '查看快照歷史與還原' }).count()) === 0;
        const roShareText = await rp.locator('[role="dialog"]').innerText();
        const roShareClean =
            !roShareText.includes('已連接的 AI 應用程式') &&
            !roShareText.includes('MCP 端點') &&
            !roShareText.includes('開發者選項');
        await rp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await rp.waitForTimeout(300);
        await rp.locator('header.top button', { hasText: '更多' }).click();
        await rp.waitForTimeout(300);
        const roDevHiddenInitially = (await rp.locator('.morecard', { hasText: '開發者選項' }).count()) === 0;
        const roVerBtn = rp.locator('.morebox .appver');
        for (let i = 0; i < 5; i++) await roVerBtn.click();
        await rp.waitForTimeout(150);
        await rp.locator('.morecard', { hasText: '開發者選項' }).click();
        await rp.locator('[role="dialog"] .devsheet .grantlist .lr', { hasText: 'Cursor' }).waitFor({ timeout: 3000 }).catch(() => {});
        const roGrantCardText = await rp.locator('[role="dialog"] .devsheet .grantcard').innerText();
        const roShowsCursorOnly =
            roGrantCardText.includes('Cursor') &&
            !roGrantCardText.includes('可修改') &&
            roGrantCardText.includes('只能讀取') &&
            !roGrantCardText.includes('可編輯連結') &&
            roGrantCardText.includes('唯讀連結');
        const roCursorRow = rp.locator('[role="dialog"] .devsheet .grantlist .lr', { hasText: 'Cursor' });
        await roCursorRow.locator('button', { hasText: '撤銷' }).click();
        await rp.waitForTimeout(150);
        await roCursorRow.locator('button', { hasText: '撤銷授權' }).click();
        await rp.waitForTimeout(300);
        const roAfterRevoke = await rp.locator('[role="dialog"] .devsheet .grantcard').innerText();
        const roGetOk = roGrantAuthChecks.some((c) => c.method === 'GET' && c.okHeader && c.noQueryKey);
        const roDelOk = roGrantAuthChecks.some((c) => c.method === 'DELETE' && c.targetId === 'grant-ro-cursor' && c.okHeader && c.noQueryKey);
        report(
            'desktop: read-only ShareSheet omits MCP controls; 5 taps on version unlock DeveloperSheet showing only view grant and revoking via view x-trip-key header',
            roShareClean && roDevHiddenInitially && roShowsCursorOnly && !roAfterRevoke.includes('Cursor') && roAfterRevoke.includes('目前沒有已連接的 AI 應用程式') && roGetOk && roDelOk,
            JSON.stringify({ roShareClean, roDevHiddenInitially, roShowsCursorOnly, cursorRemoved: !roAfterRevoke.includes('Cursor'), roGetOk, roDelOk, roGrantAuthChecks }),
        );
        await rp.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await rp.waitForTimeout(300);
        const roHistoryCardGone = (await rp.locator('.morecard', { hasText: '變更紀錄' }).count()) === 0;
        const roNoSnapshotRequest = snapshotRequests === 0;

        report(
            'desktop: read-only link hides all mutations and change history across TopBar, Timeline, Details, More & ShareSheet',
            roTagVisible && roUndoGone && roAddBtnsGone && roNoDragIds && roNoCardActions && roDetailOpen && roDetailNoEdit && roTravelDetailNoEdit && roNoEditUrl && roHasViewUrl && roNoSnapshotButton && roHistoryCardGone && roNoSnapshotRequest,
            JSON.stringify({ roTagVisible, roUndoGone, roAddBtnsGone, roNoDragIds, roNoCardActions, roDetailOpen, roDetailNoEdit, roTravelDetailNoEdit, roNoEditUrl, roHasViewUrl, roNoSnapshotButton, roHistoryCardGone, roNoSnapshotRequest }),
        );
        await roCtx.close();

        // 手機版唯讀模式 + 無效連結復原
        const roPhoneCtx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
        const mp = await roPhoneCtx.newPage();
        mp.on('pageerror', (e) => errs.push('phone-ro: ' + e.message));
        await roPhoneCtx.route('**/trip/api/**', async (route) => {
            const url = new URL(route.request().url());
            if (url.pathname === '/trip/api/room/readonlytrip1') {
                return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'view' }) });
            }
            if (url.pathname === '/trip/api/room/readonlytrip1/state') {
                return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: snapBin });
            }
            if (url.pathname === '/trip/api/room/invalidtrip123') {
                return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'invalid key' }) });
            }
            return route.fulfill({ status: 404, body: 'not found' });
        });

        await mp.goto(baseUrl + 'trip.schema.json');
        await mp.evaluate(async (arr) => {
            await new Promise((resolve, reject) => {
                const req = indexedDB.open('trip:readonlytrip1', 1);
                req.onupgradeneeded = () => {
                    req.result.createObjectStore('updates', { autoIncrement: true });
                    req.result.createObjectStore('custom');
                };
                req.onsuccess = () => {
                    const db = req.result;
                    const tx = db.transaction('updates', 'readwrite');
                    tx.objectStore('updates').add(new Uint8Array(arr));
                    tx.oncomplete = () => {
                        db.close();
                        resolve();
                    };
                    tx.onerror = () => reject(tx.error);
                };
                req.onerror = () => reject(req.error);
            });
        }, Array.from(snapBin));

        await mp.goto(baseUrl + '?layout=phone#/k/readonlytrip1.viewsecret1234567890');
        await mp.waitForTimeout(800);

        const pRoTag = (await mp.locator('header.bar').innerText()).includes('唯讀');
        const pRoUndoGone = (await mp.locator('header.bar button[aria-label="復原"]').count()) === 0;
        const pRoAddGone = (await mp.locator('button', { hasText: '＋ 加入行程' }).count()) === 0;
        await mp.locator('.daylist .row', { hasText: '淺草寺' }).first().click();
        await mp.waitForTimeout(450);
        const pRoSheetNoEdit =
            (await mp.locator('.sheet .detail h2').innerText()).includes('淺草寺') &&
            (await mp.locator('.sheet .detail button[aria-label="編輯"]').count()) === 0 &&
            (await mp.locator('.sheet .detail [aria-label="刪除行程"]').count()) === 0;
        await mp.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await mp.waitForTimeout(450);

        // 無效連結與恢復按鈕
        await mp.goto(baseUrl + '?layout=phone#/k/invalidtrip123.wrongsecret1234567890');
        await mp.waitForTimeout(500);
        const invalidShown = (await mp.locator('.statecard h1').innerText()).includes('無法開啟這份旅程連結');
        await mp.locator('.statecard button', { hasText: '回到旅程清單' }).click();
        await mp.waitForTimeout(700);
        const recovered = (await mp.locator('.home').count()) === 1 && (await mp.evaluate(() => location.hash)) === '';

        report(
            'phone: read-only mode & invalid share link recovery work',
            pRoTag && pRoUndoGone && pRoAddGone && pRoSheetNoEdit && invalidShown && recovered,
            JSON.stringify({ pRoTag, pRoUndoGone, pRoAddGone, pRoSheetNoEdit, invalidShown, recovered }),
        );
        await roPhoneCtx.close();

        // 5. 還沒有內容的共用旅程：同步中的狀態卡，等太久才出現按鈕；同步完成但沒有內容時直接有按鈕
        const waitCtx = await browser.newContext({ viewport: { width: 1500, height: 960 } });
        await waitCtx.route('**/trip/api/**', (route) => {
            const { pathname } = new URL(route.request().url());
            // 空的 Yjs 更新：伺服器有這份旅程，但是沒有內容
            if (pathname === '/trip/api/room/emptytrip1234/state') return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.from([0, 0]) });
            if (pathname.endsWith('/state')) return route.fulfill({ status: 503, body: '' });
            return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'view' }) });
        });
        const openCard = async (id) => {
            const p = await waitCtx.newPage();
            p.on('pageerror', (e) => errs.push('state-card: ' + e.message));
            await p.goto(baseUrl + `?layout=desktop#/k/${id}.viewsecret1234567890`);
            await p.locator('.statecard').waitFor();
            return p;
        };
        const cardOf = (p) =>
            p.locator('.statecard').evaluate((el) => ({
                title: el.querySelector('h1').textContent.trim(),
                text: el.querySelector('p').textContent.trim(),
                buttons: [...el.querySelectorAll('button')].map((b) => b.textContent.trim()),
                actionRows: el.querySelectorAll('.stateactions').length,
            }));

        const wp = await openCard('waitingtrip12');
        const syncing = await cardOf(wp);
        await wp.locator('.statecard button').waitFor({ timeout: 6000 }).catch(() => {});
        const syncingLate = await cardOf(wp);
        report(
            'desktop: syncing card has no button at first, then offers the way back after waiting',
            syncing.title === '正在同步雲端旅程…' && syncing.text.startsWith('正在從雲端房間載入') && syncing.buttons.length === 0 && syncing.actionRows === 0 &&
                syncingLate.title === syncing.title && syncingLate.buttons.join() === '回到旅程清單',
            JSON.stringify({ syncing, syncingLate }),
        );

        // 等候的時間是 3 秒，所以 2 秒內出現的按鈕是因為沒有內容，不是因為等太久
        const ep = await openCard('emptytrip1234');
        await ep.locator('.statecard button').waitFor({ timeout: 2000 }).catch(() => {});
        const emptyCard = await cardOf(ep);
        await ep.locator('.statecard button').click({ timeout: 2000 }).catch(() => {});
        const wentHome = await ep.locator('.home').waitFor({ timeout: 3000 }).then(() => true, () => false);
        report(
            'desktop: empty shared trip card shows its own text and a button back to the trip list at once',
            emptyCard.title === '這份共用旅程目前沒有內容' && emptyCard.text.startsWith('已連線到雲端房間') && emptyCard.buttons.join() === '回到旅程清單' && wentHome,
            JSON.stringify({ emptyCard, wentHome }),
        );
        await waitCtx.close();

        if (errs.length) failed++;
        console.log(errs.length ? errs : 'no page errors');
        if (failed) process.exit(1);
    } finally {
        await browser.close();
    }
})();
