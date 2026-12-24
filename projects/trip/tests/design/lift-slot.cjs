// 卡片拖起來時，先在原位顯示放的位置（景點池、行程表）；沒移動就放開，放回原位
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    // 景點池：合羽橋道具街是第 3 張
    const pool = () => p.evaluate(() => [...document.querySelectorAll('.placelist > .pi')].map((e) => (e.querySelector('[data-drop-slot]') ? '[slot]' : e.querySelector('[data-drag-id]')?.dataset.dragId)));
    const before = await pool();
    const a = await p.locator('.placelist [data-drag-id="合羽橋道具街"]').boundingBox();
    await p.mouse.move(a.x + 100, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(a.x + 100, a.y + a.height / 2 + 6, { steps: 2 });
    await p.waitForTimeout(400);
    const during = await pool();
    report('pool: slot shown at the original place right after lifting', during[before.indexOf('合羽橋道具街')] === '[slot]', JSON.stringify(during));
    await p.mouse.up();
    await p.waitForTimeout(800);
    report('pool: dropped without moving → same order', JSON.stringify(await pool()) === JSON.stringify(before), JSON.stringify(await pool()));
    // 行程表：淺草寺，框在原本淺草寺的位置（在入住和晴空塔之間）
    const s = await p.locator('.col [data-drag-id="sensoji"]').boundingBox();
    await p.mouse.move(s.x + 150, s.y + s.height / 2);
    await p.mouse.down();
    await p.mouse.move(s.x + 150, s.y + s.height / 2 + 6, { steps: 2 });
    await p.waitForTimeout(500);
    const box = await p.evaluate(() => { const m = document.querySelector('[data-drop-slot]'); return m && m.style.display !== 'none' && m.style.visibility !== 'hidden' ? m.getBoundingClientRect() : null; });
    const in1 = await p.locator('.col [data-drag-id="in1"]').boundingBox();
    const sky = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    report('timeline: box shown right after lifting, between 入住 and 晴空塔', !!box && box.top > in1.y + in1.height - 2 && box.bottom < sky.y + 2, JSON.stringify(box && { top: Math.round(box.top), bottom: Math.round(box.bottom) }) + ` in1 bottom ${Math.round(in1.y + in1.height)}, skytree top ${Math.round(sky.y)}`);
    await p.mouse.up();
    await p.waitForTimeout(900);
    const ord = await p.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].map((e) => e.dataset.dragId));
    report('timeline: dropped without moving → same order', JSON.stringify(ord) === '["nrt","in1","sensoji","skytree"]', JSON.stringify(ord));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
