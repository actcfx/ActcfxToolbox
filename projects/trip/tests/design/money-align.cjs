// 金額上下對齊：同一區的幣別代碼、符號和小數點各自在同一條直線上，位數相同的數字也是（差 0.5px 以內），粗體和一般粗細都一樣。
//   量分帳頁的每一區、每個人的花費的詳細和欠錢還錢的詳細，兩種字體，手機 390、320 和電腦；金額很長時不超出卡片，也不蓋住名稱。
//   報讀軟體讀到、複製得到的是整個金額，沒有多的空白
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

const LINE = '"Toolbox Latin", "Toolbox Sans TC", "LINE Seed JP", sans-serif';

(async () => {
    const [, , base, out] = process.argv;
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };

    // 每個金額的文字位置：用 Range 量字，不是量格子
    const measure = (scope) =>
        scope.evaluateAll((els) => {
            const spread = (list) => (list.length ? Math.round((Math.max(...list) - Math.min(...list)) * 100) / 100 : 0);
            return els.map((root) => {
                // 標題右邊的合計，和進度條下面的文字裡的金額，不用對齊
                const rows = [...root.querySelectorAll('.money')].filter((m) => !m.closest('.sumhead, .bar ~ .note')).map((m) => {
                    const chars = [];
                    const walk = document.createTreeWalker(m, NodeFilter.SHOW_TEXT);
                    while (walk.nextNode())
                        for (let i = 0; i < walk.currentNode.data.length; i++) {
                            const r = document.createRange();
                            r.setStart(walk.currentNode, i);
                            r.setEnd(walk.currentNode, i + 1);
                            chars.push({ c: walk.currentNode.data[i], x: r.getBoundingClientRect().left });
                        }
                    const text = chars.map((c) => c.c).join('');
                    const start = text.search(/-?\d/);
                    // 金額所在的欄：同一欄的數字靠右邊對齊
                    const column = m.closest('.note') ? 'note' : 'value';
                    const mark = text.slice(0, start).trimEnd().length - 1;
                    return { text, column, bold: Number(getComputedStyle(m).fontWeight) > 500, code: /^[A-Z]/.test(text) ? chars[0].x : null, symbol: /[^\w\s]/.test(text[mark] ?? '') ? chars[mark].x : null, digits: chars.slice(start).filter((c) => c.c !== '-').reverse().map((c) => c.x) };
                });
                const off = {};
                for (const column of new Set(rows.map((r) => r.column))) {
                    const group = rows.filter((r) => r.column === column);
                    const n = Math.max(...group.map((r) => r.digits.length));
                    off[column] = [spread(group.flatMap((r) => r.code ?? [])), spread(group.flatMap((r) => r.symbol ?? [])), Math.max(...Array.from({ length: n }, (_, i) => spread(group.flatMap((r) => r.digits[i] ?? []))))];
                }
                return { texts: rows.map((r) => (r.bold ? '*' : '') + r.text), off };
            });
        });
    // Safari 的 Range 把同一段文字裡每個字的位置寫成整數，畫面上不是，所以多容許 0.5px
    const LIMIT = browser.browserType().name() === 'webkit' ? 1 : 0.5;
    const aligned = (list) => list.length > 0 && list.every((s) => s.texts.length > 0 && Object.values(s.off).every((o) => o.every((v) => v <= LIMIT)));

    // 放不下時：文字超出畫面、金額和名稱重疊、金額超出卡片
    const crowded = (p) =>
        p.evaluate(() => {
            const bad = [];
            if (document.documentElement.scrollWidth > innerWidth) bad.push(['page', document.documentElement.scrollWidth]);
            for (const flow of document.querySelectorAll('.settle .flow')) {
                if (flow.scrollWidth > flow.clientWidth || flow.querySelector('.draw').offsetWidth < 80) bad.push(['flow', flow.scrollWidth, flow.clientWidth]);
                for (const side of flow.querySelectorAll('.side')) {
                    const labels = [...side.querySelectorAll('button')];
                    labels.forEach((b, i) => {
                        if (b.scrollWidth > b.clientWidth || (i && b.getBoundingClientRect().top < labels[i - 1].getBoundingClientRect().bottom)) bad.push(['label', b.textContent]);
                    });
                }
            }
            for (const row of document.querySelectorAll('.settle .lr, .day .lr, .detail .line')) {
                const box = row.getBoundingClientRect();
                const text = (row.querySelector('.text') ?? row.children[0]).getBoundingClientRect();
                const value = (row.querySelector('.value') ?? row.querySelector('.num')).getBoundingClientRect();
                const names = [...row.querySelectorAll('.person, .text .note .money, .entry')].map((e) => e.getBoundingClientRect().right);
                // 值換到第二行時，不和名稱比左右
                const below = value.top >= text.bottom - 1;
                if (value.right > box.right + 0.5 || value.left < box.left || (!below && (text.right > value.left + 0.5 || names.some((x) => x > value.left + 0.5)))) bad.push([row.textContent.slice(0, 60), box.right, text.right, value.left, value.right, names]);
            }
            return bad;
        });

    const check = async (kind, viewport, long = false) => {
        const phone = kind !== 'desktop';
        const name = `${kind}${viewport.width === 320 ? ' 320' : ''}${long ? ', long amounts' : ''}`;
        const ctx = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: 2 });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        const errs = [];
        p.on('pageerror', (e) => errs.push(e.message));
        try {
            await openTrip(p, `${base}?layout=${phone ? 'phone' : 'desktop'}`);
            await p.waitForTimeout(800);
            await (phone ? p.locator('nav.tabbar button[aria-label="分帳"]') : p.locator('header button', { hasText: '分帳' })).first().dispatchEvent('click');
            await p.waitForTimeout(800);
            const dialog = p.locator('[role="dialog"]');
            if (long) {
                await p.getByRole('button', { name: '＋ 新增帳目' }).click();
                await p.waitForTimeout(700);
                await dialog.getByLabel('帳目名稱').fill('很長的名稱很長的名稱很長的名稱');
                await dialog.getByLabel('帳目金額').fill('1234567');
                await dialog.getByRole('button', { name: '儲存帳目' }).click();
                await p.waitForTimeout(900);
            }
            for (const font of ['M PLUS 2', 'line']) {
                if (font === 'line') {
                    await p.addStyleTag({ url: new URL('/fonts/line.css', p.url()).toString() });
                    await p.addStyleTag({ content: `:root { --font: ${LINE} !important }` });
                    await p.evaluate(async (f) => {
                        await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 16px ${f}`, '0123456789,.-$¥TWDJPY')));
                        await document.fonts.ready;
                    }, LINE);
                    await p.waitForTimeout(300);
                }
                const where = `${name}, ${font}`;
                // 圓環和流向圖的金額跟著圖，不用對齊
                const sections = await measure(p.locator('.settle section').filter({ hasNot: p.locator('.ring, .flow') }));
                report(`${where}: 結算 lines up`, sections.length === (phone ? 3 : 2) && aligned(sections), sections);
                if (!phone) {
                    const right = await measure(p.locator('.cols > .col').last());
                    report(`${where}: 欠錢還錢 and 還錢紀錄 line up together`, right[0].texts.length > 2 && aligned(right), right);
                }
                // 花費明細是一整區，不分日期
                const list = await measure(p.locator('.splitwrap'));
                const days = await p.locator('.day .money').count();
                const all = await p.locator('.day').evaluateAll((els) => {
                    const parts = els.flatMap((e) => [...e.querySelectorAll('.money')].map((m) => [...m.querySelectorAll('.col')].map((c) => c.getBoundingClientRect())));
                    const spread = (xs) => Math.max(...xs) - Math.min(...xs);
                    return [spread(parts.map((c) => c[0].left)), spread(parts.map((c) => c[1].left)), spread(parts.map((c) => c[2].right))].map((v) => Math.round(v * 100) / 100);
                });
                report(`${where}: 花費明細 lines up, JPY and TWD together`, days > 5 && list[0].texts.some((t) => t.startsWith('JPY')) && all.every((v) => v <= 0.5), all);
                const full = await crowded(p);
                report(`${where}: nothing is covered or cut`, full.length === 0, full);
                if (out) await p.screenshot({ path: `${out}/money-align-${name.replace(/\W+/g, '-')}-${font.replace(/\W/g, '')}.png`, fullPage: phone });

                for (const [title, heading] of [['每個人的花費', 'person'], ['欠錢還錢', 'debt']]) {
                    const card = p.locator('.settle section', { has: p.getByRole('heading', { name: title, exact: true }) }).locator('.lr .hit, .flow button').first();
                    await card.evaluate((e) => e.click());
                    await dialog.locator('.detail').waitFor();
                    await p.waitForTimeout(700);
                    const rows = await measure(dialog.locator('.detail'));
                    report(`${where}: the ${heading} detail lines up, bold too`, aligned(rows) && rows[0].texts.some((t) => t.startsWith('*')) && rows[0].texts.some((t) => !t.startsWith('*')) && rows[0].texts.some((t) => t.includes('$ -') || heading === 'debt'), rows);
                    const inside = await crowded(p);
                    report(`${where}: the ${heading} detail is not crowded`, inside.length === 0, inside);
                    if (font !== 'line' && heading === 'person' && !long) {
                        const got = await dialog.locator('.foot .line').last().evaluate((e) => {
                            const s = getSelection();
                            s.selectAllChildren(e.querySelector('.num'));
                            const copied = s.toString();
                            s.removeAllRanges();
                            return { copied, content: e.querySelector('.num').textContent };
                        });
                        report(`${where}: the copied text is the amount`, /^TWD \$[\d,]+\.\d\d$/.test(got.copied) && got.copied === got.content, got);
                        const tree = await dialog.locator('.foot').ariaSnapshot();
                        report(`${where}: a screen reader gets the whole amount`, tree.includes(got.copied), tree);
                    }
                    await p.keyboard.press('Escape');
                    await dialog.waitFor({ state: 'detached' });
                    await p.waitForTimeout(200);
                }
            }
            const named = await (phone ? p.locator('.settle').getByRole('button', { name: /欠 \$[\d,]+\.\d\d$/ }) : p.locator('.settle .flow').getByRole('button', { name: /^\S+ TWD \$[\d,]+\.\d\d$/ })).count();
            report(`${name}: the cards or the people of the diagram have the whole amount in their name`, named >= (phone ? 3 : 6), named);
            if (!phone) {
                await p.locator('.splitwrap button[aria-label="分帳設定"]').click();
                await p.getByText('各幣別分開').first().click();
                await p.waitForTimeout(300);
                await p.keyboard.press('Escape');
                await p.waitForTimeout(700);
                const inside = await crowded(p);
                report(`${name}: one diagram for every currency, nothing is covered or cut`, (await p.locator('.settle .flow').count()) === 3 && inside.length === 0, inside);
            }
        } catch (e) {
            report(`${name}: no exception`, false, e.message.slice(0, 600));
        }
        report(`${name}: no page errors`, errs.length === 0, errs);
        await ctx.close();
    };

    await check('desktop', { width: 1200, height: 900 });
    await check('phone', { width: 390, height: 844 });
    await check('phone', { width: 320, height: 640 });
    await check('phone', { width: 390, height: 844 }, true);
    await check('phone', { width: 320, height: 640 }, true);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
