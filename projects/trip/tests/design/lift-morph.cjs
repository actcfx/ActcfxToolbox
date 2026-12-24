// 拖起行程卡時：時間收起和卡片變形同時進行；做完換成景點池變種
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    // 在頁面裡記錄每一格（不靠固定的等待時間，電腦快慢都一樣）
    await p.evaluate(() => {
        const st = () => {
            const g = [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60');
            if (!g) return null;
            const t = g.querySelector('.time');
            const w = g.querySelector('.row.wait');
            return { w: Math.round(g.getBoundingClientRect().width), h: Math.round(g.getBoundingClientRect().height), timeOp: t ? Number(getComputedStyle(t).opacity).toFixed(2) : 'none', waitH: w ? Math.round(w.getBoundingClientRect().height) : 'none', pool: !!g.querySelector('.row.notime') };
        };
        window.__lift = [];
        const step = () => {
            const f = st();
            if (f) window.__lift.push(f);
            requestAnimationFrame(step);
        };
        step();
    });
    const s = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    await p.mouse.move(s.x + 200, s.y + s.height - 20);
    await p.mouse.down();
    await p.mouse.move(s.x + 200, s.y + s.height - 14, { steps: 2 });
    await p.waitForTimeout(700);
    const frames = await p.evaluate(() => window.__lift);
    const first = frames[0];
    const last = frames[frames.length - 1];
    // 中途：時間淡到一半左右的那一格
    const mid = frames.filter((f) => f.timeOp !== 'none' && !f.pool).sort((a, b) => Math.abs(a.timeOp - 0.4) - Math.abs(b.timeOp - 0.4))[0];
    console.log('  first', JSON.stringify(first), ' mid', JSON.stringify(mid), ' last', JSON.stringify(last), ' frames', frames.length);
    report('mid-way: the time is fading AND the card is changing size at the same time', mid && Number(mid.timeOp) > 0.05 && Number(mid.timeOp) < 0.95 && mid.w > last.w && mid.w < Math.round(s.width) - 5, JSON.stringify(mid));
    report('the queue row collapses at the same time', mid && mid.waitH !== 'none' && mid.waitH > 0 && first.waitH > mid.waitH);
    report('at the end it is the pool variant', last?.pool === true, JSON.stringify(last));
    await p.mouse.up();
    await p.waitForTimeout(800);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
