// 電腦拖移的提示（新的做法）：滑過可以拖的卡片往上浮；拖起來不斜；拖進行程表時放的位置是列表裡的一項（黃色、「+」），
// 上面一段虛線、下一張卡片的交通先藏起時間；會晚到的固定行程寫在「+」下面；拖到行程表最上面（第一張是班機，沒有交通）時放的位置下面也有虛線
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const errs = [];
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
    p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const sk = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    await p.mouse.move(sk.x + 100, sk.y + sk.height / 2);
    await p.waitForTimeout(500);
    const lift = await p.locator('.col [data-drag-id="skytree"]').evaluate((e) => getComputedStyle(e.closest('.rows')).transform);
    report('hovering a draggable card lifts it', lift.includes('-4'), lift);
    // 從景點池拖到淺草寺前面
    const a = await p.locator('.placelist [data-drag-id="上野公園"]').boundingBox();
    const s = await p.locator('.col [data-drag-id="sensoji"]').boundingBox();
    await p.mouse.move(a.x + 60, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(a.x + 80, a.y + a.height / 2 + 20, { steps: 4 });
    await p.waitForTimeout(300);
    const rot = await p.evaluate(() => { const g = [...document.querySelectorAll('body > *')].find((e) => e.style.zIndex === '60'); return g && g.style.transform; });
    report('the lifted card is not tilted', rot && !/rotate/.test(rot), rot);
    await p.mouse.move(s.x + 150, s.y + 8, { steps: 20 });
    await p.waitForTimeout(700);
    const st = await p.evaluate(() => {
        const slot = document.querySelector('.col [data-drop-slot]');
        const blk = slot?.closest('.slotblock');
        const next = blk?.parentElement?.nextElementSibling?.querySelector('.block');
        return { inList: !!slot && !!slot.closest('.col'), mode: slot?.dataset.mode, lines: blk ? blk.querySelectorAll('.travelrow').length : 0, nextPending: !!next?.classList.contains('pending'), plus: slot ? getComputedStyle(slot, '::before').content : null };
    });
    report('the slot is an item in the timeline list (add mode, "+")', st.inList && st.mode === 'add' && st.plus === '"+"', JSON.stringify(st));
    report('a dotted line above the slot, and the next card hides its travel time', st.lines >= 1 && st.nextPending, JSON.stringify(st));
    await p.screenshot({ path: `${out}/hints-drag.png` });
    await p.mouse.up();
    await p.waitForTimeout(1000);
    report('slot removed after drop', (await p.locator('[data-drop-slot]').count()) === 0);
    // D2：淺草寺放到午餐前面 → 「+」下面寫午餐訂位會晚幾分
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    await p.locator('nav.dates button', { hasText: 'D2' }).click();
    await p.waitForTimeout(700);
    const a2 = await p.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    const t2 = await p.locator('.col [data-drag-id="lunch"]').boundingBox();
    await p.mouse.move(a2.x + 60, a2.y + a2.height / 2);
    await p.mouse.down();
    await p.mouse.move(t2.x + 150, t2.y + 6, { steps: 25 });
    await p.waitForTimeout(700);
    const label = await p.locator('.col [data-drop-slot]').getAttribute('data-label');
    report('the slot warns which fixed item will be late (no auto-cut)', /午餐訂位 晚 \d+ 分/.test(label || '') && !/砍掉/.test(label || ''), JSON.stringify(label));
    await p.screenshot({ path: `${out}/hints-cut.png` });
    await p.mouse.up();
    await p.waitForTimeout(1000);
    // D1 最上面（第一張是班機，沒有交通）：放的位置下面也有虛線
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const a3 = await p.locator('.placelist [data-drag-id="墨田水族館"]').boundingBox();
    const f3 = await p.locator('.col [data-drag-id="nrt"]').boundingBox();
    await p.mouse.move(a3.x + 60, a3.y + a3.height / 2);
    await p.mouse.down();
    await p.mouse.move(f3.x + 150, f3.y + 4, { steps: 25 });
    await p.waitForTimeout(700);
    const top = await p.evaluate(() => { const blk = document.querySelector('.col .slotblock'); const rows = blk ? [...blk.children] : []; return { first: blk?.parentElement === document.querySelector('.col')?.firstElementChild, bottomLine: rows.length > 0 && rows[rows.length - 1].classList.contains('travelrow') }; });
    report('top of the timeline: the slot has a dotted line below it', top.first && top.bottomLine, JSON.stringify(top));
    await p.screenshot({ path: `${out}/hints-top.png` });
    await p.mouse.up();
    await p.waitForTimeout(1000);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
