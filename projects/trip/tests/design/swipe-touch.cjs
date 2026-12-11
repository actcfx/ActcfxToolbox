// 用真正的觸控事件（CDP）測試：往左滑打開、斜著往上滑交給頁面捲動、往右滑整張卡片有橡皮筋、放開彈回、滑超過按鈕寬度或橡皮筋拉過頭時按鈕拉長不露出底色
const { chromium } = require('playwright');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(process.argv[2] + '?layout=phone');
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const drag = async (x, y, dx, dy, steps = 12, hold = false) => {
        await touch('touchStart', x, y);
        for (let i = 1; i <= steps; i++) { await touch('touchMove', x + (dx * i) / steps, y + (dy * i) / steps); await page.waitForTimeout(16); }
        if (!hold) await touch('touchEnd');
    };
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const tx = (loc) => loc.evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m41));

    await page.getByRole('button', { name: '總覽', exact: true }).tap();
    await page.waitForTimeout(700);
    const g = page.locator('.group', { hasText: '淺草寺' }).first();
    await g.scrollIntoViewIfNeeded();
    let box = await g.boundingBox();
    // 往左滑：打開
    await drag(box.x + box.width - 30, box.y + box.height / 2, -150, 4);
    await page.waitForTimeout(700);
    report('touch swipe left opens', (await tx(g.locator('.slide'))) === -192, await tx(g.locator('.slide')));
    // 往右滑：收回
    box = await g.boundingBox();
    await drag(box.x + 100, box.y + box.height / 2, 150, 0);
    await page.waitForTimeout(700);
    report('touch swipe right closes', (await tx(g.locator('.slide'))) === 0, await tx(g.locator('.slide')));
    // 收起時再往右滑：整張卡片跟著手指（有阻力），放開後彈回
    box = await g.boundingBox();
    const rows = g.locator('xpath=ancestor::div[contains(@class,"rows")][1]');
    await drag(box.x + 60, box.y + box.height / 2, 120, 0, 12, true);
    await page.waitForTimeout(50);
    const pulled = await tx(rows);
    await touch('touchEnd');
    await page.waitForTimeout(700);
    report('right swipe when closed: whole card moves with resistance', pulled > 10 && pulled < 120, pulled);
    report('...and springs back', (await tx(rows)) === 0, await tx(rows));
    // 斜著往上滑（直向比較多）：頁面捲動，卡片不動
    const y0 = await page.evaluate(() => scrollY);
    box = await g.boundingBox();
    await drag(box.x + 200, box.y + box.height / 2, -60, -200);
    await page.waitForTimeout(500);
    const y1 = await page.evaluate(() => scrollY);
    report('mostly-vertical swipe scrolls the page, card stays', y1 > y0 && (await tx(g.locator('.slide'))) === 0, `scroll ${y0} -> ${y1}, card ${await tx(g.locator('.slide'))}`);
    // 往左滑時頁面不捲動（擋掉了）
    const y2 = await page.evaluate(() => scrollY);
    box = await g.boundingBox();
    await drag(box.x + box.width - 30, box.y + box.height / 2, -150, -30);
    await page.waitForTimeout(600);
    const y3 = await page.evaluate(() => scrollY);
    report('horizontal swipe does not scroll the page', y3 === y2 && (await tx(g.locator('.slide'))) === -192, `scroll ${y2} -> ${y3}`);

    // 深色模式、滑超過按鈕寬度（-192px）但還沒到全滑刪除前，按鈕拉長覆蓋露出的範圍，不能露出後面底色
    await page.getByRole('button', { name: 'D1 3/1（一）', exact: true }).tap();
    await page.waitForTimeout(700);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    const measure = (loc) => loc.evaluate((el) => {
        const sr = el.getBoundingClientRect();
        const slideEl = el.querySelector('.slide');
        const slide = slideEl.getBoundingClientRect();
        const x = Math.round(new DOMMatrix(getComputedStyle(slideEl).transform).m41);
        const actsEl = el.querySelector('.acts');
        const acts = actsEl?.getBoundingClientRect();
        const btns = [...el.querySelectorAll('.acts .sw')].map((btn) => ({ cls: btn.className, w: btn.getBoundingClientRect().width }));
        return { x, sr, slide, acts, full: actsEl?.classList.contains('full') ?? false, btns };
    });

    const in1Sr = page.locator('.daylist .sr', { has: page.locator('[data-drag-id="in1"]') });
    await in1Sr.scrollIntoViewIfNeeded();
    const in1Box = await in1Sr.boundingBox();
    const sx = in1Box.x + in1Box.width - 20;
    const sy = in1Box.y + in1Box.height / 2;
    const moveTouch = async (x0, y0, x1, y1, steps = 10) => {
        for (let i = 1; i <= steps; i++) {
            await touch('touchMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
            await page.waitForTimeout(16);
        }
    };

    await touch('touchStart', sx, sy);
    await moveTouch(sx, sy, sx - 250, sy, 14);
    await page.waitForTimeout(80);
    const m1 = await measure(in1Sr);
    const sum1 = m1.btns.reduce((a, btn) => a + btn.w, 0);
    report(
        'stretch swipe past -192px before full-delete leaves zero gap (dark mode)',
        !m1.full && m1.acts && m1.acts.left <= m1.slide.right + 0.5 && Math.abs(m1.acts.right - m1.sr.right) <= 1 && Math.abs(sum1 - m1.acts.width) <= 1 && m1.btns.every((btn) => btn.w > 70),
        JSON.stringify({ x: m1.x, slideR: m1.slide.right, actsL: m1.acts?.left, actsW: m1.acts?.width, sum1, full: m1.full }),
    );
    if (out) await page.screenshot({ path: `${out}/swipe-stretch-dark.png` });

    // 繼續往左滑超過刪除線：複製與編輯縮到 0，刪除撐滿整段且沒有露出底色
    await moveTouch(sx - 250, sy, sx - 290, sy, 6);
    await page.waitForTimeout(550);
    const m2 = await measure(in1Sr);
    const copyW2 = m2.btns.find((btn) => btn.cls.includes('copy'))?.w ?? -1;
    const editW2 = m2.btns.find((btn) => btn.cls.includes('edit'))?.w ?? -1;
    const delW2 = m2.btns.find((btn) => btn.cls.includes('del'))?.w ?? 0;
    report(
        'full-delete swipe fills exposed width with zero gap',
        m2.full && m2.acts && m2.acts.left <= m2.slide.right + 0.5 && Math.abs(m2.acts.right - m2.sr.right) <= 1 && copyW2 <= 1 && editW2 <= 1 && Math.abs(delW2 - m2.acts.width) <= 1,
        JSON.stringify({ x: m2.x, slideR: m2.slide.right, actsL: m2.acts?.left, copyW2, editW2, delW2, actsW: m2.acts?.width }),
    );
    if (out) await page.screenshot({ path: `${out}/swipe-full-dark.png` });

    // 從 full 往右拉回中間過渡動畫中也不可露出底色，放開後彈回 -192px（不刪除）
    await moveTouch(sx - 290, sy, sx - 230, sy, 6);
    await page.waitForTimeout(180);
    const m3 = await measure(in1Sr);
    const sum3 = m3.btns.reduce((a, btn) => a + btn.w, 0);
    report(
        'pulling back from full-delete keeps buttons flush mid-transition',
        !m3.full && m3.acts && m3.acts.left <= m3.slide.right + 0.5 && Math.abs(m3.acts.right - m3.sr.right) <= 1 && Math.abs(sum3 - m3.acts.width) <= 1,
        JSON.stringify({ x: m3.x, slideR: m3.slide.right, actsL: m3.acts?.left, sum3, actsW: m3.acts?.width }),
    );
    await touch('touchEnd');
    await page.waitForTimeout(700);
    report('releasing back at -230 snaps to -192 instead of deleting', (await tx(in1Sr.locator('.slide'))) === -192, await tx(in1Sr.locator('.slide')));

    // 飯店卡片（只有編輯 72px）橡皮筋拉超過 -72px 時也不露出底色，放開彈回 -72px
    const hotelSr = page.locator('.daylist .sr:not(:has([data-drag-id]))').first();
    await hotelSr.scrollIntoViewIfNeeded();
    await page.evaluate(() => scrollBy(0, 140));
    await page.waitForTimeout(200);
    const hBox = await hotelSr.boundingBox();
    const hx = hBox.x + hBox.width - 20;
    const hy = hBox.y + hBox.height / 2;
    await touch('touchStart', hx, hy);
    await moveTouch(hx, hy, hx - 160, hy, 12);
    await page.waitForTimeout(80);
    const mh = await measure(hotelSr);
    const editWh = mh.btns.find((btn) => btn.cls.includes('edit'))?.w ?? 0;
    report(
        'hotel rubber-band overpull past -72px leaves zero gap',
        mh.x < -90 && mh.acts && mh.acts.left <= mh.slide.right + 0.5 && Math.abs(mh.acts.right - mh.sr.right) <= 1 && Math.abs(editWh - mh.acts.width) <= 1,
        JSON.stringify({ x: mh.x, slideR: mh.slide.right, actsL: mh.acts?.left, editWh, actsW: mh.acts?.width }),
    );
    await touch('touchEnd');
    await page.waitForTimeout(700);
    report('hotel card springs back to -72px after overpull', (await tx(hotelSr.locator('.slide'))) === -72, await tx(hotelSr.locator('.slide')));

    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
