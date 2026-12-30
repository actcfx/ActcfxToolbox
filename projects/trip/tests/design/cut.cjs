// 來不及銜接固定行程時，只移除／縮短預定前的「彈性時間」，不會自動砍掉其他行程或附屬行程；來不及抵達的固定行程只顯示「來不及」（不再顯示「+N」），且不向後傳遞晚到。
// 也檢查：飯店的出發、抵達不是固定時間（不是藍色），附屬行程和一般行程同樣的字色
const { chromium } = require('playwright');
const confirmDelete = require('./lib/confirm.cjs');
const openTrip = require('./lib/open.cjs');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const errs = [];
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const css = (v) => p.evaluate((v) => { const d = document.createElement('div'); d.style.color = v; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }, v);
    const ink = await css('var(--ink)'), ink2 = await css('var(--ink2)'), blue = await css('var(--accent-text)');
    const rowInfo = () => p.evaluate(() => [...document.querySelectorAll('.col .row')].map((r) => { const t = r.querySelector('.time'); const n = r.querySelector('.ntext'); const tt = t.cloneNode(true); tt.querySelectorAll('.ghost').forEach((g) => g.remove()); return { name: n.textContent.trim(), time: tt.textContent.trim(), tc: getComputedStyle(t).color, tw: getComputedStyle(t).fontWeight, nc: getComputedStyle(n).color, warns: [...r.querySelectorAll('.warn')].map((w) => w.textContent.trim()), cut: r.classList.contains('cut') }; }));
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
    report('flexible-time gap row exists and stays grey', !!gap && gap.nc === ink2, JSON.stringify(gap));
    const d2aLunch = d2a.find((r) => r.name === '午餐訂位');
    report('initial D2 booked lunch shows only 來不及 (no +N)', !!d2aLunch && d2aLunch.warns.length === 1 && d2aLunch.warns[0] === '來不及', JSON.stringify(d2aLunch));
    const uenoAlign = await p.evaluate(() => {
        const r = document.querySelector('.col [data-drag-id="ueno"] .row');
        const w1 = r?.querySelector('.w1');
        const t = r?.querySelector('.time')?.getBoundingClientRect();
        const e = r?.querySelector('.end')?.getBoundingClientRect();
        const w = r?.querySelector('.warn')?.getBoundingClientRect();
        if (!r || !w1 || !t || !e || !w) return null;
        const timeMid = (t.top + t.bottom) / 2;
        const endMid = (e.top + e.bottom) / 2;
        const warnMid = (w.top + w.bottom) / 2;
        return {
            span2: w1.classList.contains('span2'),
            timeTop: Math.round(t.top),
            warnTop: Math.round(w.top),
            diffMid: Number(Math.abs(warnMid - (timeMid + endMid) / 2).toFixed(2)),
        };
    });
    report('row with both start and end time centers +N between them', !!uenoAlign && uenoAlign.span2 && uenoAlign.warnTop > uenoAlign.timeTop + 4 && uenoAlign.diffMid <= 3, JSON.stringify(uenoAlign));
    const hotelAm = d2a[0];
    report('hotel departure time is not fixed style', hotelAm.tc === ink && Number(hotelAm.tw) < 600, JSON.stringify(hotelAm));
    // D2：把淺草寺（停留 1.5 小時）放到午餐（預定 12:00）前面 → 彈性時間消失、沒有任何行程被自動刪除、午餐保留固定時間並只顯示「來不及」（不顯示「+N」）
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
    console.log('  D2 after:', d2.map((r) => r.time + ' ' + r.name + (r.warns.length ? ' [' + r.warns.join(' ') + ']' : '')).join(' | '));
    const names = ['淺草寺', '上野公園', '阿美橫町', '等候 10 分', '午餐訂位'];
    const kept = names.map((n) => d2.find((r) => r.name === n));
    const sens = kept[0];
    const lunch = kept[4];
    const hotelPm = d2[d2.length - 1];
    report('flexible-time gap row is removed when time is squeezed', !d2.some((r) => r.name.startsWith('彈性時間')));
    report('no items or attached items are auto-cut (all keep time and normal color)', d2.every((r) => !r.cut) && kept.every((r) => r && r.time !== '' && r.nc === ink), JSON.stringify(kept.map((r) => r && r.name + '@' + r.time)));
    report('booked lunch keeps fixed time (12:00) and shows only 來不及 (no +N)', !!lunch && lunch.time === '12:00' && lunch.warns.length === 1 && lunch.warns[0] === '來不及', JSON.stringify(lunch));
    report('evening hotel after booked lunch has no late propagation', !!hotelPm && hotelPm.warns.length === 0, JSON.stringify(hotelPm));
    report('淺草寺 stays scheduled with non-empty time', !!sens && sens.time !== '', JSON.stringify(sens));
    // 刪除午餐訂位後，+30 傳到只有開始時間與抵達說明的晚間飯店：+N 與開始時間對齊（不再垂直置中）
    await p.locator('.col [data-drag-id="lunch"]').hover();
    await p.waitForTimeout(80);
    await p.locator('.col [data-drag-id="lunch"] [aria-label="刪除行程"]').click({ force: true });
    await confirmDelete(p);
    await p.waitForTimeout(1000);
    const hotelWarnAlign = await p.evaluate(() => {
        const rows = [...document.querySelectorAll('.col .row')];
        const r = rows[rows.length - 1];
        const w1 = r?.querySelector('.w1');
        const t = r?.querySelector('.time')?.getBoundingClientRect();
        const w = r?.querySelector('.warn')?.getBoundingClientRect();
        if (!r || !w1 || !t || !w) return null;
        return {
            name: r.querySelector('.ntext')?.textContent?.trim() || '',
            warn: r.querySelector('.warn')?.textContent?.trim() || '',
            span2: w1.classList.contains('span2'),
            diffTop: Number(Math.abs(w.top - t.top).toFixed(2)),
        };
    });
    report('start-time-only row with meta (淺草站前飯店 抵達) aligns +N with start time', !!hotelWarnAlign && hotelWarnAlign.warn === '+30' && !hotelWarnAlign.span2 && hotelWarnAlign.diffTop <= 2, JSON.stringify(hotelWarnAlign));
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
