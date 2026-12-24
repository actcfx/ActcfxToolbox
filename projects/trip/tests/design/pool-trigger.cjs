// 景點池排序：拖起來就拿掉（原位不顯示放的位置）；之後放的位置在浮起來的卡片的中間經過別張卡片的中線時才換，不管滑鼠抓在卡片的哪裡
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const state = (p) => p.evaluate(() => {
        const g = [...document.querySelectorAll('body *')].find((e) => e.style.zIndex === '60');
        const r = g.getBoundingClientRect();
        const items = [...document.querySelectorAll('.placelist > .pi')].map((e) => { const b = e.getBoundingClientRect(); const t = new DOMMatrix(getComputedStyle(e).transform).m42; return { slot: !!e.querySelector('[data-drop-slot]'), id: e.querySelector('[data-drag-id]')?.dataset.dragId, mid: b.top - t + b.height / 2 }; });
        return { gmid: r.top + r.height / 2, g70: r.top + r.height * 0.7, slot: items.findIndex((i) => i.slot), items };
    });
    for (const grab of [0.15, 0.85]) {
        // 每次都用新的瀏覽器資料：拖過的順序會存下來，不能影響下一次
        const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
        const p = await ctx.newPage();
        await openTrip(p, process.argv[2] + '?layout=desktop');
        await p.waitForTimeout(800);
        const a = await p.locator('.placelist [data-drag-id="合羽橋道具街"]').boundingBox();
        const x = a.x + 100;
        let y = a.y + a.height * grab;
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x, y + 6, { steps: 2 });
        y += 6;
        await p.waitForTimeout(500);
        const s0 = await state(p);
        report(`grab ${Math.round(grab * 100)}%: lifted card removed, slot shown at its own place (3rd)`, s0.slot === 2 && !s0.items.some((i) => i.id === '合羽橋道具街'), JSON.stringify(s0.items.map((i) => i.id || 'S')));
        // 往下拖，每次 2px；記下放的位置每一次換的時候，浮起來的卡片的中間和它剛經過的卡片的中線（換之前）差多少
        let prev = s0;
        const diffs = [];
        for (let i = 0; i < 120 && diffs.length < 3; i++) {
            y += 2;
            await p.mouse.move(x, y);
            await p.waitForTimeout(25);
            const s = await state(p);
            if (s.slot !== prev.slot && prev.slot !== -1 && s.slot > prev.slot) {
                const passed = prev.items[prev.slot + 1];
                diffs.push(Math.round(s.g70 - passed.mid));
            }
            prev = s;
        }
        report(`grab ${Math.round(grab * 100)}%: moving down, the slot moves when the card's lower part (70%) passes the next card's center`, diffs.length > 0 && diffs.every((d) => Math.abs(d) <= 6), JSON.stringify(diffs) + ' px');
        await p.mouse.up();
        await ctx.close();
    }
    await b.close();
})();
