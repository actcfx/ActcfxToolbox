// 小字放不下時只排一行：拖起和放下的那一格就已經算好，不會先多一行再縮回去。
// 把景點池的欄變窄，讓東京晴空塔的小字放不下；高度和看得到的段要和放好的卡片一樣
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + '  ' + JSON.stringify(x));
    };
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    await p.addStyleTag({ content: '.placelist [data-drag-id] { width: 150px !important; }' });
    await p.waitForTimeout(400);
    await p.evaluate(() => {
        window.ghost = () => [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60');
        window.parts = (root) => [...(root.querySelector('.row:not(.wait) .line')?.children ?? [])].filter((c) => c.style.display !== 'none').map((c) => c.textContent.trim());
    });
    const card = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    await p.mouse.move(card.x + 200, card.y + card.height - 20);
    await p.mouse.down();
    await p.mouse.move(card.x + 200, card.y + card.height - 14, { steps: 2 });
    await p.waitForTimeout(400);
    // 拖起時量到的高度（寫在 style），和動畫做完後換上的真正的卡片
    const lifted = await p.evaluate(() => ({ height: parseFloat(ghost().style.height) }));
    await p.waitForTimeout(700);
    const real = await p.evaluate(() => ({ height: ghost().firstElementChild.offsetHeight, parts: parts(ghost()) }));
    report('lift: the measured height is the height of the card in the pool', lifted.height > 0 && Math.abs(lifted.height - real.height) <= 1, { lifted, real });
    const pool = await p.locator('.placelist [data-drag-id]').nth(1).boundingBox();
    await p.mouse.move(pool.x + 60, pool.y + 20, { steps: 10 });
    await p.waitForTimeout(500);
    await p.mouse.up();
    const landing = await p.evaluate(() => ({ height: parseFloat(ghost()?.style.height ?? '0') }));
    await p.waitForTimeout(900);
    const placed = await p.locator('.placelist [data-drag-id="東京晴空塔"]').evaluate((e) => ({ height: e.offsetHeight, parts: parts(e) }));
    report('drop: the lifted card lands at the final height', Math.abs(landing.height - placed.height) <= 1, { landing, placed });
    report('the text that does not fit is hidden in both', placed.parts.length > 0 && placed.parts.join() === real.parts.join(), { real, placed });
    report('no page errors', !errs.length, errs);
    await b.close();
    process.exit(failed ? 1 : 0);
})();
