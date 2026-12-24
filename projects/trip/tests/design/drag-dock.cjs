// 手機拖移側邊捷徑與單行卡片變形：
//   1. 單行卡片（入住 淺草站前飯店）拖起轉成景點池變種時，文字保持在卡片框內、不會往下掉或被裁切
//   2. 景點池拖卡片時右邊出現行程圖示，移上去展開成所有天數，移開縮回
//   3. 拖到右邊天數停不到 0.35 秒馬上放開：加到該天最後，跳到那一天，卡片落進去（新的卡片在畫面裡）
//   4. 拖到右邊天數停滿 0.35 秒：切換到該天並繼續拖，放開加入指定位置
//   5. 行程表拖卡片時左邊出現景點池圖示，停不到 0.35 秒馬上放開：移到景點池最後，跳到景點池，卡片落進去
//   6. 拖到左邊景點池圖示停滿 0.35 秒：切換到景點池並繼續拖，放開加入指定位置
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    let px = 0;
    let py = 0;
    const moveTo = async (nx, ny, steps = 10) => {
        for (let i = 1; i <= steps; i++) {
            await touch('touchMove', px + ((nx - px) * i) / steps, py + ((ny - py) * i) / steps);
            await page.waitForTimeout(16);
        }
        px = nx;
        py = ny;
    };
    const tab = () => page.locator('nav.tabbar [aria-current="page"]').getAttribute('aria-label');
    const dayOn = () => page.locator('.page:not(.off) nav.dates [aria-pressed="true"]').innerText();
    const marker = () => page.evaluate(() => {
        const m = document.querySelector('[data-drop-slot]');
        return !!m && m.style.display !== 'none';
    });

    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
    await page.waitForTimeout(100);

    // 1. 單行卡片（入住 淺草站前飯店）在轉換成景點池變種期間與結束後，文字保持在卡片裡面
    const checkGhostText = () => page.evaluate(() => {
        const g = [...document.querySelectorAll('body *')].find((e) => e.style.zIndex === '60');
        const n = g?.querySelector('.ntext');
        if (!g || !n) return null;
        const gr = g.getBoundingClientRect();
        const nr = n.getBoundingClientRect();
        return {
            gTop: Math.round(gr.top),
            gBottom: Math.round(gr.bottom),
            nTop: Math.round(nr.top),
            nBottom: Math.round(nr.bottom),
            ok: nr.top >= gr.top - 1 && nr.bottom <= gr.bottom + 1,
        };
    });
    const in1 = await page.locator('.daylist [data-drag-id="in1"]').boundingBox();
    px = in1.x + 150;
    py = in1.y + in1.height / 2;
    await touch('touchStart', px, py);
    await page.waitForTimeout(650);
    const gtMid = await checkGhostText();
    await page.waitForTimeout(450);
    const gtEnd = await checkGhostText();
    report('1-line card stays unclipped mid-morph', !!gtMid && gtMid.ok, JSON.stringify(gtMid));
    report('1-line card stays unclipped after morph', !!gtEnd && gtEnd.ok, JSON.stringify(gtEnd));
    await touch('touchEnd');
    await page.waitForTimeout(800);

    // 2. 景點池：右邊出現行程圖示、展開成 4 天、移開縮回
    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    // 先捲到畫面中間，卡片才不會被底部的分頁列蓋住
    await page.locator('.placelist [data-drag-id="墨田水族館"]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const sumida = await page.locator('.placelist [data-drag-id="墨田水族館"]').boundingBox();
    px = sumida.x + 120;
    py = sumida.y + sumida.height / 2;
    await touch('touchStart', px, py);
    await page.waitForTimeout(540);
    const dockInKf = await page.evaluate(() => {
        const dock = document.querySelector('.dock.right');
        const anims = dock ? dock.getAnimations() : [];
        const maxKf = anims.reduce((m, a) => Math.max(m, a.effect?.getKeyframes?.().length || 0), 0);
        return { found: !!dock, count: anims.length, maxKf };
    });
    report('dockSlide enter uses native <=2 keyframe transition', dockInKf.found && dockInKf.maxKf <= 2, JSON.stringify(dockInKf));
    await page.waitForTimeout(60);
    const dockPool = await page.evaluate(() => ({ right: !!document.querySelector('.dock.right .pill'), left: !!document.querySelector('.dock.left .pill') }));
    report('pool shows right trip dock only', dockPool.right && !dockPool.left, JSON.stringify(dockPool));
    const rp = await page.locator('.dock.right .pill').boundingBox();
    const cy = rp.y + rp.height / 2;
    report('right dock positioned lower around 62% viewport height', Math.abs(cy - 874 * 0.62) < 10, `cy=${Math.round(cy)}`);
    await moveTo(rp.x + rp.width / 2, rp.y - 40);
    await page.waitForTimeout(180);
    const expState = await page.evaluate(() => ({
        exp: !!document.querySelector('.dock.right .pill.exp'),
        days: document.querySelectorAll('.dock.right [data-dock-day]').length,
    }));
    report('hovering right dock (including vertical hit padding) expands all 5 days', expState.exp && expState.days === 5, JSON.stringify(expState));
    await moveTo(200, py);
    await page.waitForTimeout(300);
    const collapsedState = await page.evaluate(() => ({
        exp: !!document.querySelector('.dock.right .pill.exp'),
        slot: !!document.querySelector('.placelist [data-drop-slot]'),
    }));
    report('moving away collapses dock and restores pool slot', !collapsedState.exp && collapsedState.slot, JSON.stringify(collapsedState));
    await touch('touchEnd');
    await page.waitForTimeout(60);
    const dockOutKf = await page.evaluate(() => {
        const dock = document.querySelector('.dock.right');
        const anims = dock ? dock.getAnimations() : [];
        const maxKf = anims.reduce((m, a) => Math.max(m, a.effect?.getKeyframes?.().length || 0), 0);
        const op = dock ? Number(parseFloat(getComputedStyle(dock).opacity).toFixed(3)) : null;
        return { found: !!dock, count: anims.length, maxKf, op };
    });
    report('dockSlide exit uses native <=2 keyframe transition with fade', dockOutKf.found && dockOutKf.maxKf <= 2 && dockOutKf.op !== null && dockOutKf.op < 1, JSON.stringify(dockOutKf));
    await page.waitForTimeout(740);

    // 3. 景點池停在 D2 不到 0.35 秒直接放開：加到 D2 最後，跳到 D2，卡片落進去
    const sumida2 = await page.locator('.placelist [data-drag-id="墨田水族館"]').boundingBox();
    px = sumida2.x + 120;
    py = sumida2.y + sumida2.height / 2;
    await touch('touchStart', px, py);
    await page.waitForTimeout(600);
    const rp2 = await page.locator('.dock.right .pill').boundingBox();
    await moveTo(rp2.x + rp2.width / 2, rp2.y + rp2.height / 2);
    await page.waitForTimeout(180);
    const d2b = await page.locator('.dock.right [data-dock-day="1"]').boundingBox();
    await moveTo(d2b.x + d2b.width / 2, d2b.y + d2b.height / 2, 2);
    await page.waitForTimeout(50);
    const q3 = await page.evaluate(() => ({
        on: document.querySelectorAll('.dock.right [data-dock-day="1"].on').length === 1,
        tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
    }));
    report('quick-drop prep: D2 highlighted while still on 景點', q3.on && q3.tab === '景點', JSON.stringify(q3));
    await touch('touchEnd');
    await page.waitForTimeout(250);
    const mid3 = await page.evaluate(() => ({
        tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
        ghost: [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'),
        dock: document.querySelectorAll('.dock').length,
    }));
    report('quick-drop D2: jumps to 行程 right away while the card still floats', mid3.tab === '行程' && mid3.ghost, JSON.stringify(mid3));
    await page.waitForTimeout(1500);
    const land3 = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.page:not(.off) .daylist [data-drag-id]')];
        const last = cards.pop();
        const r = last?.getBoundingClientRect();
        const block = last?.closest('.block');
        const rows = last?.closest('.rows');
        return {
            day: document.querySelector('.page:not(.off) nav.dates [aria-pressed="true"]')?.textContent?.trim() || '',
            last: last?.querySelector('.ntext')?.textContent?.trim() || '',
            inView: !!r && r.top >= 100 && r.bottom <= innerHeight - 60,
            visible: (!block || getComputedStyle(block).visibility === 'visible') && !!rows && getComputedStyle(rows).visibility === 'visible' && getComputedStyle(last).visibility === 'visible',
            ghost: [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'),
        };
    });
    report('quick-drop D2: on D2, 墨田水族館 landed at the end, in view and visible, no ghost left', land3.day.startsWith('D2') && land3.last === '墨田水族館' && land3.inView && land3.visible && !land3.ghost, JSON.stringify(land3));
    await page.locator('nav.tabbar button[aria-label="景點"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    report('quick-drop D2: removed from the pool', (await page.locator('.placelist [data-drag-id="墨田水族館"]').count()) === 0);

    // 4. 景點池停在 D3 滿 0.35 秒：切換到 D3 並繼續拖，放開加到指定位置（最前面）
    const ueno = await page.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    px = ueno.x + 120;
    py = ueno.y + ueno.height / 2;
    await touch('touchStart', px, py);
    await page.waitForTimeout(600);
    const rp3 = await page.locator('.dock.right .pill').boundingBox();
    await moveTo(rp3.x + rp3.width / 2, rp3.y + rp3.height / 2);
    await page.waitForTimeout(180);
    const d3b = await page.locator('.dock.right [data-dock-day="2"]').boundingBox();
    await moveTo(d3b.x + d3b.width / 2, d3b.y + d3b.height / 2, 2);
    await page.waitForTimeout(50);
    const pre4 = await page.evaluate(() => ({
        on: document.querySelectorAll('.dock.right [data-dock-day="2"].on').length === 1,
        tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
    }));
    report('before 0.35s hold finishes: still on 景點 with D3 highlighted', pre4.tab === '景點' && pre4.on, JSON.stringify(pre4));
    await page.waitForTimeout(600);
    const afterEnterD3 = await page.evaluate(() => ({
        leftDock: !!document.querySelector('.dock.left .pill'),
        rightDock: !!document.querySelector('.dock.right .pill'),
    }));
    report('after 0.35s hold: switched to D3, left dock shown, still dragging', (await tab()) === '行程' && (await dayOn()).startsWith('D3') && afterEnterD3.leftDock && !afterEnterD3.rightDock && (await marker()), JSON.stringify(afterEnterD3));
    const d3First = await page.locator('.daylist [data-drag-id]').first().boundingBox();
    await moveTo(200, d3First.y + 6);
    await page.waitForTimeout(500);
    await touch('touchEnd');
    await page.waitForTimeout(900);
    const d3Head = await page.evaluate(() => document.querySelector('.daylist [data-drag-id] .ntext')?.textContent?.trim() || '');
    report('dropped at the top of D3 and removed from pool', d3Head === '上野公園', d3Head);

    // 5. 行程表停在左邊景點池圖示不到 0.35 秒直接放開：移到景點池最後，跳到景點池，卡片落進去
    await page.locator('nav.dates button', { hasText: 'D1' }).dispatchEvent('click');
    await page.waitForTimeout(600);
    const sensoji = await page.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
    px = sensoji.x + 150;
    py = sensoji.y + sensoji.height / 2;
    await touch('touchStart', px, py);
    await page.waitForTimeout(600);
    const lp1 = await page.locator('.dock.left .pill').boundingBox();
    await moveTo(lp1.x + lp1.width / 2, lp1.y + lp1.height / 2, 2);
    await page.waitForTimeout(50);
    const q5 = await page.evaluate(() => ({
        on: document.querySelectorAll('.dock.left .pill.on').length === 1,
        tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
    }));
    report('quick-drop prep: left dock highlighted while still on 行程', q5.on && q5.tab === '行程', JSON.stringify(q5));
    await touch('touchEnd');
    await page.waitForTimeout(250);
    const mid5 = await page.evaluate(() => ({
        tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
        ghost: [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'),
        dock: document.querySelectorAll('.dock').length,
    }));
    report('quick-drop pool: jumps to 景點 right away while the card still floats', mid5.tab === '景點' && mid5.ghost, JSON.stringify(mid5));
    await page.waitForTimeout(1500);
    const land5 = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.page:not(.off) .placelist [data-drag-id]')];
        const last = cards.pop();
        const r = last?.getBoundingClientRect();
        return {
            tab: document.querySelector('nav.tabbar [aria-current="page"]')?.getAttribute('aria-label'),
            last: last?.dataset.dragId || '',
            inView: !!r && r.top >= 100 && r.bottom <= innerHeight - 60,
            visible: !!last && getComputedStyle(last).visibility === 'visible',
            ghost: [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'),
        };
    });
    report('quick-drop pool: jumped to 景點, 淺草寺 landed at the end, in view and visible, no ghost left', land5.tab === '景點' && land5.last === '淺草寺' && land5.inView && land5.visible && !land5.ghost, JSON.stringify(land5));
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    report('quick-drop pool: 淺草寺 removed from D1', (await dayOn()).startsWith('D1') && (await page.locator('.daylist [data-drag-id="sensoji"]').count()) === 0, await dayOn());

    // 6. 行程表停在左邊景點池圖示滿 0.35 秒（含上下擴大的觸發範圍）：切換到景點池並繼續拖，放開加到指定位置（最前面）
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    const skytree = await page.locator('.daylist [data-drag-id="skytree"]').boundingBox();
    px = skytree.x + 150;
    py = skytree.y + skytree.height / 2;
    await touch('touchStart', px, py);
    await page.waitForTimeout(600);
    const lp2 = await page.locator('.dock.left .pill').boundingBox();
    await moveTo(lp2.x + lp2.width / 2, lp2.y + lp2.height + 40);
    await page.waitForTimeout(650);
    const inPool = await page.evaluate(() => ({
        rightDock: !!document.querySelector('.dock.right .pill'),
        leftDock: !!document.querySelector('.dock.left .pill'),
    }));
    report('after 0.35s hold on left dock (via vertical hit padding): switched to 景點, right dock shown, still dragging', (await tab()) === '景點' && inPool.rightDock && !inPool.leftDock && (await marker()), JSON.stringify(inPool));
    const poolFirst = await page.locator('.page:not(.off) .placelist [data-drag-id]').first().boundingBox();
    await moveTo(200, poolFirst.y + 6);
    await page.waitForTimeout(500);
    await touch('touchEnd');
    await page.waitForTimeout(900);
    const poolHead = await page.evaluate(() => document.querySelector('.page:not(.off) .placelist [data-drag-id]')?.dataset.dragId || '');
    report('dropped at the top of 景點池', poolHead === '東京晴空塔', poolHead);
    await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
    await page.waitForTimeout(600);
    report('東京晴空塔 removed from D1', (await page.locator('.daylist [data-drag-id="skytree"]').count()) === 0);

    // 7. 收尾狀態乾淨
    await page.screenshot({ path: `${out}/drag-dock-end.png` });
    const clean = await page.evaluate(() => ({
        ghost: [...document.querySelectorAll('body *')].some((e) => e.style.zIndex === '60'),
        dock: document.querySelectorAll('.dock').length,
        dirty: [...document.querySelectorAll('.block, .card.shell')].some((e) => e.style.transform || e.style.visibility === 'hidden'),
    }));
    report('clean end state with no leftover ghost, dock, or hidden cards', !clean.ghost && clean.dock === 0 && !clean.dirty, JSON.stringify(clean));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
