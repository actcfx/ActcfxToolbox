const { chromium } = require('playwright');
(async () => {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(process.argv[2]);
    await p.waitForTimeout(1200);
    const sec = p.locator('section.card', { has: p.locator('h3', { hasText: '行程卡 TripCard' }) });
    await sec.screenshot({ path: process.argv[3] + '/catalog-tripcard.png' });
    const det = p.locator('section.card', { has: p.locator('h3', { hasText: '行程詳情 ItemDetail' }) });
    await det.screenshot({ path: process.argv[3] + '/catalog-detail.png' });
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
