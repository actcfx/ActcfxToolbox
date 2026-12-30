// 結算（電腦和手機）：欠錢還錢、每個人的花費、還錢紀錄都可以點開；金額的每一行加起來剛好是欠的金額，已付和報表一樣包含還錢；
// 「還錢」只在詳細裡；Enter 打開、Esc 關閉，焦點回到卡片；銀行代號和帳戶可以填、分開複製和清空，只填一個時不儲存；唯讀時沒有按鈕和空的欄位
// 還錢方式可以不選、再點一次取消；紀錄的方式改了馬上儲存，可以復原，唯讀時只有文字
// 電腦的流向圖：兩邊加起來都是總花費、深色的線等於還沒還的錢、滑過和鍵盤都看得到文字、還清後沒有深色的線；分類的比例加起來是 100%
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');
const openReadonly = require('./lib/readonly.cjs');
const confirmDelete = require('./lib/confirm.cjs');

const FAKE = ['000', '000000000000'];

(async () => {
    const base = process.argv[2];
    const out = process.argv[3];
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const num = (text) => Number(text.replace(/[^\d.-]/g, ''));

    const check = async (kind) => {
        const phone = kind === 'phone';
        const errs = [];
        const options = phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } };
        const ctx = await browser.newContext(options);
        await offline(ctx);
        // 「複製」的內容：不讀寫真正的剪貼簿
        await ctx.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => void (window.copied = t) } }));
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(e.message));
        const wait = (ms = 700) => p.waitForTimeout(ms);
        const split = async (page) => {
            await (phone ? page.locator('nav.tabbar button[aria-label="分帳"]') : page.locator('header button', { hasText: '分帳' })).first().dispatchEvent('click');
            await page.waitForTimeout(800);
        };
        const section = (page, name) => page.locator('.settle section', { has: page.getByRole('heading', { name, exact: true }) });
        const panelOf = (page) => page.locator('[role="dialog"]').filter({ has: page.locator('.detail .amount') });
        const press = (loc) => (phone ? loc.tap() : loc.click());
        const lines = (loc) => loc.locator('.foot .line').evaluateAll((els) => els.map((e) => [e.children[0].textContent, e.children[1].textContent]));
        const undo = async () => {
            await p.locator('header button[aria-label="復原"]').click();
            await wait(400);
        };
        try {
            await openTrip(p, `${base}?layout=${kind}`);
            await wait();
            await split(p);
            const panel = panelOf(p);
            const closed = () => panel.waitFor({ state: 'detached' });
            const debts = section(p, '欠錢還錢').locator('.lr');
            const heads = await p.locator('.settle h3').allInnerTexts();
            report(`${kind}: headings without a count`, heads.join() === (phone ? '欠錢還錢,每個人的花費,還錢紀錄' : '每個人的花費,分類,欠錢還錢,還錢紀錄'), heads);

            // 圓角矩形都可以點；沒有陰影
            const cards = await p.locator('.settle .lr').evaluateAll((els) => ({ n: els.length, click: els.every((e) => e.querySelector('button.hit')), shadow: els.some((e) => getComputedStyle(e).boxShadow !== 'none') }));
            report(`${kind}: every card opens something, without a shadow`, cards.n >= (phone ? 6 : 3) && cards.click && !cards.shadow, cards);

            report(`${kind}: 還錢 is not on the page`, (await p.locator('.settle').getByRole('button', { name: '還錢', exact: true }).count()) === 0);
            const arrows = await p.locator('.settle section', { hasText: /^(欠錢還錢|還錢紀錄)/ }).locator('.lr').evaluateAll((els) => els.map((e) => !!e.querySelector('.chev')));
            report(`${kind}: the cards have an arrow`, arrows.length > 2 && arrows.every(Boolean), arrows);
            report(`${kind}: the report is only on the desktop`, (await p.locator('.settle .flow').count()) === (phone ? 0 : 1) && (await p.locator('.settle .ring').count()) === (phone ? 0 : 4));

            // ── 電腦的報表 ──
            if (!phone) {
                const total = num(await p.locator('.hero .big').innerText());
                const owed = num(await p.locator('.sumhead .owed').innerText());
                const sides = await p.locator('.flow .side').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('li .money')].map((m) => m.dataset.text)));
                const facts = await p.locator('.flow .facts li').allTextContents();
                const add = (list) => list.reduce((n, v) => n + num(v), 0);
                const dark = facts.filter((t) => t.includes(' 幫 '));
                report('desktop: both sides of the diagram are the total cost, the bands are the open debts', add(sides[0]) === total && add(sides[1]) === total && add(facts) === total && add(dark) === owed && dark.length === (await debts.count()), { sides, facts, total, owed });
                const labels = await p.locator('.flow .side').evaluateAll((els) => els.every((e) => [...e.querySelectorAll('button')].every((b, i, all) => !i || b.getBoundingClientRect().top >= all[i - 1].getBoundingClientRect().bottom)));
                const opacity = await p.locator('.flow path').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).opacity))].map(Number).sort());
                report('desktop: the labels do not overlap, the two kinds of bands look different', labels && opacity.length === 2 && opacity[1] / opacity[0] > 2, opacity);
                // 滑過、鍵盤和觸控都看得到線的文字
                const tip = p.locator('.flow .tip');
                const band = p.locator('.flow path:not(.own)').first();
                const [bx, by] = await band.evaluate((e) => {
                    const m = new DOMPoint(8, Number(/^M0 ([\d.]+)/.exec(e.getAttribute('d'))[1]) + 4).matrixTransform(e.getScreenCTM());
                    return [m.x, m.y];
                });
                await p.mouse.move(bx, by);
                await wait(400);
                const seen = { hover: await tip.innerText(), dim: await p.locator('.flow path.dim').count() };
                await p.mouse.move(1, 1);
                await wait(200);
                seen.after = await tip.count();
                await p.locator('.flow .facts li').nth(2).focus();
                seen.focus = await tip.innerText();
                await p.keyboard.press('Tab');
                seen.next = await tip.innerText();
                await p.locator('.flow .side:last-child button').first().focus();
                await wait(100);
                seen.end = await tip.count();
                report('desktop: hover and focus show the text of a band and dim the others', seen.hover === dark[0] && seen.dim === facts.length - 1 && !seen.after && seen.focus === facts[2] && seen.next === facts[3] && !seen.end, seen);
                const rings = await p.locator('.settle li', { has: p.locator('.ring') }).evaluateAll((els) => els.map((e) => [e.querySelector('.name').textContent, e.querySelector('.share').textContent, e.querySelector('.money').dataset.text]));
                const values = rings.map((r) => num(r[2]));
                report('desktop: the categories go from large to small and add up', values.every((v, i) => !i || v <= values[i - 1]) && values.reduce((a, b) => a + b, 0) === total && rings.reduce((n, r) => n + num(r[1]), 0) === 100, rings);
                // 左邊和右邊的人都打開詳細
                for (const side of ['first', 'last']) {
                    const person = p.locator(`.flow .side:${side}-child button`).nth(1);
                    await (side === 'first' ? person.click() : person.press('Enter'));
                    await panel.waitFor();
                    const name = await panel.locator('h2 .person .t').innerText();
                    await p.keyboard.press('Escape');
                    await closed();
                    await wait(300);
                    report(`desktop: a person at the ${side === 'first' ? 'left' : 'right'} opens the detail, the focus returns`, name === '美' && (await person.evaluate((e) => e === document.activeElement)), name);
                }
            }

            // ── 欠錢還錢 ──
            const owed = (await debts.locator('.value').allInnerTexts()).reduce((n, v) => n + num(v), 0);
            const bars = await debts.evaluateAll((els) => els.map((e) => ({ open: e.querySelector('.value .money').dataset.text, note: [...e.querySelectorAll('.bar ~ .note .money')].map((m) => m.dataset.text), text: e.querySelector('.bar ~ .note').textContent, fill: e.querySelector('.fill').offsetWidth / e.querySelector('.bar').offsetWidth })));
            const right = bars.every((b) => {
                const list = b.note.map(num), all = list.at(-1), repaid = list.length > 1 ? list[0] : 0;
                return repaid + num(b.open) === all && Math.abs(b.fill - repaid / all) < 0.01 && b.text.startsWith(repaid ? '已還' : '共');
            });
            report(`${kind}: every debt has its progress, the sum of all is at the right of the heading`, right && bars[0].note.length === 2 && bars[1].note.length === 1 && num(await p.locator('.sumhead .owed').innerText()) === owed, { bars, owed });
            const amount = num(await debts.first().locator('.value').innerText());
            await debts.first().locator('.hit').focus();
            await p.keyboard.press('Enter');
            await panel.waitFor();
            await wait(400);
            const people = await panel.locator('h2 .person .t').allInnerTexts();
            const rows = await lines(panel);
            const steps = rows.filter(([k]) => !/^(欠$|其中給)/.test(k));
            const total = rows.find(([k]) => /^欠$/.test(k));
            const sum = steps.reduce((n, [, v]) => n + num(v), 0);
            report(`${kind}: Enter opens the debt; the lines add up`, num(await panel.locator('.amount').innerText()) === amount && people.length === 2 && steps[0][0] === '花費' && steps[1][0] === '已付' && sum === num(total[1]), { people, amount, rows });
            const order = await panel.locator('.detail').evaluate((e) => [...e.querySelectorAll('.amount, section')].map((x) => x.querySelector('h3')?.textContent ?? x.className.replace(/ ?svelte-\S+/, '')));
            report(`${kind}: amount, how to receive, how to pay back, calculation`, order.length === 4 && order[0] === 'amount' && /的收款方式$/.test(order[1]) && order[2] === '還錢方式' && order[3] === 'foot', order);
            const text = panel.locator('.payment .text');
            report(`${kind}: the bank code and the account are on two rows`, (await text.allInnerTexts()).join() === FAKE.join() && (await panel.locator('.payment .what').allInnerTexts()).join() === '銀行代號,帳戶');
            await press(panel.getByRole('button', { name: '複製帳戶', exact: true }));
            await wait(600);
            const account = await p.evaluate(() => window.copied);
            const states = [await panel.getByRole('button', { name: '複製銀行代號', exact: true }).innerText(), await panel.getByRole('button', { name: '已複製帳戶', exact: true }).innerText()];
            await press(panel.getByRole('button', { name: '複製銀行代號', exact: true }));
            await wait(100);
            report(`${kind}: each button copies its own value and shows 已複製 on its own`, account === FAKE[1] && states.join() === '複製,已複製' && (await p.evaluate(() => window.copied)) === FAKE[0], { account, states });
            if (out) await p.screenshot({ path: `${out}/split-debt-${kind}.png` });
            await p.keyboard.press('Escape');
            await closed();
            await wait(300);
            report(`${kind}: Escape closes, the focus returns to the card`, await debts.first().locator('.hit').evaluate((e) => e === document.activeElement));

            const before = await debts.count();
            const recorded = await section(p, '還錢紀錄').locator('.lr').count();
            // 詳細裡的「還錢」：記錄後自動關閉
            await press(debts.first().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            await press(panel.getByRole('button', { name: '還錢', exact: true }));
            await closed();
            report(`${kind}: 還錢 in the detail pays and closes`, (await debts.count()) === before - 1 && (await section(p, '還錢紀錄').locator('.lr').count()) === recorded + 1);
            const record = section(p, '還錢紀錄').locator('.lr');
            const dated = (text) => /^\d+\/\d+（.）$/.test(text);
            const paidNote = async () => (await record.last().locator('.note').innerText()).trim();
            report(`${kind}: without a method the record has only the date`, dated(await paidNote()), await paidNote());
            await undo();
            report(`${kind}: undo restores the debt`, (await debts.count()) === before);

            // ── 還錢方式 ──
            const chips = panel.locator('.methods button');
            const on = async () => (await chips.evaluateAll((els) => els.filter((e) => e.getAttribute('aria-pressed') === 'true').map((e) => e.innerText))).join();
            const pick = (name) => press(panel.getByRole('group', { name: '還錢方式' }).getByRole('button', { name, exact: true }));
            await press(debts.first().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            const steps2 = [(await chips.allInnerTexts()).join(), await on()];
            for (const name of ['現金', '現金', '現金', '轉帳']) {
                await pick(name);
                steps2.push(await on());
            }
            report(`${kind}: one method at a time, the second press clears it`, steps2.join('|') === '現金,轉帳,行動支付,其他||現金||現金|轉帳', steps2);
            await press(panel.getByRole('button', { name: '還錢', exact: true }));
            await closed();
            const [day, method] = (await paidNote()).split(/ ?· /);
            report(`${kind}: the record has the date and the method`, dated(day) && method === '轉帳' && (await paidNote()).includes('）· 轉帳'), [day, method]);
            await wait(300);
            await press(record.last().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            const kept = await on();
            await pick('行動支付');
            await wait(200);
            const saved = [await on(), await paidNote()];
            await pick('行動支付');
            await wait(200);
            report(`${kind}: the method of a record is saved at once and can be cleared`, kept === '轉帳' && saved[0] === '行動支付' && saved[1].endsWith('）· 行動支付') && (await on()) === '' && dated(await paidNote()), { kept, saved });
            await p.keyboard.press('Escape');
            await closed();
            await wait(300);
            await undo();
            report(`${kind}: undo brings the method back`, (await paidNote()).endsWith('）· 行動支付'), await paidNote());
            await undo();
            await undo();
            report(`${kind}: undo removes the record`, (await debts.count()) === before && (await record.count()) === recorded);

            // ── 每個人的花費 ──
            // 詳細的「已付」和報表一樣，包含還錢；在算法裡是減去的金額。收到的比較多時寫「已收到」
            const persons = async (mode) => {
                const costs = section(p, '每個人的花費').locator(phone ? '.lr' : '.flow .side:last-child li');
                const got = [];
                for (let i = 0; i < (await costs.count()); i++) {
                    // 流向圖：[花費, 付款（收到的比較多時是負數）, 還沒還的線加起來]
                    const shown = await (phone
                        ? costs.nth(i).locator('.money').evaluateAll((els) => els.map((e) => e.dataset.text))
                        : costs.nth(i).evaluate((e) => {
                              const flow = e.closest('.flow'), money = (li) => [...(li?.querySelectorAll('.money') ?? [])].map((m) => m.dataset.text);
                              const name = e.querySelector('.t').textContent;
                              const [share, received] = money(e);
                              const [left] = money([...flow.querySelectorAll('.side:first-child li')].find((li) => li.querySelector('.t').textContent === name));
                              const lines = [...flow.querySelectorAll('.facts li')].map((li) => li.textContent.split(' '));
                              const open = lines.filter((l) => (l[1] === '幫' && l[2] === name) || (l[1] === '欠' && l[0] === name));
                              return [share, received ? `-${received}` : (left ?? '0'), String(open.reduce((n, l) => n + Number(l.at(-1).replace(/,/g, '')), 0))];
                          }));
                    const [share, unpaid] = [shown[0], shown.at(-1)];
                    await press(costs.nth(i).locator('button'));
                    await panel.waitFor();
                    await wait(400);
                    const all = await lines(panel);
                    const last = all.at(-1);
                    const shares = await panel.locator('section', { has: p.getByRole('heading', { name: '分攤的帳目' }) }).locator('.num').allInnerTexts();
                    const calc = Math.round(all.slice(0, -1).reduce((n, [, v]) => n + num(v), 0) * 100) / 100;
                    const paid = 0 - num(all[1][1]);
                    const ok =
                        all.map(([k]) => k).slice(0, 2).join() === (paid < 0 ? '花費,已收到' : '花費,已付') &&
                        !all.slice(2).some(([k]) => /還錢|收到/.test(k)) &&
                        (phone || paid === num(shown[1])) &&
                        num(all[0][1]) === num(share) &&
                        shares.reduce((n, v) => n + num(v), 0) === num(share) &&
                        (last[0] === '欠' ? num(last[1]) === num(unpaid) && calc === num(unpaid) : last[0] === '應收' && calc === -num(last[1]) && num(unpaid) === 0);
                    report(`${kind}: ${mode}, person ${i + 1}: 已付 is the one of the report, the expenses add up to 花費, the lines to ${last[0]}`, ok, { shown, shares: shares.length, all });
                    got.push(paid);
                    if (out && i < 2) await p.screenshot({ path: `${out}/split-person-${i + 1}-${kind}.png` });
                    await press(phone ? panel.locator('.fa').getByRole('button', { name: '關閉' }) : panel.getByLabel('關閉'));
                    await closed();
                }
                return got;
            };
            const merged = await persons('converted');
            report(`${kind}: 已付 has the repayment: more for the sender, less for the receiver`, merged.join() === '7006,3023,3069', merged);
            await press(p.locator('.splitwrap button[aria-label="分帳設定"]'));
            await wait(600);
            await press(p.getByText('各幣別分開').first());
            await wait(300);
            await p.keyboard.press('Escape');
            await wait(600);
            const apart = await persons('by currency');
            report(`${kind}: by currency, only received: 已付 is negative`, apart.length === 9 && apart.includes(-500), apart);
            await undo();

            // ── 還錢紀錄 ──
            report(`${kind}: no 取消還錢 on the card`, (await p.locator('.settle').getByRole('button', { name: '取消還錢' }).count()) === 0);
            await press(record.first().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            if (out) await p.screenshot({ path: `${out}/split-record-${kind}.png` });
            const cancel = panel.getByRole('button', { name: '取消還錢', exact: true });
            await press(cancel);
            const title = await confirmDelete(p, '取消');
            report(`${kind}: 取消還錢 asks; cancel keeps the detail`, /^刪除「.+ → .+」？$/.test(title) && (await panel.count()) === 1, title);
            await press(cancel);
            await confirmDelete(p, '刪除', { wait: false });
            await closed();
            await wait(300);
            report(`${kind}: the record is gone and the detail closes`, (await record.count()) === recorded - 1);
            await undo();

            // ── 收款方式：在成員裡清空，再從詳細填寫 ──
            const settings = p.locator('[role="dialog"][aria-label="分帳設定"]');
            const receiver = people[1];
            const openMember = async (page = p) => {
                await press(page.locator('.splitwrap button[aria-label="分帳設定"]'));
                await page.waitForTimeout(600);
                await press(page.locator('[role="dialog"][aria-label="分帳設定"] .members button', { hasText: receiver }));
                await page.waitForTimeout(400);
            };
            const leave = async () => {
                if (phone) await p.touchscreen.tap(200, 30);
                else await settings.getByLabel('關閉').click();
                await settings.waitFor({ state: 'detached' });
                await wait(300);
            };
            await openMember();
            const fields = (scope) => [scope.getByLabel(`${receiver}的銀行代號`), scope.getByLabel(`${receiver}的帳戶`)];
            const values = async (scope) => [await fields(scope)[0].inputValue(), await fields(scope)[1].inputValue()].join();
            report(`${kind}: the member row has the payment method`, (await values(settings)) === FAKE.join());
            // 只清空一個：不儲存，說明要改哪裡，重新打開後內容還在
            await fields(settings)[0].fill('');
            await fields(settings)[1].focus();
            await wait(200);
            const early = await settings.locator('.pay [role="alert"]').count();
            await settings.getByLabel('成員名稱').focus();
            await wait(200);
            const alert = await settings.locator('.pay [role="alert"]').allInnerTexts();
            await press(settings.getByRole('button', { name: '完成', exact: true }));
            await wait(300);
            await press(settings.locator('.members button', { hasText: receiver }));
            await wait(400);
            report(`${kind}: only one field filled is not saved, with a message after leaving both`, !early && alert.join() === '銀行代號是 3 碼數字' && (await values(settings)) === FAKE.join(), { early, alert });
            for (const f of fields(settings)) await f.fill('');
            await press(settings.getByRole('button', { name: '完成', exact: true }));
            await wait(300);
            await leave();
            await press(debts.first().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            const own = fields(panel);
            report(`${kind}: without a payment method the detail has the two fields`, (await own[0].count()) === 1 && (await own[1].count()) === 1 && (await panel.getByRole('button', { name: /複製/ }).count()) === 0);
            if (out) await p.screenshot({ path: `${out}/split-debt-${kind}-empty.png` });

            // 沒有收款方式的唯讀連結：不顯示這一段。紀錄先選一種方式
            await p.keyboard.press('Escape');
            await closed();
            await wait(300);
            await press(record.first().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            await pick('其他');
            await p.keyboard.press('Escape');
            await closed();
            await wait(300);
            await press(debts.first().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            const ro = await openReadonly(browser, p, base, options, 'm1');
            await ro.waitForTimeout(900);
            await split(ro);
            const roPanel = panelOf(ro);
            await press(section(ro, '欠錢還錢').locator('.lr .hit').first());
            await roPanel.waitFor();
            await ro.waitForTimeout(400);
            const roText = await roPanel.innerText();
            report(`${kind}, read-only: no empty payment method and no 還錢`, !roText.includes('收款方式') && (await ro.getByRole('button', { name: '還錢', exact: true }).count()) === 0 && (await roPanel.locator('textarea, input').count()) === 0 && !roText.includes('還錢方式'), roText);
            if (out) await ro.screenshot({ path: `${out}/split-debt-${kind}-readonly.png` });
            await ro.keyboard.press('Escape');
            await roPanel.waitFor({ state: 'detached' });
            await press(section(ro, '還錢紀錄').locator('.lr .hit').first());
            await roPanel.waitFor();
            await ro.waitForTimeout(400);
            report(`${kind}, read-only: the record has the method as text and no buttons`, (await ro.getByRole('button', { name: '取消還錢' }).count()) === 0 && (await roPanel.locator('.methods').count()) === 0 && (await roPanel.locator('.detail > .note').innerText()).endsWith('）· 其他'), await roPanel.innerText());
            await ro.context().close();

            // 手機鍵盤打開時（把 visualViewport 變矮，和 sheet-keyboard.cjs 相同），還錢方式和浮著的「還錢」都看得到、按得到
            if (phone) {
                const keyboard = (h) =>
                    p.evaluate((h) => {
                        const v = window.visualViewport;
                        if (h) Object.defineProperty(v, 'height', { configurable: true, get: () => h });
                        else delete v.height;
                        v.dispatchEvent(new Event('resize'));
                    }, h);
                await own[1].tap();
                await keyboard(508);
                await wait();
                const free = await panel.evaluate((e) =>
                    [...e.querySelectorAll('.methods button'), [...e.querySelectorAll('.fa button')].find((b) => b.textContent.includes('還錢'))].map((b) => {
                        const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                        return [b.textContent.trim(), Math.round(r.top), Math.round(r.bottom), r.bottom <= 508 && b.contains(hit)];
                    }),
                );
                report('phone: with the keyboard open the methods and 還錢 are visible', free.length === 5 && free.every((x) => x[3]), free);
                if (out) await p.screenshot({ path: `${out}/split-debt-phone-keyboard.png` });
                await p.evaluate(() => document.activeElement.blur());
                await keyboard(0);
                await wait(300);
            }

            // 全形數字和連字號會整理
            await own[0].fill('０１３');
            await own[1].fill('0012-3456');
            await p.keyboard.press('Escape');
            await closed();
            await wait(300);
            await press(debts.first().locator('.hit'));
            await panel.waitFor();
            await wait(400);
            report(`${kind}: typed text is saved when the detail closes`, (await panel.locator('.payment .text').allInnerTexts()).join() === '013,00123456');
            await p.keyboard.press('Escape');
            await closed();

            // 變更紀錄沒有收款方式的內容
            await (phone ? p.locator('nav.tabbar button[aria-label="更多"]') : p.locator('header button', { hasText: '更多' })).first().dispatchEvent('click');
            await wait(800);
            const more = await p.locator('body').innerText();
            report(`${kind}: the page 更多 does not show the text`, !/0012|000000/.test(more));
            await press(p.locator('.morecard', { hasText: '變更紀錄與快照還原' }));
            await wait(700);
            const log = await p.locator('[role="dialog"]').last().innerText();
            report(`${kind}: the change log has the method, not the text of the payment`, log.includes('還錢方式改成其他') && !/0012|000000/.test(log), log.slice(0, 200));
            await (phone ? p.touchscreen.tap(200, 30) : p.keyboard.press('Escape'));
            await wait(600);

            // ── 還清：沒有欠錢還錢，流向圖沒有深色的線 ──
            await split(p);
            while (await debts.count()) {
                const n = await debts.count();
                await press(debts.first().locator('.hit'));
                await panel.waitFor();
                await wait(400);
                await press(panel.getByRole('button', { name: '還錢', exact: true }));
                await closed();
                await wait(300);
                if ((await debts.count()) >= n) break;
            }
            report(`${kind}: when all is repaid the list is gone${phone ? '' : ' and only the pale bands stay'}`, (await debts.count()) === 0 && (phone || ((await p.locator('.flow path').count()) === 3 && (await p.locator('.flow path:not(.own)').count()) === 0)));
        } catch (e) {
            report(`${kind}: no exception`, false, e.message.slice(0, 700));
            if (out) await p.screenshot({ path: `${out}/split-detail-${kind}-error.png` }).catch(() => {});
        }
        report(`${kind}: no page errors`, errs.length === 0, errs);
        await ctx.close();
    };

    await check('desktop');
    await check('phone');
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
