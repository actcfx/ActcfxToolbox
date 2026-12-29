// 手機底部面板效能與中斷重開檢查：
//   1. 一般點擊行程卡片可順暢滑出並停在 y = 0（m42 === 0、scrim opacity === 1）
//   2. 開啟中（120ms）點暗處關閉，於退場中（120ms）立即點另一行程，能完整展開且可互動
//   3. 下拉把手 160px 放開關閉，於退場中（120ms）重新點開行程，能完整展開
//   4. 開啟動畫途中（100ms）輕點一下把手不觸發誤關，也不會卡在半路
//   5. 快速往下甩動把手能順利關閉面板且無任何錯誤
//   6. 點暗處、慢慢往下拉再放開、往下甩：面板都從當下的位置再往下移 40px，面板和背景同時淡出，每一格的進度都相同
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);

    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const tap = async (x, y) => {
        await touch('touchStart', x, y);
        await page.waitForTimeout(40);
        await touch('touchEnd');
    };
    const tapEl = async (sel) => {
        const r = await page.locator(sel).boundingBox();
        await tap(r.x + r.width / 2, r.y + r.height / 2);
    };
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const readSheet = () =>
        page.evaluate(() => {
            const sh = document.querySelector('.sheet');
            const sc = document.querySelector('.scrim');
            if (!sh || !sc) return null;
            const cs = getComputedStyle(sh);
            const scs = getComputedStyle(sc);
            const m = cs.transform === 'none' ? new DOMMatrix() : new DOMMatrix(cs.transform);
            return {
                m42: Math.round(m.m42),
                scale: Number(m.a.toFixed(2)),
                shOp: Number(parseFloat(cs.opacity).toFixed(2)),
                op: Number(parseFloat(scs.opacity).toFixed(2)),
                pe: cs.pointerEvents,
                spe: scs.pointerEvents,
                h2: sh.querySelector('.detail h2')?.textContent?.trim() || '',
            };
        });

    // 1. 一般點開行程詳情（確認未使用 29 影格烘烤轉場且開啟期間暫停底層分頁列 backdrop-filter）
    await tapEl('[data-drag-id="sensoji"]');
    await page.waitForTimeout(100);
    const mid1 = await page.evaluate(() => {
        const sh = document.querySelector('.sheet');
        const sc = document.querySelector('.scrim');
        const glass = document.querySelector('.tabwrap .glass');
        const anims = [...(sh?.getAnimations() || []), ...(sc?.getAnimations() || [])];
        const maxKf = anims.reduce((m, a) => Math.max(m, a.effect?.getKeyframes?.().length || 0), 0);
        const gcs = glass ? getComputedStyle(glass) : null;
        const bf = gcs ? (gcs.backdropFilter || gcs.webkitBackdropFilter || '') : '';
        return { maxKf, bf };
    });
    report(
        'mid-open uses <=2 keyframe native transition and suspends tabbar blur',
        mid1.maxKf <= 2 && mid1.bf === 'none',
        JSON.stringify(mid1),
    );
    await page.waitForTimeout(600);
    const s1 = await readSheet();
    report(
        'normal open settles completely at y=0 with opaque scrim',
        !!s1 && s1.m42 === 0 && s1.scale === 1 && s1.shOp === 1 && s1.op === 1 && s1.h2 === '淺草寺',
        JSON.stringify(s1),
    );
    await tap(200, 48);
    await page.waitForTimeout(700);
    const afterCloseBf = await page.evaluate(() => {
        const glass = document.querySelector('.tabwrap .glass');
        const gcs = glass ? getComputedStyle(glass) : null;
        return gcs ? (gcs.backdropFilter || gcs.webkitBackdropFilter || '') : '';
    });
    report('closing sheet restores tabbar backdrop-filter blur', afterCloseBf.includes('blur('), afterCloseBf);

    // 2. 開啟途中的 100ms 點暗處關閉，再於退場中（90ms）點另一張卡片重開
    await tapEl('[data-drag-id="sensoji"]');
    await page.waitForTimeout(100);
    await tap(200, 48);
    await page.waitForTimeout(90);
    await tapEl('[data-drag-id="skytree"]');
    await page.waitForTimeout(750);
    const s2 = await readSheet();
    report(
        'mid-open close followed immediately by re-open reaches full open state',
        !!s2 && s2.m42 === 0 && s2.scale === 1 && s2.shOp === 1 && s2.op === 1 && s2.pe !== 'none' && s2.h2 === '東京晴空塔',
        JSON.stringify(s2),
    );

    // 3. 往下拖動把手 160px 放開關閉，退場中（100ms）重新點開行程
    const h3 = await page.locator('.sheet .handle').boundingBox();
    const hx = h3.x + h3.width / 2;
    const hy = h3.y + h3.height / 2;
    await touch('touchStart', hx, hy);
    for (let i = 1; i <= 8; i++) {
        await touch('touchMove', hx, hy + (160 * i) / 8);
        await page.waitForTimeout(16);
    }
    await touch('touchEnd');
    await page.waitForTimeout(100);
    await tapEl('[data-drag-id="sensoji"]');
    await page.waitForTimeout(750);
    const s3 = await readSheet();
    report(
        'drag close interrupted mid-outro by card tap opens completely',
        !!s3 && s3.m42 === 0 && s3.scale === 1 && s3.shOp === 1 && s3.op === 1 && s3.pe !== 'none' && s3.h2 === '淺草寺',
        JSON.stringify(s3),
    );
    await tap(200, 48);
    await page.waitForTimeout(700);

    // 4. 開啟動畫 100ms 時輕點把手不誤關也不卡半路
    await tapEl('[data-drag-id="sensoji"]');
    await page.waitForTimeout(100);
    const h4 = await page.locator('.sheet .handle').boundingBox();
    await tap(h4.x + h4.width / 2, h4.y + h4.height / 2);
    await page.waitForTimeout(750);
    const s4 = await readSheet();
    report(
        'quick tap on handle mid-open settles completely open',
        !!s4 && s4.m42 === 0 && s4.scale === 1 && s4.shOp === 1 && s4.op === 1,
        JSON.stringify(s4),
    );

    // 5. 快速往下甩動把手可流暢關閉面板
    const h5 = await page.locator('.sheet .handle').boundingBox();
    const fx = h5.x + h5.width / 2;
    const fy = h5.y + h5.height / 2;
    await touch('touchStart', fx, fy);
    for (let i = 1; i <= 4; i++) {
        await touch('touchMove', fx, fy + i * 60);
        await page.waitForTimeout(8);
    }
    await touch('touchEnd');
    await page.waitForTimeout(700);
    const leftCount = await page.locator('.sheet').count();
    report('fast downward flick closes sheet cleanly', leftCount === 0, `sheet=${leftCount}`);

    // 6. 三種關閉方式用同一套動畫。在同一格比較位移和透明度的進度，所以和電腦的速度無關。取樣太少時重新開關一次
    // 記錄每一格的位移和透明度，到面板移除為止
    const sampleClose = () =>
        page.evaluate(
            () =>
                new Promise((resolve) => {
                    const list = [];
                    const t0 = performance.now();
                    const step = () => {
                        const sh = document.querySelector('.sheet');
                        const sc = document.querySelector('.scrim');
                        if (!sh || !sc || performance.now() - t0 > 5000) return resolve(list);
                        const cs = getComputedStyle(sh);
                        list.push({ y: new DOMMatrix(cs.transform).m42, sheet: Number(cs.opacity), scrim: Number(getComputedStyle(sc).opacity) });
                        requestAnimationFrame(step);
                    };
                    requestAnimationFrame(step);
                }),
        );
    // 拉把手：每次移動 step px、間隔 wait ms，共 n 次，停在放開手指之前
    const pullHandle = async (n, step, wait) => {
        const h = await page.locator('.sheet .handle').boundingBox();
        const x = h.x + h.width / 2;
        const y = h.y + h.height / 2;
        await touch('touchStart', x, y);
        for (let i = 1; i <= n; i++) {
            await touch('touchMove', x, y + i * step);
            await page.waitForTimeout(wait);
        }
        await page.waitForTimeout(60);
    };
    const gestures = [
        ['tap close', 0, null, () => tap(200, 48)],
        ['slow drag close', 160, () => pullHandle(8, 20, 60), () => touch('touchEnd')],
        ['flick close', 90, () => pullHandle(2, 45, 4), () => touch('touchEnd')],
    ];
    for (const [name, from, before, close] of gestures) {
        let frames = [];
        let moving = 0;
        for (let i = 0; i < 5 && moving < 4; i++) {
            await tapEl('[data-drag-id="sensoji"]');
            await page.waitForTimeout(900);
            await before?.();
            const sampled = sampleClose();
            await page.waitForTimeout(50);
            await close();
            const list = await sampled;
            // 換成 0 到 1 的進度：第一格還沒開始關閉
            frames = list.map((f) => ({ move: (f.y - list[0].y) / 40, sheet: 1 - f.sheet, scrim: 1 - f.scrim / list[0].scrim, y: f.y }));
            moving = frames.filter((f) => f.move > 0.02 && f.move < 0.99).length;
            await page.waitForTimeout(200);
        }
        const gap = (key) => Math.max(...frames.map((f) => Math.abs(f.move - f[key])));
        report(
            `${name} moves 40px from its place and fades the sheet and the scrim together`,
            moving >= 4 && Math.abs(frames[0].y - from) <= 2 && gap('sheet') < 0.1 && gap('scrim') < 0.1,
            JSON.stringify({ moving, from: Math.round(frames[0]?.y), to: Math.round(frames.at(-1)?.y), sheetGap: Number(gap('sheet').toFixed(2)), scrimGap: Number(gap('scrim').toFixed(2)) }),
        );
    }

    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
