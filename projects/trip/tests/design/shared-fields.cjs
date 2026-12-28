// 共用欄位（元件總覽 /components/shared/）：輸入錯誤、點欄位的空白和單位、可以點的範圍、有錯時不關閉的底部面板、顯示密碼、檢視和編輯的切換
const { chromium } = require('playwright');
(async () => {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + JSON.stringify(x) : ''));
    await p.goto(process.argv[2]);
    await p.waitForTimeout(1500);

    const input = (label) => p.locator(`[aria-label="${label}"]`).first();
    const field = (label) => p.locator('.field', { has: p.locator(`[aria-label="${label}"]`) }).first();
    const hint = (label) => p.locator('.tf', { has: p.locator(`[aria-label="${label}"]`) }).first().locator('.hint').innerText({ timeout: 1000 }).catch(() => '');
    const focused = () => p.evaluate(() => document.activeElement.getAttribute('aria-label'));
    const leave = async () => {
        await p.evaluate(() => document.activeElement.blur());
        await p.waitForTimeout(100);
    };
    // 欄位左邊的留白：在框裡面，在輸入框外面
    const pressEdge = async (label) => {
        await field(label).scrollIntoViewIfNeeded();
        const r = await field(label).boundingBox();
        await p.mouse.click(r.x + 3, r.y + r.height / 2);
        await p.waitForTimeout(100);
    };

    for (const [label, keep] of [['數字示範', false], ['保留數字示範', true]]) {
        for (const [bad, msg] of [['a', '請輸入數字'], ['-5', keep ? '不可小於 0' : ''], ['1.5', '請輸入整數']]) {
            await input(label).click();
            await p.keyboard.type(bad);
            await leave();
            const got = [await input(label).inputValue(), (await hint(label)).trim()];
            report(`${label} ${bad}: text stays with its message`, got[0] === bad && got[1] === msg, got);
            await input(label).click();
            await p.keyboard.press('Control+a');
            await p.keyboard.press('Backspace');
            await leave();
            // 沒有最小值的欄位可以輸入負數，所以 -5 變成新的值
            const back = await input(label).inputValue();
            report(`${label} ${bad}: deleting restores the value`, back === (msg || keep ? '90' : '-5'), back);
            if (back !== '90') {
                await input(label).click();
                await p.keyboard.type('90');
                await leave();
            }
        }
        await field(label).locator('.unit').click();
        report(`${label}: the unit focuses the field`, (await focused()) === label, await focused());
        await field(label).locator('.unit').click();
        report(`${label}: the unit keeps the focus`, (await focused()) === label, await focused());
        await leave();
    }

    for (const label of ['保留數字示範', '保留原文示範', '標題大小示範']) {
        await pressEdge(label);
        const one = await focused();
        await pressEdge(label);
        report(`${label}: the empty edge focuses the field and keeps the focus`, one === label && (await focused()) === label, [one, await focused()]);
        await leave();
    }
    await input('保留數字示範').click();
    await p.keyboard.press('Backspace');
    await leave();
    report('保留數字示範: deleting a correct value clears it', (await input('保留數字示範').inputValue()) === '');
    const heights = [];
    for (const label of ['預設輸入框示範', '保留數字示範', '保留原文示範', '標題大小示範', '手機輸入框示範', '手機保留數字示範']) heights.push((await field(label).boundingBox()).height);
    report('fields have one height (36 px, phone 44 px)', heights.join() === '36,36,36,36,44,44', heights);

    // 密碼：預設隱藏，按眼睛按鈕切換；內容、焦點和游標的位置不變
    const pw = () => input('密碼示範').evaluate((e) => [e.type, e.value, e === document.activeElement, e.selectionStart, e.selectionEnd].join());
    const eye = (name) => field('密碼示範').locator(`button[aria-label="${name}"]`);
    await input('密碼示範').click();
    await input('密碼示範').evaluate((e) => e.setSelectionRange(3, 3));
    const pwStates = [await pw()];
    await eye('顯示密碼').click();
    pwStates.push(await pw());
    await eye('隱藏密碼').click();
    pwStates.push(await pw());
    const pwWant = ['password', 'text', 'password'].map((t) => `${t},password,true,3,3`);
    report('password: the button shows and hides it, focus and caret stay', pwStates.join() === pwWant.join(), pwStates);
    await leave();
    await eye('顯示密碼').click();
    report('password: the button does not focus the field', (await focused()) !== '密碼示範' && (await input('密碼示範').getAttribute('type')) === 'text', await focused());
    await eye('隱藏密碼').click();
    const pwBox = [await input('密碼示範').boundingBox(), await eye('顯示密碼').boundingBox(), await field('密碼示範').boundingBox()];
    report('password: the text stops before the button, height 36 px', pwBox[0].x + pwBox[0].width <= pwBox[1].x && pwBox[2].height === 36, pwBox.map((r) => [r.x, r.width, r.height]));

    const chip = p.locator('.chip.touch').first();
    await chip.scrollIntoViewIfNeeded();
    const c = await chip.boundingBox();
    const was = await chip.getAttribute('aria-pressed');
    await p.mouse.click(c.x + c.width / 2, c.y + c.height / 2 - 20);
    report('touch chip: 44 px high target', (await chip.getAttribute('aria-pressed')) !== was, c.height);

    const shortChevs = [];
    for (const label of ['資訊項目示範', '注意事項示範']) {
        const chev = p.locator(`.sel.short button[aria-label="${label}"] .chev svg`);
        await chev.scrollIntoViewIfNeeded();
        const box = await chev.boundingBox();
        shortChevs.push([label, (await chev.isVisible()) && !!box && box.width > 0 && box.height > 0]);
    }
    report('short select: both triggers show a chevron icon', shortChevs.every(([, ok]) => ok), shortChevs);

    await p.locator('[aria-label^="資訊項目示範"]').first().click();
    await p.waitForTimeout(450);
    const optIcons = await p.locator('[role="listbox"][aria-label="資訊項目示範"] [role="option"]').evaluateAll((opts) =>
        opts.map((opt) => {
            const svg = opt.querySelector('.optico svg');
            const lbl = opt.querySelector('.optlbl');
            if (!svg || !lbl) return { text: opt.textContent?.trim(), ok: false };
            const s = svg.getBoundingClientRect();
            const l = lbl.getBoundingClientRect();
            return { text: lbl.textContent?.trim(), ok: s.width > 0 && s.height > 0 && s.right <= l.left };
        }),
    );
    report('short select: options show icon to the left of label', optIcons.length > 0 && optIcons.every((o) => o.ok), optIcons);
    await p.locator('[role=option]:visible', { hasText: '地址' }).click();
    await p.waitForTimeout(450);
    report('short select: shows the new icon', (await p.locator('.sel.short [aria-label="地址"]').count()) > 0);

    // 底部面板：內容有錯時點背景，回到打開的位置；改好之後才關閉
    await p.locator('button', { hasText: '編輯停留時間' }).click();
    await p.waitForTimeout(900);
    const sheet = p.locator('.sheet', { has: p.locator('[aria-label="停留時間示範"]') });
    const tapScrim = async () => {
        const f = await p.locator('.navframe', { has: sheet }).boundingBox();
        await p.mouse.click(f.x + f.width / 2, f.y + 20);
        await p.waitForTimeout(900);
    };
    const set = async (text) => {
        await input('停留時間示範').click();
        await p.keyboard.press('Control+a');
        await p.keyboard.type(text);
        await leave();
    };
    const y0 = (await sheet.boundingBox()).y;
    await set('a');
    await tapScrim();
    const y1 = (await sheet.count()) && (await sheet.boundingBox()).y;
    const hintH = y0 - y1;
    report('sheet with an error stays open at its place', hintH >= 0 && hintH < 40, [y0, y1]);
    await set('30');
    await tapScrim();
    report('sheet closes after the correction', (await sheet.count()) === 0);

    const card = p.locator('[data-comp="settle"]');
    await card.scrollIntoViewIfNeeded();
    const h0 = await card.locator('.settle').evaluate((e) => e.children.length);
    await card.locator('button', { hasText: '編輯' }).click();
    await p.waitForTimeout(900);
    const edit = await card.locator('input, textarea').count();
    await card.locator('button', { hasText: '完成' }).click();
    await p.waitForTimeout(900);
    const h1 = await card.locator('.settle').evaluate((e) => [e.children.length, e.getAnimations({ subtree: true }).length]);
    report('settle: fields appear, nothing is left behind', edit === 2 && h1.join() === `${h0},0`, [h0, edit, h1]);

    report('no page errors', errs.length === 0, errs);
    await b.close();
})().catch((e) => {
    console.error('Error', e.message);
    process.exit(1);
});
