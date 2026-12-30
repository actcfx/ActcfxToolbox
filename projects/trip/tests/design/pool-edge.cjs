// 電腦：把行程拖到景點池最下面的空白和空的景點池
const { chromium } = require('playwright');
const confirmDelete = require('./lib/confirm.cjs');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const [, , baseUrl, out] = process.argv;
    const browser = await chromium.launch();
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== '' ? '  ' + extra : ''));
    };
    const errs = [];
    const pool = (p) => p.locator('.placelist [data-drag-id]').evaluateAll((els) => els.map((e) => e.querySelector('.name').textContent.trim()));
    async function start(height) {
        const context = await browser.newContext({ viewport: { width: 1500, height }, deviceScaleFactor: 2 });
        await offline(context);
        const p = await context.newPage();
        p.setDefaultTimeout(15000);
        p.on('pageerror', (e) => errs.push(e.message));
        await openTrip(p, baseUrl + '?layout=desktop');
        await p.waitForTimeout(800);
        await p.locator('button', { hasText: 'D1' }).first().click();
        await p.waitForTimeout(700);
        return p;
    }
    // 把淺草寺拖到景點池外框裡，離下緣 up px 的地方
    async function dragToPool(p, up, file) {
        const a = await p.locator('.col [data-drag-id="sensoji"]').boundingBox();
        const b = await p.locator('.poolscroll').boundingBox();
        await p.mouse.move(a.x + 150, a.y + a.height / 2);
        await p.mouse.down();
        await p.mouse.move(b.x + b.width / 2, b.y + b.height - up, { steps: 25 });
        // 靠近下緣時會自動捲到最下面
        await p.waitForTimeout(1800);
        const slot = await p.evaluate(() => {
            const s = document.querySelector('.placelist [data-drop-slot]');
            const list = s && [...document.querySelectorAll('.placelist .pi')];
            return s && { last: list.at(-1).contains(s), label: s.dataset.label };
        });
        if (out) await p.screenshot({ path: `${out}/pool-edge-${file}.png` });
        await p.mouse.up();
        await p.waitForTimeout(1000);
        return slot;
    }

    try {
        // 視窗很高：卡片下面有空白
        let p = await start(1700);
        let before = await pool(p);
        let slot = await dragToPool(p, 30, 'below');
        report('blank area below the cards: the slot is last', !!slot?.last, JSON.stringify(slot));
        report('…and the item is added last', (await pool(p)).join() === [...before.filter((x) => x !== '淺草寺'), '淺草寺'].join(), (await pool(p)).slice(-2).join('、'));
        await p.context().close();

        // 視窗比較矮：卡片很多，要捲到最下面
        p = await start(800);
        before = await pool(p);
        slot = await dragToPool(p, 5, 'long');
        report('long pool, at the bottom edge: the slot is last', !!slot?.last, JSON.stringify(slot));
        report('…and the item is added last', (await pool(p)).at(-1) === '淺草寺' && (await pool(p)).length === before.length + (before.includes('淺草寺') ? 0 : 1), (await pool(p)).slice(-2).join('、'));

        // 全部刪掉：空的景點池
        await p.reload();
        await p.waitForTimeout(1500);
        for (let i = 0; i < 40 && (await p.locator('.placelist [data-drag-id]').count()); i++) {
            const c = p.locator('.placelist [data-drag-id]').first();
            await c.hover();
            await c.locator('[aria-label^="刪除"]').click();
            await confirmDelete(p);
            await p.waitForTimeout(350);
        }
        report('the pool is empty', (await pool(p)).length === 0);
        const a = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
        const b = await p.locator('.poolscroll').boundingBox();
        const drag = async (y, file) => {
            await p.mouse.move(a.x + 150, a.y + a.height / 2);
            await p.mouse.down();
            await p.mouse.move(b.x + b.width / 2, y, { steps: 25 });
            await p.waitForTimeout(500);
            const n = await p.locator('.placelist [data-drop-slot]').count();
            if (out) await p.screenshot({ path: `${out}/pool-edge-${file}.png` });
            await p.mouse.up();
            await p.waitForTimeout(1000);
            return n;
        };
        report('empty pool: the slot is shown', (await drag(b.y + b.height * 0.7, 'empty')) === 1);
        report('…and the item goes into the pool', (await pool(p)).length === 1 && (await p.locator('.col [data-drag-id="skytree"]').count()) === 0, (await pool(p)).join());
    } catch (e) {
        report('no exception', false, e.message);
    }
    report('no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
