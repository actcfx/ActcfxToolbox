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
        await page.waitForTimeout(300);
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
        const ovClusters = await page.locator('.ovmap button.clusterbtn').count();
        await page.locator('.mapchips button', { hasText: 'D1' }).click();
        await page.waitForTimeout(200);
        const ovNavHref = await page.locator('.ovmap .nav a').getAttribute('href');
        report(
            'desktop overview map: switches days and exposes nav link for single day',
            ovPinAll + ovClusters >= 2 && !!ovNavHref && ovNavHref.startsWith('https://www.google.com/maps/'),
            JSON.stringify({ ovPinAll, ovClusters, ovNavHref }),
        );

        // SplitPanel: add member, add all / aa / exact expenses, refresh rates, mark paid, undo/redo, reload
        await page.locator('header button', { hasText: '分帳' }).click();
        await page.waitForTimeout(250);

        await page.getByLabel('新成員名稱').fill('小明');
        await page.locator('.memberadd button', { hasText: '新增' }).click();
        await page.waitForTimeout(150);
        const hasNewMember = await page.locator('.mchip', { hasText: '小明' }).count();
        report('split: adds member 小明', hasNewMember === 1);

        await page.locator('button', { hasText: '＋ 新增帳目' }).click();
        await page.waitForTimeout(150);
        await page.getByLabel('帳目名稱').fill('淺草午餐');
        await page.getByLabel('帳目金額').fill('3000');
        await page.locator('.formcard button', { hasText: '儲存' }).click();
        await page.waitForTimeout(200);

        await page.locator('button', { hasText: '＋ 新增帳目' }).click();
        await page.waitForTimeout(150);
        await page.getByLabel('帳目名稱').fill('伴手禮 AA');
        await page.locator('.formcard button', { hasText: 'AA' }).click();
        await page.getByLabel('華 金額').fill('500');
        await page.locator('.formcard button', { hasText: '儲存' }).click();
        await page.waitForTimeout(200);

        await page.locator('button', { hasText: '＋ 新增帳目' }).click();
        await page.waitForTimeout(150);
        await page.getByLabel('帳目名稱').fill('居酒屋指定');
        await page.locator('.formcard button', { hasText: '指定金額' }).click();
        await page.getByLabel('帳目金額').fill('4000');
        await page.getByLabel('華 金額').fill('1000');
        await page.getByLabel('美 金額').fill('3000');
        await page.locator('.formcard button', { hasText: '儲存' }).click();
        await page.waitForTimeout(250);

        const expCount = await page.locator('.exprow').count();
        const beforeRate = await page.locator('.splitwrap .sub').first().innerText();
        await page.locator('button', { hasText: '更新匯率' }).click();
        await page.waitForTimeout(300);
        const afterRate = await page.locator('.splitwrap .sub').first().innerText();
        report(
            'split: saves all/aa/exact expenses (total 10) and refreshes rates (JPY->0.25)',
            expCount === 10 && beforeRate !== afterRate && afterRate.includes('16,745'),
            JSON.stringify({ expCount, beforeRate, afterRate }),
        );

        const markBtn = page.locator('.transferrow button', { hasText: '標記已還' }).first();
        const transfersBefore = await page.locator('.transferrow button', { hasText: '標記已還' }).count();
        await markBtn.click();
        await page.waitForTimeout(200);
        const transfersAfter = await page.locator('.transferrow button', { hasText: '標記已還' }).count();
        const paidCount = await page.locator('.transferrow.paid').count();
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
        const expAfterReload = await page.locator('.exprow').count();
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
        const roNoRefreshRates = (await roPage.locator('button', { hasText: '更新匯率' }).count()) === 0;
        const roNoNewMember = (await roPage.getByLabel('新成員名稱').count()) === 0;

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
            roSplitVisible && roNoAddExpense && roNoRefreshRates && roNoNewMember && roHasExportYaml && roImportBlocked && roNoImportArea && roNoImportBtn,
            JSON.stringify({ roSplitVisible, roNoAddExpense, roNoRefreshRates, roNoNewMember, roHasExportYaml, roImportBlocked, roNoImportArea, roNoImportBtn }),
        );
        await roCtx.close();

        // 2. Phone checks: Map tab without nav.dates, day chip switch, focus card jump to trip
        const pCtx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true });
        await offline(pCtx);
        const pPage = await pCtx.newPage();
        pPage.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await openTrip(pPage, baseUrl + '?layout=phone');
        await pPage.waitForTimeout(900);

        await pPage.locator('nav.tabbar button[aria-label="地圖"]').dispatchEvent('click');
        await pPage.waitForTimeout(500);
        const hasNavDates = await pPage.locator('.page:not(.off):not(.leaving) nav.dates').count();
        const phonePinsBefore = await pPage.locator('.mapfill button.pinbtn').count();
        const phoneClusterCount = await pPage.locator('.mapfill button.clusterbtn').count();
        let clusterExpandedOk = false;
        let clusterCollapsedOk = false;
        if (phoneClusterCount > 0) {
            await pPage.locator('.mapfill button.clusterbtn').first().click();
            await pPage.waitForTimeout(200);
            const closeVisible = (await pPage.locator('.mapfill button.clusterclose').count()) === 1;
            const pinsAfterExpand = await pPage.locator('.mapfill button.pinbtn').count();
            clusterExpandedOk = closeVisible && pinsAfterExpand > phonePinsBefore;
            await pPage.locator('.mapfill button.clusterclose').click();
            await pPage.waitForTimeout(200);
            const pinsAfterCollapse = await pPage.locator('.mapfill button.pinbtn').count();
            clusterCollapsedOk = (await pPage.locator('.mapfill button.clusterclose').count()) === 0 && pinsAfterCollapse === phonePinsBefore;
        }
        report(
            'phone map overview: clusters dense stops, expands and collapses cleanly',
            phoneClusterCount > 0 && clusterExpandedOk && clusterCollapsedOk,
            JSON.stringify({ phonePinsBefore, phoneClusterCount, clusterExpandedOk, clusterCollapsedOk }),
        );

        await pPage.locator('.mapdaychips button', { hasText: 'D1' }).click();
        await pPage.waitForTimeout(250);
        await pPage.locator('.mapfill button.pinbtn[aria-label="淺草站前飯店"]').click();
        await pPage.waitForTimeout(150);
        const focusHotel = await pPage.locator('.mapfocuscard .mfhead strong').innerText();
        await pPage.locator('.mapfill button.pinbtn[aria-label="東京晴空塔"]').click();
        await pPage.waitForTimeout(150);
        const focusSkytree = await pPage.locator('.mapfocuscard .mfhead strong').innerText();
        await pPage.locator('.mapfocuscard button', { hasText: '查看行程' }).click();
        await pPage.waitForTimeout(500);
        const activeTab = await pPage.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
        report(
            'phone map D1: no nav.dates, separates overlapping Asakusa pins for direct clicks, and jumps to trip item',
            hasNavDates === 0 && focusHotel.includes('淺草站前飯店') && focusSkytree.includes('東京晴空塔') && activeTab === '行程',
            JSON.stringify({ hasNavDates, focusHotel, focusSkytree, activeTab }),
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
