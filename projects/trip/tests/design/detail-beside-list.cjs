// 電腦版左邊圓角面板內的延伸詳細內容（景點池、帳目表單），以及結算詳細改回對話框：
//   1. 1440、1200、1000 px 三種寬度下 .beside 位在左邊圓角面板裡，與列表以 1px 左框線分隔，與右側主面板維持 12px 間距，無水平溢位
//   2. 行程頁與分帳頁共用同一個 Splitter（key="beside"）寬度，拖拉與重新整理後維持不變；展開時內側列表 Splitter 也能調整
//   3. 打開景點池詳情時仍可拖曳卡片到行程表
//   4. 一次只開一個詳細內容（景點池與右側行程詳情互斥）
//   5. 編輯中切換到另一個項目、打開結算詳細或換分頁時：合法修改自動儲存，不合法修改停留在原表單並標示錯誤
//   6. 結算詳細在電腦版改回置中對話框（ModalDialog）；手機版不變（仍用底部面板，沒有 .beside 和分隔線）
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const [, , base, out] = process.argv;
    const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const near = (a, b, d = 2) => Math.abs(a - b) <= d;

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
    await offline(ctx);
    const p = await ctx.newPage();
    p.setDefaultTimeout(7000);
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    const wait = (ms = 500) => p.waitForTimeout(ms);
    const tab = async (name) => {
        await p.locator('header button', { hasText: name }).first().dispatchEvent('click');
        await wait(700);
    };
    const poolBeside = p.locator('.beside[data-beside="pool"]');
    const expenseBeside = p.locator('.beside[data-beside="expense"]');
    const splitDialog = p.locator('[role="dialog"]').filter({ has: p.locator('.detail .amount') });
    const besideSplit = p.locator('[role="separator"][aria-label="調整詳細內容的寬度"]');
    const poolSplit = p.locator('[role="separator"][aria-label="調整景點池的寬度"]');
    const moneySplit = p.locator('[role="separator"][aria-label="調整花費明細的寬度"]');
    const poolCard = (name) => p.locator(`.placelist [data-drag-id="${name}"]`);

    const checkLayout = async (label, panelSel, listSel, besideLoc, mainSel) => {
        const info = await p.evaluate(
            ([ps, ls, ms]) => {
                const panel = document.querySelector(ps);
                const list = document.querySelector(ls);
                const beside = panel?.querySelector('.beside');
                const main = document.querySelector(ms);
                if (!panel || !list || !beside || !main) return null;
                const pr = panel.getBoundingClientRect();
                const lr = list.getBoundingClientRect();
                const br = beside.getBoundingClientRect();
                const mr = main.getBoundingClientRect();
                const bs = getComputedStyle(beside);
                const colsEl = document.querySelector('.settle .cols');
                const settleCols = colsEl ? (getComputedStyle(colsEl).display === 'grid' ? getComputedStyle(colsEl).gridTemplateColumns.split(' ').length : 1) : 0;
                const lsStyle = getComputedStyle(list);
                const listBar = list.offsetWidth - list.clientWidth - parseFloat(lsStyle.borderLeftWidth) - parseFloat(lsStyle.borderRightWidth);
                const listPadL = Math.round(parseFloat(lsStyle.paddingLeft) * 10) / 10;
                const listPadR = Math.round((parseFloat(lsStyle.paddingRight) + listBar) * 10) / 10;
                const firstCard = list.querySelector('.placelist .card, .day .lr');
                const cardToDivider = firstCard ? Math.round((br.left - firstCard.getBoundingClientRect().right) * 10) / 10 : null;
                const besideScroll = beside.querySelector('.beside-body, .detailscroll');
                const bsScrollStyle = besideScroll ? getComputedStyle(besideScroll) : null;
                const besideBar = besideScroll ? besideScroll.offsetWidth - besideScroll.clientWidth - parseFloat(bsScrollStyle.borderLeftWidth) - parseFloat(bsScrollStyle.borderRightWidth) : 0;
                const besidePadL = bsScrollStyle ? Math.round(parseFloat(bsScrollStyle.paddingLeft) * 10) / 10 : null;
                const besidePadR = bsScrollStyle ? Math.round((parseFloat(bsScrollStyle.paddingRight) + besideBar) * 10) / 10 : null;
                const listHeadBtn = list.querySelector('.sidehead button');
                const besideHeadBtn = beside.querySelector('.beside-head button');
                const headTopDiff = listHeadBtn && besideHeadBtn ? Math.round(Math.abs(besideHeadBtn.getBoundingClientRect().top - listHeadBtn.getBoundingClientRect().top) * 10) / 10 : null;
                const besideHeadBtns = beside.querySelectorAll('.beside-head button');
                const lastHeadBtn = besideHeadBtns.length ? besideHeadBtns[besideHeadBtns.length - 1] : null;
                const headRightGap = lastHeadBtn ? Math.round((pr.right - lastHeadBtn.getBoundingClientRect().right) * 10) / 10 : null;
                return {
                    insideLeftPanel: panel.contains(beside),
                    besideRightOfList: br.left >= lr.right - 1,
                    flushRightEdge: Math.abs(br.right - pr.right) <= 1,
                    gapToMain: Math.round((mr.left - br.right) * 10) / 10,
                    borderL: bs.borderLeftWidth,
                    borderR: bs.borderRightWidth,
                    listW: Math.round(lr.width),
                    besideW: Math.round(br.width),
                    panelW: Math.round(pr.width),
                    mainW: Math.round(mr.width),
                    listPadL,
                    listPadR,
                    cardToDivider,
                    besidePadL,
                    besidePadR,
                    headTopDiff,
                    headRightGap,
                    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
                    rightCut: Math.round(mr.right - window.innerWidth),
                    settleCols,
                };
            },
            [panelSel, listSel, mainSel],
        );
        const settleOk = mainSel !== '[aria-label="結算"].panel' || info.settleCols === 0 || info.settleCols === (info.mainW >= 760 ? 2 : 1);
        const padOk =
            info.listPadL === 12 &&
            info.listPadR === 12 &&
            (info.cardToDivider === null || Math.abs(info.cardToDivider - 12) <= 1) &&
            info.besidePadL === 16 &&
            info.besidePadR === 16 &&
            (info.headTopDiff === null || info.headTopDiff <= 1) &&
            (info.headRightGap === null || Math.abs(info.headRightGap - 16) <= 1);
        report(
            label,
            !!info &&
                info.insideLeftPanel &&
                info.besideRightOfList &&
                info.flushRightEdge &&
                info.gapToMain >= 11 &&
                info.gapToMain <= 13 &&
                info.borderL === '1px' &&
                info.borderR === '0px' &&
                padOk &&
                !info.overflow &&
                info.rightCut <= 1 &&
                settleOk &&
                (await besideLoc.count()) === 1,
            info,
        );
        return info;
    };

    try {
        await openTrip(p, `${base}?layout=desktop`);
        await wait(800);

        // 1. 三種寬度：1440、1200、1000 px
        for (const [w, h] of [[1440, 900], [1200, 900], [1000, 800]]) {
            await p.setViewportSize({ width: w, height: h });
            await wait(350);
            await tab('行程');
            await poolCard('淺草寺').click({ position: { x: 24, y: 18 } });
            await poolBeside.waitFor();
            await p.mouse.move(2, 2);
            await wait(450);
            await checkLayout(`${w}px trip: pool detail sits inside left panel with 1px divider and 12px gap`, '.pool', '.poolscroll', poolBeside, '.trip');
            if (w === 1440) {
                const otherPi = p.locator('.placelist .pi', { has: p.locator('[data-drag-id="東京晴空塔"]') });
                const poolDim = await p.evaluate(() => {
                    const items = [...document.querySelectorAll('.placelist .pi')];
                    const a = items.find((e) => e.querySelector('[data-drag-id="淺草寺"]'));
                    const o = items.find((e) => e.querySelector('[data-drag-id="東京晴空塔"]'));
                    return {
                        activeOp: getComputedStyle(a).opacity,
                        otherOp: getComputedStyle(o).opacity,
                        otherRowOp: getComputedStyle(o.querySelector('.row')).opacity,
                        otherCact: o.querySelectorAll('.cact').length,
                    };
                });
                report(
                    '1440px trip: opened pool card stays opacity 1 while others dim whole card and hide actions',
                    poolDim.activeOp === '1' && poolDim.otherOp === '0.45' && poolDim.otherRowOp === '1' && poolDim.otherCact === 0,
                    poolDim,
                );
                await otherPi.hover({ position: { x: 24, y: 18 } });
                await wait(450);
                const hoverOp = await otherPi.evaluate((e) => getComputedStyle(e).opacity);
                report('1440px trip: hovering dimmed pool card restores opacity 1', hoverOp === '1', hoverOp);
                await p.mouse.move(2, 2);
                await wait(450);
            }
            if (out) await p.screenshot({ path: `${out}/beside-trip-pool-${w}-light.png` });
            if (w === 1440 && out) {
                await p.locator('button[aria-label="切換主題"]:visible').first().click();
                await p.mouse.move(2, 2);
                await wait(900);
                await p.screenshot({ path: `${out}/beside-trip-pool-${w}-dark.png` });
                await p.locator('button[aria-label="切換主題"]:visible').first().click();
                await p.mouse.move(2, 2);
                await wait(900);
            }
            // 關閉景點池詳情
            await poolBeside.locator('.closebar button[aria-label="關閉詳細資訊"]').click();
            await poolBeside.waitFor({ state: 'detached' });

            // 新增地點也開在左邊圓角面板內的 .beside
            if (w === 1440) {
                await p.getByRole('button', { name: '＋ 新增地點', exact: true }).click();
                await poolBeside.waitFor();
                await p.mouse.move(2, 2);
                await wait(450);
                await checkLayout(`${w}px trip: pool create form sits inside left panel`, '.pool', '.poolscroll', poolBeside, '.trip');
                report(`${w}px trip: create form does not open right pane`, (await p.locator('.pane h2').count()) === 0);
                const createOps = await p.locator('.placelist .pi').evaluateAll((els) => els.every((e) => getComputedStyle(e).opacity === '1'));
                report('1440px trip: pool create keeps all pool cards at opacity 1', createOps);
                await poolBeside.getByRole('button', { name: '取消', exact: true }).click();
                await poolBeside.waitFor({ state: 'detached' });
            }

            await tab('分帳');
            await p.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).click();
            await expenseBeside.waitFor();
            await p.mouse.move(2, 2);
            await wait(450);
            await checkLayout(
                `${w}px money: expense editor sits inside left panel with 1px divider and 12px gap`,
                '[aria-label="花費明細"].panel',
                '[aria-label="花費明細"] > .sidecol',
                expenseBeside,
                '[aria-label="結算"].panel',
            );
            if (w === 1440) {
                const otherExp = p.locator('.day .expitem', { hasText: '晴空塔門票與伴手禮' });
                const expDim = await p.evaluate(() => {
                    const items = [...document.querySelectorAll('.day .expitem')];
                    const a = items.find((e) => e.textContent.includes('淺草今半壽喜燒晚餐'));
                    const o = items.find((e) => e.textContent.includes('晴空塔門票與伴手禮'));
                    return {
                        activeOp: getComputedStyle(a).opacity,
                        otherOp: getComputedStyle(o).opacity,
                    };
                });
                report(
                    '1440px money: opened expense stays opacity 1 while others dim whole card',
                    expDim.activeOp === '1' && expDim.otherOp === '0.45',
                    expDim,
                );
                await otherExp.hover({ position: { x: 24, y: 18 } });
                await wait(450);
                const expHoverOp = await otherExp.evaluate((e) => getComputedStyle(e).opacity);
                report('1440px money: hovering dimmed expense restores opacity 1', expHoverOp === '1', expHoverOp);
                await p.mouse.move(2, 2);
                await wait(450);
            }
            if (out) await p.screenshot({ path: `${out}/beside-money-expense-${w}-light.png` });
            if (w === 1440 && out) {
                await p.locator('button[aria-label="切換主題"]:visible').first().click();
                await p.mouse.move(2, 2);
                await wait(900);
                await p.screenshot({ path: `${out}/beside-money-expense-${w}-dark.png` });
                await p.locator('button[aria-label="切換主題"]:visible').first().click();
                await p.mouse.move(2, 2);
                await wait(900);
            }
            // 1440px：驗證再點一次已開啟帳目會關閉 .beside，且新增帳目不會淡化既有卡片
            if (w === 1440) {
                await p.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).click();
                await expenseBeside.waitFor({ state: 'detached' });
                report('1440px money: clicking opened expense again closes beside', true);
                await p.getByRole('button', { name: '＋ 新增帳目', exact: true }).click();
                await expenseBeside.waitFor();
                await p.mouse.move(2, 2);
                await wait(450);
                const newExpOps = await p.locator('.day .expitem').evaluateAll((els) => els.every((e) => getComputedStyle(e).opacity === '1'));
                report('1440px money: new expense keeps all expense cards at opacity 1', newExpOps);
                await expenseBeside.getByRole('button', { name: '取消', exact: true }).click();
                await expenseBeside.waitFor({ state: 'detached' });
                await p.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).click();
                await expenseBeside.waitFor();
                await wait(300);
            }
            // 點結算卡片：關閉 .beside 並以對話框（ModalDialog）打開結算詳細
            await p.locator('.settle section', { has: p.getByRole('heading', { name: '欠錢還錢', exact: true }) }).locator('.lr .hit').first().click();
            await splitDialog.waitFor();
            await wait(350);
            report(
                `${w}px money: debt detail opens in ModalDialog and closes expense beside`,
                (await expenseBeside.count()) === 0 && (await splitDialog.count()) === 1,
            );
            if (out && w === 1000) await p.screenshot({ path: `${out}/beside-money-debt-${w}-light.png` });
            await p.keyboard.press('Escape');
            await splitDialog.waitFor({ state: 'detached' });
        }

        // 2. 共用寬度 + 外側/內側 Splitter 拖拉 + 重新整理記住寬度
        await p.setViewportSize({ width: 1440, height: 900 });
        await wait(300);
        await tab('行程');
        await poolCard('淺草寺').click({ position: { x: 24, y: 18 } });
        await poolBeside.waitFor();
        await wait(300);
        const dragSplit = async (loc, dx) => {
            const b = await loc.boundingBox();
            await p.mouse.move(b.x + b.width / 2, b.y + 200);
            await p.mouse.down();
            await p.mouse.move(b.x + b.width / 2 + dx, b.y + 200, { steps: 8 });
            await p.mouse.up();
            await wait(300);
        };
        const poolBefore = await p.locator('.poolscroll').evaluate((e) => Math.round(e.getBoundingClientRect().width));
        await dragSplit(poolSplit, 40);
        const poolAfter = await p.locator('.poolscroll').evaluate((e) => Math.round(e.getBoundingClientRect().width));
        report('inner splitter (trip): dragging divider widens pool list while beside is open', near(poolAfter, poolBefore + 40, 4), { poolBefore, poolAfter });
        await poolSplit.dblclick();
        await wait(250);

        const beforeDrag = await poolBeside.evaluate((e) => Math.round(e.getBoundingClientRect().width));
        await dragSplit(besideSplit, 80);
        const draggedW = await poolBeside.evaluate((e) => Math.round(e.getBoundingClientRect().width));
        report('shared width: dragging outer splitter widens pool beside panel', near(draggedW, beforeDrag + 80, 4), { beforeDrag, draggedW });

        await tab('分帳');
        await p.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).click();
        await expenseBeside.waitFor();
        await wait(300);
        const moneyW = await expenseBeside.evaluate((e) => Math.round(e.getBoundingClientRect().width));
        report('shared width: money beside panel uses the same width as trip', near(moneyW, draggedW), { draggedW, moneyW });

        const moneyListBefore = await p.locator('[aria-label="花費明細"] > .sidecol').evaluate((e) => Math.round(e.getBoundingClientRect().width));
        await dragSplit(moneySplit, 40);
        const moneyListAfter = await p.locator('[aria-label="花費明細"] > .sidecol').evaluate((e) => Math.round(e.getBoundingClientRect().width));
        report('inner splitter (money): dragging divider widens expense list while beside is open', near(moneyListAfter, moneyListBefore + 40, 4), { moneyListBefore, moneyListAfter });
        await moneySplit.dblclick();
        await wait(250);

        await p.reload();
        await p.locator('header button', { hasText: '分帳' }).first().waitFor();
        await wait(800);
        await tab('分帳');
        await p.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).click();
        await expenseBeside.waitFor();
        await wait(300);
        const reloadedMoneyW = await expenseBeside.evaluate((e) => Math.round(e.getBoundingClientRect().width));
        report('shared width: kept after reload (money)', near(reloadedMoneyW, draggedW), { draggedW, reloadedMoneyW });
        await expenseBeside.locator('button[aria-label="關閉"]').click();
        await expenseBeside.waitFor({ state: 'detached' });

        await tab('行程');
        await poolCard('淺草寺').click({ position: { x: 24, y: 18 } });
        await poolBeside.waitFor();
        await wait(300);
        const reloadedTripW = await poolBeside.evaluate((e) => Math.round(e.getBoundingClientRect().width));
        report('shared width: kept after reload (trip)', near(reloadedTripW, draggedW), { draggedW, reloadedTripW });
        // 還原預設寬度
        await besideSplit.dblclick();
        await wait(200);

        // 3. 打開景點池詳情時仍然可以從景點池拖卡片到行程表
        const srcCard = poolCard('上野公園');
        const dstCol = p.locator('.col[data-day="0"]');
        const sBox = await srcCard.boundingBox();
        const dBox = await dstCol.boundingBox();
        await p.mouse.move(sBox.x + 24, sBox.y + 18);
        await p.mouse.down();
        await p.mouse.move(sBox.x + 60, sBox.y + 18, { steps: 4 });
        await wait(100);
        await p.mouse.move(dBox.x + dBox.width / 2, dBox.y + dBox.height - 20, { steps: 12 });
        await wait(200);
        await p.mouse.up();
        await wait(700);
        const addedToDay = await dstCol.innerText();
        report(
            'drag while beside open: pool card drops into timeline and closes beside',
            addedToDay.includes('上野公園') && (await poolBeside.count()) === 0,
            { besideCount: await poolBeside.count() },
        );

        // 4. 一次只開一個詳細內容
        await p.locator('.col [data-drag-id="sensoji"]').click({ position: { x: 80, y: 18 } });
        await wait(400);
        report('single detail: timeline item opens right pane', (await p.locator('.pane h2').innerText()) === '淺草寺' && (await poolBeside.count()) === 0);
        await poolCard('東京晴空塔').click({ position: { x: 24, y: 18 } });
        await poolBeside.waitFor();
        await wait(400);
        report('single detail: opening pool closes right pane', (await poolBeside.locator('h2').innerText()) === '東京晴空塔' && (await p.locator('.pane h2').count()) === 0);
        await p.locator('.col [data-drag-id="sensoji"]').click({ position: { x: 80, y: 18 } });
        await wait(400);
        report('single detail: opening timeline item closes pool beside', (await p.locator('.pane h2').innerText()) === '淺草寺' && (await poolBeside.count()) === 0);

        // 5a. 景點池編輯中切換到另一個項目（合法自動儲存、不合法留在原表單）
        await poolCard('東京晴空塔').click({ position: { x: 24, y: 18 } });
        await poolBeside.waitFor();
        await wait(300);
        await poolBeside.locator('.closebar button[aria-label="編輯"]').click();
        await wait(300);
        await poolBeside.locator('input[aria-label="停留時間"]').fill('75');
        await poolCard('淺草寺').click({ position: { x: 24, y: 18 } });
        await wait(400);
        report('pool edit leave (valid): switches to new card', (await poolBeside.locator('h2').innerText()) === '淺草寺');
        await poolCard('東京晴空塔').click({ position: { x: 24, y: 18 } });
        await wait(400);
        const savedDur = (await poolBeside.locator('[data-keep="duration"]').innerText()).replace(/\s/g, '');
        report('pool edit leave (valid): previous edit auto-saved', savedDur.includes('1小時15分'), savedDur);

        await poolBeside.locator('.closebar button[aria-label="編輯"]').click();
        await wait(300);
        await poolBeside.locator('textarea[aria-label="行程名稱"]').fill('');
        await poolCard('淺草寺').click({ position: { x: 24, y: 18 } });
        await wait(300);
        report(
            'pool edit leave (invalid): stays on current form with invalid field',
            (await poolBeside.locator('.detail.editing').count()) === 1 &&
                (await poolBeside.locator('textarea[aria-label="行程名稱"]').getAttribute('aria-invalid')) === 'true',
        );
        await poolBeside.locator('.editbar button[aria-label="取消"]').click();
        await wait(300);

        // 5b. 帳目編輯中切換到另一個項目、打開結算詳細或換分頁（合法自動儲存、不合法留在原表單）
        await tab('分帳');
        await p.locator('.day .lr .hit', { hasText: '原宿計程車分攤' }).click();
        await expenseBeside.waitFor();
        await wait(300);
        await expenseBeside.getByLabel('帳目名稱').fill('原宿計程車（已改）');
        await p.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).click();
        await wait(400);
        report(
            'expense edit leave (valid): auto-saves and switches to another expense',
            (await expenseBeside.getByLabel('帳目名稱').inputValue()) === '淺草今半壽喜燒晚餐' &&
                (await p.locator('.day .lr .name', { hasText: '原宿計程車（已改）' }).count()) === 1,
        );

        await expenseBeside.getByLabel('帳目名稱').fill('');
        await expenseBeside.getByLabel('店名', { exact: true }).fill('');
        await p.locator('.day .lr .hit', { hasText: '原宿計程車（已改）' }).click();
        await wait(300);
        const errAlert = await expenseBeside.locator('[role="alert"]').first().innerText();
        report(
            'expense edit leave (invalid): blocks switch to another expense and shows error',
            (await expenseBeside.count()) === 1 && errAlert.includes('請輸入名稱或店名'),
            errAlert,
        );
        await p.locator('.settle section', { has: p.getByRole('heading', { name: '欠錢還錢', exact: true }) }).locator('.lr .hit').first().click();
        await wait(300);
        report(
            'expense edit leave (invalid): blocks opening settlement dialog',
            (await expenseBeside.count()) === 1 && (await splitDialog.count()) === 0,
        );
        await tab('行程');
        await wait(300);
        report('expense edit leave (invalid): blocks tab switch', (await expenseBeside.count()) === 1);
        await expenseBeside.getByRole('button', { name: '取消', exact: true }).click();
        await expenseBeside.waitFor({ state: 'detached' });

        // 合法修改後點結算卡片 → 自動儲存並打開結算對話框
        await p.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).click();
        await expenseBeside.waitFor();
        await wait(300);
        await expenseBeside.getByLabel('帳目名稱').fill('淺草今半（點結算儲存）');
        await p.locator('.settle section', { has: p.getByRole('heading', { name: '欠錢還錢', exact: true }) }).locator('.lr .hit').first().click();
        await splitDialog.waitFor();
        await wait(300);
        report(
            'expense edit leave (valid): opening settlement dialog auto-saves expense',
            (await expenseBeside.count()) === 0 && (await p.locator('.day .lr .name', { hasText: '淺草今半（點結算儲存）' }).count()) === 1,
        );
        await p.keyboard.press('Escape');
        await splitDialog.waitFor({ state: 'detached' });

        // 合法修改後直接切換分頁 → 自動儲存
        await p.locator('.day .lr .hit', { hasText: '淺草今半（點結算儲存）' }).click();
        await expenseBeside.waitFor();
        await wait(300);
        await expenseBeside.getByLabel('帳目名稱').fill('淺草今半（跨分頁儲存）');
        await tab('行程');
        report('expense edit leave (valid): tab switch succeeds', (await p.locator('.pool').count()) === 1);
        await tab('分帳');
        report(
            'expense edit leave (valid): change persisted after tab switch',
            (await p.locator('.day .lr .name', { hasText: '淺草今半（跨分頁儲存）' }).count()) === 1,
        );
    } catch (e) {
        report('desktop: no exception', false, e.message.slice(0, 800));
        if (out) await p.screenshot({ path: `${out}/beside-error.png` }).catch(() => {});
    }
    report('desktop: no page errors', errs.length === 0, errs);
    await ctx.close();

    // 6. 手機版不變（仍用底部面板，沒有 .beside 和分隔線）
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await offline(mctx);
    const m = await mctx.newPage();
    m.setDefaultTimeout(7000);
    const merrs = [];
    m.on('pageerror', (e) => merrs.push(e.message));
    try {
        await openTrip(m, `${base}?layout=phone`);
        await m.waitForTimeout(800);
        await m.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
        await m.waitForTimeout(700);
        await m.locator('.placelist [data-drag-id="淺草寺"]').tap();
        await m.locator('.sheet').waitFor();
        report('phone: pool detail uses BottomSheet without .beside', (await m.locator('.beside').count()) === 0 && (await m.locator('[role="separator"]').count()) === 0);
        await m.locator('.sheet .fa button[aria-label="關閉"]').tap();
        await m.locator('.sheet').waitFor({ state: 'detached' });
        await m.locator('nav.tabbar button[aria-label="分帳"]').dispatchEvent('click');
        await m.waitForTimeout(700);
        await m.locator('.day .lr .hit', { hasText: '淺草今半壽喜燒晚餐' }).tap();
        await m.locator('[role="dialog"]').filter({ has: m.locator('.editor') }).waitFor();
        report('phone: expense editor uses BottomSheet without .beside', (await m.locator('.beside').count()) === 0 && (await m.locator('[role="separator"]').count()) === 0);
    } catch (e) {
        report('phone: no exception', false, e.message.slice(0, 600));
    }
    report('phone: no page errors', merrs.length === 0, merrs);
    await mctx.close();

    await browser.close();
    process.exit(failed ? 1 : 0);
})();
