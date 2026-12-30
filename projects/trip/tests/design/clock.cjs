// 時間顯示：跨過半夜的行程用 30 小時制（25:00）或 24 小時制（01:00 隔天），在「更多」切換，記在這台裝置（電腦和手機）
//   第二個參數是截圖的資料夾（可以不填）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const [baseUrl, shots] = process.argv.slice(2);
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || !extra ? '' : '  ' + extra));
    };

    async function run(kind, options) {
        const context = await browser.newContext(options);
        // 用電腦版的表單改行程，再打開要測試的版面（同一份 IndexedDB）
        const p = await context.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(kind + ': ' + e.message));
        await offline(p);
        const goto = async (layout) => {
            await openTrip(p, `${baseUrl}?layout=${layout}`);
            await p.locator('button:visible', { hasText: 'D2' }).first().waitFor();
            await p.waitForTimeout(600);
        };
        const day = async () => {
            await p.locator('button:visible', { hasText: 'D2' }).first().click();
            await p.waitForTimeout(700);
        };
        const shot = async (name) => shots && (await p.screenshot({ path: `${shots}/${kind}-${name}.png` }));
        // 一張卡片主要那一列的文字：開始、結束，後面的「隔天」
        const card = (id) =>
            p.locator(`[data-drag-id="${id}"] .row:visible`).last().evaluate((el) => {
                const t = (s) => el.querySelector(s)?.textContent.trim().replace(/\s+/g, '') ?? '';
                return [t('.time') + t('.w1 .nextday'), t('.end') + t('.w2 .nextday')].join(' ');
            });
        const input = (label) => p.locator(`.detail.editing input[aria-label="${label}"]:visible`).first();
        const type = async (label, keys) => {
            await input(label).click();
            await p.keyboard.type(keys);
            await p.keyboard.press('Tab');
            await p.waitForTimeout(150);
            return input(label).inputValue();
        };

        if (kind === 'phone') await p.setViewportSize({ width: 1300, height: 860 });
        await goto('desktop');
        await day();
        await p.locator('.col [data-drag-id="ueno"] [aria-label="編輯行程"]').first().click({ force: true });
        await p.waitForTimeout(400);
        if (kind === 'desktop') {
            report('desktop: 2530 becomes 25:30', (await type('開始時間', '2530')) === '25:30');
            report('desktop: 253 stays 02:53', (await type('開始時間', '253')) === '02:53');
            report('desktop: 3000 is not 30:00', (await type('開始時間', '3000')) === '03:00');
        }
        await type('開始時間', '2200');
        if (kind === 'desktop') {
            await type('結束時間', '0600');
            report('desktop: 22:00 to 06:00 is refused', (await p.locator('.detail.editing', { hasText: '不可早於開始時間' }).count()) === 1);
        }
        const end = await type('結束時間', '0100');
        report(`${kind}: end 01:00 after 22:00 becomes 25:00`, end === '25:00', end);
        await shot('editor');
        await p.locator('.pane .detail .editbar button[aria-label="儲存"]').click();
        await p.waitForTimeout(900);

        if (kind === 'phone') await p.setViewportSize(options.viewport);
        if (kind === 'phone') await goto('phone');
        await day();
        const late = await card('ueno');
        report(`${kind}: 30-hour clock shows 22:00 and 25:00`, late === '22:00 25:00', late);
        await p.locator('[data-drag-id="ueno"]:visible').first().scrollIntoViewIfNeeded();
        await shot('30');

        const more = async () => {
            await p.locator('button:visible', { hasText: '更多' }).first().click();
            await p.waitForTimeout(700);
        };
        const mode = p.locator('.morecard:visible', { hasText: '時間顯示' });
        await more();
        report(`${kind}: the default is the 30-hour clock`, /30 小時制/.test(await mode.innerText()));
        await shot('more');
        await mode.click();
        report(`${kind}: one press switches to the 24-hour clock`, /24 小時制/.test(await mode.innerText()));

        await goto(kind);
        await day();
        const next = await card('ueno');
        report(`${kind}: 24-hour clock is kept after a reload and shows 01:00 隔天`, next === '22:00 01:00隔天', next);
        const all = await p.locator('.row:visible').evaluateAll((els) => els.map((e) => e.querySelector('.time').textContent.trim() + ' ' + e.querySelector('.end').textContent.trim()).join(' '));
        report(`${kind}: no time above 23:59 is left`, !/(2[4-9]|3\d):\d\d/.test(all), all);
        await p.locator('[data-drag-id="ueno"]:visible').first().scrollIntoViewIfNeeded();
        await shot('24');
        await p.locator('[data-drag-id="ueno"] .name:visible').first().click();
        await p.waitForTimeout(900);
        const range = (await p.locator('.detail .range:visible').first().innerText()).replace(/\s+/g, ' ').trim();
        report(`${kind}: the details use the same clock`, range.startsWith('22:00 – 01:00 隔天') || range.startsWith('22:00–01:00 隔天'), range);
        await shot('24-detail');
        await context.close();
    }

    try {
        await Promise.all([
            run('desktop', { viewport: { width: 1300, height: 860 }, deviceScaleFactor: 2 }),
            run('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }),
        ]);
    } catch (e) {
        report('flow', false, e.message.split('\n').slice(0, 4).join(' '));
    }
    report('no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
