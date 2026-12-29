// 地圖下方切換日期的一列（Segmented tone="chip"）：天數多時每一段至少 48px，整列左右滑動，選中的日期自動捲到看得到的地方；天數少時平均分配、不能捲動
// 第 4 個參數是瀏覽器（chromium 或 webkit），環境變數 WEBKIT_PATH 可以指定 WebKit 的執行檔
const playwright = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const [url, out, engine = 'chromium'] = process.argv.slice(2);
    const b = await playwright[engine].launch(engine === 'webkit' && process.env.WEBKIT_PATH ? { executablePath: process.env.WEBKIT_PATH } : {});
    let failed = 0;
    const report = (n, ok, x = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : ''));
    };
    const errs = [];
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true, deviceScaleFactor: 2 });
    await offline(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));

    const PHONE = '.mapdaychips';
    const DESK = '.mapchips';
    // 一列的位置和每一段露出多少（看得到的寬度 ÷ 整段的寬度）
    const bar = (sel) => p.evaluate((sel) => {
        const seg = document.querySelector(`${sel} .seg`);
        const row = document.querySelector(`${sel} .scroll .row`);
        const box = seg.getBoundingClientRect();
        const map = (seg.closest('.ovmap') || document.querySelector('.mapfill')).getBoundingClientRect();
        const cells = [...seg.querySelectorAll('button')].map((el) => {
            const r = el.getBoundingClientRect();
            const word = el.querySelector('.t').getBoundingClientRect();
            return { t: el.textContent.trim(), on: el.ariaPressed === 'true', x: r.left - box.left, w: r.width, word: word.width, words: el.querySelector('.t').getClientRects().length, tall: word.height, seen: Math.max(0, Math.min(r.right, box.right) - Math.max(r.left, box.left)) / r.width };
        });
        const pill = seg.querySelector('span[aria-hidden]').getBoundingClientRect();
        const on = seg.querySelector('[aria-pressed="true"]').getBoundingClientRect();
        return {
            cells,
            left: box.left - map.left,
            right: map.right - box.right,
            width: box.width,
            height: box.height,
            scroll: row?.scrollLeft ?? 0,
            max: row ? row.scrollWidth - row.clientWidth : 0,
            bar: row ? row.offsetHeight - row.clientHeight : 0,
            pill: Math.max(Math.abs(pill.left - on.left), Math.abs(pill.width - on.width), Math.abs(pill.top - on.top)),
            outer: [scrollX, scrollY, ...[...document.querySelectorAll('.page, .tab-stage, .ovmap, .mapcontrols')].flatMap((el) => [el.scrollLeft, el.scrollTop])].join(),
        };
    }, sel);
    const on = (s) => s.cells.find((c) => c.on);
    // 露出一部分的段：最前面和最後面看得到的段，露出的比例
    const edges = (s) => {
        const seen = s.cells.filter((c) => c.seen > 0.01);
        return [seen[0].seen, seen.at(-1).seen].map((v) => +v.toFixed(2));
    };
    // 字沒有超出自己的那一段，也沒有換行
    const readable = (s) => s.cells.every((c) => c.word <= c.w && c.words === 1);
    const partial = (v) => v > 0.2 && v < 0.85;
    const settle = (sel, timeoutMs = 5000) => p.evaluate(async ([sel, timeoutMs]) => {
        const raf = () => new Promise((done) => requestAnimationFrame(done));
        const read = () => {
            const seg = document.querySelector(`${sel} .seg`);
            const row = document.querySelector(`${sel} .scroll .row`);
            const pill = seg?.querySelector('span[aria-hidden]')?.getBoundingClientRect();
            return {
                scroll: row?.scrollLeft ?? 0,
                left: pill?.left ?? NaN,
                top: pill?.top ?? NaN,
                width: pill?.width ?? NaN,
            };
        };
        // 先等兩個 frame，讓 Svelte $effect、焦點移動與 glide 過渡都已經開始
        await raf();
        await raf();
        const deadline = performance.now() + timeoutMs;
        let prev = read();
        let stable = 0;
        while (performance.now() < deadline) {
            await new Promise((done) => setTimeout(done, 50));
            await raf();
            const cur = read();
            const diff = Math.max(
                Math.abs(cur.scroll - prev.scroll),
                Math.abs(cur.left - prev.left),
                Math.abs(cur.top - prev.top),
                Math.abs(cur.width - prev.width),
            );
            // pill 座標若為 NaN，diff 會是 NaN，不會誤判為穩定
            if (diff < 0.05) {
                stable++;
                if (stable >= 4) return;
            } else {
                stable = 0;
            }
            prev = cur;
        }
        throw new Error(`settle timed out for ${sel}: scrollLeft=${prev.scroll}, pill=${JSON.stringify({ left: prev.left, top: prev.top, width: prev.width })}`);
    }, [sel, timeoutMs]);
    const pick = async (sel, label) => {
        await p.locator(`${sel} button`).filter({ hasText: new RegExp(`^${label}$`) }).evaluate((el) => el.click());
        await settle(sel);
    };
    const openMap = async (layout) => {
        await openTrip(p, `${url}?layout=${layout}`);
        await p.waitForTimeout(600);
        if (layout === 'phone') await p.locator('nav.tabbar button[aria-label="地圖"]').dispatchEvent('click');
        else {
            await p.getByRole('button', { name: '總覽', exact: true }).first().evaluate((el) => el.click());
            await p.waitForTimeout(500);
            await p.locator('.seg button').filter({ hasText: /^地圖$/ }).first().evaluate((el) => el.click());
        }
        await p.locator(`${layout === 'phone' ? PHONE : DESK} .seg`).waitFor();
        await settle(layout === 'phone' ? PHONE : DESK);
    };
    // 用匯入 YAML 把旅程加長：多出來的日子沒有行程
    let yaml = '';
    const setDays = async (n) => {
        await p.setViewportSize({ width: 1440, height: 900 });
        await openTrip(p, `${url}?layout=desktop`);
        await p.locator('header, .bar').getByRole('button', { name: '更多' }).first().evaluate((el) => el.click());
        await p.locator('.morecard', { hasText: '匯入與匯出' }).click();
        await p.locator('.datasheet button', { hasText: '展開' }).click();
        yaml ||= await p.getByLabel('目前的 YAML').inputValue();
        const extra = [];
        for (let i = 5; i < n; i++) extra.push(`  - date: "${new Date(Date.UTC(2027, 2, 1 + i)).toISOString().slice(0, 10)}"\n    items: []\n`);
        await p.locator('.datasheet button', { hasText: '匯入' }).click();
        await p.getByLabel('YAML 內容').fill(yaml.replace(/\nexpenses:/, `\n${extra.join('')}expenses:`));
        await p.locator('.datasheet button', { hasText: '檢查並預覽差異' }).click();
        await p.locator('.datasheet button', { hasText: '套用匯入' }).click();
        await p.waitForTimeout(500);
    };

    // 真正的觸控滑動（只有 Chromium 有）
    const swipe = async (x, y, dx, dy) => {
        const cdp = await ctx.newCDPSession(p);
        const touch = (type, tx, ty) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: tx, y: ty }] });
        await touch('touchStart', x, y);
        for (let i = 1; i <= 12; i++) {
            await touch('touchMove', x + (dx * i) / 12, y + (dy * i) / 12);
            await p.waitForTimeout(16);
        }
        await touch('touchEnd');
        await settle(PHONE);
    };

    try {
        for (const n of [5, 15, 30]) {
            if (n > 5) await setDays(n);
            for (const width of [320, 360, 390]) {
                const name = `phone ${width}, ${n} days`;
                await p.setViewportSize({ width, height: 844 });
                await openMap('phone');
                let s = await bar(PHONE);
                const outer = s.outer;
                report(`${name}: labels stay on one line inside cells of at least 48px`, s.cells.length === n + 1 && readable(s) && s.cells.every((c) => c.w >= 47.9), { cell: +s.cells[0].w.toFixed(2) });
                report(`${name}: the bar keeps the 16px margins and its 40px height`, s.left >= 15.9 && s.right >= 15.9 && Math.abs(s.left - s.right) < 1 && s.height === 40 && s.bar === 0, { left: s.left, right: s.right, height: s.height });
                if (n === 5 && width >= 360) {
                    if (width === 390) report(`${name}: everything fits: 336px wide, equal cells, no scrolling`, s.width === 336 && s.max === 0 && s.cells.every((c) => Math.abs(c.w - 53) < 0.1), { width: s.width, max: s.max });
                    continue;
                }
                report(`${name}: starts at the front and the next day is cut in the middle`, s.scroll === 0 && on(s).t === '全部' && partial(edges(s)[1]), edges(s));
                await p.screenshot({ path: `${out}/map-day-bar-${engine}-${n}-${width}-first.png` });
                const mid = `D${Math.ceil(n / 2)}`;
                await pick(PHONE, mid);
                s = await bar(PHONE);
                report(`${name}: ${mid} scrolls into view, both edges show part of a day`, on(s).t === mid && on(s).seen > 0.99 && (n === 5 || edges(s).every(partial)) && s.pill < 1, { edges: edges(s), pill: s.pill });
                await p.screenshot({ path: `${out}/map-day-bar-${engine}-${n}-${width}-middle.png` });
                await pick(PHONE, `D${n}`);
                s = await bar(PHONE);
                report(`${name}: the last day ends 4px from the edge`, on(s).seen > 0.99 && Math.abs(s.width - on(s).x - on(s).w - 4) < 1 && partial(edges(s)[0]) && s.pill < 1, { edges: edges(s), pill: s.pill });
                await p.screenshot({ path: `${out}/map-day-bar-${engine}-${n}-${width}-last.png` });
                report(`${name}: only the bar scrolls`, s.outer === outer, s.outer);
            }
            for (const width of [1440, 1000]) {
                const name = `desktop ${width}, ${n} days`;
                await p.setViewportSize({ width, height: 900 });
                await openMap('desktop');
                let s = await bar(DESK);
                report(`${name}: labels fit and the bar keeps at least 16px margins`, readable(s) && s.cells.every((c) => c.w >= 47.9) && s.left >= 15.9 && s.right >= 15.9 && Math.abs(s.left - s.right) < 1.1, { left: s.left, right: s.right, cell: +s.cells[0].w.toFixed(2) });
                report(`${name}: ${s.max ? 'cut in the middle of a day' : 'fits with the full width'}`, s.max ? partial(edges(s)[1]) : s.width === 56 * (n + 1), { width: s.width, edges: edges(s) });
                await pick(DESK, `D${n}`);
                s = await bar(DESK);
                report(`${name}: the last day is visible`, on(s).t === `D${n}` && on(s).seen > 0.99 && s.pill < 1, { pill: s.pill });
                await p.screenshot({ path: `${out}/map-day-bar-${engine}-${n}-${width}-last.png` });
            }
        }

        // 以下用 30 天、390 寬
        await p.setViewportSize({ width: 390, height: 844 });
        await openMap('phone');
        await pick(PHONE, 'D15');
        // 切換到其他分頁再回來：直接顯示選中的日期，不播動畫
        await p.locator('nav.tabbar button[aria-label="分帳"]').dispatchEvent('click');
        await p.locator(PHONE).waitFor({ state: 'detached', timeout: 5000 });
        await p.locator('nav.tabbar button[aria-label="地圖"]').dispatchEvent('click');
        await p.locator(`${PHONE} .seg.scroll`).waitFor();
        const first = await bar(PHONE);
        report('opening the map again shows the selected day right away', on(first).t === 'D15' && on(first).seen > 0.99 && first.pill < 1, { seen: on(first).seen, pill: first.pill });
        await settle(PHONE);

        // 已經看得到的日期：不捲動
        const still = await bar(PHONE);
        const near = still.cells.filter((c) => c.seen > 0.99 && !c.on)[1].t;
        await pick(PHONE, near);
        report('picking a day that is already visible does not move the bar', Math.abs((await bar(PHONE)).scroll - still.scroll) < 1, near);

        // 還在捲動時換到看得到的日期：停下來，不會又捲走
        await p.evaluate(async (sel) => {
            const day = (t) => [...document.querySelectorAll(`${sel} button`)].find((el) => el.textContent.trim() === t);
            day('D30').click();
            await new Promise((done) => setTimeout(done, 60));
            const row = document.querySelector(`${sel} .row`).getBoundingClientRect();
            const mid = [...document.querySelectorAll(`${sel} button`)].find((el) => el.getBoundingClientRect().left > row.left + row.width / 2 - 30);
            mid.click();
        }, PHONE);
        await settle(PHONE);
        const caught = await bar(PHONE);
        report('changing the day during the scroll keeps the new day visible', on(caught).seen > 0.99 && caught.pill < 1, on(caught).t);

        // 切換時的捲動有動畫；減少動態效果時直接到位
        const early = async (label) => p.evaluate(async ([sel, label]) => {
            const seg = document.querySelector(`${sel} .row`);
            const from = seg.scrollLeft;
            [...seg.querySelectorAll('button')].find((el) => el.textContent.trim() === label).click();
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            const soon = seg.scrollLeft;
            await new Promise((done) => setTimeout(done, 900));
            return { from, soon, to: seg.scrollLeft };
        }, [PHONE, label]);
        await pick(PHONE, 'D5');
        const smooth = await early('D25');
        report('changing the day scrolls smoothly', smooth.to > smooth.from + 200 && smooth.soon < smooth.to - 50, smooth);
        await p.emulateMedia({ reducedMotion: 'reduce' });
        const jump = await early('D5');
        report('reduced motion jumps', jump.to < jump.from - 200 && Math.abs(jump.soon - jump.to) < 1, jump);
        await p.emulateMedia({ reducedMotion: 'no-preference' });

        // 鍵盤：每一個移到的日期都完整露出，焦點框（4px）沒有被裁掉
        await pick(PHONE, '全部');
        await p.locator(`${PHONE} button`).first().focus();
        const cut = [];
        for (let i = 0; i <= 30; i++) {
            if (i) await p.keyboard.press('Tab');
            await settle(PHONE);
            const r = await p.evaluate((sel) => {
                const box = document.querySelector(`${sel} .seg`).getBoundingClientRect();
                const el = document.activeElement;
                const f = el.getBoundingClientRect();
                return { t: el.textContent.trim(), shown: el.matches(':focus-visible'), l: f.left - box.left, r: box.right - f.right };
            }, PHONE);
            if (r.t !== (i ? `D${i}` : '全部') || !r.shown || r.l < 3.5 || r.r < 3.5) cut.push(r);
            if (i === 12) await p.screenshot({ path: `${out}/map-day-bar-${engine}-focus.png` });
        }
        report('keyboard: every focused day is fully visible with its focus ring', cut.length === 0, cut.slice(0, 3));
        report('keyboard: focus alone does not change the day', on(await bar(PHONE)).t === '全部');

        if (engine === 'chromium') {
            await openMap('phone');
            const state = () => p.evaluate(() => ({
                url: location.href,
                history: history.length,
                tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
                day: document.querySelector('.mapdaychips [aria-pressed="true"]').textContent.trim(),
                page: [scrollX, scrollY, visualViewport.scale].join(),
                pins: [...document.querySelectorAll('.mapfill button.pinbtn')].slice(0, 5).map((el) => Math.round(el.getBoundingClientRect().left)).join(),
            }));
            const before = JSON.stringify(await state());
            const box = await p.locator(`${PHONE} .seg`).boundingBox();
            const y = box.y + box.height / 2;
            await swipe(box.x + 300, y, -240, 6);
            const moved = await bar(PHONE);
            report('touch: swiping moves the bar', moved.scroll > 150, { scroll: moved.scroll });
            for (let i = 0; i < 12; i++) await swipe(box.x + 320, y, -300, 0);
            const end = await bar(PHONE);
            for (let i = 0; i < 12; i++) await swipe(box.x + 20, y, 300, 0);
            const start = await bar(PHONE);
            report('touch: the bar reaches both ends', Math.abs(end.scroll - end.max) < 1 && start.scroll === 0, { end: end.scroll, max: end.max, start: start.scroll });
            const after = JSON.stringify(await state());
            report('touch: swiping keeps the map, the day, the tab and the page', before === after, after);
            // 點露出一部分的日期：選到它並捲進來
            const half = start.cells.filter((c) => c.seen > 0.01).at(-1);
            await p.touchscreen.tap(box.x + box.width - 8, y);
            await settle(PHONE);
            const tapped = await bar(PHONE);
            report('touch: tapping the partly visible day selects it and scrolls it in', on(tapped).t === half.t && on(tapped).seen > 0.99, on(tapped));
        }
    } catch (e) {
        report('test run', false, e.stack);
    }
    report('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
    await b.close();
    process.exit(failed ? 1 : 0);
})();
