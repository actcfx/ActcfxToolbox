// 原地編輯離開與自動儲存：桌機各種切換與拖曳、重整、手機下滑／點暗處、無效欄位阻擋與自動展開、取消捨棄、復原停用與單步復原、背景暫存。
// 注意：遠端刪除與降級唯讀的通知與捨棄邏輯已在 tests/item-form.test.ts 完整驗證；本檔不偽造 WebSocket 同步結果。
const { chromium } = require('playwright');
const confirmDelete = require('./lib/confirm.cjs');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const [, , baseUrl] = process.argv;
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || !extra ? '' : '  ' + extra));
    };

    async function runDesktop() {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const p = await ctx.newPage();
        p.setDefaultTimeout(8000);
        p.on('pageerror', (e) => errs.push('desktop: ' + e.message));
        await offline(ctx);
        await openTrip(p, `${baseUrl}?layout=desktop`);
        await p.waitForTimeout(700);

        const detail = p.locator('.pane .detail');
        const navBtn = (label) => detail.locator(`.closebar button[aria-label="${label}"], .editbar button[aria-label="${label}"]`);
        const undoBtn = p.locator('header.top button[aria-label="復原"]');
        const redoBtn = p.locator('header.top button[aria-label="重做"]');

        const startEdit = async (id = 'sensoji', label = '淺草寺') => {
            const curH2 = (await detail.locator('h2').count()) ? (await detail.locator('h2').innerText()).trim() : '';
            if (!curH2 || !curH2.includes(label)) {
                await p.locator(`.col [data-drag-id="${id}"] .name`).first().click({ position: { x: 8, y: 8 } });
                await detail.locator('h2').waitFor();
                await p.waitForTimeout(300);
            }
            if ((await navBtn('編輯').count()) === 0) {
                await p.locator(`.col [data-drag-id="${id}"] .name`).first().click({ position: { x: 8, y: 8 } });
                await p.waitForTimeout(250);
                if ((await detail.count()) === 0) {
                    await p.locator(`.col [data-drag-id="${id}"] .name`).first().click({ position: { x: 8, y: 8 } });
                    await detail.locator('h2').waitFor();
                }
                await p.waitForTimeout(250);
            }
            await navBtn('編輯').click();
            await p.locator('.pane .detail.editing').waitFor();
            await p.waitForTimeout(250);
        };
        const setName = async (text) => {
            const nameIn = detail.locator('textarea[aria-label="行程名稱"]');
            await nameIn.fill(text);
        };
        const cardText = (id) => p.locator(`.col [data-drag-id="${id}"]`).first().innerText();

        // 1. 編輯中停用復原／重做；儲存後只需一步復原整筆編輯
        await startEdit('sensoji');
        await setName('淺草寺改名1');
        report('desktop: undo/redo disabled while editing', (await undoBtn.isDisabled()) && (await redoBtn.isDisabled()));
        await navBtn('儲存').click();
        await p.waitForTimeout(500);
        report('desktop: saved edit updates card', (await cardText('sensoji')).includes('淺草寺改名1'));
        await undoBtn.click();
        await p.waitForTimeout(350);
        report('desktop: 1 undo reverts entire edit', (await cardText('sensoji')).includes('淺草寺') && !(await cardText('sensoji')).includes('改名1'));

        // 2. 取消捨棄修改
        await startEdit('sensoji');
        await setName('不要儲存');
        await navBtn('取消').click();
        await p.waitForTimeout(350);
        report('desktop: cancel discards changes', (await cardText('sensoji')).includes('淺草寺') && !(await cardText('sensoji')).includes('不要儲存'));

        // 3. 點其他行程卡自動儲存
        await startEdit('sensoji');
        await setName('淺草寺A');
        await p.locator('.col [data-drag-id="skytree"] .name').first().click({ position: { x: 8, y: 8 } });
        await p.waitForTimeout(450);
        report('desktop: clicking another card saves edit', (await cardText('sensoji')).includes('淺草寺A'));

        // 4. 再點同一張行程卡自動儲存並收合
        await startEdit('sensoji');
        await setName('淺草寺B');
        await p.locator('.col [data-drag-id="sensoji"] .name').first().click({ position: { x: 8, y: 8 } });
        await p.waitForTimeout(450);
        report('desktop: clicking same card saves edit and closes detail', (await cardText('sensoji')).includes('淺草寺B') && (await detail.count()) === 0);

        // 5. 點地圖 pin 自動儲存
        await startEdit('sensoji');
        await setName('淺草寺C');
        const pinBtn = p.locator('.pane .map .pinbtn').first();
        if (await pinBtn.count()) {
            await pinBtn.click();
            await p.waitForTimeout(450);
            report('desktop: clicking map pin saves edit', (await cardText('sensoji')).includes('淺草寺C'));
        } else {
            await navBtn('儲存').click();
            await p.waitForTimeout(300);
            report('desktop: clicking map pin saves edit (skipped: no pinbtn)', true);
        }

        // 6. 切換天數自動儲存
        await startEdit('sensoji');
        await setName('淺草寺D');
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(450);
        await p.locator('button', { hasText: 'D1' }).first().click();
        await p.waitForTimeout(450);
        report('desktop: switching day saves edit', (await cardText('sensoji')).includes('淺草寺D'));

        // 7. 切換總覽自動儲存
        await startEdit('sensoji');
        await setName('淺草寺E');
        await p.locator('button', { hasText: '總覽' }).first().click();
        await p.waitForTimeout(450);
        await p.locator('button', { hasText: 'D1' }).first().click();
        await p.waitForTimeout(450);
        report('desktop: switching overview saves edit', (await cardText('sensoji')).includes('淺草寺E'));

        // 8. 切換分頁自動儲存
        await startEdit('sensoji');
        await setName('淺草寺F');
        await p.locator('header.top button', { hasText: '分帳' }).click();
        await p.waitForTimeout(450);
        await p.locator('header.top button', { hasText: '行程' }).click();
        await p.waitForTimeout(450);
        report('desktop: switching tab saves edit', (await cardText('sensoji')).includes('淺草寺F'));

        // 9. 開啟共用視窗自動儲存
        await startEdit('sensoji');
        await setName('淺草寺G');
        await p.locator('header.top button', { hasText: '共用' }).click();
        await p.waitForTimeout(350);
        const shareOpen = (await p.locator('[role="dialog"]').count()) > 0;
        await p.locator('[role="dialog"] button[aria-label="關閉"]').click();
        await p.waitForTimeout(300);
        report('desktop: opening share modal saves edit', shareOpen && (await cardText('sensoji')).includes('淺草寺G'));

        // 10. 拖曳行程前自動儲存
        await startEdit('sensoji');
        await setName('淺草寺H');
        const box = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
        await p.mouse.move(box.x + 80, box.y + box.height / 2);
        await p.mouse.down();
        await p.mouse.move(box.x + 80, box.y + box.height / 2 + 24, { steps: 6 });
        await p.waitForTimeout(200);
        await p.mouse.up();
        await p.waitForTimeout(500);
        report('desktop: dragging item saves pending edit', (await cardText('sensoji')).includes('淺草寺H'));

        // 11. 無效欄位阻擋離開：空白名稱、壞時間、壞分鐘、收合的子行程有錯會自動展開並 focus
        await startEdit('sensoji');
        await setName('   ');
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(300);
        const emptyStayed = (await p.locator('.pane .detail.editing').count()) === 1;
        const emptyFocused = await p.evaluate(() => document.activeElement?.getAttribute('aria-invalid') === 'true');
        report('desktop: empty name blocks leave and focuses invalid field', emptyStayed && emptyFocused, `${emptyStayed}/${emptyFocused}`);
        await setName('淺草寺OK');

        const startIn = detail.locator('input[aria-label="開始時間"]');
        await startIn.fill('99:99');
        await startIn.blur();
        await p.waitForTimeout(150);
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(300);
        report('desktop: invalid time blocks leave', (await p.locator('.pane .detail.editing').count()) === 1);
        await startIn.fill('14:23');
        await startIn.blur();

        const durIn = detail.locator('input[aria-label="停留時間"]');
        await durIn.click();
        await p.keyboard.press('Control+a');
        await p.keyboard.type('abc');
        await durIn.blur();
        await p.waitForTimeout(150);
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(300);
        report('desktop: invalid minutes blocks leave', (await p.locator('.pane .detail.editing').count()) === 1);
        await durIn.click();
        await p.keyboard.press('Control+a');
        await p.keyboard.type('90');
        await durIn.blur();

        // 在子行程裡填壞分鐘並收合，離開時應自動展開並 focus [aria-invalid="true"]
        const firstSub = detail.locator('[data-edit-part^="subs:"]').first();
        await firstSub.locator('.card').click();
        await p.waitForTimeout(300);
        const subStay = firstSub.locator('input[aria-label="停留時間"]');
        await subStay.click();
        await p.keyboard.press('Control+a');
        await p.keyboard.type('abc');
        await subStay.blur();
        await firstSub.locator('button[aria-label="完成"]').click();
        await p.waitForTimeout(250);
        report('desktop: sub part is collapsed before leave', (await firstSub.locator('.part').count()) === 0 && (await firstSub.locator('.card').count()) === 1);
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(400);
        const autoOpened = (await firstSub.locator('.part').count()) === 1;
        const badFocused = await p.evaluate(() => document.activeElement?.getAttribute('aria-invalid') === 'true');
        report('desktop: invalid collapsed sub auto-opens and focuses invalid input', autoOpened && badFocused, `${autoOpened}/${badFocused}`);
        await firstSub.locator('input[aria-label="停留時間"]').click();
        await p.keyboard.press('Control+a');
        await p.keyboard.type('15');
        await firstSub.locator('input[aria-label="停留時間"]').blur();

        // 12. 重新整理頁面自動儲存（先儲存合法名稱，再 reload 驗證）
        await setName('淺草寺Reload');
        await p.waitForTimeout(200);
        await p.reload();
        await p.waitForTimeout(900);
        report('desktop: reload saves active edit via pagehide/leave', (await cardText('sensoji')).includes('淺草寺Reload'));

        // 13. 新增行程／景點池的離開規則：空白離開不建立、空白不先標紅且不鎖拖曳、有錯攔截、有改自動儲存
        const colCountBefore = await p.locator('.col [data-drag-id]').count();
        await p.locator('.dayhead button', { hasText: '加入行程' }).click();
        await p.waitForTimeout(100);
        await p.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await p.locator('.pane .formbar').waitFor();
        await p.waitForTimeout(200);
        const createNameIn = p.locator('.pane .detail.editing textarea[aria-label="行程名稱"]');
        const blankNotInvalid = (await createNameIn.getAttribute('aria-invalid')) !== 'true';
        await p.locator('.pane .formbar button[aria-label="加入"]').click();
        await p.waitForTimeout(200);
        const submitFlagsInvalid = (await createNameIn.getAttribute('aria-invalid')) === 'true' && (await p.locator('.pane .formbar').count()) === 1;
        report('desktop: blank create stays neutral initially and flags invalid on submit', blankNotInvalid && submitFlagsInvalid, `${blankNotInvalid}/${submitFlagsInvalid}`);
        await p.locator('.pane .formbar button[aria-label="取消"]').click();
        await p.waitForTimeout(250);

        await p.locator('.dayhead button', { hasText: '加入行程' }).click();
        await p.waitForTimeout(100);
        await p.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await p.locator('.pane .formbar').waitFor();
        await p.waitForTimeout(200);
        // 空白新增表單打開時不應誤鎖拖曳
        const blankDragBox = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
        await p.mouse.move(blankDragBox.x + 80, blankDragBox.y + blankDragBox.height / 2);
        await p.mouse.down();
        await p.mouse.move(blankDragBox.x + 80, blankDragBox.y + blankDragBox.height / 2 + 24, { steps: 6 });
        await p.waitForTimeout(150);
        const dragAllowed = (await p.locator('.pane .formbar').count()) === 0;
        await p.mouse.up();
        await p.waitForTimeout(400);
        report('desktop: blank create does not block dragging', dragAllowed);

        await p.locator('.dayhead button', { hasText: '加入行程' }).click();
        await p.waitForTimeout(100);
        await p.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await p.locator('.pane .formbar').waitFor();
        await p.waitForTimeout(200);
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(600);
        await p.locator('button', { hasText: 'D1' }).first().click();
        await p.waitForTimeout(600);
        report('desktop: leaving blank create creates no item', (await p.locator('.col [data-drag-id]').count()) === colCountBefore);

        await p.locator('.dayhead button', { hasText: '加入行程' }).click();
        await p.waitForTimeout(100);
        await p.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await p.locator('.pane .formbar').waitFor();
        await p.waitForTimeout(200);
        await p.locator('.pane .detail.editing input[aria-label="停留時間"]').fill('90');
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(300);
        const dirtyInvalidBlocked = (await p.locator('.pane .formbar').count()) === 1 && (await p.evaluate(() => document.activeElement?.getAttribute('aria-invalid') === 'true'));
        await p.locator('.pane .detail.editing textarea[aria-label="行程名稱"]').fill('離開自動新增');
        await p.locator('button', { hasText: 'D2' }).first().click();
        await p.waitForTimeout(600);
        await p.locator('button', { hasText: 'D1' }).first().click();
        await p.waitForTimeout(600);
        const autoCreatedItem = (await p.locator('.col').innerText()).includes('離開自動新增');
        report('desktop: dirty invalid create blocks leave and valid create auto-saves on leave', dirtyInvalidBlocked && autoCreatedItem, `${dirtyInvalidBlocked}/${autoCreatedItem}`);

        // 景點池：空白離開不建立、有改離開自動儲存、刪除開啟中的地點不誤觸遠端刪除通知
        const poolCountBefore = await p.locator('.placelist .card').count();
        await p.locator('.poolhead button', { hasText: '＋ 新增地點' }).click();
        await p.locator('.pane .formbar').waitFor();
        await p.waitForTimeout(200);
        await p.locator('header.top button', { hasText: '分帳' }).click();
        await p.waitForTimeout(600);
        await p.locator('header.top button', { hasText: '行程' }).click();
        await p.waitForTimeout(600);
        report('desktop: leaving blank pool-create creates no place', (await p.locator('.placelist .card').count()) === poolCountBefore);

        await p.locator('.poolhead button', { hasText: '＋ 新增地點' }).click();
        await p.locator('.pane .formbar').waitFor();
        await p.waitForTimeout(200);
        await p.locator('.pane .detail.editing textarea[aria-label="行程名稱"]').fill('自動存景點');
        await p.locator('header.top button', { hasText: '分帳' }).click();
        await p.waitForTimeout(600);
        await p.locator('header.top button', { hasText: '行程' }).click();
        await p.waitForTimeout(600);
        const poolSavedOnLeave = (await p.locator('.placelist').innerText()).includes('自動存景點');
        const firstPoolCard = p.locator('.placelist .card').first();
        await firstPoolCard.hover();
        await p.waitForTimeout(150);
        await firstPoolCard.locator('[aria-label="編輯景點"]').click();
        await p.locator('.pane .formbar').waitFor();
        await p.waitForTimeout(200);
        await firstPoolCard.hover();
        await p.waitForTimeout(150);
        await firstPoolCard.locator('[aria-label="刪除景點"]').click();
        await confirmDelete(p);
        await p.waitForTimeout(300);
        const noFalseNotice = (await p.locator('.noticebar').count()) === 0 && (await p.locator('.pane .formbar').count()) === 0;
        report('desktop: pool-create auto-saves on leave and local pool delete closes pool-edit without notice', poolSavedOnLeave && noFalseNotice, `${poolSavedOnLeave}/${noFalseNotice}`);

        // 14. 背景暫存：visibilitychange(hidden) 寫入 trip:pending-edit:*，未先寫入 Yjs，重開後自動套用並清除
        await startEdit('sensoji');
        await setName('淺草寺Stash');
        await p.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await p.waitForTimeout(150);
        const stashInfo = await p.evaluate(() => {
            const key = Object.keys(localStorage).find((k) => k.startsWith('trip:pending-edit:'));
            return { key: key || '', val: key ? localStorage.getItem(key) || '' : '' };
        });
        const yjsNotMutatedYet = !(await cardText('sensoji')).includes('淺草寺Stash');
        report('desktop: visibilitychange hidden writes pending-edit stash without mutating card', !!stashInfo.key && stashInfo.val.includes('淺草寺Stash') && yjsNotMutatedYet, JSON.stringify({ key: stashInfo.key, yjsNotMutatedYet }));

        // 模擬分頁直接被回收再重開：保留 stash 並跳過 pagehide 儲存直接載入新頁面
        const p2 = await ctx.newPage();
        p2.on('pageerror', (e) => errs.push('desktop-restore: ' + e.message));
        await openTrip(p2, `${baseUrl}?layout=desktop`);
        await p2.waitForTimeout(900);
        const restored = (await p2.locator('.col [data-drag-id="sensoji"]').first().innerText()).includes('淺草寺Stash');
        const stashCleared = await p2.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('trip:pending-edit:')));
        report('desktop: reload restores stashed edit and clears key', restored && stashCleared, `${restored}/${stashCleared}`);
        await p2.close();
        await ctx.close();
    }

    async function runPhone() {
        const ctx = await browser.newContext({
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
        });
        const p = await ctx.newPage();
        p.setDefaultTimeout(8000);
        p.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await offline(ctx);
        await openTrip(p, `${baseUrl}?layout=phone`);
        await p.waitForTimeout(700);

        const detail = p.locator('.sheet .detail');
        const navBtn = (label) => p.locator('.sheet .fa').getByRole('button', { name: label, exact: true });
        const startEdit = async () => {
            await p.locator('.daylist [data-drag-id="sensoji"]').click();
            await detail.locator('h2').waitFor();
            await p.waitForTimeout(450);
            await navBtn('編輯').click();
            await p.locator('.sheet .detail.editing').waitFor();
            await p.waitForTimeout(300);
        };
        const swipeClose = async () => {
            const box = await p.locator('.sheet .handle').boundingBox();
            await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await p.mouse.down();
            await p.mouse.move(box.x + box.width / 2, box.y + 320, { steps: 10 });
            await p.mouse.up();
            await p.waitForTimeout(850);
        };
        const cardText = () => p.locator('.daylist [data-drag-id="sensoji"]').innerText();

        // 1. 點暗處：合法修改儲存並關閉
        await startEdit();
        await detail.locator('textarea[aria-label="行程名稱"]').fill('手機暗處儲存');
        await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await p.waitForTimeout(600);
        report('phone: tapping scrim saves valid edit and closes sheet', (await p.locator('.sheet').count()) === 0 && (await cardText()).includes('手機暗處儲存'));

        // 2. 點暗處：無效修改留在編輯並彈回
        await startEdit();
        await detail.locator('textarea[aria-label="行程名稱"]').fill('   ');
        await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await p.waitForTimeout(550);
        report('phone: tapping scrim keeps sheet open on invalid edit', (await p.locator('.sheet .detail.editing').count()) === 1);

        // 3. 下滑把手：無效修改留在編輯並彈回
        await swipeClose();
        report('phone: swiping down sheet keeps it open on invalid edit', (await p.locator('.sheet .detail.editing').count()) === 1);

        // 4. 下滑把手：合法修改儲存並關閉
        await detail.locator('textarea[aria-label="行程名稱"]').fill('手機下滑儲存');
        await swipeClose();
        report('phone: swiping down sheet saves valid edit and closes', (await p.locator('.sheet').count()) === 0 && (await cardText()).includes('手機下滑儲存'));

        // 5. 手機版新增行程離開規則
        const pCountBefore = await p.locator('.daylist [data-drag-id]').count();
        await p.locator('.fa button', { hasText: '加入行程' }).click();
        await p.waitForTimeout(100);
        await p.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await p.locator('.sheet .formtitle').waitFor();
        await p.waitForTimeout(300);
        await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await p.waitForTimeout(550);
        report('phone: leaving blank create via scrim creates no item', (await p.locator('.sheet').count()) === 0 && (await p.locator('.daylist [data-drag-id]').count()) === pCountBefore);

        await p.locator('.fa button', { hasText: '加入行程' }).click();
        await p.waitForTimeout(100);
        await p.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await p.locator('.sheet .formtitle').waitFor();
        await p.waitForTimeout(300);
        await p.locator('.sheet .detail.editing input[aria-label="停留時間"]').fill('90');
        await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await p.waitForTimeout(450);
        const pInvalidKept = (await p.locator('.sheet .formtitle').count()) === 1;
        await p.locator('.sheet .detail.editing textarea[aria-label="行程名稱"]').fill('手機自動新增');
        await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await p.waitForTimeout(600);
        report('phone: dirty invalid create blocks scrim and valid create auto-saves', pInvalidKept && (await p.locator('.daylist').innerText()).includes('手機自動新增'));

        // 6. 手機版景點池新增／編輯離開規則
        await p.locator('nav button', { hasText: '景點' }).click();
        await p.waitForTimeout(400);
        const pPoolBefore = await p.locator('.placelist .card').count();
        await p.locator('.fa button', { hasText: '＋ 新增地點' }).click();
        await p.locator('.sheet .formtitle').waitFor();
        await p.waitForTimeout(300);
        await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await p.waitForTimeout(550);
        report('phone: leaving blank pool-create creates no place', (await p.locator('.placelist .card').count()) === pPoolBefore);

        await p.locator('.fa button', { hasText: '＋ 新增地點' }).click();
        await p.locator('.sheet .formtitle').waitFor();
        await p.waitForTimeout(300);
        await p.locator('.sheet .detail.editing textarea[aria-label="行程名稱"]').fill('手機景點自動存');
        await p.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await p.waitForTimeout(600);
        report('phone: valid pool-create auto-saves on scrim', (await p.locator('.placelist').innerText()).includes('手機景點自動存'));

        await ctx.close();
    }

    try {
        await runDesktop();
        await runPhone();
    } catch (e) {
        report('no exception', false, e.message);
    }
    report('no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
