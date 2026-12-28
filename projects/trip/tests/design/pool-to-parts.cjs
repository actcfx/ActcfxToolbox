// 電腦：景點池的卡片拖進行程資訊的子行程和備案（單日的右側欄、總覽的浮窗、空的區塊），以及不能放的情況
const { chromium } = require('playwright');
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
    const context = await browser.newContext({ viewport: { width: 1500, height: 960 }, deviceScaleFactor: 2 });
    await offline(context);

    async function run(name, tab, body) {
        const p = await context.newPage();
        const errs = [];
        p.setDefaultTimeout(15000);
        p.on('pageerror', (e) => errs.push(e.message));
        try {
            await openTrip(p, baseUrl + '?layout=desktop');
            await p.waitForTimeout(800);
            await p.locator('button', { hasText: tab }).first().click();
            await p.waitForTimeout(700);
            await body(p, name);
        } catch (e) {
            report(name + ': no exception', false, e.message);
        }
        report(name + ': no page errors', errs.length === 0, errs.join(' | '));
        await p.close();
    }

    const shot = (p, file) => (out ? p.screenshot({ path: `${out}/pool-to-parts-${file}.png` }) : null);
    const cards = (p, kind) => p.locator(`.detail [data-part="${kind}"] .card .name`).allInnerTexts().then((x) => x.map((t) => t.trim()));
    const pool = (p) => p.locator('.placelist [data-drag-id]').evaluateAll((els) => els.map((e) => e.dataset.dragId));
    // 放的位置在哪裡：sub、backup，或其他列表（other）
    const slots = (p) => p.evaluate(() => [...document.querySelectorAll('[data-drop-slot]')].map((n) => n.closest('[data-part]')?.dataset.part ?? 'other'));
    const box = async (loc) => {
        const b = await loc.boundingBox();
        return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2, bottom: b.y + b.height };
    };
    const open = async (p, id) => {
        // 點名稱的開頭：窄的卡片中間滑過時會出現複製按鈕
        await p.locator(`.trip [data-drag-id="${id}"] .name`).first().click({ position: { x: 6, y: 8 } });
        await p.locator('.detail h2').waitFor();
        await p.waitForTimeout(600);
    };
    const lift = async (p, from) => {
        const b = await box(p.locator(from).first());
        await p.mouse.move(b.x + 60, b.cy);
        await p.mouse.down();
        await p.mouse.move(b.x + 80, b.cy + 4, { steps: 4 });
        await p.waitForTimeout(300);
    };
    const over = async (p, kind) => {
        // 區塊在畫面外時，停在捲動區塊的下緣讓它自動捲過去；看得到就移到看得到的部分中間
        // 上下各 60px（reorder 的 EDGE_BOX）會自動捲動，停在裡面區塊會一直移開，所以不算看得到
        const edge = 60;
        for (let i = 0; i < 20; i++) {
            const b = await box(p.locator(`.detail [data-part="${kind}"]`));
            const pane = await box(p.locator('.detailscroll'));
            const [top, bottom] = [Math.max(b.y, pane.y + edge), Math.min(b.bottom, pane.bottom - edge)];
            const seen = bottom - top > Math.min(80, b.height - 1);
            await p.mouse.move(b.cx, seen ? (top + bottom) / 2 : pane.bottom - 8, { steps: 12 });
            await p.waitForTimeout(seen ? 600 : 250);
            // 捲動還沒停時區塊會移開：跟著移過去，直到放的位置出現在這個區塊
            if (seen && (i > 12 || (await slots(p)).join() === kind)) return;
        }
    };
    const release = async (p) => {
        await p.mouse.up();
        await p.waitForTimeout(1000);
    };
    // 放下後：新的卡片在最後面、看得到，沒有留下浮起來的卡片和放的位置
    const landed = (p, kind) => p.evaluate((k) => {
        const last = [...document.querySelectorAll(`.detail [data-part="${k}"] .card`)].at(-1);
        return !!last && getComputedStyle(last).visibility === 'visible' && !document.querySelector('[data-drop-slot]') && ![...document.body.children].some((n) => n.style.zIndex === '60');
    }, kind);
    // 整個都在捲動區塊裡
    const inPane = async (p, sel) => {
        const [b, pane] = [await box(p.locator(sel).last()), await box(p.locator('.detailscroll'))];
        return b.y >= pane.y - 1 && b.bottom <= pane.bottom + 1;
    };

    for (const [name, tab] of [['day', 'D1'], ['overview', '總覽']]) {
        await run(name, tab, async (p) => {
            await open(p, 'sensoji');
            for (const [kind, what] of [['sub', '子行程'], ['backup', '備案']]) {
                const [before, poolBefore] = [await cards(p, kind), await pool(p)];
                const id = poolBefore[2];
                const label = (await p.locator(`.placelist [data-drag-id="${id}"] .name`).innerText()).trim();
                await lift(p, `.placelist [data-drag-id="${id}"]`);
                await over(p, kind);
                report(`${name}: the slot is in ${what} only`, (await slots(p)).join() === kind, (await slots(p)).join());
                report(`${name}: no edit buttons under the dragged card (${what})`, await p.evaluate(() => [...document.querySelectorAll('.detail .card:hover .act')].every((n) => getComputedStyle(n).opacity === '0')));
                report(`${name}: the slot is visible (${what})`, await inPane(p, '[data-drop-slot]'));
                await shot(p, `${name}-over-${kind}`);
                await release(p);
                const after = await cards(p, kind);
                report(`${name}: dropped card is the last ${what}`, after.join() === [...before, label].join(), after.join('、'));
                report(`${name}: card is shown and nothing is left over (${what})`, (await landed(p, kind)) && (await inPane(p, `.detail [data-part="${kind}"] .card`)));
                report(`${name}: the entry leaves the pool (${what})`, (await pool(p)).join() === poolBefore.filter((x) => x !== id).join());
                report(`${name}: the detail stays open (${what})`, (await p.locator('.detail h2').innerText()) === '淺草寺');
                await shot(p, `${name}-after-${kind}`);
                await p.locator('button[aria-label^="復原"]').first().click();
                await p.waitForTimeout(500);
                report(`${name}: one undo restores the pool (${what})`, (await pool(p)).join() === poolBefore.join());
                if (!(await p.locator('.detail h2').count())) await open(p, 'sensoji');
                report(`${name}: one undo restores ${what}`, (await cards(p, kind)).join() === before.join());
            }
        });
    }

    await run('crossing', 'D1', async (p) => {
        // 視窗高一點，兩個區塊都看得到，也不會靠近下緣自動捲動
        await p.setViewportSize({ width: 1500, height: 1400 });
        await open(p, 'skytree');
        const [subs, backups] = [await cards(p, 'sub'), await cards(p, 'backup')];
        await lift(p, '.placelist [data-drag-id]');
        await over(p, 'sub');
        const x = (await box(p.locator('.detail [data-part="sub"]'))).cx;
        // 往下慢慢經過空隙，再往上回來：放的位置一直只有一個，每個方向只換一次
        const walk = async (dir) => {
            const seen = [];
            const b = await box(p.locator(`.detail [data-part="${dir > 0 ? 'sub' : 'backup'}"]`));
            for (let d = -24; d <= 48; d += 4) {
                await p.mouse.move(x, (dir > 0 ? b.bottom : b.y) + dir * d);
                await p.waitForTimeout(40);
                seen.push((await slots(p)).join('+'));
            }
            return seen.filter((s, i) => s !== seen[i - 1]).join(' > ');
        };
        const down = await walk(1);
        report('crossing down: the slot changes section once', down === 'sub > backup', down);
        const up = await walk(-1);
        report('crossing up: the slot changes section once', up === 'backup > sub', up);
        // 移到標題上：沒有地方放，放開後回到景點池，什麼都不改
        const h = await box(p.locator('.detail h2'));
        await p.mouse.move(h.cx, h.y - 4, { steps: 10 });
        await p.waitForTimeout(300);
        const before = await pool(p);
        report('over the title there is no slot', (await slots(p)).length === 0);
        await release(p);
        report('released over the title: nothing changes', (await cards(p, 'sub')).join() === subs.join() && (await cards(p, 'backup')).join() === backups.join() && (await pool(p)).length === before.length + 1);
    });

    await run('empty', 'D2', async (p) => {
        await open(p, 'ueno');
        report('empty: both sections show the hint', (await p.locator('.detail .drop').count()) === 2);
        await lift(p, '.placelist [data-drag-id]');
        await over(p, 'backup');
        report('empty: the slot replaces the hint', (await slots(p)).join() === 'backup' && (await p.locator('.detail .drop').count()) === 1);
        await shot(p, 'empty-over-backup');
        await release(p);
        report('empty: the card is added', (await cards(p, 'backup')).length === 1 && (await landed(p, 'backup')));
    });

    await run('not a target', 'D1', async (p) => {
        await open(p, 'sensoji');
        // 行程表的行程不能放進子行程和備案
        const [subs, day] = [await cards(p, 'sub'), await p.locator('.col [data-drag-id]').count()];
        await lift(p, '.col [data-drag-id="skytree"]');
        await over(p, 'sub');
        report('a day item has no slot in the detail', !(await slots(p)).includes('sub'));
        await release(p);
        report('a day item is not moved', (await cards(p, 'sub')).join() === subs.join() && (await p.locator('.col [data-drag-id]').count()) === day);
        // 編輯模式打開時沒有 drop list（data-part）；開始拖景點池卡片會自動離開編輯模式回到檢視模式
        const size = (await pool(p)).length;
        await p.locator('.pane .detail .closebar button[aria-label="編輯"]').click();
        await p.locator('.detail.editing').waitFor();
        await p.waitForTimeout(400);
        report('no drop list while editing', (await p.locator('.detail.editing [data-part]').count()) === 0);
        const nameIn = p.locator('.detail.editing textarea[aria-label="行程名稱"]');
        await nameIn.fill('   ');
        await p.waitForTimeout(200);
        await lift(p, '.placelist [data-drag-id]');
        await p.waitForTimeout(250);
        report('drag disabled while edit is invalid', (await p.locator('.detail.editing').count()) === 1 && (await slots(p)).length === 0);
        await release(p);
        report('the pool card returns', (await pool(p)).length === size);
        // 飯店沒有子行程和備案
        await p.locator('.pane .detail .editbar button[aria-label="取消"]').click();
        await p.waitForTimeout(400);
        await p.locator('.col .name', { hasText: '飯店' }).last().click();
        await p.waitForTimeout(500);
        report('a hotel has no drop list', (await p.locator('.detail h2').count()) === 1 && (await p.locator('[data-part]').count()) === 0);
    });

    await browser.close();
    process.exit(failed ? 1 : 0);
})();
