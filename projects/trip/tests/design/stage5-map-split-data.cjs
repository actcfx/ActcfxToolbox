// 驗證階段 5：地圖投影與外部連結、分帳與匯率更新、YAML / .ics / KML / AI 匯入匯出、唯讀權限保護。
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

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
        // 1. Desktop checks
        const ctx = await browser.newContext({ viewport: { width: 1500, height: 960 }, acceptDownloads: true });
        await offline(ctx);
        const page = await ctx.newPage();
        page.on('pageerror', (e) => {
            errs.push('desktop: ' + e.message);
            console.log('PAGEERROR desktop:', e.message);
        });

        await ctx.route('**/trip/api/rates**', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    base: 'TWD',
                    rates: { JPY: 0.25, USD: 32.5 },
                    updated: '2026-12-19T00:00:00Z',
                }),
            });
        });

        await openTrip(page, baseUrl + '?layout=desktop');
        await page.waitForTimeout(900);

        // Capture Yjs IndexedDB snapshot for read-only room test
        const Y = await import('yjs');
        const initialUpdates = await page.evaluate(async () => {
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

        // MapView coordinate fallback, nav link, and stop list
        const mapPins = await page.locator('.pane .map button.pinbtn').count();
        const navHref = await page.locator('.pane .map .nav a').getAttribute('href');
        const navTarget = await page.locator('.pane .map .nav a').getAttribute('target');
        report(
            'desktop map: renders coordinate-projected pins and external Google nav link',
            mapPins >= 2 && !!navHref && navHref.startsWith('https://www.google.com/maps/') && navTarget === '_blank',
            JSON.stringify({ mapPins, navHref, navTarget }),
        );

        await page.locator('.pane .map button', { hasText: '地點清單' }).click();
        await page.waitForTimeout(150);
        const stopLinks = await page.locator('.pane .map .stoplist a').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
        report(
            'desktop map: stop list shows Google and Apple Maps links',
            stopLinks.some((h) => h && h.includes('google.com/maps')) && stopLinks.some((h) => h && h.includes('maps.apple.com')),
            JSON.stringify(stopLinks.slice(0, 4)),
        );

        await page.locator('.pane .map .stoplist button').first().click();
        await page.waitForTimeout(200);
        const detailShown = await page.locator('.pane .detail').count();
        report('desktop map: clicking stop opens item detail', detailShown === 1);

        // 地圖上的按鈕：打開行程時是「導航」（從目前位置出發），打開交通時是「路線」（那一段路）；關掉以後是「路線」（整天）
        const navLinks = async (p, day, box) => {
            const nav = p.locator(`${box} .map .nav a`);
            // 三個重疊的地點疊成一疊：兩個按鈕、四個圓點
            const piles = async () => [await p.locator(`${box} .map button.pinbtn`).count(), await p.locator(`${box} .map .pinbtn .pin`).count()].join();
            await p.locator(`${day} [data-drag-id="skytree"]`).click();
            await p.waitForTimeout(500);
            const item = await nav.getAttribute('href');
            const itemLabel = (await nav.innerText()).trim();
            const itemPiles = await piles();
            if (box === '.sheet') {
                await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
                await p.waitForTimeout(550);
            }
            await p.locator(`${day} .block`, { has: p.locator('[data-drag-id="skytree"]') }).locator('.travel').click();
            await p.waitForTimeout(500);
            const leg = await nav.getAttribute('href');
            const legLabel = (await nav.innerText()).trim();
            const legPiles = await piles();
            const marked = await p.locator(`${box} .map button.pinbtn[aria-current]`).evaluateAll((els) => els.map((e) => e.title).join('・'));
            return { item, itemLabel, itemPiles, leg, legLabel, legPiles, marked, links: await p.locator(`${box} .detail a`, { hasText: '地圖' }).count() };
        };
        // 一疊重疊的地點，和選到的地點
        const PILE = 'button.pinbtn:has(.pin:nth-child(2))';
        const current = (p, map) => p.locator(`${map} button.pinbtn[aria-current]`).evaluateAll((els) => els.map((e) => e.title).join('・'));
        const D1_CYCLE = '淺草站前飯店 → 淺草寺 → 東京晴空塔 → 淺草站前飯店';
        const deskNav = await navLinks(page, '.col', '.pane');
        const q = (href) => Object.fromEntries(new URL(href).searchParams);
        report(
            'desktop map: item opens directions from the current location, travel opens its own leg and marks the destination',
            !q(deskNav.item).origin && q(deskNav.item).destination === '35.7101,139.8107' && q(deskNav.leg).origin === '35.7148,139.7967' && q(deskNav.leg).destination === '35.7101,139.8107' && deskNav.marked === '東京晴空塔' && deskNav.links === 0 && deskNav.itemLabel === '導航' && deskNav.legLabel === '路線',
            JSON.stringify(deskNav),
        );
        await page.locator('.pane .detail [aria-label="關閉詳細資訊"]').click();
        await page.waitForTimeout(400);
        const navAfterClose = await page.locator('.pane .map .nav a').getAttribute('href');
        const labelAfterClose = (await page.locator('.pane .map .nav a').innerText()).trim();
        report('desktop map: closing the travel detail returns to the route of the day', navAfterClose === navHref && labelAfterClose === '路線', `${labelAfterClose} ${navAfterClose}`);

        report('small map: overlapping places are one pile, for an open item and an open travel', deskNav.itemPiles === '2,4' && deskNav.legPiles === '2,4', `${deskNav.itemPiles} ${deskNav.legPiles}`);
        // 打開機場（在這一疊外面），再一直點這一疊
        await page.locator('.col [data-drag-id="nrt"]').click();
        await page.waitForTimeout(700);
        const pile = page.locator(`.pane .map ${PILE}`);
        const deskCycle = [];
        for (let i = 0; i < 4; i++) {
            await pile.click();
            await page.waitForTimeout(300);
            deskCycle.push(await current(page, '.pane .map'));
        }
        report('desktop small map: more clicks on a pile open its places in turn', deskCycle.join(' → ') === D1_CYCLE, deskCycle.join(' → '));
        // 露出的邊緣也是這一疊：點最下面那個圓點的右下角
        const low = await pile.locator('.pin').first().boundingBox();
        const edge = (low.width / 2 - 3) / Math.SQRT2;
        await page.mouse.click(low.x + low.width / 2 + edge, low.y + low.height / 2 + edge);
        await page.waitForTimeout(300);
        const afterEdge = await current(page, '.pane .map');
        report('desktop small map: a click on the visible edge of a lower pin counts as the pile', afterEdge === '淺草寺', afterEdge);
        await pile.focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        const afterKey = await page.evaluate(() => [document.activeElement?.title, document.activeElement?.getAttribute('aria-label')]);
        report('desktop small map: Enter opens the next place and the pile keeps the focus', afterKey[0] === '東京晴空塔' && /淺草站前飯店、淺草寺/.test(afterKey[1] || ''), JSON.stringify(afterKey));
        await page.locator('.pane .detail [aria-label="關閉詳細資訊"]').click();
        await page.waitForTimeout(400);

        // Pool filter: 分類 and 優先度 are separate groups; a place must match both
        const group = (l) => page.locator(`.pool [role="group"][aria-label="${l}"]`);
        const groups = await Promise.all(['分類', '優先度'].map(async (l) => (await group(l).locator('button').allInnerTexts()).join(' ')));
        report('desktop pool: separate 分類 and 優先度 filters without counts', groups[0] === '全部 景點 美食 購物 其他 無' && groups[1] === '全部 必去 想去 無', JSON.stringify(groups));
        const poolTags = () => page.locator('.pool .placelist .pi').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('.tag')].map((t) => t.textContent.trim()).join('・')));
        await group('分類').locator('button', { hasText: '景點' }).click();
        await group('優先度').locator('button', { hasText: '必去' }).click();
        await page.waitForTimeout(700);
        const both = await poolTags();
        report('desktop pool: 景點 and 必去 together show only places with both tags', both.length > 0 && both.every((t) => t.includes('景點') && t.includes('必去')), JSON.stringify(both));
        for (const l of ['分類', '優先度']) await group(l).locator('button', { hasText: '全部' }).click();
        await page.waitForTimeout(700);

        // D4 full-scenario showcase: 勉強 warning on SHIBUYA SKY & 無座標 tag in MapView stop list
        await page.locator('nav.dates button', { hasText: 'D4' }).click();
        // 等換頁的動畫結束：動畫中有新舊兩天的地圖
        await page.waitForTimeout(700);
        const skyText = await page.locator('.col [data-drag-id="shibuya_sky"]').innerText();
        await page.locator('.pane .map button', { hasText: '地點清單' }).click();
        await page.waitForTimeout(150);
        const d4StopListText = await page.locator('.pane .map .stoplist').innerText();
        report(
            'desktop D4: shows 勉強 warning on SHIBUYA SKY and 無座標 tag for 原宿快閃市集',
            skyText.includes('勉強') && d4StopListText.includes('原宿快閃市集') && d4StopListText.includes('無座標'),
            JSON.stringify({ hasTight: skyText.includes('勉強'), hasNoCoord: d4StopListText.includes('無座標') }),
        );
        await page.locator('.pane .map button', { hasText: '地點清單' }).click();
        await page.waitForTimeout(150);

        // Overview map day switch
        await page.getByRole('button', { name: '總覽' }).click();
        await page.waitForTimeout(300);
        await page.getByRole('button', { name: '地圖', exact: true }).click();
        await page.waitForTimeout(250);
        const ovPinAll = await page.locator('.ovmap button.pinbtn').count();
        await page.locator('.mapchips button', { hasText: 'D1' }).click();
        await page.waitForTimeout(200);
        const ovNavHref = await page.locator('.ovmap .nav a').getAttribute('href');
        report(
            'desktop overview map: switches days and exposes nav link for single day',
            ovPinAll >= 2 && !!ovNavHref && ovNavHref.startsWith('https://www.google.com/maps/'),
            JSON.stringify({ ovPinAll, ovNavHref }),
        );

        // SplitPanel: add member, add all / aa / exact expenses, refresh rates, mark paid, undo/redo, reload
        await page.locator('header button', { hasText: '分帳' }).click();
        await page.waitForTimeout(250);

        const dialog = page.locator('[role="dialog"]');
        const settings = async () => {
            await page.locator('.splitwrap button[aria-label="分帳設定"]').click();
            await page.waitForTimeout(500);
        };
        const closeDialog = async () => {
            await dialog.getByLabel('關閉').click();
            await page.waitForTimeout(500);
        };
        await settings();
        const chips = dialog.locator('.members button.chip');
        await dialog.getByLabel('新增成員').click();
        await page.getByLabel('新成員名稱').fill('小明');
        await dialog.getByRole('button', { name: '新增', exact: true }).click();
        await page.waitForTimeout(150);
        const hasNewMember = await chips.filter({ hasText: '小明' }).count();
        report('split: adds member 小明', hasNewMember === 1);

        await chips.filter({ hasText: '華' }).click();
        await dialog.getByRole('button', { name: '刪除', exact: true }).click();
        await page.waitForTimeout(150);
        const refused = await dialog.locator('[role="alert"]').innerText();
        report('split: does not remove a member with expenses', refused.includes('無法刪除') && (await chips.filter({ hasText: '華' }).count()) === 1, refused);
        await closeDialog();

        await page.locator('button', { hasText: '＋ 新增帳目' }).click();
        await page.waitForTimeout(150);
        await page.getByLabel('帳目名稱').fill('淺草午餐');
        await page.getByLabel('帳目金額').fill('3000');
        await page.locator('[role="dialog"] button', { hasText: '儲存帳目' }).click();
        await page.waitForTimeout(200);

        await page.locator('button', { hasText: '＋ 新增帳目' }).click();
        await page.waitForTimeout(150);
        await page.getByLabel('帳目名稱').fill('各自買伴手禮');
        await page.locator('[role="dialog"] .payers').getByRole('button', { name: '各付各的', exact: true }).click();
        await page.getByLabel('華 金額').fill('500');
        await page.locator('[role="dialog"] button', { hasText: '儲存帳目' }).click();
        await page.waitForTimeout(200);

        await page.locator('button', { hasText: '＋ 新增帳目' }).click();
        await page.waitForTimeout(150);
        await page.getByLabel('帳目名稱').fill('居酒屋');
        await page.locator('[role="dialog"] button', { hasText: '各自金額' }).click();
        await page.getByLabel('帳目金額').fill('4000');
        await page.getByLabel('華 金額').fill('1000');
        await page.getByLabel('美 金額').fill('3000');
        await page.locator('[role="dialog"] button', { hasText: '儲存帳目' }).click();
        await page.waitForTimeout(250);

        const rows = page.locator('.splitwrap .day .lr');
        const expCount = await rows.count();
        const beforeRate = await page.locator('.splitwrap .hero').innerText();
        await settings();
        await dialog.locator('button', { hasText: '更新匯率' }).click();
        await page.waitForTimeout(300);
        await closeDialog();
        const afterRate = await page.locator('.splitwrap .hero').innerText();
        report(
            'split: saves all/aa/exact expenses (total 10) and refreshes rates (JPY->0.25)',
            expCount === 10 && beforeRate !== afterRate && afterRate.includes('16,745'),
            JSON.stringify({ expCount, beforeRate, afterRate }),
        );

        const mark = page.locator('.settle section', { has: page.getByRole('heading', { name: '欠錢還錢', exact: true }) }).locator('.lr .hit');
        const transfersBefore = await mark.count();
        await mark.first().click();
        await dialog.getByRole('button', { name: '還錢', exact: true }).click();
        await dialog.waitFor({ state: 'detached' });
        const transfersAfter = await mark.count();
        const paidCount = await page.locator('.settle section', { has: page.getByRole('heading', { name: '還錢紀錄', exact: true }) }).locator('.lr').count();
        report(
            'split: marking transfer paid reduces pending transfers',
            transfersAfter < transfersBefore && paidCount === 2,
            JSON.stringify({ transfersBefore, transfersAfter, paidCount }),
        );

        // Reload persistence check
        await page.reload();
        await page.waitForTimeout(900);
        await page.locator('header button', { hasText: '分帳' }).click();
        await page.waitForTimeout(250);
        const expAfterReload = await rows.count();
        report('split: expenses persist across reload', expAfterReload === 10, String(expAfterReload));

        // DataSheet: export preview + downloads + invalid YAML + valid fenced YAML + undo
        await page.locator('header button', { hasText: '更多' }).click();
        await page.waitForTimeout(200);
        await page.locator('.morecard', { hasText: '匯入與匯出' }).click();
        await page.waitForTimeout(200);

        await page.locator('.datasheet button', { hasText: '展開' }).click();
        const yamlPreview = await page.getByLabel('目前的 YAML').inputValue();
        report('data: YAML preview renders schemaVersion 2', yamlPreview.includes('schemaVersion: 2'));

        const downloads = [];
        for (const label of ['下載 .yaml', '下載 .ics', '下載 .kml']) {
            const dlPromise = page.waitForEvent('download');
            await page.locator('.datasheet button', { hasText: label }).click();
            const dl = await dlPromise;
            downloads.push(dl.suggestedFilename());
        }
        report(
            'data: triggers .yaml, .ics, and .kml downloads',
            downloads.some((f) => f.endsWith('.yaml')) && downloads.some((f) => f.endsWith('.ics')) && downloads.some((f) => f.endsWith('.kml')),
            JSON.stringify(downloads),
        );

        await page.locator('.datasheet button', { hasText: '匯入' }).click();
        await page.waitForTimeout(150);
        await page.getByLabel('YAML 內容').fill('schemaVersion: 2\ntrip: [bad');
        await page.locator('.datasheet button', { hasText: '檢查並預覽差異' }).click();
        const errShown = await page.locator('.errbox').count();
        report('data: invalid YAML shows line error', errShown === 1);

        const nextYaml = yamlPreview.replace('東京五日遊', '東京六日匯入測試');
        await page.getByLabel('YAML 內容').fill('```yaml\n' + nextYaml + '\n```');
        await page.locator('.datasheet button', { hasText: '檢查並預覽差異' }).click();
        await page.waitForTimeout(150);
        const diffCount = await page.locator('.diffrow').count();
        await page.locator('.datasheet button', { hasText: '套用匯入' }).click();
        await page.waitForTimeout(250);
        const titleAfterImport = await page.locator('header').innerText();
        await page.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await page.waitForTimeout(200);
        await page.getByRole('button', { name: '復原' }).click();
        await page.waitForTimeout(250);
        const titleAfterUndo = await page.locator('header').innerText();
        report(
            'data: fenced YAML shows diff, imports, and undoes in 1 step',
            diffCount > 0 && titleAfterImport.includes('東京六日匯入測試') && titleAfterUndo.includes('東京五日遊'),
            JSON.stringify({ diffCount, titleAfterImport: titleAfterImport.slice(0, 30), titleAfterUndo: titleAfterUndo.slice(0, 30) }),
        );

        // Read-only viewKey check (seeded from IndexedDB snapshot like sync-share.cjs)
        const roCtx = await browser.newContext({ viewport: { width: 1500, height: 960 } });
        await offline(roCtx);
        const roPage = await roCtx.newPage();
        roPage.on('pageerror', (e) => {
            errs.push('readonly: ' + e.message);
            console.log('PAGEERROR readonly:', e.message);
        });
        await roCtx.route('**/trip/api/room/rostage5trip1**', async (route) => {
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'view' }) });
        });
        // 先寫入本機資料：用同一個網域、但不會開啟 App 的檔案（元件目錄在入口網站，開發時是另一個埠號）
        await roPage.goto(baseUrl + 'trip.schema.json');
        await roPage.evaluate(async (arr) => {
            await new Promise((resolve, reject) => {
                const req = indexedDB.open('trip:rostage5trip1', 1);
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
        await roPage.goto(baseUrl + '?layout=desktop#/k/rostage5trip1.viewsecret1234567890');
        await roPage.waitForTimeout(800);

        await roPage.locator('header button', { hasText: '分帳' }).click();
        await roPage.waitForTimeout(250);
        const roSplitVisible = (await roPage.locator('.splitwrap').count()) === 1;
        const roNoAddExpense = (await roPage.locator('button', { hasText: '＋ 新增帳目' }).count()) === 0;
        const roNoMark = (await roPage.locator('.splitwrap button', { hasText: '還錢' }).count()) === 0;
        await roPage.locator('.splitwrap button[aria-label="分帳設定"]').click();
        await roPage.waitForTimeout(500);
        const roNoRefreshRates = (await roPage.locator('button', { hasText: '更新匯率' }).count()) === 0;
        const roNoNewMember = (await roPage.getByLabel('新成員名稱').count()) === 0;
        await roPage.locator('[role="dialog"]').getByLabel('關閉').click();
        await roPage.waitForTimeout(500);

        await roPage.locator('header button', { hasText: '更多' }).click();
        await roPage.waitForTimeout(200);
        await roPage.locator('.morecard', { hasText: '匯入與匯出' }).click();
        await roPage.waitForTimeout(200);
        const roHasExportYaml = (await roPage.locator('.datasheet button', { hasText: '下載 .yaml' }).count()) === 1;
        await roPage.locator('.datasheet button', { hasText: '匯入' }).click();
        await roPage.waitForTimeout(150);
        const roImportBlocked = (await roPage.locator('.datasheet').innerText()).includes('目前為唯讀權限，無法匯入覆蓋行程。');
        const roNoImportArea = (await roPage.locator('.datasheet textarea').count()) === 0;
        const roNoImportBtn = (await roPage.locator('.datasheet button', { hasText: '套用匯入' }).count()) === 0;

        report(
            'readonly: hides SplitPanel mutations, allows export, blocks DataSheet import',
            roSplitVisible && roNoAddExpense && roNoMark && roNoRefreshRates && roNoNewMember && roHasExportYaml && roImportBlocked && roNoImportArea && roNoImportBtn,
            JSON.stringify({ roSplitVisible, roNoAddExpense, roNoMark, roNoRefreshRates, roNoNewMember, roHasExportYaml, roImportBlocked, roNoImportArea, roNoImportBtn }),
        );
        await roCtx.close();

        // 2. Phone checks: Map tab without nav.dates, day chip switch, focus card jump to trip
        const pCtx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true });
        await offline(pCtx);
        const pPage = await pCtx.newPage();
        pPage.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await openTrip(pPage, baseUrl + '?layout=phone');
        await pPage.waitForTimeout(900);

        const phoneNav = await navLinks(pPage, '.daylist', '.sheet');
        report('phone map: same links and labels as the desktop for the same item and leg', JSON.stringify(phoneNav) === JSON.stringify(deskNav), JSON.stringify(phoneNav));
        await pPage.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await pPage.waitForTimeout(550);

        // 小地圖很矮，圓點都要在「導航」按鈕下面（至少 4px）；成田機場在最右上方
        await pPage.locator('.daylist [data-drag-id="nrt"]').click();
        await pPage.waitForTimeout(700);
        const airport = await pPage.locator('.sheet .map').evaluate((map) => {
            const box = (s) => map.querySelector(s).getBoundingClientRect();
            const bottom = box('.nav a').bottom;
            return {
                button: bottom - map.getBoundingClientRect().top,
                airport: box('button.pinbtn[aria-current] .pin:last-child').top - bottom,
                all: Math.min(...[...map.querySelectorAll('.pinbtn .pin')].map((p) => p.getBoundingClientRect().top - bottom)),
            };
        });
        report('phone item map: every pin stays below the navigation button', Math.abs(airport.button - 44) < 0.5 && airport.airport >= 3.9 && airport.all >= 3.9, JSON.stringify(airport));
        await pPage.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await pPage.waitForTimeout(550);
        await pPage.locator('nav.tabbar button[aria-label="地圖"]').dispatchEvent('click');
        await pPage.waitForTimeout(500);
        const hasNavDates = await pPage.locator('.page:not(.off):not(.leaving) nav.dates').count();
        const phonePinsBefore = await pPage.locator('.mapfill button.pinbtn').count();
        const phonePiles = await pPage.locator(`.mapfill ${PILE}`).count();
        const mostLayers = await pPage.locator('.mapfill button.pinbtn').evaluateAll((els) => Math.max(...els.map((e) => e.querySelectorAll('.pin').length)));
        report('phone map overview: dense stops are piles with at most two lower layers', phonePiles >= 2 && mostLayers === 3, JSON.stringify({ phonePinsBefore, phonePiles, mostLayers }));

        await pPage.locator('.mapdaychips button', { hasText: 'D1' }).click();
        await pPage.waitForTimeout(250);
        const phoneCycle = [];
        for (let i = 0; i < 4; i++) {
            await pPage.locator(`.mapfill ${PILE}`).click();
            await pPage.waitForTimeout(150);
            phoneCycle.push(await pPage.locator('.mapfocuscard .mfhead strong').innerText());
        }
        report('phone map D1: more taps on a pile open its places in turn', phoneCycle.join(' → ') === D1_CYCLE, phoneCycle.join(' → '));
        for (let i = 0; i < 2; i++) {
            await pPage.locator(`.mapfill ${PILE}`).click();
            await pPage.waitForTimeout(150);
        }
        const focusSkytree = await pPage.locator('.mapfocuscard .mfhead strong').innerText();
        const focusNav = await pPage.locator('.mapfill .nav a').getAttribute('href');
        // 文字替換的動畫還沒結束時，舊文字也在按鈕裡（aria-hidden），所以只讀目前的文字
        const focusLabel = (await pPage.locator('.mapfill .nav a .t:not([aria-hidden])').innerText()).trim();
        report('phone map tab: a selected place uses the same link as its open item', focusNav === deskNav.item && focusLabel === '導航', `${focusLabel} ${focusNav}`);
        await pPage.locator('.mapfocuscard button', { hasText: '查看行程' }).click();
        await pPage.waitForTimeout(500);
        const activeTab = await pPage.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
        report(
            'phone map D1: no nav.dates, and the focus card jumps to the trip item',
            hasNavDates === 0 && focusSkytree.includes('東京晴空塔') && activeTab === '行程',
            JSON.stringify({ hasNavDates, focusSkytree, activeTab }),
        );

        await pPage.locator('nav.tabbar button[aria-label="分帳"]').dispatchEvent('click');
        await pPage.waitForTimeout(500);
        const phoneSplit = await pPage.locator('.splitwrap.phone').count();
        report('phone split: renders SplitPanel phone variant', phoneSplit === 1);

        await pCtx.close();
        await ctx.close();
    } finally {
        await browser.close();
    }

    if (errs.length) console.log('Errors:', errs);
    else console.log('no page errors');
    process.exit(failed || errs.length ? 1 : 0);
})();
