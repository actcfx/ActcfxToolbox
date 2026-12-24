// 拖起和放下時，小字那行的變化和時間同時：拖起東京晴空塔時「預約」收起、「排隊 30 分」展開；放回行程表時反過來。
// 拖起後的小字要和真的放進景點池的卡片一樣，放下時才不會跳
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    // 小字那行看得到的每一段：名稱和寬度。放進頁面，才能每一格都記錄
    await p.evaluate(() => {
        window.__parts = (sel) => {
            const root = sel === 'ghost' ? [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60') : document.querySelector(sel);
            const line = root?.querySelector('.row:not(.wait) .line');
            return line ? [...line.children].filter((c) => c.style.display !== 'none').map((c) => c.textContent.trim() + ':' + Math.round(c.getBoundingClientRect().width)) : null;
        };
        window.__frames = [];
        const step = () => {
            const f = window.__parts('ghost');
            if (f) window.__frames.push(f);
            requestAnimationFrame(step);
        };
        step();
    });
    const parts = (sel) => p.evaluate((sel) => window.__parts(sel), sel);
    const w = (arr, t) => { const x = (arr || []).find((v) => v.startsWith(t + ':')); return x ? Number(x.split(':')[1]) : null; };
    const s = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    await p.mouse.move(s.x + 200, s.y + s.height - 20);
    await p.mouse.down();
    await p.mouse.move(s.x + 200, s.y + s.height - 14, { steps: 2 });
    await p.waitForTimeout(750);
    // 中途：「預約」收到一半左右的那一格（不靠固定的等待時間，電腦快慢都一樣）
    const frames = await p.evaluate(() => window.__frames);
    const mid = frames.filter((f) => w(f, '預約') !== null).sort((a, b) => Math.abs(w(a, '預約') - 20) - Math.abs(w(b, '預約') - 20))[0];
    await p.screenshot({ path: process.argv[3] + '/meta-morph-lift.png', clip: { x: s.x - 40, y: s.y - 60, width: 700, height: 240 } });
    const end = await parts('ghost');
    console.log('  lift mid:', JSON.stringify(mid), '\n  lift end:', JSON.stringify(end));
    report('lift: 預約 is shrinking mid-way', w(mid, '預約') !== null && w(mid, '預約') > 0 && w(mid, '預約') < 40, String(w(mid, '預約')));
    report('lift: 排隊 30 分 is expanding mid-way and shown at the end', w(mid, '排隊 30 分') > 0 && w(end, '排隊 30 分') > w(mid, '排隊 30 分'), `${w(mid, '排隊 30 分')} -> ${w(end, '排隊 30 分')}`);
    report('lift end: no 預約', w(end, '預約') === null, JSON.stringify(end));
    // 放回原位（沒移動）：行程卡的小字，預約展開、排隊收起
    await p.mouse.move(s.x + 200, s.y + s.height - 14, { steps: 2 });
    await p.mouse.up();
    await p.waitForTimeout(500);
    const dmid = await parts('.col [data-drag-id="skytree"]');
    await p.screenshot({ path: process.argv[3] + '/meta-morph-drop.png', clip: { x: s.x - 40, y: s.y - 60, width: 700, height: 240 } });
    await p.waitForTimeout(600);
    const dend = await parts('.col [data-drag-id="skytree"]');
    console.log('  drop 500ms:', JSON.stringify(dmid), '\n  drop end:', JSON.stringify(dend));
    report('drop end: trip card has 預約 again and no extra 排隊 30 分', w(dend, '預約') > 20 && w(dend, '排隊 30 分') === null, JSON.stringify(dend));
    // 放進景點池：小字的內容和拖起時一樣
    const names = (arr) => (arr || []).map((v) => v.split(':')[0]).join('|');
    const pool = await p.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    await p.mouse.move(s.x + 200, s.y + s.height - 20);
    await p.mouse.down();
    await p.mouse.move(pool.x + 120, pool.y + 20, { steps: 12 });
    await p.waitForTimeout(500);
    await p.mouse.up();
    await p.waitForTimeout(900);
    const inPool = await parts('.placelist [data-drag-id="東京晴空塔"]');
    report('drop into the pool: the small text is the same as while lifted', names(inPool) !== '' && names(inPool) === names(end), `${names(end)} / ${names(inPool)}`);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
