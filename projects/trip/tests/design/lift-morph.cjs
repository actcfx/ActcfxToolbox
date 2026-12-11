// 拖起行程卡時：時間收起和卡片變形同時進行；做完換成景點池變種
const { chromium } = require('playwright');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const st = () => p.evaluate(() => {
        const g = [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60');
        if (!g) return null;
        const t = g.querySelector('.time');
        const w = g.querySelector('.row.wait');
        return { w: Math.round(g.getBoundingClientRect().width), h: Math.round(g.getBoundingClientRect().height), timeOp: t ? Number(getComputedStyle(t).opacity).toFixed(2) : 'none', waitH: w ? Math.round(w.getBoundingClientRect().height) : 'none', pool: !!g.querySelector('.row.notime') };
    });
    const s = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    await p.mouse.move(s.x + 200, s.y + s.height - 20);
    await p.mouse.down();
    await p.mouse.move(s.x + 200, s.y + s.height - 14, { steps: 2 });
    const frames = [];
    for (const t of [30, 150, 300, 600]) { await p.waitForTimeout(t - (frames.length ? [30, 150, 300, 600][frames.length - 1] : 0)); frames.push([t, await st()]); if (t === 150) await p.screenshot({ path: process.argv[3] + '/lift-morph-mid.png', clip: { x: s.x - 40, y: s.y - 80, width: 700, height: 260 } }); }
    for (const [t, f] of frames) console.log('  ' + t + 'ms', JSON.stringify(f));
    const mid = frames[1][1];
    report('mid-way: the time is fading AND the card is changing size at the same time', mid && Number(mid.timeOp) > 0.05 && Number(mid.timeOp) < 0.95 && mid.w > frames[3][1].w && mid.w < Math.round(s.width) - 5, JSON.stringify(mid));
    report('the queue row collapses at the same time', mid && mid.waitH !== 'none' && mid.waitH > 0 && frames[0][1].waitH > mid.waitH);
    report('at the end it is the pool variant', frames[3][1]?.pool === true, JSON.stringify(frames[3][1]));
    await p.mouse.up();
    await p.waitForTimeout(800);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
