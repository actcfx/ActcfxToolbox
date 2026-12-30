// 分帳設定更換結算幣別（電腦和手機）：
//   1. 沒有匯率的幣別：先不更換，匯率裡多一列、游標在欄位、紅字說明；填好或更新匯率後才更換；改選其他幣別或關閉就取消
//   2. TWD → JPY → TWD：匯率的寫法、數字和轉帳金額都跟著換，換回來後和原本相同
//   3. 只點過匯率欄位時不寫回四捨五入後的數字；更換後按一次復原就全部恢復
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const baseUrl = process.argv[2];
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
        await ctx.route('**/trip/api/rates**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rates: { JPY: 0.25, USD: 33, CHF: 36 }, updated: '2027-03-01T00:00:00Z' }) }));
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(e.message));
        try {
            await openTrip(p, `${baseUrl}?layout=${kind}`);
            const wait = (ms = 700) => p.waitForTimeout(ms);
            await wait();
            await (phone ? p.locator('nav.tabbar button[aria-label="分帳"]') : p.locator('header button', { hasText: '分帳' })).dispatchEvent('click');
            await wait();
            const panel = p.locator('[role="dialog"][aria-label="分帳設定"]');
            const open = async () => {
                await p.locator('.splitwrap button[aria-label="分帳設定"]').click();
                await wait();
            };
            const close = async () => {
                if (phone) await p.touchscreen.tap(200, 30);
                else await panel.getByLabel('關閉').click();
                await panel.waitFor({ state: 'detached' });
                await wait(300);
            };
            const select = panel.getByRole('combobox', { name: '結算幣別' });
            const current = async () => select.inputValue();
            const choose = async (code) => {
                await (phone ? select.tap() : select.click());
                await select.fill(code.toLowerCase());
                await p.locator('[role="option"]', { hasText: code }).first().click();
                await wait(400);
            };
            const field = (code) => panel.locator(`input[aria-label^="${code} 兌 "]`);
            /** 每一列：欄位外面的文字、欄位裡的幣別和數字 */
            const rates = () =>
                panel.locator('.rates').evaluate((box) => {
                    const labels = [...box.querySelectorAll('.code')].map((e) => e.textContent);
                    return [...box.querySelectorAll('input')].map((e, i) => `${labels[i]} ${e.previousElementSibling.textContent}${e.value}`);
                });
            /** 欄位的左邊對齊，幣別在欄位裡的左邊，名稱有兩個幣別 */
            const layout = () =>
                panel.locator('.rates').evaluate((box) => {
                    const rows = [...box.querySelectorAll('input')].map((e) => {
                        const field = e.closest('.field').getBoundingClientRect();
                        const mark = e.previousElementSibling.getBoundingClientRect();
                        return { name: e.getAttribute('aria-label'), x: field.left, inside: mark.left >= field.left && mark.right <= e.getBoundingClientRect().left };
                    });
                    const marks = [...box.querySelectorAll('.code')].map((e) => e.getBoundingClientRect());
                    return { rows, ok: rows.every((r) => r.x === rows[0].x && r.inside && /^[A-Z]{3} 兌 [A-Z]{3} 匯率$/.test(r.name)) && marks.every((m) => m.left === marks[0].left && m.right === marks[0].right) };
                });
            const undo = async () => {
                await p.locator('header button[aria-label="復原"]').click();
                await wait(400);
            };
            const transfers = () =>
                p.locator('.settle').evaluate((box) =>
                    [...[...box.querySelectorAll('section')].find((s) => s.querySelector('h3')?.textContent === '欠錢還錢').querySelectorAll('.lr')].map((r) => r.textContent.match(/([A-Z]{3}) [^\d\s]?([\d,.]+)/).slice(1)).map(([c, n]) => [c, Number(n.replace(/,/g, ''))]),
                );

            // ── 沒有匯率 ──
            const first = await transfers();
            await open();
            const original = await rates();
            await choose('EUR');
            const alert = panel.locator('[role="alert"]');
            const state = { alert: await alert.allInnerTexts(), current: await current(), rates: await rates(), focus: await field('EUR').evaluate((e) => e === document.activeElement), wrong: await field('EUR').getAttribute('aria-invalid') };
            report(`${kind}: EUR without a rate: the currency stays, the row has the focus and an error`, state.alert.join() === '更換前要先填 EUR 的匯率' && state.current === 'TWD' && state.rates.includes('EUR €1 = TWD $') && state.focus && state.wrong === 'true', state);
            const color = await alert.evaluate((e) => {
                const probe = document.createElement('i');
                probe.style.color = 'var(--warn)';
                e.append(probe);
                const same = getComputedStyle(probe).color === getComputedStyle(e).color;
                probe.remove();
                return same;
            });
            report(`${kind}: the error is red, and the page did not change`, color && JSON.stringify(await transfers()) === JSON.stringify(first));
            const placed = await layout();
            report(`${kind}: the fields line up, the settlement currency is inside`, placed.ok, placed.rows);
            if (out) await p.screenshot({ path: `${out}/settlement-${kind}-missing.png` });

            await choose('TWD');
            report(`${kind}: choosing the current currency drops the change`, (await alert.count()) === 0 && (await field('EUR').count()) === 0 && (await current()) === 'TWD');
            await choose('EUR');
            await close();
            await open();
            report(`${kind}: closing drops the change`, (await alert.count()) === 0 && (await field('EUR').count()) === 0 && JSON.stringify(await rates()) === JSON.stringify(original), await rates());

            await choose('EUR');
            await field('EUR').fill('35');
            await field('EUR').press('Tab');
            await wait(400);
            const eur = { current: await current(), rates: await rates(), alert: await alert.count() };
            report(`${kind}: a rate completes the change`, eur.current === 'EUR' && eur.alert === 0 && eur.rates.join() === 'JPY ¥1 = EUR €0.006,TWD $1 = EUR €0.0285714,USD $1 = EUR €0.917143', eur);
            await close();
            report(`${kind}: the transfers use the new currency`, first.length > 1 && (await transfers()).every(([c, n], i) => c === 'EUR' && Math.abs(n - first[i][1] / 35) < 0.05), await transfers());
            await undo();
            const undone = await transfers();
            await open();
            const back = { current: await current(), rates: await rates() };
            report(`${kind}: one undo restores the currency, the rates and the amounts`, back.current === 'TWD' && JSON.stringify(undone) === JSON.stringify(first) && JSON.stringify(back.rates.filter((r) => !r.startsWith('EUR'))) === JSON.stringify(original), back);
            await close();
            await undo();
            await open();
            report(`${kind}: the next undo removes the typed rate`, JSON.stringify(await rates()) === JSON.stringify(original), await rates());

            // ── TWD → JPY → TWD（第一次會移除日圓帳目的實扣金額，所以從第二次開始比較金額）──
            await choose('JPY');
            await choose('TWD');
            report(`${kind}: TWD → JPY → TWD restores the rates`, JSON.stringify(await rates()) === JSON.stringify(original), await rates());
            await close();
            const twd = await transfers();
            await open();
            await choose('JPY');
            const jpy = { current: await current(), rates: await rates() };
            report(`${kind}: the labels and rates use JPY`, jpy.current === 'JPY' && jpy.rates.join() === 'TWD $1 = JPY ¥4.7619,USD $1 = JPY ¥152.857', jpy);
            if (out) await p.screenshot({ path: `${out}/settlement-${kind}-jpy.png` });
            // 只點過、沒有修改
            for (const code of ['TWD', 'USD']) {
                await field(code).focus();
                await field(code).press('Tab');
                await wait(150);
            }
            await close();
            const yen = await transfers();
            report(`${kind}: the transfers are in JPY`, yen.length === twd.length && yen.every(([c, n], i) => c === 'JPY' && Math.abs(n - twd[i][1] / 0.21) <= 5), { twd, yen });
            await undo();
            report(`${kind}: a visit to the fields writes nothing, so one undo returns to TWD`, JSON.stringify(await transfers()) === JSON.stringify(twd), await transfers());
            await open();
            await choose('JPY');
            await choose('TWD');
            const again = await rates();
            await close();
            report(`${kind}: back to TWD with the same amounts`, JSON.stringify(again) === JSON.stringify(original) && (await transfers()).every(([c, n], i) => c === 'TWD' && Math.abs(n - twd[i][1]) <= 2), await transfers());

            // ── 更新匯率取得等待中的幣別 ──
            await open();
            await choose('CHF');
            report(`${kind}: CHF waits`, (await alert.count()) === 1 && (await current()) === 'TWD');
            await panel.getByRole('button', { name: '更新匯率', exact: true }).click();
            await wait();
            const chf = { current: await current(), rates: await rates(), alert: await alert.count() };
            report(`${kind}: 更新匯率 completes the change`, chf.current === 'CHF' && chf.alert === 0 && chf.rates.includes('TWD $1 = CHF0.0277778'), chf);
        } catch (e) {
            report(`${kind}: no exception`, false, e.message.slice(0, 700));
        }
        report(`${kind}: no page errors`, errs.length === 0, errs);
        await ctx.close();
    };

    await check('desktop');
    await check('phone');
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
