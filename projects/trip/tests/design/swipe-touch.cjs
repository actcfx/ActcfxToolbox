// 用真正的觸控事件（CDP）測試：往左滑打開、斜著往上滑交給頁面捲動、往右滑打開延誤；沒有動作的方向，每一種卡片都是整張跟著手指動一點、放開彈回，距離相同、並排純 transform 按鈕不重疊於卡片背後、超過按鈕寬度或全滑刪除時無縫隙
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const confirmDelete = require('./lib/confirm.cjs');
const openReadonly = require('./lib/readonly.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const ctx = await b.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await openTrip(page, process.argv[2] + '?layout=phone');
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
    // 收起時再往右滑：打開左邊的延誤；再往左滑只會收回，不會直接打開右邊的按鈕
    const lead = g.locator('.acts.lead');
    box = await g.boundingBox();
    await drag(box.x + 60, box.y + box.height / 2, 120, 0);
    await page.waitForTimeout(700);
    report('right swipe when closed opens delay', (await tx(g.locator('.slide'))) === 72 && (await lead.isVisible()), await tx(g.locator('.slide')));
    const [slideL, leadR] = [(await g.locator('.slide').boundingBox()).x, await lead.evaluate((el) => el.getBoundingClientRect().right)];
    report('delay button sits flush left of the card', Math.abs(slideL - leadR) <= 0.5, `${leadR} / ${slideL}`);
    box = await g.boundingBox();
    await drag(box.x + 300, box.y + box.height / 2, -220, 0);
    await page.waitForTimeout(700);
    report('left swipe from delay only closes', (await tx(g.locator('.slide'))) === 0 && !(await lead.isVisible()), await tx(g.locator('.slide')));
    // 不能延誤的行程（預約）往右滑：整張卡片跟著手指（有阻力），放開後彈回
    const fixed = page.locator('.group', { hasText: '午餐訂位' }).first();
    await fixed.scrollIntoViewIfNeeded();
    box = await fixed.boundingBox();
    const rows = fixed.locator('xpath=ancestor::div[contains(@class,"rows")][1]');
    await drag(box.x + 60, box.y + box.height / 2, 120, 0, 12, true);
    await page.waitForTimeout(50);
    const pulled = await tx(rows);
    await touch('touchEnd');
    await page.waitForTimeout(700);
    report('right swipe on a fixed item: whole card moves with resistance', pulled > 10 && pulled < 120, pulled);
    report('...and springs back', (await tx(rows)) === 0, await tx(rows));
    // 斜著往上滑（直向比較多）：頁面捲動，卡片不動
    await g.scrollIntoViewIfNeeded();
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

    // 深色模式、確認收起、部分滑動（不重疊於卡片背後）、超過按鈕寬度、全滑刪除與拉回都維持並排對齊且沒有空隙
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
        const actsVisible = actsEl ? getComputedStyle(actsEl).visibility === 'visible' : false;
        const btns = [...el.querySelectorAll('.acts:not(.lead) .sw')].map((btn) => {
            const r = btn.getBoundingClientRect();
            return { cls: btn.className, left: r.left, right: r.right, w: r.width };
        });
        const tail = el.querySelector('.acts .tail')?.getBoundingClientRect() ?? null;
        return { x, sr, slide, acts, actsVisible, full: actsEl?.classList.contains('full') ?? false, btns, tail };
    });

    const in1Sr = page.locator('.daylist .sr', { has: page.locator('[data-drag-id="in1"]') });
    await in1Sr.scrollIntoViewIfNeeded();
    const mClosed = await measure(in1Sr);
    report(
        'closed card hides actions off-screen right',
        !mClosed.actsVisible && Boolean(mClosed.acts) && mClosed.acts.left >= mClosed.sr.right - 0.5,
        JSON.stringify({ actsVisible: mClosed.actsVisible, actsL: mClosed.acts?.left, srR: mClosed.sr.right }),
    );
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
    await moveTouch(sx, sy, sx - 80, sy, 6);
    await page.waitForTimeout(80);
    const m0 = await measure(in1Sr);
    report(
        'partial swipe (-80px) keeps actions strictly right of card with zero overlap behind slide',
        m0.x < -50 && m0.x > -150 && m0.actsVisible && Math.abs(m0.acts.left - m0.slide.right) <= 0.5 && Math.abs(m0.acts.top - m0.slide.top) <= 0.5 && Math.abs(m0.acts.bottom - m0.slide.bottom) <= 0.5 && Math.abs(m0.acts.width - 192) <= 0.5,
        JSON.stringify({ x: m0.x, slideR: m0.slide.right, actsL: m0.acts?.left, slideT: m0.slide.top, actsT: m0.acts?.top, slideB: m0.slide.bottom, actsB: m0.acts?.bottom, actsW: m0.acts?.width }),
    );

    await moveTouch(sx - 80, sy, sx - 250, sy, 10);
    await page.waitForTimeout(80);
    const m1 = await measure(in1Sr);
    const del1 = m1.btns.find((b) => b.cls.includes('del'));
    report(
        'stretch swipe past -192px before full-delete leaves zero gap (dark mode)',
        !m1.full && m1.actsVisible && Math.abs(m1.acts.left - m1.slide.right) <= 0.5 && Math.abs(m1.acts.width - 192) <= 0.5 && m1.btns.every((b) => Math.abs(b.w - 64) <= 0.5) && Boolean(del1) && Boolean(m1.tail) && m1.tail.left <= del1.right + 0.5 && m1.tail.right >= m1.sr.right - 0.5,
        JSON.stringify({ x: m1.x, slideR: m1.slide.right, actsL: m1.acts?.left, actsW: m1.acts?.width, delR: del1?.right, tailL: m1.tail?.left, tailR: m1.tail?.right, srR: m1.sr.right, full: m1.full }),
    );
    if (out) await page.screenshot({ path: `${out}/swipe-stretch-dark.png` });

    // 繼續往左滑超過刪除線：刪除按鈕（連同延伸底條）純靠 transform 滑到最左側蓋住複製與編輯，無縫隙覆蓋整段露出範圍
    await moveTouch(sx - 250, sy, sx - 290, sy, 6);
    await page.waitForTimeout(550);
    const m2 = await measure(in1Sr);
    const del2 = m2.btns.find((b) => b.cls.includes('del'));
    report(
        'full-delete swipe covers exposed width via transform with zero gap',
        m2.full && m2.actsVisible && Math.abs(m2.acts.left - m2.slide.right) <= 0.5 && Boolean(del2) && Math.abs(del2.left - m2.slide.right) <= 1 && Boolean(m2.tail) && m2.tail.left <= del2.right + 0.5 && m2.tail.right >= m2.sr.right - 0.5,
        JSON.stringify({ x: m2.x, slideR: m2.slide.right, actsL: m2.acts?.left, delL: del2?.left, delR: del2?.right, tailL: m2.tail?.left, tailR: m2.tail?.right, srR: m2.sr.right }),
    );
    if (out) await page.screenshot({ path: `${out}/swipe-full-dark.png` });

    // 從 full 往右拉回中間過渡動畫中也不可露出底色，放開後彈回 -192px（不刪除）
    await moveTouch(sx - 290, sy, sx - 230, sy, 6);
    await page.waitForTimeout(180);
    const m3 = await measure(in1Sr);
    const del3 = m3.btns.find((b) => b.cls.includes('del'));
    report(
        'pulling back from full-delete keeps actions flush mid-transition',
        !m3.full && m3.actsVisible && Math.abs(m3.acts.left - m3.slide.right) <= 0.5 && Boolean(del3) && Boolean(m3.tail) && m3.tail.left <= del3.right + 0.5 && m3.tail.right >= m3.sr.right - 0.5,
        JSON.stringify({ x: m3.x, slideR: m3.slide.right, actsL: m3.acts?.left, delR: del3?.right, tailL: m3.tail?.left, tailR: m3.tail?.right, srR: m3.sr.right }),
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
    const editH = mh.btns.find((b) => b.cls.includes('edit'));
    report(
        'hotel rubber-band overpull past -72px leaves zero gap',
        mh.x < -90 && mh.actsVisible && Math.abs(mh.acts.left - mh.slide.right) <= 0.5 && Math.abs(mh.acts.width - 72) <= 0.5 && Boolean(editH) && Boolean(mh.tail) && mh.tail.left <= editH.right + 0.5 && mh.tail.right >= mh.sr.right - 0.5,
        JSON.stringify({ x: mh.x, slideR: mh.slide.right, actsL: mh.acts?.left, actsW: mh.acts?.width, editR: editH?.right, tailL: mh.tail?.left, tailR: mh.tail?.right, srR: mh.sr.right }),
    );
    await touch('touchEnd');
    await page.waitForTimeout(700);
    report('hotel card springs back to -72px after overpull', (await tx(hotelSr.locator('.slide'))) === -72, await tx(hotelSr.locator('.slide')));

    // 真實刪除：在景點池往左滑開並點擊刪除，確認卡片會被正常移除
    await page.getByRole('button', { name: '景點', exact: true }).tap();
    await page.waitForTimeout(700);
    const poolSr = page.locator('.placelist .sr', { has: page.locator('[data-drag-id="墨田水族館"]') });
    // 先捲到畫面中間，卡片才不會被底部的分頁列蓋住
    await poolSr.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(150);
    const pBox = await poolSr.boundingBox();
    await drag(pBox.x + pBox.width - 20, pBox.y + pBox.height / 2, -150, 0);
    await page.waitForTimeout(650);
    const pDel = await poolSr.locator('.sw.del').boundingBox();
    await drag(pDel.x + pDel.width / 2, pDel.y + pDel.height / 2, 0, 0, 1);
    await confirmDelete(page);
    await page.waitForTimeout(1100);
    const poolLeft = await page.locator('.placelist [data-drag-id="墨田水族館"]').count();
    report('real pool swipe delete removes item cleanly', poolLeft === 0, `count=${poolLeft}`);

    // ── 沒有動作的方向：行程表、景點、分帳、唯讀，同樣的手指距離都移動同樣的距離，放開後回到 0 ──
    // wrap 是看得到的整張卡片；parts 是卡片裡的每一組，不能各自移動
    const band = async (pg, send, name, loc, dx = 120) => {
        await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await pg.waitForTimeout(250);
        const b = await loc.boundingBox();
        const x = dx > 0 ? b.x + 60 : b.x + b.width - 60;
        const y = b.y + Math.min(b.height / 2, 30);
        const rect = () =>
            loc.evaluate((e) => {
                const card = e.closest('[data-band]') ?? e.closest('.sr') ?? e;
                const parts = [card, ...card.querySelectorAll('.sr, .slide')].map((q) => q.getBoundingClientRect().left);
                return { left: card.getBoundingClientRect().left, parts, acts: [...card.querySelectorAll('.acts')].filter((a) => getComputedStyle(a).visibility === 'visible').length };
            });
        const from = await rect();
        await send('touchStart', x, y);
        for (let i = 1; i <= 12; i++) {
            await send('touchMove', x + (dx * i) / 12, y);
            await pg.waitForTimeout(16);
        }
        await pg.waitForTimeout(60);
        const at = await rect();
        await send('touchEnd');
        await pg.waitForTimeout(700);
        const end = await rect();
        const moved = at.parts.map((l, i) => l - from.parts[i]);
        return { name, moved: Math.round(moved[0] * 10) / 10, whole: moved.every((m) => Math.abs(m - moved[0]) <= 0.5), acts: at.acts, back: Math.abs(end.left - from.left) < 0.1 };
    };
    const same = (label, list) => {
        const want = list[0].moved;
        report(label, Math.abs(want) > 10 && list.every((r) => Math.abs(r.moved - want) <= 1 && r.whole && r.back && !r.acts), JSON.stringify(list));
    };
    const tabTo = async (pg, name) => {
        await pg.locator(`nav.tabbar button[aria-label="${name}"]`).dispatchEvent('click');
        await pg.waitForTimeout(800);
    };
    const settle = (pg) => pg.locator('.settle section .sidelist .lr');
    const collect = async (pg, send, ro) => {
        const r = [];
        await tabTo(pg, '行程');
        const all = pg.getByRole('button', { name: '總覽', exact: true });
        await all.tap();
        await pg.waitForTimeout(700);
        // 沒有延誤的那一組
        const group = (text) => pg.locator('.sr:not(:has(.acts.lead))', { hasText: text }).last();
        for (const [name, text] of [['hotel', '淺草站前飯店'], ['booked', '午餐訂位']]) r.push(await band(pg, send, name, group(text)));
        if (ro) r.push(await band(pg, send, 'flexible', group('淺草寺')));
        await tabTo(pg, '景點');
        r.push(await band(pg, send, 'pool', pg.locator('.placelist .sr').first()));
        await tabTo(pg, '分帳');
        r.push(await band(pg, send, 'debt', settle(pg).first()));
        r.push(await band(pg, send, 'person', pg.locator('.costs .lr').first()));
        r.push(await band(pg, send, 'record', settle(pg).last()));
        r.push(await band(pg, send, 'expense', pg.locator('.day .lr').first()));
        return r;
    };
    same('right swipe without an action: every card moves the same distance and returns', await collect(page, touch, false));

    // 編輯行程時的子行程
    await tabTo(page, '行程');
    await page.locator('.group', { hasText: '淺草寺' }).first().locator('.name').first().tap();
    await page.waitForTimeout(700);
    await page.locator('.sheet .fa button[aria-label="編輯"]').tap();
    await page.waitForTimeout(700);
    const part = await band(page, touch, 'part', page.locator('.sheet .partbox').first());
    const plain = await band(page, touch, 'pool again', page.locator('.sheet .partbox').nth(1));
    same('right swipe on a sub-item in the form', [part, plain]);
    await page.locator('.sheet .fa').getByRole('button', { name: '取消', exact: true }).tap();
    await page.waitForTimeout(600);
    await page.locator('.sheet .fa button[aria-label="關閉"]').tap();
    await page.locator('.sheet').waitFor({ state: 'detached' });

    // 收回打開的卡片時，整張卡片不會越過原本的位置
    await tabTo(page, '分帳');
    const row = page.locator('.day .sr').first();
    await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const rb = await row.boundingBox();
    await drag(rb.x + rb.width - 30, rb.y + 30, -200, 0);
    await page.waitForTimeout(700);
    await touch('touchStart', rb.x + 40, rb.y + 30);
    let over = 0;
    for (let i = 1; i <= 14; i++) {
        await touch('touchMove', rb.x + 40 + i * 20, rb.y + 30);
        await page.waitForTimeout(16);
        over = Math.max(over, (await row.boundingBox()).x - rb.x, (await row.locator('.slide').boundingBox()).x - rb.x);
    }
    await touch('touchEnd');
    await page.waitForTimeout(700);
    report('closing an opened row does not move the card past its place', over <= 0.5 && Math.abs((await row.locator('.slide').boundingBox()).x - rb.x) < 0.5, over);

    // 唯讀：兩個方向都沒有動作
    const options = { viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true };
    const ro = await openReadonly(b, page, process.argv[2], options, 'm1');
    ro.on('pageerror', (e) => errs.push(e.message));
    await ro.waitForTimeout(900);
    const roCdp = await ro.context().newCDPSession(ro);
    const roTouch = (type, x, y) => roCdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    same('read-only, right', await collect(ro, roTouch, true));
    const left = [];
    await tabTo(ro, '景點');
    left.push(await band(ro, roTouch, 'pool', ro.locator('.placelist .sr').first(), -120));
    await tabTo(ro, '分帳');
    left.push(await band(ro, roTouch, 'expense', ro.locator('.day .lr').first(), -120));
    left.push(await band(ro, roTouch, 'debt', settle(ro).first(), -120));
    same('read-only, left', left);
    // 在空白的地方左右滑沒有動作
    await tabTo(ro, '行程');
    await ro.getByRole('button', { name: 'D2 3/2（二）', exact: true }).tap();
    await ro.waitForTimeout(700);
    const chosen = () => ro.locator('button[aria-current], button[aria-pressed="true"], button[aria-selected="true"]').allInnerTexts();
    const was = JSON.stringify(await chosen());
    const gap = await ro.evaluate(() => {
        for (let y = 200; y < innerHeight - 100; y += 4) {
            const e = document.elementFromPoint(200, y);
            if (e && !e.closest('.rows, .sr, button, nav, header')) return y;
        }
        return 0;
    });
    for (const dx of [-18, 18]) {
        await roTouch('touchStart', 200, gap);
        for (let i = 1; i <= 9; i++) await roTouch('touchMove', 200 + i * dx, gap);
        await roTouch('touchEnd');
        await ro.waitForTimeout(700);
    }
    report('a swipe outside the cards does nothing', gap > 0 && JSON.stringify(await chosen()) === was, `y=${gap} ${was}`);
    await ro.context().close();

    // 減少動態效果：不移動
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await tabTo(page, '分帳');
    const still = await band(page, touch, 'expense', page.locator('.day .lr').first());
    report('reduced motion: no movement', still.moved === 0 && still.back, JSON.stringify(still));
    await page.emulateMedia({ reducedMotion: null });

    // 未傳 ondelete 時（例如 /components/shared/ 的 SwipeRow 示範）：收起後須恢復原本高度與位移，不可卡在 height: 0px
    const compUrl = new URL('/components/shared/', process.argv[2]).toString();
    await page.goto(compUrl);
    await page.waitForTimeout(700);
    const demoSr = page.locator('[data-comp="SwipeRow"] .sr').first();
    await demoSr.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const h0 = (await demoSr.boundingBox()).height;
    const dBox = await demoSr.boundingBox();
    await drag(dBox.x + dBox.width - 20, dBox.y + dBox.height / 2, -150, 0);
    await page.waitForTimeout(650);
    const dDel = await demoSr.locator('.sw.del').boundingBox();
    await drag(dDel.x + dDel.width / 2, dDel.y + dDel.height / 2, 0, 0, 1);
    await page.waitForTimeout(1500);
    const afterBox = await demoSr.boundingBox();
    const afterX = await tx(demoSr.locator('.slide'));
    report(
        'SwipeRow without ondelete restores height and position after collapse',
        h0 > 40 && Boolean(afterBox) && Math.abs(afterBox.height - h0) <= 2 && afterX === 0,
        JSON.stringify({ h0, h1: afterBox?.height, afterX }),
    );

    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
