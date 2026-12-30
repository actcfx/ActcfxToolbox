// 電腦版換分頁（行程、分帳、更多）：新面板固定不動（不會閃），只有裡面的內容滑進來 8px、從模糊變清楚並淡入，舊內容同時往反方向離開，往後從右邊、往前從左邊；剛選中的分頁，按下的底色留到滑塊抵達；換分頁、換日期時舊頁的大小和位置不變，動畫中切回來也正常；減少動態效果時不播放
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + JSON.stringify(x) : ''));
    for (const reducedMotion of ['no-preference', 'reduce']) {
        const page = await b.newPage({ viewport: { width: 1400, height: 900 }, reducedMotion });
        const errs = [];
        page.on('pageerror', (e) => errs.push(e.message));
        await offline(page);
        await openTrip(page, process.argv[2] + '?layout=desktop');
        await page.waitForTimeout(1200);
        // 記錄每一個播放的 page-in：所在的面板、起點的水平位移、時間；同時檢查面板本身是不透明的，而且沒有位移
        await page.evaluate(() => {
            window.runs = [];
            document.addEventListener('animationstart', (e) => {
                if (!e.animationName.includes('page-in')) return;
                const a = e.target.getAnimations().find((x) => x.animationName === e.animationName);
                const panel = e.target.closest('.pool, .trip, .moneypanel, .morepanel');
                let still = panel !== e.target;
                for (let x = panel; x; x = x.parentElement) still &&= getComputedStyle(x).opacity === '1' && getComputedStyle(x).transform === 'none';
                window.runs.push([panel.classList.contains('morepanel') ? 'more' : panel.classList[0], getComputedStyle(e.target).getPropertyValue('--page-from').trim(), a?.effect.getTiming().duration, still]);
            });
        });
        const act = async (sel, text) => {
            await page.evaluate(() => (window.runs = []));
            await page.locator(sel, { hasText: text }).first().click();
            await page.waitForTimeout(850);
            return page.evaluate(() => window.runs);
        };
        const is = (r, panels, from) =>
            reducedMotion === 'reduce' ? r.length === 0 : r.map((x) => x[0]).sort().join() === panels && r.every((x) => x[1] === from && x[2] === 375 && x[3]);
        const nav = 'nav button';
        let r = await act(nav, '分帳');
        report(`${reducedMotion}: trip -> money`, is(r, 'moneypanel,moneypanel', '8px'), r);
        r = await act(nav, '更多');
        report(`${reducedMotion}: money -> more`, is(r, 'more', '8px'), r);
        r = await act(nav, '分帳');
        report(`${reducedMotion}: more -> money`, is(r, 'moneypanel,moneypanel', '-8px'), r);
        r = await act(nav, '行程');
        report(`${reducedMotion}: money -> trip, pool, dates and day move together`, is(r, 'pool,trip,trip', '-8px'), r);
        r = await act('nav.dates button, .dates button', 'D2');
        report(`${reducedMotion}: date switch after returning`, is(r, 'trip', '8px'), r);
        const left = await page.evaluate(() => ['.poolscroll', '.trip > .dates', '.daygrid'].map((q) => getComputedStyle(document.querySelector(q)).transform));
        report(`${reducedMotion}: no transform left on the content`, left.every((x) => x === 'none'), left);
        // 用滑鼠按住再放開：剛選中的分頁，按下的底色要留到滑塊抵達（同樣的曲線和時間淡出），中間不能空掉
        if (reducedMotion === 'no-preference') {
            const box = await page.locator('nav.nav button', { hasText: '更多' }).boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await page.waitForTimeout(150);
            await page.mouse.up();
            const alpha = await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => {
                const b = [...document.querySelectorAll('nav.nav button')].find((x) => x.textContent.includes('更多'));
                const pill = b.parentElement.querySelector(':scope > span[aria-hidden="true"]');
                const c = getComputedStyle(b).backgroundColor.match(/[\d.]+/g).map(Number);
                const ms = (v) => Math.round(parseFloat(v) * (v.endsWith('ms') ? 1 : 1000));
                res([b.classList.contains('on') ? (c.length > 3 ? c[3] : 1) : -1, ms(getComputedStyle(b).transitionDuration.split(',')[0]), ms(getComputedStyle(pill).transitionDuration.split(',')[0])]);
            })));
            report(`${reducedMotion}: pressed background stays while the pill slides in`, alpha[0] > 0.2 && alpha[1] === alpha[2] && alpha[1] === 375, alpha);
            await page.mouse.move(2, 2);
            await page.waitForTimeout(800);
        }
        // 舊內容同時離開：留在原本的位置，往反方向滑、變模糊並淡出；結束後只剩一份
        await page.locator('nav.nav button', { hasText: '分帳' }).first().click();
        await page.waitForTimeout(600);
        const out = await page.evaluate(async () => {
            const btn = [...document.querySelectorAll('nav.nav button')].find((x) => x.textContent.includes('更多'));
            const before = document.querySelector('.moneypanel').getBoundingClientRect();
            btn.click();
            await new Promise((r) => setTimeout(r, 90));
            const old = document.querySelector('.moneypanel');
            const s = old ? getComputedStyle(old) : null;
            const r = old?.getBoundingClientRect();
            const res = old ? { top: Math.round(r.top - before.top), w: Math.round(r.width - before.width), h: Math.round(r.height - before.height), tx: Math.round(new DOMMatrix(s.transform).m41), op: +(+s.opacity).toFixed(2), blur: s.filter } : null;
            await new Promise((r) => setTimeout(r, 450));
            return { res, left: document.querySelectorAll('.moneypanel').length };
        });
        if (reducedMotion === 'reduce') report(`${reducedMotion}: old content leaves at once`, out.res === null && out.left === 0, out);
        else report(`${reducedMotion}: old content stays in place, slides back, blurs and fades`, out.res && out.res.top === 0 && out.res.w === 0 && out.res.h === 0 && out.res.tx <= 0 && out.res.tx >= -8 && out.res.op < 1 && out.res.blur.startsWith('blur') && out.left === 0, out);
        // 新頁放進來以後，舊頁的大小和位置不變（不能被新頁擠成一半）；動畫中切回來時，頁面維持原本的大小，而且可以點
        const sizes = await page.evaluate(async () => {
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const frame = () => new Promise((r) => requestAnimationFrame(r));
            const btn = (q, text) => [...document.querySelectorAll(q)].find((x) => x.textContent.includes(text));
            const TAB = 'nav.nav button', DATE = 'nav.dates button';
            const page = () => [...document.querySelectorAll('.app > .main, .app > .moneypanel, .app > .morepanel')];
            const day = () => [...document.querySelectorAll('.pagebox')];
            const box = (e) => (({ left, top, width, height }) => [left, top, width, height].map(Math.round))(e.getBoundingClientRect());
            const out = { first: {}, back: {} };
            // [選擇器, 找頁面的函式, 目前, 換到]
            const steps = [[TAB, page, '更多', '分帳'], [TAB, page, '分帳', '行程'], [DATE, day, 'D2', 'D3'], [DATE, day, 'D3', '總覽'], [DATE, day, '總覽', 'D1'], [TAB, page, '行程', '更多'], [TAB, page, '更多', '行程']];
            for (const [q, find, from, to] of steps) {
                if (q === DATE) {
                    btn(q, from).click();
                    await wait(700);
                }
                const old = find()[0];
                const was = box(old);
                btn(q, to).click();
                await frame();
                // 第一個影格：舊頁只有動畫的位移（最多 8px）
                const now = old.isConnected ? box(old) : null;
                out.first[`${from}→${to}`] = now && { x: now[0] - was[0], y: now[1] - was[1], w: now[2] - was[2], h: now[3] - was[3] };
                await wait(700);
            }
            for (const [q, find, from, to] of [[DATE, day, 'D1', 'D2'], [TAB, page, '行程', '分帳'], [TAB, page, '行程', '更多']]) {
                btn(q, from).click();
                await wait(700);
                const was = box(find()[0]);
                btn(q, to).click();
                await wait(120);
                btn(q, from).click();
                await wait(900);
                const left = find();
                out.back[`${from}→${to}→${from}`] = { pages: left.length, same: box(left[0]).join() === was.join(), click: getComputedStyle(left[0]).pointerEvents, op: getComputedStyle(left[0]).opacity };
            }
            return out;
        });
        report(`${reducedMotion}: old page keeps its size and position`, Object.values(sizes.first).every((d) => (reducedMotion === 'reduce' ? !d : d && Math.abs(d.x) <= 8 && !d.y && !d.w && !d.h)), sizes.first);
        report(`${reducedMotion}: switching back during the animation keeps one full page`, Object.values(sizes.back).every((d) => d.pages === 1 && d.same && d.click !== 'none' && d.op === '1'), sizes.back);
        report(`${reducedMotion}: no page errors`, errs.length === 0, errs);
        await page.close();
    }
    await b.close();
})();
