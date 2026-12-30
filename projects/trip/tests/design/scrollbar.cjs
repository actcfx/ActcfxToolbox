// 電腦版圓角區塊的捲軸（.inset-scroll + scrollHide）：平常隱藏，捲動時出現，停下來後消失；滑鼠靠近時出現，滑過和抓住時變深，而且可以拖動。
// 左右的留白相等、寬度不會跳動的檢查在 Chromium 和 WebKit 各跑一次。WebKit 打不開時略過；要用指定的 WebKit 時，設定環境變數 WEBKIT_PATH
const { chromium, webkit } = require('playwright');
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
    await p.close();

    // 每個看得到的捲動區塊：左邊的留白、右邊的留白（加上捲軸）、水平超出的寬度。程式碼欄位的留白在裡面的 pre
    const sides = (page) => page.evaluate(() => [...document.querySelectorAll('.inset-scroll, .detailscroll')].filter((e) => e.offsetWidth).map((e) => {
        const box = getComputedStyle(e);
        const isCode = e.classList.contains('code');
        const pad = isCode ? getComputedStyle(e.querySelector('pre')) : box;
        const bar = e.offsetWidth - e.clientWidth - parseFloat(box.borderLeftWidth) - parseFloat(box.borderRightWidth);
        return { name: [...e.classList].find((c) => c !== 'placeholder' && c !== 'slide'), left: parseFloat(pad.paddingLeft), right: parseFloat(pad.paddingRight) + bar, over: e.scrollHeight > e.clientHeight, wide: isCode ? 0 : e.scrollWidth - e.clientWidth };
    }));
    const layout = async (browser, engine) => {
        for (const [size, over, options] of [
            ['overflow', true, { viewport: { width: 1440, height: 420 } }],
            ['no overflow', false, { viewport: { width: 1440, height: 2400 } }],
            ['touch', true, { viewport: { width: 1180, height: 420 }, hasTouch: true, isMobile: true }],
        ]) {
            const page = await browser.newPage(options);
            const errors = [];
            page.on('pageerror', (e) => errors.push(e.message));
            await offline(page);
            await openTrip(page, process.argv[2] + '?layout=desktop');
            await page.waitForTimeout(1000);
            // names 是這個畫面要看得到的區塊；over 是它們的內容有沒有超出高度（程式碼欄位一定超出）
            const check = async (where, names) => {
                const all = (await sides(page)).filter((s) => names.includes(s.name));
                const ok = all.length === names.length && all.every((s) => s.left === s.right && s.left > 10 && s.wide === 0 && (s.name === 'code' || s.over === over));
                report(`${engine}, ${size}: equal space on the left and right, ${where}`, ok, all.map((s) => `${s.name} ${s.left}/${s.right}${s.over ? ' over' : ''}${s.wide ? ` wide ${s.wide}` : ''}`));
            };
            await page.locator('.col [data-drag-id="sensoji"] .name').first().click();
            await page.waitForTimeout(800);
            await check('trip', ['poolscroll', 'scroll', 'detailscroll']);
            if (size === 'overflow') {
                const width = () => page.locator('.poolscroll .poolhead').evaluate((e) => e.getBoundingClientRect().width);
                const long = await width();
                await page.locator('.poolscroll input').first().fill('zzzz');
                await page.waitForTimeout(500);
                const short = (await sides(page)).find((s) => s.name === 'poolscroll');
                report(`${engine}: the pool keeps its width when the content gets short`, !short.over && (await width()) === long, [long, await width()]);
                await page.locator('.poolscroll input').first().fill('');
            }
            await page.locator('button', { hasText: '分帳' }).first().click();
            await page.waitForTimeout(800);
            await check('money', ['settle', 'sidecol']);
            await page.locator('button', { hasText: '更多' }).first().click();
            await page.waitForTimeout(800);
            await check('more', ['morepanel']);
            await page.locator('.morepanel button', { hasText: '匯入與匯出' }).first().click();
            await page.locator('.dialog button', { hasText: '展開' }).first().click();
            await page.waitForTimeout(800);
            await check('dialog and code field', ['body', 'code']);
            report(`${engine}, ${size}: no page errors`, errors.length === 0, errors);
            await page.close();
        }
    };
    await layout(b, 'chromium');
    await b.close();
    const safari = await webkit.launch({ executablePath: process.env.WEBKIT_PATH || undefined }).catch(() => null);
    if (!safari) return console.log('SKIP webkit: cannot start it. Run npx playwright install webkit, or set WEBKIT_PATH');
    await layout(safari, 'webkit');
    await safari.close();
})();
