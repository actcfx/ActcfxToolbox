// 手機版面，用滑鼠拖（電腦瀏覽器把視窗縮窄，或 ?layout=phone）：行程卡、景點池的卡片能不能拖
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 402, height: 874 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=phone');
    await p.waitForTimeout(800);
    const marker = () => p.evaluate(() => (() => { const m = document.querySelector('[data-drop-slot]'); return !!m && m.style.display !== 'none'; })());
    const drag = async (sel, dy, hold) => {
        const a = await p.locator(sel).boundingBox();
        const x = a.x + 150, y = a.y + a.height / 2;
        await p.mouse.move(x, y); await p.mouse.down();
        if (hold) await p.waitForTimeout(600);
        for (let i = 1; i <= 15; i++) { await p.mouse.move(x, y + (dy * i) / 15); await p.waitForTimeout(16); }
        await p.waitForTimeout(300);
        const m = await marker();
        await p.mouse.up(); await p.waitForTimeout(800);
        return m;
    };
    report('trip card, mouse drag right away', await drag('.daylist [data-drag-id="sensoji"]', 150, false));
    report('trip card, mouse hold then drag', await drag('.daylist [data-drag-id="sensoji"]', -150, true));
    await p.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await p.waitForTimeout(600);
    report('pool card, mouse drag', await drag('.placelist [data-drag-id="淺草寺"]', 150, false));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
