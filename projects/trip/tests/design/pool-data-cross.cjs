// 資料驅動的景點池：拖到行程表時，景點池的放的位置要拿掉、卡片回來；行程卡拖進景點池時，景點池裡出現「+」的放的位置
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const pool = () => p.evaluate(() => [...document.querySelectorAll('.placelist > .pi')].map((e) => (e.querySelector('[data-drop-slot]') ? '[' + e.querySelector('[data-drop-slot]').dataset.mode + ']' : e.querySelector('[data-drag-id]')?.dataset.dragId)).join(' | '));
    // 1. 景點池的卡片拖到行程表
    const a = await p.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    const s = await p.locator('.col [data-drag-id="sensoji"]').boundingBox();
    await p.mouse.move(a.x + 60, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(a.x + 60, a.y + a.height / 2 - 100, { steps: 8 });
    await p.waitForTimeout(300);
    const inPool = await pool();
    report('sorting in the pool: grey slot in the list, card hidden', inPool.includes('[sort]') && !inPool.includes('上野公園'), inPool);
    await p.mouse.move(s.x + 150, s.y + 8, { steps: 20 });
    await p.waitForTimeout(600);
    const out = await pool();
    report('over the timeline: pool slot removed, card stays out of the pool (lifted = removed)', !out.includes('[') && !out.includes('上野公園'), out);
    await p.mouse.up();
    await p.waitForTimeout(1000);
    report('dropped into the timeline, and moved out of the pool', (await p.locator('.col [data-drag-id^="add-"]').count()) === 1 && !(await pool()).includes('上野公園'), await pool());
    // 2. 行程卡拖進景點池
    const c = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    const f = await p.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    await p.mouse.move(c.x + 150, c.y + c.height / 2);
    await p.mouse.down();
    await p.mouse.move(f.x + 100, f.y + 10, { steps: 25 });
    await p.waitForTimeout(600);
    const add = await pool();
    report('trip card over the pool: yellow + slot in the pool list', add.startsWith('[add]'), add);
    await p.mouse.up();
    await p.waitForTimeout(1000);
    const after = await pool();
    report('dropped: 東京晴空塔 at the top of the pool, slot gone', after.startsWith('東京晴空塔') && !after.includes('['), after);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
