// 行程資訊裡的子行程和備案：新增、點卡片編輯、刪除，儲存後回到資訊（電腦單日、電腦總覽的浮窗、手機）；資訊依時間排序時也改到對的那一個；
// 行程表、子行程和備案的卡片：名稱、標籤和小字、下面多的幾行靠左對齊
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };

    async function run(name, layout, options, tab) {
        const context = await browser.newContext(options);
        const p = await context.newPage();
        p.setDefaultTimeout(5000);
        p.on('pageerror', (e) => errs.push(name + ': ' + e.message));
        await offline(p);
        await openTrip(p, `${baseUrl}?layout=${layout}`);
        await p.waitForTimeout(800);
        await p.locator('button', { hasText: tab }).first().click();
        await p.waitForTimeout(700);
        await p.locator('[data-drag-id="sensoji"]').first().click();
        await p.waitForTimeout(800);
        const section = (title) => p.locator('.detail section').filter({ has: p.locator('h3', { hasText: new RegExp(`^${title}$`) }) }).last();
        const cards = async (title) => (await section(title).locator('.card .name').allInnerTexts()).map((x) => x.trim());
        const heading = () => p.locator('.editor h2').last().innerText();
        const input = (label) => p.locator(`.editor input[aria-label="${label}"]:visible`).last();
        const press = async (label) => {
            await p.locator('.editor button:visible', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).last().click();
            await p.waitForTimeout(700);
        };
        const nameInput = () => p.locator('.editor [aria-label="行程名稱"]:visible').last();

        // 名稱（前面有圖示時是圖示）和標籤那行、下面多的幾行的左緣，差多少
        const left = await p.evaluate(() => {
            const x = (e) => e.getBoundingClientRect().left;
            const found = { schedule: [], 子行程: [], 備案: [] };
            for (const row of document.querySelectorAll('.row')) {
                const name = row.querySelector('.name');
                const lines = [row.querySelector('.meta .line > *'), ...row.querySelectorAll(':scope > .line')].filter(Boolean);
                if (!name || !lines.length || !row.offsetWidth || row.closest('.pool, .poolpage, .editor')) continue;
                const detail = row.closest('.detail');
                const list = detail ? found[row.closest('section').querySelector('h3').textContent] : found.schedule;
                const start = x(name.querySelector('.nicon') ?? name.querySelector('.ntext'));
                list?.push({ name: name.textContent.trim(), diff: lines.map((l) => Math.round((x(l) - start) * 100) / 100) });
            }
            return found;
        });
        for (const [list, rows] of Object.entries(left)) {
            const off = rows.filter((r) => r.diff.some((d) => Math.abs(d) > 0.5));
            report(`${name}: name and tags share the left edge (${list})`, rows.length > 0 && !off.length, `${rows.length} rows ${JSON.stringify(off)}`);
        }

        const subs = await cards('子行程');
        await section('子行程').locator('button', { hasText: '新增' }).click();
        await p.waitForTimeout(500);
        report(`${name}: add opens the sub-item form`, (await heading()) === '新增子行程');
        await nameInput().fill('測試早到');
        await input('開始時間').fill('14:20');
        await input('開始時間').blur();
        await press('加入');
        const added = await cards('子行程');
        report(`${name}: new sub-item is saved and sorted by time`, added[0] === '測試早到' && added.length === subs.length + 1, added.join('、'));

        // 新的在資料裡是最後一個、在畫面上是第一個：要打開對的那一個
        await section('子行程').locator('.card', { hasText: '測試早到' }).locator('.name').click();
        await p.waitForTimeout(500);
        report(`${name}: clicking a card opens that sub-item`, (await heading()) === '編輯子行程' && (await nameInput().inputValue()) === '測試早到');
        await nameInput().fill('改名的子行程');
        await press('儲存');
        const renamed = await cards('子行程');
        report(`${name}: only that sub-item changes`, renamed.join() === ['改名的子行程', ...subs].join(), renamed.join('、'));

        if (layout === 'desktop') {
            const card = section('子行程').locator('.card', { hasText: '改名的子行程' });
            await card.hover();
            await card.locator('[aria-label="刪除子行程"]').click();
            await p.waitForTimeout(500);
        } else {
            const cdp = await context.newCDPSession(p);
            const card = section('子行程').locator('.card', { hasText: '改名的子行程' });
            await card.scrollIntoViewIfNeeded();
            const b = await card.boundingBox();
            const [x, y] = [b.x + b.width - 20, b.y + b.height / 2];
            const send = (type, dx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }] });
            await send('touchStart', 0);
            for (let i = 1; i <= 10; i++) { await send('touchMove', i * -14); await p.waitForTimeout(16); }
            await send('touchEnd', 0);
            await p.waitForTimeout(700);
            await card.locator('[aria-label="刪除子行程"]').tap();
            await p.waitForTimeout(1200);
        }
        const removed = await cards('子行程');
        report(`${name}: delete removes only that sub-item`, removed.join() === subs.join(), removed.join('、'));

        const backups = await cards('備案');
        await section('備案').locator('button', { hasText: '新增' }).click();
        await p.waitForTimeout(500);
        await nameInput().fill('測試備案');
        await press('加入');
        report(`${name}: new backup is saved`, (await cards('備案')).join() === [...backups, '測試備案'].join());
        await section('備案').locator('.card', { hasText: '測試備案' }).locator('.name').click();
        await p.waitForTimeout(500);
        report(`${name}: backup form opens`, (await heading()) === '編輯備案');
        await press('刪除備案');
        report(`${name}: delete from the form returns to the detail`, (await cards('備案')).join() === backups.join());
        if (process.argv[3]) await p.screenshot({ path: `${process.argv[3]}/detail-parts-${name}.png` });
        await context.close();
    }

    const desktop = { viewport: { width: 1500, height: 960 } };
    const results = await Promise.allSettled([
        run('day', 'desktop', desktop, 'D1'),
        run('overview', 'desktop', desktop, '總覽'),
        run('phone', 'phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, 'D1'),
    ]);
    results.forEach((r) => r.status === 'rejected' && report('no exception', false, r.reason.message));
    report('no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
