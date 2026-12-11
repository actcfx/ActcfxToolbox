// 景點池的卡片放下：浮起來的卡片先移過去（還是浮起來的大小），再沉下去；結束點和新的卡片一樣；新的卡片到最後才出現
const { chromium } = require('playwright');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const a = await p.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    const t = await p.locator('.placelist [data-drag-id="一蘭拉麵 新宿"]').boundingBox();
    await p.mouse.move(a.x + 100, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(a.x + 100, t.y + t.height / 2, { steps: 20 });
    await p.waitForTimeout(600);
    await p.mouse.up();
    const frames = [];
    const t0 = Date.now();
    for (let i = 0; i < 40; i++) {
        const f = await p.evaluate(() => {
            const g = [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60');
            const d = document.querySelector('.placelist [data-drag-id="淺草寺"]');
            const gr = g?.getBoundingClientRect();
            const dr = d?.getBoundingClientRect();
            return { g: gr ? [Math.round(gr.left), Math.round(gr.top), Math.round(gr.width), Math.round(gr.height)] : null, sc: g ? new DOMMatrix(getComputedStyle(g).transform).a.toFixed(3) : null, d: dr ? [Math.round(dr.left), Math.round(dr.top), Math.round(dr.width), Math.round(dr.height)] : null, dVis: d ? getComputedStyle(d).visibility : null };
        });
        frames.push([Date.now() - t0, f]);
        if (!f.g) break;
        await p.waitForTimeout(25);
    }
    const withGhost = frames.filter(([, f]) => f.g);
    const last = withGhost[withGhost.length - 1][1];
    // 最後一格：浮起來的卡片（scale 1）和新的卡片同一個位置、同一個大小
    report('end point: the floating card lands exactly on the new card', last.sc === '1.000' && last.g.every((v, i) => Math.abs(v - last.d[i]) <= 1), JSON.stringify(last));
    report('the new card stays hidden while the floating card is moving', withGhost.every(([, f]) => f.dVis === 'hidden'));
    // 先移過去再沉下去：位置到了的時候，還是浮起來的大小（scale > 1）
    const arrived = withGhost.find(([, f]) => Math.abs(f.g[1] + f.g[3] / 2 - (f.d[1] + f.d[3] / 2)) <= 1);
    report('moves first (still lifted when it arrives), then sinks', arrived && Number(arrived[1].sc) > 1.01, arrived ? `arrived at ${arrived[0]}ms with scale ${arrived[1].sc}` : 'never');
    const after = await p.evaluate(() => getComputedStyle(document.querySelector('.placelist [data-drag-id="淺草寺"]')).visibility);
    report('after landing the new card is visible', after === 'visible');
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
