// 行程資訊裡的子行程和備案：原地編輯模式下新增、點卡片展開／收合、刪除，儲存後回到資訊（電腦單日、電腦總覽的浮窗、手機）；
// 儲存後依時間排序；行程表、子行程和備案的卡片：名稱、標籤和小字、下面多的幾行靠左對齊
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
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(name + ': ' + e.message));
        await offline(p);
        await openTrip(p, `${baseUrl}?layout=${layout}`);
        await p.waitForTimeout(800);
        await p.locator('button', { hasText: tab }).first().click();
        await p.waitForTimeout(700);
        await p.locator('[data-drag-id="sensoji"]').first().click();
        await p.waitForTimeout(800);
        const detail = p.locator('.detail:visible').last();
        const section = (title) => detail.locator('section').filter({ has: p.locator('h3', { hasText: new RegExp(`^${title}$`) }) }).last();
        const cards = async (title) => (await section(title).locator('.card .name').allInnerTexts()).map((x) => x.trim());
        const mapBtn = (label) => p.locator('.map .nav button:visible', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).last();

        // 名稱（前面有圖示時是圖示）和標籤那行、下面多的幾行的左緣，差多少
        const left = await p.evaluate(() => {
            const x = (e) => e.getBoundingClientRect().left;
            const found = { schedule: [], 子行程: [], 備案: [] };
            for (const row of document.querySelectorAll('.row')) {
                const name = row.querySelector('.name');
                const lines = [row.querySelector('.meta .line > *'), ...row.querySelectorAll(':scope > .line')].filter(Boolean);
                if (!name || !lines.length || !row.offsetWidth || row.closest('.pool, .poolpage, .editor')) continue;
                const detailEl = row.closest('.detail');
                const list = detailEl ? found[row.closest('section').querySelector('h3').textContent] : found.schedule;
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
        const backups = await cards('備案');

        // 進入原地編輯模式新增子行程
        await mapBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(400);

        await section('子行程').locator('button', { hasText: '新增' }).click();
        await p.waitForTimeout(400);
        const newSubBox = section('子行程').locator('[data-edit-part^="subs:"]').last();
        const newSubFocused = await p.evaluate(() => {
            const el = document.activeElement;
            return !!el && el.tagName === 'TEXTAREA' && !!el.closest('[data-edit-part^="subs:"]');
        });
        report(`${name}: add opens inline sub-item fields and focuses name`, (await newSubBox.locator('.part').count()) === 1 && newSubFocused);
        await newSubBox.locator('textarea[aria-label="名稱"]').fill('測試早到');
        await newSubBox.locator('input[aria-label="時間"]').fill('14:20');
        await newSubBox.locator('input[aria-label="時間"]').blur();
        await mapBtn('儲存').click();
        await p.waitForTimeout(600);
        const added = await cards('子行程');
        report(`${name}: new sub-item is saved and sorted by time`, added[0] === '測試早到' && added.length === subs.length + 1, added.join('、'));

        // 重新編輯：點「測試早到」卡片展開並改名
        await mapBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        const subBox = section('子行程').locator('[data-edit-part^="subs:"]').filter({ hasText: '測試早到' });
        await subBox.locator('.card').click();
        await p.waitForTimeout(350);
        report(`${name}: clicking a card expands that sub-item inline`, (await subBox.locator('textarea[aria-label="名稱"]').inputValue()) === '測試早到');
        await subBox.locator('textarea[aria-label="名稱"]').fill('改名的子行程');
        await mapBtn('儲存').click();
        await p.waitForTimeout(600);
        const renamed = await cards('子行程');
        report(`${name}: only that sub-item changes`, renamed.join() === ['改名的子行程', ...subs].join(), renamed.join('、'));

        // 編輯模式刪除該子行程
        await mapBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        if (layout === 'desktop') {
            const card = section('子行程').locator('.card', { hasText: '改名的子行程' });
            await card.hover();
            await card.locator('[aria-label="刪除子行程"]').click();
            await p.waitForTimeout(400);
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
            await p.waitForTimeout(800);
        }
        await mapBtn('儲存').click();
        await p.waitForTimeout(600);
        const removed = await cards('子行程');
        report(`${name}: delete removes only that sub-item`, removed.join() === subs.join(), removed.join('、'));

        // 新增、展開、刪除備案
        await mapBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        await section('備案').locator('button', { hasText: '新增' }).click();
        await p.waitForTimeout(350);
        const bkBox = section('備案').locator('[data-edit-part^="backups:"]').last();
        await bkBox.locator('textarea[aria-label="名稱"]').fill('測試備案');
        await mapBtn('儲存').click();
        await p.waitForTimeout(600);
        report(`${name}: new backup is saved`, (await cards('備案')).join() === [...backups, '測試備案'].join());

        await mapBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        const bkEdit = section('備案').locator('[data-edit-part^="backups:"]').filter({ hasText: '測試備案' });
        await bkEdit.locator('.card').click();
        await p.waitForTimeout(300);
        report(`${name}: backup expands inline`, (await bkEdit.locator('textarea[aria-label="名稱"]').inputValue()) === '測試備案');
        if (layout === 'desktop') {
            await bkEdit.locator('.card').hover();
            await bkEdit.locator('[aria-label="刪除備案"]').click();
            await p.waitForTimeout(400);
        } else {
            const cdp = await context.newCDPSession(p);
            const card = bkEdit.locator('.card');
            await card.scrollIntoViewIfNeeded();
            const b = await card.boundingBox();
            const [x, y] = [b.x + b.width - 20, b.y + b.height / 2];
            const send = (type, dx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }] });
            await send('touchStart', 0);
            for (let i = 1; i <= 10; i++) { await send('touchMove', i * -14); await p.waitForTimeout(16); }
            await send('touchEnd', 0);
            await p.waitForTimeout(700);
            await card.locator('[aria-label="刪除備案"]').tap();
            await p.waitForTimeout(800);
        }
        await mapBtn('儲存').click();
        await p.waitForTimeout(600);
        report(`${name}: delete backup returns to the detail`, (await cards('備案')).join() === backups.join());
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
