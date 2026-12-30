// 電腦的行程資訊：不能點的內容（子行程、備案、資訊、注意事項）沒有底色、陰影和圓角；編輯時子行程和備案是沒有陰影的卡片，右邊有筆，打開後在同一欄換成打勾（手機在 phone-float.cjs 檢查）
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const [, , baseUrl, out] = process.argv;
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    for (const theme of ['light', 'dark']) {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        const errs = [];
        p.on('pageerror', (e) => errs.push(e.message));
        const shot = (n) => (out ? p.screenshot({ path: `${out}/detail-plain-${n}-${theme}.png` }) : null);
        try {
            await openTrip(p, baseUrl + '?layout=desktop');
            await p.waitForTimeout(900);
            await p.locator('.trip [data-drag-id="sensoji"]').first().click();
            await p.waitForTimeout(900);
            const boxed = (sel) =>
                p.evaluate((sel) => {
                    const filled = (e) => !/, 0\)$|transparent/.test(getComputedStyle(e).backgroundColor) || getComputedStyle(e).boxShadow !== 'none';
                    const rows = [...document.querySelectorAll(sel)];
                    const up = (e) => (e.matches('section') ? [] : [e, ...up(e.parentElement)]);
                    return { n: rows.length, boxed: rows.filter((r) => up(r).some(filled)).length };
                }, sel);
            const [parts, info] = [await boxed('.detail .partbox .row'), await boxed('.detail :is(.irow, .tip)')];
            report(`${theme}, view: parts, info and notes have no box`, parts.n >= 2 && info.n >= 1 && !parts.boxed && !info.boxed, { parts, info });
            await shot('view');
            const names = () => p.locator('.detail .partbox').evaluateAll((bs) => bs.map((b) => Math.round(b.querySelector('.name').getBoundingClientRect().x)));
            const x = await names();
            await p.locator('.closebar button[aria-label="編輯"]').click();
            // 切換時文字不左右移動
            const moved = [];
            for (let i = 0; i < 8; i++) {
                moved.push(JSON.stringify(await names()) === JSON.stringify(x));
                await p.waitForTimeout(60);
            }
            await p.waitForTimeout(600);
            report(`${theme}: the text keeps its x position during the change`, moved.every(Boolean), moved);
            const cards = await p.evaluate(() => {
                const bs = [...document.querySelectorAll('.detail .partbox')];
                return { n: bs.length, filled: bs.every((b) => !/, 0\)$/.test(getComputedStyle(b).backgroundColor)), shadows: bs.flatMap((b) => [b, ...b.querySelectorAll('*')]).filter((e) => getComputedStyle(e).boxShadow !== 'none').length, pens: bs.filter((b) => b.querySelector('.pen button')).length };
            });
            report(`${theme}, edit: cards without shadow, each with a pencil`, cards.n === parts.n && cards.filled && !cards.shadows && cards.pens === cards.n, cards);
            const box = p.locator('.detail .partbox').first();
            await box.scrollIntoViewIfNeeded();
            const at = async (q) => {
                const r = await box.locator(q).boundingBox();
                return [r.x + r.width / 2, r.y + r.height / 2];
            };
            const pen = await at('.pen button');
            await shot('edit');
            await box.locator('.name').click();
            await p.waitForTimeout(900);
            const done = await at('button[aria-label="完成"]');
            report(`${theme}: the row opens, the check is in the column of the pencil`, (await box.locator('.part').count()) === 1 && Math.abs(pen[0] - done[0]) <= 1, { pen, done });
            await shot('open');
            const [cat, trash] = [await at('.cat button'), await at('.top button')];
            await p.mouse.click(...cat);
            await p.waitForTimeout(400);
            report(`${theme}: the tag opens its list, not the card`, (await p.locator('[role="listbox"]').count()) === 1 && (await box.locator('.part').count()) === 1);
            await p.keyboard.press('Escape');
            await p.waitForTimeout(400);
            await p.mouse.click((cat[0] + trash[0]) / 2, cat[1]);
            await p.waitForTimeout(900);
            report(`${theme}: a click on the empty part of the top row closes the card`, (await box.locator('.part').count()) === 0);
        } catch (e) {
            report(`${theme}: no exception`, false, e.message.slice(0, 700));
        }
        report(`${theme}: no page errors`, errs.length === 0, errs);
        await ctx.close();
    }
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
