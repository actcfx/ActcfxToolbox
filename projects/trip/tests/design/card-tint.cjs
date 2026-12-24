// 行程卡可以點的提示：每一列自己的底色變深一點（不疊遮罩）；滑過、按下兩種深淺；滑到編輯、刪除時不變；卡片上沒有 ::after 遮罩
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const bg = (sel) => p.evaluate((sel) => getComputedStyle(document.querySelector(sel + ' .row')).backgroundColor, sel);
    const mask = (sel) => p.evaluate((sel) => getComputedStyle(document.querySelector(sel), '::after').content, sel);
    for (const [name, sel] of [['timeline card', '.col [data-drag-id="sensoji"]'], ['hotel card', '.col .card.desk:not([data-drag-id])'], ['pool card', '.placelist [data-drag-id="淺草寺"]']]) {
        await p.mouse.move(5, 5);
        await p.waitForTimeout(300);
        const b0 = await bg(sel);
        const r = await p.locator(sel).first().boundingBox();
        await p.mouse.move(r.x + 80, r.y + r.height / 2);
        await p.waitForTimeout(300);
        const b1 = await bg(sel);
        await p.mouse.down();
        await p.waitForTimeout(250);
        const b2 = await bg(sel);
        await p.mouse.up();
        await p.waitForTimeout(400);
        report(`${name}: row background darkens on hover and more on press`, b0 !== b1 && b1 !== b2 && b0 !== b2, `${b0} → ${b1} → ${b2}`);
        report(`${name}: no overlay mask`, (await mask(sel)) === 'none', await mask(sel));
        await p.keyboard.press('Escape');
        await openTrip(p, process.argv[2] + '?layout=desktop');
        await p.waitForTimeout(700);
    }
    const r = await p.locator('.col [data-drag-id="sensoji"]').boundingBox();
    await p.mouse.move(r.x + 100, r.y + r.height / 2);
    await p.waitForTimeout(300);
    const base = await p.evaluate(() => getComputedStyle(document.querySelector('.col [data-drag-id="sensoji"] .row')).backgroundColor);
    const ra = await p.locator('.col [data-drag-id="sensoji"] .ra button').first().boundingBox();
    await p.mouse.move(ra.x + ra.width / 2, ra.y + ra.height / 2);
    await p.waitForTimeout(300);
    const onRa = await p.evaluate(() => getComputedStyle(document.querySelector('.col [data-drag-id="sensoji"] .row')).backgroundColor);
    report('hovering edit/delete: the card does not darken', onRa !== base, `card hover ${base}, on edit/delete ${onRa}`);
    await b.close();
})();
