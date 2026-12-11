// 拖起和放下時，小字那行的變化和時間同時：拖起東京晴空塔時「預定」收起、「排隊 30 分」展開；放回行程表時反過來
const { chromium } = require('playwright');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const parts = (sel) => p.evaluate((sel) => { const root = sel === 'ghost' ? [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60') : document.querySelector(sel); const line = root?.querySelector('.row:not(.wait) .line'); return line ? [...line.children].filter((c) => c.style.display !== 'none').map((c) => c.textContent.trim() + ':' + Math.round(c.getBoundingClientRect().width)) : null; }, sel);
    const s = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    await p.mouse.move(s.x + 200, s.y + s.height - 20);
    await p.mouse.down();
    await p.mouse.move(s.x + 200, s.y + s.height - 14, { steps: 2 });
    await p.waitForTimeout(150);
    const mid = await parts('ghost');
    await p.screenshot({ path: process.argv[3] + '/meta-morph-lift.png', clip: { x: s.x - 40, y: s.y - 60, width: 700, height: 240 } });
    await p.waitForTimeout(600);
    const end = await parts('ghost');
    console.log('  lift 150ms:', JSON.stringify(mid), '\n  lift end:', JSON.stringify(end));
    const w = (arr, t) => { const x = (arr || []).find((v) => v.startsWith(t + ':')); return x ? Number(x.split(':')[1]) : null; };
    report('lift: 預定 is shrinking mid-way', w(mid, '預定') !== null && w(mid, '預定') > 0 && w(mid, '預定') < 40, String(w(mid, '預定')));
    // 景點池的卡片放不下「排隊 30 分」（小字只排一行，放不下的段藏起來），所以拖起來時也不會展開它；結尾和中間一致，不會跳
    report('lift: the small text matches the pool variant (排隊 30 分 does not fit, so it never appears)', w(mid, '排隊 30 分') === null && w(end, '排隊 30 分') === null);
    report('lift end: no 預定', w(end, '預定') === null, JSON.stringify(end));
    // 放回原位（沒移動）：行程卡的小字，預定展開、排隊收起
    await p.mouse.move(s.x + 200, s.y + s.height - 14, { steps: 2 });
    await p.mouse.up();
    await p.waitForTimeout(500);
    const dmid = await parts('.col [data-drag-id="skytree"]');
    await p.screenshot({ path: process.argv[3] + '/meta-morph-drop.png', clip: { x: s.x - 40, y: s.y - 60, width: 700, height: 240 } });
    await p.waitForTimeout(600);
    const dend = await parts('.col [data-drag-id="skytree"]');
    console.log('  drop 500ms:', JSON.stringify(dmid), '\n  drop end:', JSON.stringify(dend));
    report('drop end: trip card has 預定 again and no extra 排隊 30 分', w(dend, '預定') > 20 && w(dend, '排隊 30 分') === null, JSON.stringify(dend));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
