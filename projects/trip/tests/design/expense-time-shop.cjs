// 帳目時間與店名（電腦和手機）：
//   1. 舊資料沒有時間與店名時，第二行不出現多餘的「·」
//   2. 名稱和店名皆空時不能儲存
//   3. 店名可從旅程地點選擇或自由輸入，展開清單時按 Esc 只關閉清單不關閉表單
//   4. 只填店名時以店名當名稱且第二行不重複顯示店名；只填時間（含 2530 → 25:30）不留多餘「·」
//   5. 同時填寫時間與店名時，第二行在付款人頭像前顯示「19:30 · 淺草今半」
//   6. 同一天的帳目依時間排序，無時間的排在最後並維持原本順序
//   7. 切換 24 小時制後，花費明細與個人花費詳細內容同步顯示「01:30 隔天」
//   8. 復原會還原剛新增的帳目
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const [, , base, out, catalogUrl] = process.argv;
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const hasStrayDot = (text) => /(^|\s)·(\s|$)|··/.test(text.replace(/\s+/g, ' ').trim());

    const check = async (kind) => {
        const phone = kind === 'phone';
        const errs = [];
        const ctx = await browser.newContext(
            phone
                ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light' }
                : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' },
        );
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(7000);
        p.on('pageerror', (e) => errs.push(e.message));
        const wait = (ms = 500) => p.waitForTimeout(ms);
        const press = (loc) => (phone ? loc.tap() : loc.click());
        const gotoTab = async (name) => {
            await (phone
                ? p.locator(`nav.tabbar button[aria-label="${name}"]`)
                : p.locator('header button', { hasText: name })
            )
                .first()
                .dispatchEvent('click');
            await wait(700);
        };
        const dialog = phone ? p.locator('[role="dialog"]').filter({ has: p.locator('.editor') }) : p.locator('.beside[data-beside="expense"]');
        const openNew = async () => {
            await press(p.getByRole('button', { name: '＋ 新增帳目', exact: true }));
            await dialog.waitFor();
            await wait(450);
        };
        const save = async () => {
            await press(dialog.getByRole('button', { name: '儲存帳目', exact: true }));
            await dialog.waitFor({ state: 'detached' });
            await wait(350);
        };
        const day1 = p.locator('section.day', { hasText: 'D1' }).first();
        const cardByTitle = (title) => day1.locator('.lr').filter({ has: p.locator('.name', { hasText: new RegExp(`^${title}$`) }) });
        const toggleTheme = async () => {
            if (phone) {
                await gotoTab('更多');
                await press(p.locator('.morecard:visible', { hasText: '外觀' }).first());
                await wait(900);
                await gotoTab('分帳');
            } else {
                const btn = p.locator('button[aria-label="切換主題"]:visible').first();
                await press(btn);
                await wait(900);
            }
        };

        try {
            await openTrip(p, `${base}?layout=${kind}`);
            await wait(800);
            await gotoTab('分帳');

            // 1. 舊資料沒有多餘「·」
            const oldMeta = await cardByTitle('淺草今半壽喜燒晚餐').locator('.meta').innerText();
            const oldAaMeta = await cardByTitle('晴空塔門票與伴手禮').locator('.meta').innerText();
            report(`${kind}: legacy expense rows have no stray dots`, !hasStrayDot(oldMeta) && !hasStrayDot(oldAaMeta), { oldMeta, oldAaMeta });

            // 2. 名稱和店名皆空不能儲存
            await openNew();
            await dialog.getByLabel('帳目金額').fill('500');
            await press(dialog.getByRole('button', { name: '儲存帳目', exact: true }));
            await wait(250);
            const errText = await dialog.locator('[role="alert"]').first().innerText();
            report(`${kind}: blank title and shop cannot be saved`, (await dialog.count()) === 1 && errText.includes('請輸入名稱或店名'), errText);

            // 3. 店名建議清單與 Esc 只關閉清單
            const shopInput = dialog.getByLabel('店名', { exact: true });
            await dialog.getByLabel('帳目日期').click();
            await wait(200);
            await p.locator('[role="listbox"][aria-label="帳目日期"] [role="option"]', { hasText: 'D1' }).click();
            await wait(200);
            await press(shopInput);
            const sugBox = dialog.locator('[role="listbox"][aria-label="旅程地點建議"]');
            await sugBox.waitFor();
            const firstSug = await sugBox.locator('[role="option"]').first().innerText();
            if (out) await p.screenshot({ path: `${out}/expense-editor-shop-${kind}-light.png` });
            await p.keyboard.press('Escape');
            await wait(250);
            report(
                `${kind}: Escape closes shop suggestions without closing form`,
                (await sugBox.count()) === 0 && (await dialog.count()) === 1,
                { firstSug },
            );

            // 4a. 只填店名（從下拉選擇）
            await press(shopInput);
            await sugBox.waitFor();
            await shopInput.fill('淺草寺');
            await wait(150);
            await press(sugBox.locator('[role="option"]', { hasText: '淺草寺' }).first());
            await wait(200);
            report(`${kind}: picking shop updates input and closes list`, (await shopInput.inputValue()) === '淺草寺' && (await sugBox.count()) === 0);
            const namePlaceholder = await dialog.getByLabel('帳目名稱').getAttribute('placeholder');
            report(`${kind}: name placeholder previews chosen shop`, namePlaceholder === '淺草寺', namePlaceholder);
            await save();
            const shopOnlyCard = cardByTitle('淺草寺');
            const shopOnlyMeta = await shopOnlyCard.locator('.meta').innerText();
            report(
                `${kind}: shop-only card uses shop as title and does not duplicate shop in line 2`,
                (await shopOnlyCard.count()) === 1 && !shopOnlyMeta.includes('淺草寺') && !hasStrayDot(shopOnlyMeta),
                shopOnlyMeta,
            );

            // 4b. 只填時間（輸入 2530 → 25:30）
            await openNew();
            await dialog.getByLabel('帳目名稱').fill('深夜拉麵');
            await dialog.getByLabel('帳目金額').fill('1200');
            await dialog.getByLabel('帳目日期').click();
            await wait(150);
            await p.locator('[role="listbox"][aria-label="帳目日期"] [role="option"]', { hasText: 'D1' }).click();
            await wait(150);
            await dialog.getByLabel('帳目時間', { exact: true }).click();
            await p.keyboard.type('2530');
            await p.keyboard.press('Tab');
            await wait(150);
            report(`${kind}: time 2530 normalizes to 25:30`, (await dialog.getByLabel('帳目時間', { exact: true }).inputValue()) === '25:30');
            await save();
            const timeOnlyLead = await cardByTitle('深夜拉麵').locator('.lead').innerText();
            report(`${kind}: time-only row shows 25:30 with no stray dot`, timeOnlyLead === '25:30' && !hasStrayDot(timeOnlyLead), timeOnlyLead);

            // 5. 同時填名稱、時間、自由輸入店名
            await openNew();
            await dialog.getByLabel('帳目名稱').fill('壽喜燒晚餐');
            await dialog.getByLabel('店名', { exact: true }).fill('淺草今半');
            await p.keyboard.press('Escape');
            await wait(150);
            await dialog.getByLabel('帳目金額').fill('9000');
            await dialog.getByLabel('帳目日期').click();
            await wait(150);
            await p.locator('[role="listbox"][aria-label="帳目日期"] [role="option"]', { hasText: 'D1' }).click();
            await wait(150);
            await dialog.getByLabel('帳目時間', { exact: true }).click();
            await p.keyboard.type('1930');
            await p.keyboard.press('Tab');
            await wait(150);
            await save();
            const fullInfo = await cardByTitle('壽喜燒晚餐').evaluate((el) => {
                const lead = el.querySelector('.lead');
                const faces = el.querySelector('.faces');
                if (!lead || !faces) return null;
                const lr = lead.getBoundingClientRect();
                const fr = faces.getBoundingClientRect();
                const before = Boolean(lead.compareDocumentPosition(faces) & Node.DOCUMENT_POSITION_FOLLOWING);
                return { text: lead.textContent.trim(), before, leftOf: lr.left <= fr.left + 1 };
            });
            report(
                `${kind}: full row shows 19:30 · 淺草今半 before payer avatars`,
                !!fullInfo && fullInfo.text === '19:30 · 淺草今半' && fullInfo.before && fullInfo.leftOf,
                fullInfo,
            );

            // 6. 再新增較早時間（08:30）與無時間項目，驗證同日排序
            await openNew();
            await dialog.getByLabel('帳目名稱').fill('飯店早餐');
            await dialog.getByLabel('帳目金額').fill('800');
            await dialog.getByLabel('帳目日期').click();
            await wait(150);
            await p.locator('[role="listbox"][aria-label="帳目日期"] [role="option"]', { hasText: 'D1' }).click();
            await wait(150);
            await dialog.getByLabel('帳目時間', { exact: true }).click();
            await p.keyboard.type('0830');
            await p.keyboard.press('Tab');
            await wait(150);
            await save();

            await openNew();
            await dialog.getByLabel('帳目名稱').fill('無時間補記');
            await dialog.getByLabel('帳目金額').fill('300');
            await dialog.getByLabel('帳目日期').click();
            await wait(150);
            await p.locator('[role="listbox"][aria-label="帳目日期"] [role="option"]', { hasText: 'D1' }).click();
            await wait(150);
            await save();

            const order = await day1.locator('.lr .name').allInnerTexts();
            const expectedOrder = ['飯店早餐', '壽喜燒晚餐', '深夜拉麵', '淺草今半壽喜燒晚餐', '晴空塔門票與伴手禮', '海外漫遊 eSIM', '桃園機場接送', '淺草寺', '無時間補記'];
            report(`${kind}: same-day order sorts by time and preserves untimed order`, JSON.stringify(order) === JSON.stringify(expectedOrder), order);
            if (phone) {
                await day1.scrollIntoViewIfNeeded();
                await wait(200);
            }
            if (out) await p.screenshot({ path: `${out}/expense-list-${kind}-light.png` });

            // 7. 切換 24 小時制 → 花費明細與個人花費詳細內容同步更新
            await gotoTab('更多');
            const mode = p.locator('.morecard:visible', { hasText: '時間顯示' });
            await press(mode);
            await wait(300);
            report(`${kind}: switched to 24-hour clock`, /24 小時制/.test(await mode.innerText()));
            await gotoTab('分帳');
            const late24 = await cardByTitle('深夜拉麵').locator('.lead').innerText();
            report(`${kind}: expense list updates to 01:30 隔天 in 24h mode`, late24 === '01:30 隔天', late24);

            // 打開個人花費詳細（SplitDetail）
            if (phone) {
                const costs = p.locator('.settle section', { has: p.getByRole('heading', { name: '每個人的花費', exact: true }) });
                await press(costs.locator('.lr .hit').first());
            } else {
                await press(p.locator('.flow .side:first-child button').first());
            }
            const detail = p.locator('[role="dialog"]').filter({ has: p.locator('.detail .amount') });
            await detail.waitFor();
            await wait(450);
            const detailRows = await detail.locator('section', { has: p.getByRole('heading', { name: '分攤的帳目', exact: true }) }).locator('.entry').evaluateAll((els) =>
                els.map((e) => ({
                    title: e.children[0].textContent.trim(),
                    meta: e.children[1]?.textContent.trim() ?? '',
                })),
            );
            const d1Rows = detailRows.filter((r) => r.meta.startsWith('3/1（一）'));
            const dinner = d1Rows.find((r) => r.title === '壽喜燒晚餐');
            const ramen = d1Rows.find((r) => r.title === '深夜拉麵');
            report(
                `${kind}: SplitDetail sorts by time and shows date/time/shop with 24h clock`,
                dinner?.meta === '3/1（一）· 19:30 · 淺草今半' &&
                    ramen?.meta === '3/1（一）· 01:30 隔天' &&
                    d1Rows.every((r) => !r.meta.includes('） ·')) &&
                    d1Rows.findIndex((r) => r.title === '飯店早餐') < d1Rows.findIndex((r) => r.title === '壽喜燒晚餐') &&
                    d1Rows.findIndex((r) => r.title === '壽喜燒晚餐') < d1Rows.findIndex((r) => r.title === '深夜拉麵'),
                d1Rows,
            );
            if (out) await p.screenshot({ path: `${out}/expense-detail-${kind}-light.png` });

            // 深色模式截圖
            await p.keyboard.press('Escape');
            await detail.waitFor({ state: 'detached' });
            await wait(300);
            await toggleTheme();
            if (phone) {
                await day1.scrollIntoViewIfNeeded();
                await wait(200);
            }
            if (out) await p.screenshot({ path: `${out}/expense-list-${kind}-dark.png` });
            if (phone) {
                const costs = p.locator('.settle section', { has: p.getByRole('heading', { name: '每個人的花費', exact: true }) });
                await press(costs.locator('.lr .hit').first());
            } else {
                await press(p.locator('.flow .side:first-child button').first());
            }
            await detail.waitFor();
            await wait(450);
            if (out) await p.screenshot({ path: `${out}/expense-detail-${kind}-dark.png` });
            await p.keyboard.press('Escape');
            await detail.waitFor({ state: 'detached' });
            await wait(300);

            // 8. 復原剛新增的「無時間補記」
            const undoBtn = p.locator('button[aria-label="復原"]:visible').first();
            if (await undoBtn.count()) {
                await press(undoBtn);
                await wait(400);
                const afterUndo = await day1.locator('.lr .name').allInnerTexts();
                report(`${kind}: undo removes last added expense`, !afterUndo.includes('無時間補記') && afterUndo.includes('壽喜燒晚餐'), afterUndo);
            } else {
                report(`${kind}: undo button visible`, false);
            }
        } catch (e) {
            report(`${kind}: no exception`, false, e.message.slice(0, 800));
            if (out) await p.screenshot({ path: `${out}/expense-time-shop-${kind}-error.png` }).catch(() => {});
        }
        report(`${kind}: no page errors`, errs.length === 0, errs);
        await ctx.close();
    };

    // 元件總覽截圖（需另傳 hub 的 /components/trip/ 網址）
    const shotCatalog = async () => {
        if (!out || !catalogUrl) return;
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(10000);
        await p.goto(catalogUrl);
        await p.locator('[data-comp="Payers"]').waitFor();
        await p.waitForTimeout(700);
        await p.locator('[data-comp="Payers"]').scrollIntoViewIfNeeded();
        await p.waitForTimeout(300);
        await p.locator('[data-comp="Payers"]').screenshot({ path: `${out}/catalog-payers-light.png` });
        await p.locator('[data-comp="ExpenseEditor"]').scrollIntoViewIfNeeded();
        await p.waitForTimeout(300);
        await p.locator('[data-comp="ExpenseEditor"]').screenshot({ path: `${out}/catalog-expense-editor-light.png` });
        await ctx.close();
    };

    await check('desktop');
    await check('phone');
    await shotCatalog();
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
