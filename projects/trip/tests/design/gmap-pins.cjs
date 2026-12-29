// Google 地圖上的圓點：用假的 Google Maps API（lib/fake-gmaps.js）檢查，不連 Google，也不用真的金鑰。
// 網站建置或開發伺服器啟動時要有 PUBLIC_GOOGLE_MAPS_KEY（任何文字都可以）；沒有時不檢查。
const { chromium } = require('playwright');
const path = require('path');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const [, , baseUrl, out] = process.argv;
    const browser = await chromium.launch();
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };
    const open = async (opts, layout) => {
        const ctx = await browser.newContext({ colorScheme: 'dark', ...opts });
        await offline(ctx);
        await ctx.route(/maps\.googleapis\.com\/maps\/api\/js/, (route) => route.fulfill({ contentType: 'text/javascript', path: path.join(__dirname, 'lib/fake-gmaps.js') }));
        const page = await ctx.newPage();
        page.setDefaultTimeout(8000);
        page.on('pageerror', (e) => report(`${layout}: no page errors`, false, e.message));
        await openTrip(page, `${baseUrl}?layout=${layout}`);
        await page.waitForTimeout(900);
        return { ctx, page };
    };
    const PILE = 'button.pinbtn:has(.pin:nth-child(2))';
    /** 每一疊的名稱、位置（圓點中心離地圖左上角）、層數和最上面的 z-index */
    const piles = (page, box) =>
        page.locator(`${box} .gmap`).evaluate((host) => {
            const b = host.getBoundingClientRect();
            return [...host.querySelectorAll('button.pinbtn')].map((el) => {
                const top = el.querySelector('.pin:last-child').getBoundingClientRect();
                return { label: el.getAttribute('aria-label'), x: top.x + top.width / 2 - b.x, y: top.y + top.height / 2 - b.y, layers: el.children.length, z: Number(el.lastElementChild.style.zIndex), current: el.ariaCurrent === 'true' };
            });
        });
    const shape = (list) => JSON.stringify(list.map((p) => [p.label, p.layers, p.z]));
    const zoom = (page) => page.evaluate(() => window.fakeMap.maps[0].getZoom());
    const clicks = (page) => page.evaluate(() => window.fakeMap.mapClicks);

    try {
        // 1. 手機的地圖分頁
        const { ctx, page } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 'phone');
        await page.locator('nav.tabbar button[aria-label="地圖"]').dispatchEvent('click');
        await page.waitForTimeout(900);
        if (!(await page.locator('.mapfill .gmap').count())) {
            console.log('SKIP 這個網站沒有 PUBLIC_GOOGLE_MAPS_KEY，用的是備用地圖');
            return;
        }
        const all = await piles(page, '.mapfill');
        const overlap = all.some((a, i) => all.slice(i + 1).some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 9));
        report('phone overview: places at the same spot are one pile with at most two lower layers', all.length > 1 && all.some((p) => p.layers > 1) && all.every((p) => p.layers <= 3) && !overlap, JSON.stringify(all.map((p) => [p.label, p.layers])));

        // 圓形和數字是同一個元素：畫面上每個圓點中心最上面的東西，就是 z 最大的那個圓點
        const covered = await page.locator('.mapfill .gmap').evaluate((host) => {
            const pins = [...host.querySelectorAll('.pin')].map((el) => {
                const r = el.getBoundingClientRect();
                return { el, x: r.x + r.width / 2, y: r.y + r.height / 2, r: r.width / 2, z: Number(el.style.zIndex) };
            });
            const out = { checked: 0, wrong: 0 };
            // 圓點裡每 3px 檢查一個位置；太靠近任何一個圓周的位置分不出內外，不檢查
            for (const p of pins) for (let x = p.x - p.r; x <= p.x + p.r; x += 3) for (let y = p.y - p.r; y <= p.y + p.r; y += 3) {
                const far = pins.map((q) => Math.hypot(q.x - x, q.y - y) - q.r);
                if (far.some((d) => Math.abs(d) < 1.5)) continue;
                const over = pins.filter((_, i) => far[i] < 0);
                if (!over.length) continue;
                const want = over.reduce((a, q) => (q.z >= a.z ? q : a));
                out.checked++;
                if (document.elementFromPoint(x, y)?.closest('.pin') !== want.el) out.wrong++;
            }
            return out;
        });
        const font = await page.locator('.mapfill .gmap .pin .t').first().evaluate((el) => getComputedStyle(el).fontFamily);
        report('phone overview: an upper pin covers the lower circle and number, in the font of the site', covered.checked > 100 && covered.wrong === 0 && font.includes('M PLUS 2'), JSON.stringify({ covered, font }));
        if (out) await page.locator('.mapfill').screenshot({ path: path.join(out, 'gmap-pins-phone.png') });

        // 2. 平移和縮放：手指從圓點開始
        const cdp = await ctx.newCDPSession(page);
        const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
        const host = await page.locator('.mapfill .gmap').boundingBox();
        const pin = all[0];
        const [px, py] = [host.x + pin.x, host.y + pin.y];
        // 平移時只移動外層，裡面的圓點不能改變
        await page.locator('.mapfill .gmap .pins').evaluate((el) => {
            window.pinChanges = 0;
            new MutationObserver((list) => (window.pinChanges += list.filter((m) => m.target !== el).length)).observe(el, { childList: true, subtree: true, attributes: true });
        });
        await touch('touchStart', [[px, py]]);
        for (let i = 1; i <= 10; i++) await touch('touchMove', [[px + i * 5, py - i * 8]]);
        await touch('touchEnd', []);
        await page.waitForTimeout(300);
        const panned = await piles(page, '.mapfill');
        const follows = all.every((p, i) => Math.abs(panned[i].x - p.x - 50) < 1.5 && Math.abs(panned[i].y - p.y + 80) < 1.5);
        const changes = await page.evaluate(() => {
            const n = window.pinChanges;
            window.pinChanges = 0;
            return n;
        });
        const opened = await page.locator('.mapfocuscard').count();
        report('phone: a drag that starts on a pin moves the map, keeps the piles and opens nothing', follows && shape(panned) === shape(all) && opened === 0 && changes === 0, JSON.stringify({ follows, opened, changes }));

        const z0 = await zoom(page);
        await touch('touchStart', [[px + 50, py - 80], [px + 90, py - 80]]);
        for (let i = 1; i <= 12; i++) await touch('touchMove', [[px + 50, py - 80], [px + 90 + i * 10, py - 80]]);
        await touch('touchEnd', []);
        await page.waitForTimeout(300);
        report('phone: a pinch that starts on a pin zooms the map', (await zoom(page)) > z0 && (await page.locator('.mapfocuscard').count()) === 0, `${z0} → ${await zoom(page)}`);

        // 3. 放大後重新分疊；完全相同的位置仍然是一疊
        await page.evaluate(() => {
            const map = window.fakeMap.maps[0];
            map.setCenter({ lat: 35.7113, lng: 139.7963 });
            map.setZoom(16);
        });
        await page.waitForTimeout(300);
        const near = await piles(page, '.mapfill');
        report('phone: zooming in separates piles, and the same spot stays one pile', near.length > all.length && near.some((p) => p.layers > 1), `${all.length} → ${near.length}`);
        if (out) await page.locator('.mapfill').screenshot({ path: path.join(out, 'gmap-pins-phone-zoom.png') });

        // 4. 第 1 天：點同一疊依序打開每一個地點，地圖不會移動
        await page.locator('.mapdaychips button', { hasText: 'D1' }).click();
        await page.waitForTimeout(500);
        const view = () => page.evaluate(() => JSON.stringify([window.fakeMap.maps[0].getZoom(), window.fakeMap.maps[0].getCenter()]));
        const before = await view();
        const clicked = await clicks(page);
        const names = [];
        for (let i = 0; i < 4; i++) {
            await page.locator(`.mapfill ${PILE}`).first().tap();
            await page.waitForTimeout(200);
            names.push(await page.locator('.mapfocuscard .mfhead strong').innerText());
        }
        const size = Number(new Set(names).size);
        report('phone D1: more taps on a pile open its places in turn', size >= 2 && names[size] === names[0], names.join(' → '));
        report('phone D1: taps on a pin do not reach the map and do not move it', (await clicks(page)) === clicked && (await view()) === before);
        const d1 = await piles(page, '.mapfill');
        const cur = d1.find((p) => p.current);
        report('phone D1: the selected place is above all other pins', !!cur && d1.every((p) => p.z <= cur.z), JSON.stringify(d1.map((p) => [p.label, p.z, p.current])));

        // 變灰的圓點：數字和圓形的對比。沒有選主題時跟著系統，選了主題時不看系統
        const contrast = {};
        for (const [name, system, theme] of [['system dark', 'dark', ''], ['system light', 'light', ''], ['theme dark', 'light', 'dark'], ['theme light', 'dark', 'light']]) {
            await page.emulateMedia({ colorScheme: system });
            contrast[name] = await page.locator('.mapfill .gmap .pin.off:has(.t)').first().evaluate((el, t) => {
                const root = document.documentElement;
                const old = root.dataset.theme;
                if (t) root.dataset.theme = t;
                else delete root.dataset.theme;
                const lum = (color) => {
                    const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
                    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
                };
                const [ink, bg] = [getComputedStyle(el.querySelector('.t')).color, getComputedStyle(el).backgroundColor];
                const [hi, lo] = [lum(ink), lum(bg)].sort((a, b) => b - a);
                const out = { ink, bg, ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100, lightInk: lum(ink) > lum(bg) };
                if (old === undefined) delete root.dataset.theme;
                else root.dataset.theme = old;
                return out;
            }, theme);
        }
        await page.emulateMedia({ colorScheme: 'dark' });
        report('phone D1: the number on a dimmed pin is readable in both themes', Object.entries(contrast).every(([name, c]) => c.ratio >= 4.5 && c.lightInk === name.endsWith('dark')), JSON.stringify(contrast));

        // 4b. 手機 D1 放大到 16：點畫面內未選取的圖釘不改縮放也不改中心
        await page.evaluate(() => {
            const map = window.fakeMap.maps[0];
            map.setCenter({ lat: 35.713, lng: 139.7965 });
            map.setZoom(16);
        });
        await page.waitForTimeout(300);
        const zoomedBox = await page.locator('.mapfill .gmap').boundingBox();
        const zoomedPins = await piles(page, '.mapfill');
        const visibleUnselected = zoomedPins.filter((p) => !p.current && p.x > 20 && p.x < zoomedBox.width - 20 && p.y > 70 && p.y < zoomedBox.height - 180);
        const targetPin = visibleUnselected.find((p) => p.label?.includes('淺草寺') || p.label?.includes('東京晴空塔')) ?? visibleUnselected[0];
        const beforeZoomTap = await view();
        if (targetPin) {
            await page.locator(`.mapfill .gmap button.pinbtn[aria-label=${JSON.stringify(targetPin.label)}]`).tap();
            await page.waitForTimeout(300);
        }
        const afterZoomTap = await view();
        const zoomTapFocus = await page.locator('.mapfocuscard .mfhead strong').innerText();
        report(
            'phone D1: tapping a visible unselected pin while zoomed keeps zoom and center',
            !!targetPin && (await zoom(page)) === 16 && afterZoomTap === beforeZoomTap && zoomTapFocus.includes(targetPin.label.split('，和')[0]),
            JSON.stringify({ target: targetPin?.label, beforeZoomTap, afterZoomTap, zoomTapFocus }),
        );

        // 4c. 維持放大狀態，從地點清單選畫面外的成田機場：縮放維持 16 且平移到畫面內
        const nrtPos = { lat: 35.772, lng: 140.3929 };
        const nrtOutBefore = await page.evaluate((pos) => {
            const b = window.fakeMap.maps[0].getBounds();
            return !!b && !b.contains(pos);
        }, nrtPos);
        await page.locator('.maptools button', { hasText: '地點清單' }).click();
        await page.waitForTimeout(200);
        await page.locator('.stoplist .lr button.hit', { hasText: '成田機場第 2 航廈' }).click();
        await page.waitForTimeout(300);
        const nrtState = await page.evaluate((pos) => {
            const map = window.fakeMap.maps[0];
            const b = map.getBounds();
            return { zoom: map.getZoom(), inside: !!b && b.contains(pos) };
        }, nrtPos);
        const nrtFocus = await page.locator('.mapfocuscard .mfhead strong').innerText();
        report(
            'phone D1: picking an offscreen stop from list keeps zoom 16 and pans it into view',
            nrtOutBefore && nrtState.zoom === 16 && nrtState.inside && nrtFocus.includes('成田機場'),
            JSON.stringify({ nrtOutBefore, nrtState, nrtFocus }),
        );

        // 4d. 從放大狀態切到 D2：重新調整範圍，D2 所有圖釘都在畫面內
        await page.locator('.mapdaychips button', { hasText: 'D2' }).click();
        await page.waitForTimeout(500);
        const d2Coords = [
            { lat: 35.7113, lng: 139.7963 },
            { lat: 35.7156, lng: 139.7745 },
            { lat: 35.7107, lng: 139.7746 },
            { lat: 35.7125, lng: 139.776 },
        ];
        const d2Bounds = await page.evaluate((pts) => {
            const map = window.fakeMap.maps[0];
            const b = map.getBounds();
            return { zoom: map.getZoom(), allInBounds: !!b && pts.every((p) => b.contains(p)) };
        }, d2Coords);
        const d2Host = await page.locator('.mapfill .gmap').boundingBox();
        const d2Pins = await piles(page, '.mapfill');
        const d2AllVisible = d2Pins.length > 0 && d2Pins.every((p) => p.x >= 0 && p.x <= d2Host.width && p.y >= 0 && p.y <= d2Host.height);
        report(
            'phone: switching from zoomed D1 to D2 refits bounds so all D2 pins fit',
            d2Bounds.zoom !== 16 && d2Bounds.allInBounds && d2AllVisible,
            JSON.stringify({ d2Bounds, pins: d2Pins.length, d2AllVisible }),
        );

        // 5. 換分頁、開小地圖：只有一個地圖，離開後沒有留下圖層
        await page.locator('nav.tabbar button[aria-label="行程"]').dispatchEvent('click');
        await page.waitForTimeout(900);
        const left = await page.evaluate(() => [window.fakeMap.overlays.size, window.fakeMap.maps[0].layers.size]);
        await page.locator('.daylist [data-drag-id="sensoji"]').click();
        await page.waitForTimeout(700);
        const mini = await piles(page, '.sheet');
        const state = await page.evaluate(() => [window.fakeMap.maps.length, window.fakeMap.overlays.size]);
        report('phone: the shared map keeps no old pins, and the small map has its own', left.join() === '0,0' && state.join() === '1,1' && mini.filter((p) => p.current).length === 1, JSON.stringify({ left, state, mini: mini.length }));
        await ctx.close();

        // 6. 電腦：滑鼠拖動、滾輪、鍵盤
        const { ctx: dCtx, page: d } = await open({ viewport: { width: 1500, height: 960 } }, 'desktop');
        const box = await d.locator('.pane .gmap').boundingBox();
        const first = await piles(d, '.pane');
        const lone = first.find((p) => p.layers === 1);
        await d.mouse.move(box.x + lone.x, box.y + lone.y);
        await d.mouse.down();
        await d.mouse.move(box.x + lone.x - 60, box.y + lone.y + 40, { steps: 8 });
        await d.mouse.up();
        await d.waitForTimeout(300);
        const dragged = await piles(d, '.pane');
        report('desktop: a mouse drag that starts on a pin moves the map and opens nothing', Math.abs(dragged[0].x - first[0].x + 60) < 1.5 && (await d.locator('.pane .detail').count()) === 0, JSON.stringify([first[0].x, dragged[0].x]));
        const wheel0 = await zoom(d);
        await d.mouse.wheel(0, -100);
        await d.waitForTimeout(300);
        report('desktop: the wheel over a pin zooms the map', (await zoom(d)) === wheel0 + 1, String(await zoom(d)));

        // 圓點在畫面外時，用鍵盤移過去會移動地圖，外框不能捲動
        await d.evaluate(() => window.fakeMap.maps[0].panBy(900, 900));
        await d.locator('.pane .gmap > div').focus();
        await d.keyboard.press('Tab');
        await d.waitForTimeout(300);
        const reveal = await d.evaluate(() => {
            const host = document.querySelector('.pane .gmap');
            const b = host.getBoundingClientRect();
            const p = document.activeElement.getBoundingClientRect();
            let scrolled = 0;
            for (let el = document.activeElement; el && el !== document.body; el = el.parentElement) scrolled += Math.abs(el.scrollLeft) + Math.abs(el.scrollTop);
            return { pin: document.activeElement.matches('.pinbtn'), inside: p.left >= b.left && p.right <= b.right && p.top >= b.top && p.bottom <= b.bottom, scrolled };
        });
        report('desktop: keyboard focus on a pin outside the view moves the map', reveal.pin && reveal.inside && reveal.scrolled === 0, JSON.stringify(reveal));
        const label = await d.evaluate(() => document.activeElement.getAttribute('aria-label'));
        await d.keyboard.press('Enter');
        await d.waitForTimeout(700);
        const detail = await d.locator('.pane .detail').first().innerText();
        report('desktop: Enter opens the focused place', detail.includes(label.split('，和')[0]), label);

        // 6b. 電腦版小地圖（compact）切到同天遠距離行程（sensoji -> nrt）
        if (!detail.includes('淺草寺')) {
            await d.locator('.col [data-drag-id="sensoji"]').click();
            await d.waitForTimeout(700);
        }
        const dNrtPos = { lat: 35.772, lng: 140.3929 };
        const miniBefore = await d.evaluate((pos) => {
            const map = window.fakeMap.maps[0];
            const b = map.getBounds();
            return { zoom: map.getZoom(), nrtOutside: !!b && !b.contains(pos) };
        }, dNrtPos);
        await d.locator('.col [data-drag-id="nrt"]').click();
        await d.waitForTimeout(700);
        const miniAfter = await d.evaluate((pos) => {
            const map = window.fakeMap.maps[0];
            const b = map.getBounds();
            return { zoom: map.getZoom(), nrtInside: !!b && b.contains(pos) };
        }, dNrtPos);
        const miniBox = await d.locator('.pane .gmap').boundingBox();
        const miniPins = await piles(d, '.pane');
        const miniNrtPin = miniPins.find((p) => p.current && p.label?.includes('成田機場'));
        const miniNrtVisible = !!miniNrtPin && miniNrtPin.x >= 0 && miniNrtPin.x <= miniBox.width && miniNrtPin.y >= 0 && miniNrtPin.y <= miniBox.height;
        report(
            'desktop compact map: switching to a distant stop on the same day pans it into view',
            miniBefore.nrtOutside && miniAfter.nrtInside && miniNrtVisible,
            JSON.stringify({ miniBefore, miniAfter, miniNrtPin }),
        );
        await dCtx.close();
    } finally {
        await browser.close();
    }
    if (failed) process.exitCode = 1;
})().catch((e) => {
    console.error('FAIL', e.message);
    process.exit(1);
});
