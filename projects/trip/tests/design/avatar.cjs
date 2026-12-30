// 頭像：只顯示名稱的第一個字（很長的名稱、英文、表情符號），名稱給報讀軟體；放大 8 倍量字的筆畫，中心離圓心 0.5px 以內。
// 兩種字體都量：M PLUS 2 和建議的組合（/fonts/line.css）。頭像的位置不是整數時（列表裡置中）也要置中。
// 白字和圓圈底色的對比至少 4.5，淺色和深色都量
const { chromium } = require('playwright');
const sharp = require('sharp');

const SCALE = 8;
const TEXT = ['華', '美', '明', '王', '一', '林', 'A', 'W', 'い'];

(async () => {
    const url = new URL('/components/shared/', process.argv[2]).toString();
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const ctx = await browser.newContext({ viewport: { width: 900, height: 600 }, deviceScaleFactor: SCALE });
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    await p.goto(url, { waitUntil: 'load' });

    const shown = await p.locator('[data-comp="Avatar"] .single .avatar').evaluateAll((els) => els.map((e) => ({ title: e.title, text: e.innerText.trim(), size: [e.offsetWidth, e.offsetHeight], wide: e.scrollWidth, font: getComputedStyle(e).fontSize })));
    const want = { 華: '華', 歐陽娜娜的朋友: '歐', alexandra: 'A', '👨‍👩‍👧 全家': '👨‍👩‍👧' };
    report('one character, the title is the full name', Object.entries(want).every(([name, text]) => shown.some((s) => s.title === name && s.text === text)), shown);
    report('20px circle, 10px text, nothing sticks out', shown.every((s) => s.size.join() === '20,20' && s.font === '10px' && s.wide <= 20));

    for (const colorScheme of ['light', 'dark']) {
        await p.emulateMedia({ colorScheme });
        const low = await p.locator('[data-comp="Avatar"] .avatar').evaluateAll((els) => {
            const ctx = document.createElement('canvas').getContext('2d');
            const lum = (color) => {
                ctx.fillStyle = color;
                ctx.fillRect(0, 0, 1, 1);
                const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            return els.map((e) => [getComputedStyle(e).backgroundColor, (lum(getComputedStyle(e).color) + 0.05) / (lum(getComputedStyle(e).backgroundColor) + 0.05)]).filter(([, c]) => c < 4.5);
        });
        report(`${colorScheme}: white text has a contrast of at least 4.5`, low.length === 0, low);
    }
    await p.emulateMedia({ colorScheme: 'light' });

    for (const font of ['M PLUS 2', 'line']) {
        if (font === 'line') {
            await p.addStyleTag({ url: new URL('/fonts/line.css', url).toString() });
            await p.addStyleTag({ content: ':root { --font: "Toolbox Latin", "Toolbox Sans TC", "LINE Seed JP", sans-serif !important }' });
        }
        for (const shift of [0, 0.5]) {
            await p.evaluate(
                ({ TEXT, shift }) => {
                    document.querySelector('#measure')?.remove();
                    const box = document.createElement('div');
                    box.id = 'measure';
                    box.style.cssText = `position:fixed;inset:0;z-index:99999;background:#fff;padding:${20 + shift}px 20px;display:flex;gap:20px;align-items:flex-start`;
                    for (const t of TEXT) {
                        const one = document.querySelector('[data-comp="Avatar"] .single').cloneNode(true);
                        const face = one.querySelector('.avatar');
                        face.style.background = '#000';
                        face.querySelector('.face').textContent = t;
                        box.append(one);
                    }
                    document.body.append(box);
                },
                { TEXT, shift },
            );
            await p.evaluate(async (t) => {
                await document.fonts.load('700 10px ' + getComputedStyle(document.body).fontFamily, t);
                await document.fonts.ready;
            }, TEXT.join(''));
            await p.waitForTimeout(400);
            const boxes = await p.locator('#measure .avatar').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
            const { data, info } = await sharp(await p.screenshot({ clip: { x: 0, y: 0, width: 440, height: 70 } })).greyscale().raw().toBuffer({ resolveWithObject: true });
            const dark = (x, y) => data[(y * info.width + x) * info.channels] < 128;
            // 圓是黑色、字是白色。圓的位置也從畫面上量，因為瀏覽器會把它對齊到整數的像素
            const off = boxes.map((r, i) => {
                const [left, size] = [Math.round(r.x * SCALE), Math.round(r.width * SCALE)];
                const extent = (hit, xs, ys) => {
                    let [x0, x1, y0, y1] = [Infinity, -1, Infinity, -1];
                    for (let y = ys[0]; y < ys[1]; y++) for (let x = xs[0]; x < xs[1]; x++) if (hit(x, y)) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x + 1), Math.min(y0, y), Math.max(y1, y + 1)];
                    return [(x0 + x1) / 2, (y0 + y1) / 2];
                };
                const [cx, cy] = extent(dark, [left - SCALE, left + size + SCALE], [0, info.height]);
                const inner = (size / 2 - SCALE) ** 2;
                const [tx, ty] = extent((x, y) => (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= inner && !dark(x, y), [left, left + size], [0, info.height]);
                return [TEXT[i], Number(((tx - cx) / SCALE).toFixed(2)), Number(((ty - cy) / SCALE).toFixed(2))];
            });
            report(`${font}, top ${shift}: the letters are within 0.5px of the centre`, off.every(([, x, y]) => Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5), off);
        }
    }
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
