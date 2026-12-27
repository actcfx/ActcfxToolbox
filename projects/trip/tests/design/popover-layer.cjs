// 浮窗（總覽，或單日畫面太窄時）在行程表的交通文字上面
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const [, , baseUrl, out] = process.argv;
    const browser = await chromium.launch();
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== '' ? '  ' + extra : ''));
    };
    for (const [name, tab, width] of [['overview', '總覽', 1500], ['narrow day', 'D1', 900]]) {
        const p = await browser.newPage({ viewport: { width, height: 960 }, deviceScaleFactor: 2 });
        const errs = [];
        p.on('pageerror', (e) => errs.push(e.message));
        try {
            p.setDefaultTimeout(15000);
            await offline(p);
            await openTrip(p, baseUrl + '?layout=desktop');
            await p.waitForTimeout(800);
            await p.locator('button', { hasText: tab }).first().click();
            await p.waitForTimeout(700);
            await p.locator('.dayhead button', { hasText: '加入行程' }).click();
            await p.waitForTimeout(300);
            await p.locator('[role="menuitem"]', { hasText: '行程' }).first().click();
            await p.locator('.popover').waitFor();
            await p.waitForTimeout(800);
            // 浮窗範圍裡的每一段交通文字：那個位置最上面的要是浮窗
            const r = await p.evaluate(() => {
                const pop = document.querySelector('.popover');
                const b = pop.getBoundingClientRect();
                let covered = 0;
                const above = [];
                for (const t of document.querySelectorAll('.travelrow .total, .travelrow button, .travelrow')) {
                    const q = t.getBoundingClientRect();
                    const x = Math.max(q.left + 4, b.left + 4);
                    const y = q.top + q.height / 2;
                    if (!q.width || x > Math.min(q.right, b.right) || y < b.top + 2 || y > b.bottom - 2) continue;
                    covered++;
                    if (!pop.contains(document.elementFromPoint(x, y))) above.push(t.textContent.trim());
                }
                return { covered, above };
            });
            report(`${name}: the popover is above the travel text`, r.covered > 0 && !r.above.length, JSON.stringify(r));
            if (out) await p.screenshot({ path: `${out}/popover-layer-${name.replace(' ', '-')}.png` });
        } catch (e) {
            report(`${name}: no exception`, false, e.message);
        }
        report(`${name}: no page errors`, errs.length === 0, errs.join(' | '));
        await p.close();
    }
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
