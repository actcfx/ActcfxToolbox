// 卡片放下：直接沿同一條曲線滑進新的位置（沒有額外沉下去的兩段效果）；行程卡拖進景點池（已存在時）直接落到放的位置、不會飛回舊位錯位
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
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
    // 全程直接以正常大小滑進去，不做兩段式沉下去的縮小效果
    report('no sink effect: stays at scale 1.000 throughout landing', withGhost.every(([, f]) => f.sc === '1.000'), JSON.stringify(withGhost.map(([, f]) => f.sc)));
    const after = await p.evaluate(() => getComputedStyle(document.querySelector('.placelist [data-drag-id="淺草寺"]')).visibility);
    report('after landing the new card is visible', after === 'visible');

    // 2. 原本已在景點池（淺草寺在最前面）的行程卡拖進「合羽橋道具街」和「一蘭拉麵 新宿」之間：不會飛回最上面或位移一格
    const s = await p.locator('.col [data-drag-id="sensoji"]').boundingBox();
    const ich = await p.locator('.placelist [data-drag-id="一蘭拉麵 新宿"]').boundingBox();
    await p.mouse.move(s.x + 120, s.y + s.height / 2);
    await p.mouse.down();
    await p.mouse.move(ich.x + 100, ich.y + 8, { steps: 20 });
    await p.waitForTimeout(600);
    const kap = await p.locator('.placelist [data-drag-id="合羽橋道具街"]').boundingBox();
    const slotOrder = await p.evaluate(() => [...document.querySelectorAll('.placelist > .pi')].map((e) => (e.querySelector('[data-drop-slot]') ? '[slot]' : e.querySelector('[data-drag-id]')?.dataset.dragId)));
    const slotAt = slotOrder.indexOf('[slot]');
    report('pool slot sits between 合羽橋道具街 and 一蘭拉麵 新宿', slotAt > 0 && slotOrder[slotAt - 1] === '合羽橋道具街' && slotOrder[slotAt + 1] === '一蘭拉麵 新宿', JSON.stringify(slotOrder));
    await p.mouse.up();
    const frames2 = [];
    for (let i = 0; i < 40; i++) {
        const f = await p.evaluate(() => {
            const g = [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60');
            const d = document.querySelector('.placelist [data-drag-id="淺草寺"]');
            const gr = g?.getBoundingClientRect();
            const dr = d?.getBoundingClientRect();
            return { g: gr ? [Math.round(gr.left), Math.round(gr.top), Math.round(gr.width), Math.round(gr.height)] : null, d: dr ? [Math.round(dr.left), Math.round(dr.top), Math.round(dr.width), Math.round(dr.height)] : null };
        });
        frames2.push(f);
        if (!f.g) break;
        await p.waitForTimeout(25);
    }
    await p.waitForTimeout(200);
    const wg2 = frames2.filter((f) => f.g);
    const last2 = wg2[wg2.length - 1];
    const order2 = await p.evaluate(() => [...document.querySelectorAll('.placelist [data-drag-id]')].map((e) => e.dataset.dragId));
    const si = order2.indexOf('淺草寺');
    report('timeline → existing pool card flies directly to destination without pulling back to old index 0', wg2.length > 0 && wg2.every((f) => f.g[1] >= Math.round(kap.y) - 4) && Math.abs(last2.g[0] - last2.d[0]) <= 2 && Math.abs(last2.g[1] - last2.d[1]) <= 2, JSON.stringify({ kapY: Math.round(kap.y), wg2Tops: wg2.map((f) => f.g[1]), last2 }));
    report('timeline → existing pool card lands exactly between 合羽橋道具街 and 一蘭拉麵 新宿', si > 0 && order2[si - 1] === '合羽橋道具街' && order2[si + 1] === '一蘭拉麵 新宿', JSON.stringify(order2));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
