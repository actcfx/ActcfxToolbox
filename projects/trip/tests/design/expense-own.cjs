// 帳目表單的「各付各的」（電腦和手機）：付款人最後的一個選項，選了以後沒有分攤，每個人各填金額；選一個人就回到原本的分攤和付款人，
// 打過的內容都在；不影響欠錢還錢；舊的帳目打開時選在「各付各的」。8 個成員、390 和 360px 時文字都不被切掉
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

const NAMES = ['陳美麗（表姊）', '佐藤健太郎', '林', '歐陽娜娜', 'Christopher Montgomery'];

(async () => {
    const base = process.argv[2];
    const out = process.argv[3];
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };

    const check = async (kind, width) => {
        const phone = kind === 'phone';
        const name = phone ? `${width}px` : kind;
        const errs = [];
        const ctx = await browser.newContext(phone ? { viewport: { width, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(e.message));
        const wait = (ms = 600) => p.waitForTimeout(ms);
        const press = (loc) => (phone ? loc.tap() : loc.click());
        try {
            await openTrip(p, `${base}?layout=${kind}`);
            await wait();
            await (phone ? p.locator('nav.tabbar button[aria-label="分帳"]') : p.locator('header button', { hasText: '分帳' })).first().dispatchEvent('click');
            await wait();
            const dialog = phone ? p.locator('[role="dialog"]').filter({ has: p.locator('.editor') }) : p.locator('.beside[data-beside="expense"]');
            const add = async () => {
                await press(p.getByRole('button', { name: '＋ 新增帳目', exact: true }));
                await dialog.waitFor();
                await wait(500);
            };
            const save = async () => {
                await press(dialog.getByRole('button', { name: '儲存帳目', exact: true }));
                await dialog.waitFor({ state: 'detached' });
                await wait(300);
            };
            const button = (n) => dialog.getByRole('button', { name: n, exact: true });
            const payers = dialog.getByRole('group', { name: '付款人' });
            const own = payers.getByRole('button', { name: '各付各的', exact: true });
            const state = async () => ({
                payer: await payers.locator('button[aria-pressed="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent.trim())),
                split: await dialog.locator('h3', { hasText: '分攤' }).count(),
                multi: await button('多人付款').count(),
                total: await dialog.getByLabel('帳目金額').count(),
                fields: await dialog.locator('.people input').count(),
            });
            const debts = () => p.locator('.settle section', { has: p.getByRole('heading', { name: '欠錢還錢', exact: true }) }).locator('.value').allInnerTexts();

            /** 文字沒有被切掉、沒有換行，表單沒有超出畫面 */
            const fits = () =>
                dialog.locator('.editor').evaluate((root) => {
                    const cut = [...root.querySelectorAll('.seg button, .chips button, .payers > button')].filter((b) => {
                        const range = document.createRange();
                        range.selectNodeContents(b);
                        const [t, r] = [range.getBoundingClientRect(), b.getBoundingClientRect()];
                        return t.left < r.left - 1 || t.right > r.right + 1 || t.height > 30 || r.right > innerWidth;
                    });
                    const over = [...root.querySelectorAll('section *')].filter((e) => e.getBoundingClientRect().right > root.getBoundingClientRect().right + 1);
                    // 太長的名稱用省略號
                    return { cut: cut.map((b) => b.textContent.trim()).filter((t) => !t.endsWith('Montgomery')), over: over.length };
                });
            const segmented = () =>
                dialog.locator('section', { has: p.getByRole('heading', { name: '分攤', exact: true }) }).evaluate((s) =>
                    [...s.querySelectorAll('button')].filter((b) => /平分|各自/.test(b.textContent)).slice(0, 3).map((b) => {
                        const range = document.createRange();
                        range.selectNodeContents(b);
                        const box = range.getBoundingClientRect();
                        const r = b.getBoundingClientRect();
                        return { label: b.textContent.trim(), ok: box.left >= r.left - 0.5 && box.right <= r.right + 0.5 && box.height < 30 };
                    }),
                );

            const before = await debts();
            await add();
            const seg = await segmented();
            report(`${name}: three ways to split, each in one line`, seg.map((s) => s.label).join() === '大家平分,部分人平分,各自金額' && seg.every((s) => s.ok), seg);
            const chip = await own.evaluate((e) => {
                const last = e.previousElementSibling.lastElementChild.getBoundingClientRect();
                const r = e.getBoundingClientRect();
                return { avatar: !!e.querySelector('[aria-hidden]'), gap: Math.round(r.left - last.right), line: Math.abs(r.top - last.top) < 2 };
            });
            report(`${name}: 各付各的 is the last chip, without an avatar and with more space`, !chip.avatar && (!chip.line || chip.gap > 8), chip);

            // 先填原本的分攤，再切過去和切回來
            await dialog.getByLabel('帳目名稱').fill('各自買紀念品');
            await dialog.getByLabel('帳目金額').fill('900');
            await press(payers.getByRole('button', { name: '美', exact: true }));
            await press(button('各自金額'));
            await dialog.getByLabel('華 金額').fill('100');
            const first = await state();
            await press(own);
            await wait(300);
            const chosen = await state();
            report(`${name}: 各付各的 hides 分攤, 多人付款 and the total, one field per person`, chosen.payer.join() === '各付各的' && !chosen.split && !chosen.multi && !chosen.total && chosen.fields === 3, chosen);
            await dialog.getByLabel('華 金額').fill('500');
            await dialog.getByLabel('美 金額').fill('700');
            const marks = await dialog.locator('.people .field').evaluateAll((els) => els.map((e) => e.innerText.trim()));
            report(`${name}: the currency is in front, the sum is shown`, marks.every((m) => m.startsWith('JPY ¥')) && (await dialog.locator('.sum').innerText()) === '合計 JPY ¥1,200.00', { marks });
            if (out) await p.screenshot({ path: `${out}/expense-own-${name}.png` });

            await press(payers.getByRole('button', { name: '美', exact: true }));
            await wait(300);
            const back = { ...(await state()), amount: await dialog.getByLabel('帳目金額').inputValue(), part: await dialog.getByLabel('華 金額').inputValue() };
            report(`${name}: a person restores 分攤 and what was typed`, JSON.stringify({ ...back, amount: undefined, part: undefined }) === JSON.stringify(first) && back.amount === '900' && back.part === '100', back);
            await press(own);
            await wait(300);
            report(`${name}: back again, the own amounts are still there`, (await dialog.getByLabel('華 金額').inputValue()) === '500' && (await dialog.getByLabel('美 金額').inputValue()) === '700');

            await save();
            const card = p.locator('.day .lr', { hasText: '各自買紀念品' });
            const row = await card.innerText();
            report(`${name}: the card has the tag, the sum and no payer`, row.includes('各付各的') && row.includes('JPY ¥1,200.00') && !/付款/.test(row) && (await card.locator('.faces').count()) === 0, row);
            report(`${name}: 欠錢還錢 does not change`, JSON.stringify(await debts()) === JSON.stringify(before), await debts());

            // 範例裡原本就有的帳目
            await press(p.locator('.day .lr', { hasText: '晴空塔門票與伴手禮' }).locator('.hit'));
            await dialog.waitFor();
            await wait(500);
            const old = await state();
            report(`${name}: an existing expense opens with 各付各的`, old.payer.join() === '各付各的' && (await dialog.getByLabel('明 金額').inputValue()) === '2400', old);
            // 沒有修改：直接關閉，不會問
            if (phone) await p.touchscreen.tap(200, 20);
            else await p.keyboard.press('Escape');
            await dialog.waitFor({ state: 'detached' });
            report(`${name}: opening it changes nothing`, true);

            // ── 8 個成員 ──
            const settings = p.locator('[role="dialog"][aria-label="分帳設定"]');
            await press(p.locator('.splitwrap button[aria-label="分帳設定"]'));
            await settings.waitFor();
            for (const n of NAMES) {
                await press(settings.getByRole('button', { name: '新增成員', exact: true }));
                await settings.getByLabel('新成員名稱').fill(n);
                await settings.getByLabel('新成員名稱').press('Enter');
                await wait(150);
            }
            if (phone) await p.touchscreen.tap(200, 20);
            else await p.keyboard.press('Escape');
            await settings.waitFor({ state: 'detached' });
            await add();
            await press(own);
            await wait(300);
            const wide = await fits();
            report(`${name}: 8 members with 各付各的 fit`, wide.over === 0 && !wide.cut.length, { ...wide, fields: await dialog.locator('.people input').count() });
            if (out) await p.screenshot({ path: `${out}/expense-own-${name}-8.png` });
            await press(payers.getByRole('button', { name: '林', exact: true }));
            await press(button('部分人平分'));
            await wait(300);
            const some = await fits();
            report(`${name}: 8 members with 部分人平分 fit`, some.over === 0 && !some.cut.length, some);
            const colors = (loc) => loc.evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('aria-label') ?? e.innerText.trim(), getComputedStyle(e.querySelector('[aria-hidden] > *')).backgroundColor])));
            const [a, b] = [await colors(payers.locator('.chips button')), await colors(dialog.getByRole('group', { name: '分攤成員' }).locator('button'))];
            report(`${name}: a person has the same colour in both groups`, Object.keys(a).length === 8 && JSON.stringify(a) === JSON.stringify(b), a);
            // 關閉的動畫還沒結束就再打開：是新的表單，不留著上一次的內容
            await dialog.getByLabel('帳目名稱').fill('不要留著');
            await p.evaluate(() => {
                const press = (text) => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === text && !e.closest('[inert]')).click();
                press('取消');
                return new Promise((done) => setTimeout(() => (press('＋ 新增帳目'), done()), 60));
            });
            await wait();
            const fresh = { forms: await dialog.count(), title: await dialog.getByLabel('帳目名稱').inputValue(), ...(await state()) };
            report(`${name}: opening it again while it closes gives an empty form`, fresh.forms === 1 && fresh.title === '' && fresh.split === 1, fresh);
        } catch (e) {
            report(`${name}: no exception`, false, e.message.slice(0, 700));
            if (out) await p.screenshot({ path: `${out}/expense-own-${name}-error.png` }).catch(() => {});
        }
        report(`${name}: no page errors`, errs.length === 0, errs);
        await ctx.close();
    };

    await check('desktop');
    await check('phone', 390);
    await check('phone', 360);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
