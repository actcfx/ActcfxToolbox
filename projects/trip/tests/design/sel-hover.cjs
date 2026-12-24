// 打開行程資訊時，滑鼠移到別的行程上，那個行程變亮；交通還是淡的
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    await p.locator('.col .rows [role=button]', { hasText: '淺草寺' }).first().click();
    await p.waitForTimeout(500);
    const op = (id) => p.evaluate((id) => { const c = document.querySelector(`.col [data-drag-id="${id}"]`); const blk = c.closest('.block'); const row = c.querySelector('.row'); return Math.round(parseFloat(getComputedStyle(blk).opacity) * parseFloat(getComputedStyle(row).opacity) * 100) / 100; }, id);
    const travelOp = (id) => p.evaluate((id) => { const blk = document.querySelector(`.col [data-drag-id="${id}"]`).closest('.block'); const t = blk.querySelector('.travel'); return t ? Math.round(parseFloat(getComputedStyle(blk).opacity) * parseFloat(getComputedStyle(t).opacity) * 100) / 100 : null; }, id);
    const before = await op('skytree');
    const sk = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    await p.mouse.move(sk.x + 200, sk.y + sk.height - 20);
    await p.waitForTimeout(400);
    const after = await op('skytree');
    report('other item is faded while a detail is open', before < 0.6, String(before));
    report('hovering it makes it bright', after === 1, String(after));
    report('its travel row stays faded', (await travelOp('skytree')) <= 0.46, String(await travelOp('skytree')));
    report('the detail is still open', (await p.locator('.detail h2').count()) === 1);
    await b.close();
})();
