// 幣別欄位（電腦和手機）：可以打字也可以選。代碼、中文名稱和符號都找得到；Enter 和 Tab 選第一個，方向鍵移動，Esc 和找不到時恢復原本的值；
// 不在常用清單的幣別也可以用；沒有匯率的幣別在分帳設定裡等匯率
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const base = process.argv[2];
    const out = process.argv[3];
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };

    const check = async (kind) => {
        const phone = kind === 'phone';
        const errs = [];
        const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(e.message));
        const wait = (ms = 500) => p.waitForTimeout(ms);
        const press = (loc) => (phone ? loc.tap() : loc.click());
        try {
            await openTrip(p, `${base}?layout=${kind}`);
            await wait();
            await (phone ? p.locator('nav.tabbar button[aria-label="分帳"]') : p.locator('header button', { hasText: '分帳' })).first().dispatchEvent('click');
            await wait(700);
            await press(p.getByRole('button', { name: '＋ 新增帳目', exact: true }));
            const field = p.getByRole('combobox', { name: '帳目幣別' });
            await field.waitFor();
            await wait();
            const menu = p.locator('[role="listbox"][aria-label="帳目幣別"]');
            const options = () => menu.locator('[role="option"]').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
            const value = () => field.inputValue();
            const closed = async () => (await menu.count()) === 0;

            const attrs = await field.evaluate((e) => ({ size: getComputedStyle(e).fontSize, caps: e.getAttribute('autocapitalize'), correct: e.getAttribute('autocorrect'), mode: e.inputMode, type: e.type, expanded: e.getAttribute('aria-expanded') }));
            report(`${kind}: text field without correction`, attrs.caps === 'characters' && attrs.correct === 'off' && attrs.type === 'text' && attrs.mode === '' && attrs.expanded === 'false' && (!phone || attrs.size === '16px'), attrs);

            await press(field);
            await wait(300);
            const all = await options();
            const aria = await field.evaluate((e) => ({ expanded: e.getAttribute('aria-expanded'), list: document.getElementById(e.getAttribute('aria-controls'))?.getAttribute('role'), active: document.getElementById(e.getAttribute('aria-activedescendant'))?.innerText.replace(/\s+/g, ' ').trim() }));
            report(`${kind}: a press opens the list, the currencies of the trip first`, all[0] === 'JPY 日圓' && all.slice(0, 3).some((o) => o.startsWith('TWD')) && all.slice(0, 3).some((o) => o.startsWith('USD')) && all.length > 8, all);
            report(`${kind}: combobox pattern`, aria.expanded === 'true' && aria.list === 'listbox' && aria.active === 'JPY 日圓', aria);
            const place = await menu.evaluate((e) => {
                const r = e.getBoundingClientRect();
                return { left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom };
            });
            report(`${kind}: the list is on the screen`, Object.values(place).every((v) => v >= 0), place);
            if (out) await p.screenshot({ path: `${out}/currency-${kind}.png` });

            for (const [text, code] of [['u', 'USD'], ['twd', 'TWD'], ['日', 'JPY'], ['¥', 'JPY'], ['韓', 'KRW'], ['vnd', 'VND'], ['披索', 'PHP']]) {
                await field.fill(text);
                await wait(80);
                const found = await options();
                report(`${kind}: 「${text}」 finds ${code}`, text === '披索' ? found.some((o) => o.startsWith(code)) : found[0]?.startsWith(code), found.slice(0, 4));
            }

            await field.fill('vnd');
            await field.press('Enter');
            await wait(300);
            report(`${kind}: Enter takes a code outside the short list`, (await value()) === 'VND' && (await closed()));
            // 手機選好以後鍵盤收起
            if (phone) report('phone: the keyboard closes after the choice', await field.evaluate((e) => e !== document.activeElement));

            await press(field);
            await field.fill('eur');
            await field.press('Escape');
            await wait(300);
            report(`${kind}: Escape restores the value and keeps the form`, (await value()) === 'VND' && (await closed()) && (await p.getByLabel('帳目名稱').count()) === 1);

            await field.fill('zzz');
            await wait(100);
            const none = await closed();
            await field.press('Enter');
            const kept = await p.getByLabel('帳目名稱').count();
            await p.getByLabel('帳目名稱').focus();
            await wait(200);
            report(`${kind}: no match: no list, leaving restores the value`, none && kept === 1 && (await value()) === 'VND');

            await press(field);
            await field.fill('usd');
            await field.press('Tab');
            await wait(200);
            report(`${kind}: Tab takes the first match and moves on`, (await value()) === 'USD' && (await field.evaluate((e) => e !== document.activeElement)));
            const fieldOrder = await p.evaluate(() => {
                const c = document.querySelector('[aria-label="帳目幣別"]').getBoundingClientRect();
                const a = document.querySelector('[aria-label="帳目金額"]').getBoundingClientRect();
                return { leftOf: c.right <= a.left + 1 && Math.abs(c.top - a.top) <= 2 };
            });
            const amountPrefix = await p.getByLabel('帳目金額').evaluate((e) => e.closest('.field').innerText.trim());
            const rateFrom = await p.locator('.rate .from').innerText();
            report(`${kind}: 幣別 is left of 金額 and 金額 has no prefix`, fieldOrder.leftOf && amountPrefix === '', { fieldOrder, amountPrefix });
            report(`${kind}: the form follows the currency`, rateFrom === 'USD $1 =', rateFrom);

            await field.focus();
            await field.press('ArrowDown');
            await field.press('ArrowDown');
            const target = await field.evaluate((e) => document.getElementById(e.getAttribute('aria-activedescendant')).innerText.trim().slice(0, 3));
            await field.press('Enter');
            await wait(200);
            report(`${kind}: the arrow keys choose`, target !== 'USD' && (await value()) === target, target);

            await press(field);
            await wait(200);
            await press(menu.locator('[role="option"]', { hasText: 'JPY' }));
            await wait(400);
            report(`${kind}: a press on a row chooses it`, (await value()) === 'JPY' && (await closed()));

            // ── 結算幣別 ──
            if (phone) {
                await p.keyboard.press('Escape');
                await wait(300);
                const discard = p.getByRole('button', { name: '捨棄修改', exact: true });
                if (await discard.count()) await press(discard);
            } else {
                await press(p.locator('.beside[data-beside="expense"]').getByRole('button', { name: '取消', exact: true }));
            }
            await p.locator('.editor').waitFor({ state: 'detached' });
            await wait(300);
            await press(p.locator('.splitwrap button[aria-label="分帳設定"]'));
            const target2 = p.getByRole('combobox', { name: '結算幣別' });
            await target2.waitFor();
            await wait();
            await press(target2);
            await target2.fill('eur');
            await target2.press('Enter');
            await wait(400);
            const rate = p.getByLabel(/^EUR 兌 /);
            report(`${kind}: a currency without a rate waits for the rate`, (await target2.inputValue()) === 'TWD' && (await rate.count()) === 1 && (await rate.evaluate((e) => e === document.activeElement)));
        } catch (e) {
            report(`${kind}: no exception`, false, e.message.slice(0, 700));
            if (out) await p.screenshot({ path: `${out}/currency-${kind}-error.png` }).catch(() => {});
        }
        report(`${kind}: no page errors`, errs.length === 0, errs);
        await ctx.close();
    };

    await check('desktop');
    await check('phone');
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
