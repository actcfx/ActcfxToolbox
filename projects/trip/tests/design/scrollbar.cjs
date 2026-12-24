// 電腦版圓角區塊的捲軸（.inset-scroll + scrollHide）：平常隱藏，捲動時出現，停下來後消失；滑鼠靠近時出現，滑過和抓住時變深，而且可以拖動
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const sharp = require('sharp');
const offline = require('./lib/offline.cjs');
(async () => {
    const out = process.argv[3];
    // Playwright 預設會隱藏捲軸，這裡要看得到
    const b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + JSON.stringify(x) : ''));
    const p = await b.newPage({ viewport: { width: 1440, height: 560 } });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await offline(p);
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(1500);
    // 滑塊顏色的透明度：0 是隱藏，1 是出現
    const alpha = (sel) => p.evaluate((q) => {
        const c = getComputedStyle(document.querySelector(q)).getPropertyValue('--scroll-thumb');
        const m = c.match(/[\d.]+/g).map(Number);
        return m.length > 3 ? m[3] : 1;
    }, sel);
    const pool = '.poolscroll';
    report('hidden at rest', (await alpha(pool)) === 0, await alpha(pool));
    await p.screenshot({ path: `${out}/scrollbar-rest.png` });

    const r = await p.locator(pool).boundingBox();
    await p.mouse.move(r.x + 100, r.y + 200);
    await p.mouse.wheel(0, 80);
    await p.waitForTimeout(400);
    report('visible while scrolling', (await alpha(pool)) === 1, await alpha(pool));
    report('only the scrolled area shows its scrollbar', (await alpha('.trip .scroll')) === 0, await alpha('.trip .scroll'));
    await p.screenshot({ path: `${out}/scrollbar-scrolling.png` });
    // 停下來 0.8 秒，再加上淡出的 0.375 秒
    await p.waitForTimeout(1400);
    report('hidden again after scrolling stops', (await alpha(pool)) === 0, await alpha(pool));

    await p.evaluate((q) => (document.querySelector(q).scrollTop = 0), pool);
    await p.waitForTimeout(1600);
    const x = r.x + r.width - 5;
    await p.mouse.move(x, r.y + 60, { steps: 4 });
    await p.waitForTimeout(1500);
    report('stays visible while the mouse is on it', (await alpha(pool)) === 1, await alpha(pool));
    // 滑塊的亮度（畫面上實際的顏色）：一般（滑鼠在軌道上、不在滑塊上）> 滑過 > 抓住
    const lum = async (y) => {
        const buf = await p.screenshot({ clip: { x: Math.round(x) - 1, y, width: 2, height: 2 } });
        return (await sharp(buf).removeAlpha().raw().toBuffer())[0];
    };
    await p.mouse.move(x, r.y + r.height - 20, { steps: 4 });
    await p.waitForTimeout(300);
    const base = await lum(r.y + 60);
    await p.mouse.move(x, r.y + 60, { steps: 4 });
    await p.waitForTimeout(200);
    const hover = await lum(r.y + 60);
    await p.mouse.down();
    await p.waitForTimeout(200);
    const press = await lum(r.y + 60);
    report('thumb gets darker on hover and darker again when grabbed', base - hover > 20 && hover - press > 20, { base, hover, press });
    await p.mouse.move(x, r.y + 160, { steps: 5 });
    await p.mouse.up();
    const top = await p.evaluate((q) => document.querySelector(q).scrollTop, pool);
    report('can be dragged', top > 50, top);
    await p.mouse.move(r.x + 100, r.y + 200, { steps: 4 });
    await p.waitForTimeout(1600);
    report('hidden after the mouse leaves it', (await alpha(pool)) === 0, await alpha(pool));
    report('no page errors', errs.length === 0, errs);
    await b.close();
})();
