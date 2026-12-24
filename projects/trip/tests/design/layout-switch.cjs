// 視窗變窄換成手機版、再變寬換回電腦版：打開的行程資訊、哪一天都留著
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2]);
    await page.waitForTimeout(800);
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    await page.getByRole('button', { name: /^D2/ }).click();
    await page.waitForTimeout(600);
    await page.locator('.rows [role=button]', { hasText: '上野公園' }).first().click();
    await page.waitForTimeout(500);
    report('desktop: detail open', (await page.locator('.detail h2').innerText()) === '上野公園');
    await page.setViewportSize({ width: 600, height: 900 });
    await page.waitForTimeout(1200);
    const ph = await page.locator('.sheet .detail h2').count() ? await page.locator('.sheet .detail h2').innerText() : '(none)';
    report('switched to phone: sheet shows the same item', ph === '上野公園', ph);
    const dayOn = await page.locator('nav.dates [aria-pressed="true"]').innerText();
    report('phone keeps the same day', dayOn.startsWith('D2'), dayOn);
    // 手機上換一個
    await page.mouse.click(300, 60);
    await page.waitForTimeout(800);
    await page.locator('.rows [role=button]', { hasText: '阿美橫町' }).first().click();
    await page.waitForTimeout(900);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.waitForTimeout(800);
    const dk = await page.locator('.detail h2').count() ? await page.locator('.detail h2').innerText() : '(none)';
    report('back to desktop: detail shows the item opened on phone', dk === '阿美橫町', dk);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
