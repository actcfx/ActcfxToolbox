// 來不及銜接固定行程時砍掉行程：先附屬行程、再沒有標籤的、再想去的；必去不砍；砍掉的字變灰、沒有時間。
// 也檢查：飯店的出發、抵達不是固定時間（不是藍色），附屬行程和一般行程同樣的字色
const { chromium } = require('playwright');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const errs = [];
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const css = (v) => p.evaluate((v) => { const d = document.createElement('div'); d.style.color = v; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }, v);
    const ink = await css('var(--ink)'), ink2 = await css('var(--ink2)'), blue = await css('var(--accent-text)');
    const rowInfo = () => p.evaluate(() => [...document.querySelectorAll('.col .row')].map((r) => { const t = r.querySelector('.time'); const n = r.querySelector('.ntext'); const tt = t.cloneNode(true); tt.querySelectorAll('.ghost').forEach((g) => g.remove()); return { name: n.textContent.trim(), time: tt.textContent.trim(), tc: getComputedStyle(t).color, tw: getComputedStyle(t).fontWeight, nc: getComputedStyle(n).color, cut: r.classList.contains('cut') }; }));
    // D1：飯店的時間（入住、抵達）不是藍色；班機是藍色；入關（附屬行程）和一般行程同樣的字色
    const d1 = await rowInfo();
    const hotel = d1.find((r) => r.name.includes('淺草站前飯店') && !r.name.includes('入住'));
    const flight = d1.find((r) => r.name.includes('成田機場'));
    const sub = d1.find((r) => r.name.includes('入關'));
    report('hotel arrival time is not fixed style (not blue, not bold)', hotel && hotel.tc === ink && Number(hotel.tw) < 600, JSON.stringify(hotel));
    report('flight time is fixed (blue)', flight && flight.tc === blue, JSON.stringify(flight));
    report('attached item (入關) uses the same text color as normal items', sub && sub.nc === ink && sub.tc === ink, JSON.stringify(sub));
    await p.locator('nav.dates button', { hasText: 'D2' }).click();
    await p.waitForTimeout(700);
    const d2a = await rowInfo();
    const gap = d2a.find((r) => r.name.startsWith('彈性時間'));
    report('flexible-time gap row stays grey', !gap || gap.nc === ink2, JSON.stringify(gap));
    const hotelAm = d2a[0];
    report('hotel departure time is not fixed style', hotelAm.tc === ink && Number(hotelAm.tw) < 600, JSON.stringify(hotelAm));
    // D2：把淺草寺（必去、停留 1.5 小時）放到午餐（預定 12:00）前面 → 來不及 → 砍掉
    const a = await p.locator('.placelist [data-drag-id="淺草寺"]').boundingBox();
    const t = await p.locator('.col [data-drag-id="lunch"]').boundingBox();
    await p.mouse.move(a.x + 60, a.y + a.height / 2);
    await p.mouse.down();
    for (let i = 1; i <= 20; i++) { await p.mouse.move(a.x + 60 + ((t.x + 150 - a.x - 60) * i) / 20, a.y + a.height / 2 + ((t.y + 6 - a.y - a.height / 2) * i) / 20); await p.waitForTimeout(16); }
    await p.waitForTimeout(500);
    await p.mouse.up();
    await p.waitForTimeout(1000);
    const d2 = await rowInfo();
    await p.screenshot({ path: `${out}/cut-d2.png` });
    console.log('  D2 after:', d2.map((r) => (r.cut ? '[cut] ' : '') + r.time + ' ' + r.name).join(' | '));
    const cutNames = d2.filter((r) => r.cut).map((r) => r.name);
    const sens = d2.find((r) => r.name === '淺草寺');
    const lunch = d2.find((r) => r.name === '午餐訂位');
    report('必去 (淺草寺) is never cut', sens && !sens.cut && sens.time !== '', JSON.stringify(sens));
    report('items without a tag are cut (grey, no time)', cutNames.length > 0 && d2.filter((r) => r.cut).every((r) => r.nc === ink2 && r.time === ''), JSON.stringify(cutNames));
    report('the booked lunch is reached: no +N late', !(await p.locator('.col .row .warn').count()), lunch && lunch.time);
    report('attached items of cut items are cut too', !d2.some((r) => r.name.includes('逛藥妝') && !r.cut));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
