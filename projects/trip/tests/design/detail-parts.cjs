// 行程資訊裡的子行程和備案：原地編輯模式下新增、點卡片展開／收合、刪除，儲存後回到資訊（電腦單日、電腦總覽的浮窗、手機）；
// 儲存後依時間排序；行程表、子行程和備案的卡片：名稱、標籤和小字、下面多的幾行靠左對齊
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');
const confirmDelete = require('./lib/confirm.cjs');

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
        const cards = async (title) => (await section(title).locator('.partbox .name').allInnerTexts()).map((x) => x.trim());
        const fold = '完成';
        const acts = '[data-keep$=":del"]';
        const detailBtn = (label) => layout === 'phone' ? p.locator('.sheet .fa').getByRole('button', { name: label, exact: true }) : detail.locator(`.closebar button[aria-label="${label}"], .editbar button[aria-label="${label}"]`);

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

        // 進入原地編輯模式：收合中的子行程／備案 .meta 不應觸發 data-after 淡入
        await detailBtn('編輯').click();
        const enterMetaCheck = await detail.evaluate(() => {
            const items = [...document.querySelectorAll('.detail .cards .meta')];
            return {
                count: items.length,
                allOpaque: items.length > 0 && items.every((el) => getComputedStyle(el).opacity === '1'),
                faded: items.filter((el) => getComputedStyle(el).opacity !== '1').map((el) => ({ text: el.textContent?.trim(), op: getComputedStyle(el).opacity })),
            };
        });
        report(`${name}: entering edit mode keeps collapsed card meta at opacity 1`, enterMetaCheck.allOpaque, JSON.stringify(enterMetaCheck));
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(400);

        // 動畫檢查工具：驗證有 data-keep + data-after、作用中的 WAAPI 動畫（delay >= 250），以及當下 opacity === "0"
        const inspectDelayed = (rootSel, selectors) =>
            p.evaluate(
                ({ rootSel, selectors }) => {
                    const root = document.querySelector(rootSel);
                    if (!root) return { ok: false, reason: 'missing-root' };
                    const details = {};
                    let ok = true;
                    for (const sel of selectors) {
                        const els = [...root.querySelectorAll(sel)];
                        if (!els.length) {
                            details[sel] = { count: 0 };
                            ok = false;
                            continue;
                        }
                        const items = els.map((el) => {
                            const anims = el.getAnimations().map((a) => {
                                const timing = a.effect?.getTiming?.() || {};
                                return { playState: a.playState, delay: Number(timing.delay || 0), duration: Number(timing.duration || 0) };
                            });
                            const op = getComputedStyle(el).opacity;
                            const hasKeep = el.hasAttribute('data-keep');
                            const hasAfter = el.hasAttribute('data-after');
                            const hasDelayedAnim = anims.some((a) => a.playState === 'running' && a.delay >= 250);
                            return { text: el.textContent?.trim(), op, hasKeep, hasAfter, anims, pass: hasKeep && hasAfter && hasDelayedAnim && op === '0' };
                        });
                        details[sel] = items;
                        if (!items.every((x) => x.pass)) ok = false;
                    }
                    return { ok, details };
                },
                { rootSel, selectors },
            );
        const inspectOpaque = (rootSel, selectors) =>
            p.evaluate(
                ({ rootSel, selectors }) => {
                    const root = document.querySelector(rootSel);
                    if (!root) return { ok: false, reason: 'missing-root' };
                    const details = {};
                    let ok = true;
                    for (const sel of selectors) {
                        const els = [...root.querySelectorAll(sel)];
                        if (!els.length) {
                            details[sel] = { count: 0 };
                            ok = false;
                            continue;
                        }
                        const ops = els.map((el) => getComputedStyle(el).opacity);
                        details[sel] = ops;
                        if (!ops.every((op) => op === '1')) ok = false;
                    }
                    return { ok, details };
                },
                { rootSel, selectors },
            );

        // 1) 子行程（雷門，有分類「景點」、時間與 meta）展開／收合動畫（含 .row > .line 延遲淡入）
        const kaminariKey = await section('子行程').locator('[data-edit-part^="subs:"]', { hasText: '雷門' }).getAttribute('data-edit-part');
        const kaminariSel = `.detail.editing [data-edit-part="${kaminariKey}"]`;
        const kaminariBox = section('子行程').locator(`[data-edit-part="${kaminariKey}"]`);
        await kaminariBox.locator('.card').click();
        const subExpandAnim = await inspectDelayed(kaminariSel, ['[data-keep$=":cat"]', '[data-keep$=":label-name"]', acts]);
        report(`${name}: expanding sub-item delays cat, label-name and acts fade-in`, subExpandAnim.ok, JSON.stringify(subExpandAnim));
        await p.waitForTimeout(700);
        const subExpandSettled = await inspectOpaque(kaminariSel, ['[data-keep$=":cat"]', '[data-keep$=":label-name"]', acts]);
        report(`${name}: expanded sub-item cat, label-name and acts settle at opacity 1`, subExpandSettled.ok, JSON.stringify(subExpandSettled));
        await kaminariBox.locator('textarea[aria-label="集合地點"]').fill('雷門燈籠下');
        await kaminariBox.locator(`button[aria-label="${fold}"]`).click();
        const subCollapseAnim = await inspectDelayed(kaminariSel, ['.meta', '.row > .line']);
        report(`${name}: collapsing sub-item delays meta and row line fade-in`, subCollapseAnim.ok, JSON.stringify(subCollapseAnim));
        await p.waitForTimeout(700);
        const subCollapseSettled = await inspectOpaque(kaminariSel, ['.meta', '.row > .line']);
        report(`${name}: collapsed sub-item meta and row line settle at opacity 1`, subCollapseSettled.ok, JSON.stringify(subCollapseSettled));
        await kaminariBox.locator('.card').click();
        await p.waitForTimeout(600);
        await kaminariBox.locator('textarea[aria-label="集合地點"]').fill('');
        await kaminariBox.locator(`button[aria-label="${fold}"]`).click();
        await p.waitForTimeout(600);

        // 2) 備案（合羽橋道具街，有 meta）展開／收合動畫
        const kappabashiKey = await section('備案').locator('[data-edit-part^="backups:"]', { hasText: '合羽橋道具街' }).getAttribute('data-edit-part');
        const kappabashiSel = `.detail.editing [data-edit-part="${kappabashiKey}"]`;
        const kappabashiBox = section('備案').locator(`[data-edit-part="${kappabashiKey}"]`);
        await kappabashiBox.locator('.card').click();
        const bkExpandAnim = await inspectDelayed(kappabashiSel, ['[data-keep$=":cat"]', '[data-keep$=":label-name"]', acts]);
        report(`${name}: expanding backup delays cat, label-name and acts fade-in`, bkExpandAnim.ok, JSON.stringify(bkExpandAnim));
        await p.waitForTimeout(700);
        const bkExpandSettled = await inspectOpaque(kappabashiSel, ['[data-keep$=":cat"]', '[data-keep$=":label-name"]', acts]);
        report(`${name}: expanded backup cat, label-name and acts settle at opacity 1`, bkExpandSettled.ok, JSON.stringify(bkExpandSettled));
        await kappabashiBox.locator(`button[aria-label="${fold}"]`).click();
        const bkCollapseAnim = await inspectDelayed(kappabashiSel, ['.meta']);
        report(`${name}: collapsing backup delays meta fade-in`, bkCollapseAnim.ok, JSON.stringify(bkCollapseAnim));
        await p.waitForTimeout(700);
        const bkCollapseSettled = await inspectOpaque(kappabashiSel, ['.meta']);
        report(`${name}: collapsed backup meta settles at opacity 1`, bkCollapseSettled.ok, JSON.stringify(bkCollapseSettled));

        await section('子行程').locator('button', { hasText: '新增' }).click();
        await p.waitForTimeout(400);
        const newSubBox = section('子行程').locator('[data-edit-part^="subs:"]').last();
        const newSubFocused = await p.evaluate(() => {
            const el = document.activeElement;
            return !!el && el.tagName === 'TEXTAREA' && !!el.closest('[data-edit-part^="subs:"]');
        });
        report(`${name}: add opens inline sub-item fields replacing card and focuses name`, (await newSubBox.locator('.part').count()) === 1 && (await newSubBox.locator('.card').count()) === 0 && newSubFocused);
        await newSubBox.locator('textarea[aria-label="名稱"]').fill('測試早到');
        await newSubBox.locator('input[aria-label="時間"]').fill('14:20');
        await newSubBox.locator('input[aria-label="時間"]').blur();
        await detailBtn('儲存').click();
        await p.waitForTimeout(600);
        const added = await cards('子行程');
        report(`${name}: new sub-item is saved and sorted by time`, added[0] === '測試早到' && added.length === subs.length + 1, added.join('、'));

        // 重新編輯：點「測試早到」卡片原地變形為 PartFields 並改名
        await detailBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        const subKey = await section('子行程').locator('[data-edit-part^="subs:"]').filter({ hasText: '測試早到' }).getAttribute('data-edit-part');
        const subBox = section('子行程').locator(`[data-edit-part="${subKey}"]`);
        await subBox.locator('.card').click();
        await p.waitForTimeout(350);
        report(`${name}: clicking a card morphs that sub-item inline`, (await subBox.locator('.card').count()) === 0 && (await subBox.locator('textarea[aria-label="名稱"]').inputValue()) === '測試早到');
        await subBox.locator('textarea[aria-label="名稱"]').fill('改名的子行程');
        await detailBtn('儲存').click();
        await p.waitForTimeout(600);
        const renamed = await cards('子行程');
        report(`${name}: only that sub-item changes`, renamed.join() === ['改名的子行程', ...subs].join(), renamed.join('、'));

        // 編輯模式刪除該子行程
        await detailBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        if (layout === 'desktop') {
            // 電腦：打開後在頂列刪除
            await section('子行程').locator('.card', { hasText: '改名的子行程' }).click();
            await p.waitForTimeout(400);
            const del = section('子行程').locator('.partbox.open [aria-label="刪除子行程"]');
            await del.click();
            const asked = await confirmDelete(p, '取消');
            report(`${name}: deleting a sub-item asks; cancel keeps the form`, asked === '刪除「改名的子行程」？' && (await section('子行程').locator('.partbox.open textarea[aria-label="名稱"]').inputValue()) === '改名的子行程', asked);
            await del.click();
            await confirmDelete(p);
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
            const asked = await confirmDelete(p, '取消');
            report(`${name}: deleting a sub-item asks; cancel keeps the form`, asked === '刪除「改名的子行程」？' && (await card.count()) === 1 && (await p.locator('.detail.editing:visible').count()) === 1, asked);
            await p.waitForTimeout(500);
            const again = card.locator('[aria-label="刪除子行程"]');
            // 取消後卡片收起來時，再滑開一次
            if (!(await again.isVisible())) {
                await send('touchStart', 0);
                for (let i = 1; i <= 10; i++) { await send('touchMove', i * -14); await p.waitForTimeout(16); }
                await send('touchEnd', 0);
                await p.waitForTimeout(700);
            }
            await again.tap();
            await confirmDelete(p);
            await p.waitForTimeout(800);
        }
        await detailBtn('儲存').click();
        await p.waitForTimeout(600);
        const removed = await cards('子行程');
        report(`${name}: delete removes only that sub-item`, removed.join() === subs.join(), removed.join('、'));

        // 新增、展開、刪除備案
        await detailBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        await section('備案').locator('button', { hasText: '新增' }).click();
        await p.waitForTimeout(350);
        const bkBox = section('備案').locator('[data-edit-part^="backups:"]').last();
        await bkBox.locator('textarea[aria-label="名稱"]').fill('測試備案');
        await detailBtn('儲存').click();
        await p.waitForTimeout(600);
        report(`${name}: new backup is saved`, (await cards('備案')).join() === [...backups, '測試備案'].join());

        await detailBtn('編輯').click();
        await p.locator('.detail.editing:visible').waitFor();
        await p.waitForTimeout(350);
        const bkKey = await section('備案').locator('[data-edit-part^="backups:"]').filter({ hasText: '測試備案' }).getAttribute('data-edit-part');
        const bkEdit = section('備案').locator(`[data-edit-part="${bkKey}"]`);
        await bkEdit.locator('.card').click();
        await p.waitForTimeout(300);
        report(`${name}: backup morphs inline`, (await bkEdit.locator('.card').count()) === 0 && (await bkEdit.locator('textarea[aria-label="名稱"]').inputValue()) === '測試備案');
        await bkEdit.locator(`button[aria-label="${fold}"]`).click();
        await p.waitForTimeout(300);
        if (layout === 'desktop') {
            await bkEdit.locator('.card').click();
            await p.waitForTimeout(400);
            await bkEdit.locator('[aria-label="刪除備案"]').click();
            await confirmDelete(p);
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
            await confirmDelete(p);
            await p.waitForTimeout(800);
        }
        await detailBtn('儲存').click();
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
