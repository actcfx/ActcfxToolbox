// 手機版的浮動按鈕和詳細畫面裡的子行程／備案
//   1. 每一頁的新增按鈕都在右下角同一個位置，捲到底時不蓋住最後一張卡片。只有一個按鈕時沒有玻璃，按鈕自己有陰影
//   2. 選單往上打開；切換分頁時按鈕跟著頁面滑動；拖移時按鈕讓開；唯讀時沒有按鈕
//   3. 每一種詳細畫面和表單的按鈕都在底部彈窗的同一個位置，鍵盤打開時在鍵盤上面，也不蓋住正在輸入的欄位
//   4. 子行程和備案：檢視時是清單，編輯時是沒有陰影的卡片，右邊有筆；點頂列分類以外的地方會收起
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');
const confirmDelete = require('./lib/confirm.cjs');
const [W, H] = [390, 844];
const VISIBLE = H - 336;

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    let failed = 0;
    const errs = [];
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };
    const device = async () => {
        const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(e.message));
        return p;
    };
    const p = await device();
    const wait = (ms = 900) => p.waitForTimeout(ms);
    const tab = async (label) => {
        await p.locator(`nav.tabbar button[aria-label="${label}"]`).dispatchEvent('click');
        await wait();
    };
    const fa = (name) => p.locator('.fa').getByRole('button', { name, exact: true });
    const tapFa = async (name) => {
        await fa(name).tap();
        await wait();
    };
    // 每個按鈕離畫面右邊和下緣的距離、中心點有沒有被蓋住；底色：主要的按鈕不透明，次要的透明。兩個以上時在有模糊和陰影的玻璃上，四邊離玻璃 4px；只有一個時沒有玻璃
    const floats = () =>
        p.evaluate(() =>
            [...document.querySelectorAll('.fa button')].map((b) => {
                const r = b.getBoundingClientRect();
                const cs = getComputedStyle(b);
                const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
                c.fillStyle = cs.backgroundColor;
                c.fillRect(0, 0, 1, 1);
                const alpha = c.getImageData(0, 0, 1, 1).data[3];
                const plate = b.closest('.fa > .glass');
                const g = plate?.getBoundingClientRect();
                const gs = plate && getComputedStyle(plate);
                return {
                    text: b.getAttribute('aria-label') ?? b.textContent.trim(),
                    icon: !b.textContent.trim(),
                    size: Math.round(r.height),
                    right: Math.round(document.documentElement.clientWidth - r.right),
                    bottom: Math.round(innerHeight - r.bottom),
                    surface: b === b.parentElement.lastElementChild ? alpha === 255 : alpha === 0,
                    glass: !!plate && (gs.backdropFilter || gs.webkitBackdropFilter || '').includes('blur') && gs.boxShadow !== 'none' && Math.round(g.bottom - r.bottom) === 4 && Math.round(r.top - g.top) === 4,
                    bare: !!plate && !(gs.backdropFilter || gs.webkitBackdropFilter || '').includes('blur') && gs.boxShadow === 'none' && /, 0\)$/.test(gs.backgroundColor) && cs.boxShadow !== 'none',
                    onTop: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
                };
            }),
        );
    // 最後一個按鈕是主要動作。看得到的邊離畫面 16px：玻璃的邊（按鈕再往內 4px），或唯一的按鈕自己的邊
    const placed = (list, texts, bottom) => {
        const inset = list.length > 1 ? 4 : 0;
        return list.map((b) => b.text).join() === texts && list.every((b) => b.surface && (inset ? b.glass : b.bare) && b.onTop && b.size === 44 && b.bottom === bottom + inset) && list.at(-1).right === 16 + inset;
    };

    try {
        // 首頁有旅程時：沒有分頁列，離下緣 16px
        await openTrip(p, baseUrl + '?layout=phone');
        await wait();
        await p.goto(baseUrl + '?layout=phone');
        await p.locator('.home .lr').first().waitFor();
        await wait();
        const home = await floats();
        report('home: 新旅程 is at the bottom right', placed(home, '＋ 新旅程', 16), home);
        await openTrip(p, baseUrl + '?layout=phone');
        await wait();

        // 行程的一天和景點：分頁列上面的同一個位置
        const tabbar = await p.locator('nav.tabbar').evaluate((e) => Math.round(innerHeight - e.getBoundingClientRect().top));
        const day = await floats();
        const above = day.at(-1)?.bottom;
        report('day: 加入行程 is at the bottom right, above the tab bar', placed(day, '＋ 加入行程', above) && above > tabbar && above - tabbar <= 24, { day, tabbar });
        report('day: the heading has no button', (await p.locator('.dayhead button').count()) === 0);
        const endGap = (cards) =>
            p.evaluate(async (cards) => {
                scrollTo(0, 1e6);
                await new Promise((r) => setTimeout(r, 300));
                const btn = document.querySelector('.fa button').getBoundingClientRect();
                const last = Math.max(...[...document.querySelectorAll(cards)].map((e) => e.getBoundingClientRect().bottom));
                return { scrolled: scrollY > 0, gap: Math.round(btn.top - last), bottom: Math.round(innerHeight - btn.bottom) };
            }, cards);
        const dayEnd = await endGap('.daylist .card');
        report('day: at the scroll end, the button is below the last card and did not move', dayEnd.scrolled && dayEnd.gap >= 0 && dayEnd.bottom === above, dayEnd);

        await fa('＋ 加入行程').tap();
        await wait(500);
        const menu = await p.evaluate(() => {
            const m = document.querySelector('[role="menu"]').getBoundingClientRect();
            return { top: Math.round(m.top), gap: Math.round(document.querySelector('.fa button').getBoundingClientRect().top - m.bottom) };
        });
        report('day: the menu opens upward', menu.top > 0 && menu.gap >= 0, menu);
        await p.keyboard.press('Escape');
        await wait(400);
        report('day: Escape closes the menu and returns the focus', (await p.locator('[role="menu"]').count()) === 0 && (await fa('＋ 加入行程').evaluate((e) => e === document.activeElement)));

        // 切換分頁：滑動時每個按鈕和自己的頁面一起移動，結束時只剩一個
        const slide = await p.evaluate(async () => {
            scrollTo(0, 0);
            document.querySelector('nav.tabbar button[aria-label="景點"]').click();
            const seen = [];
            for (let i = 0; i < 40; i++) {
                await new Promise(requestAnimationFrame);
                seen.push([...document.querySelectorAll('.fa button')].map((b) => ({ text: b.textContent.trim(), x: Math.round(b.getBoundingClientRect().right), y: Math.round(b.getBoundingClientRect().bottom) })));
            }
            return seen;
        });
        await wait();
        const ys = [...new Set(slide.flat().map((b) => b.y))];
        const twice = slide.some((f) => new Set(f.map((b) => b.text)).size !== f.length);
        const moved = new Set(slide.flat().map((b) => b.x)).size > 3;
        report('tab change: the buttons slide sideways with the pages, at one height', !twice && moved && ys.length === 1 && ys[0] === H - above, { ys, twice, moved });
        const pool = await floats();
        report('pool: 新增地點 is at the same place', placed(pool, '＋ 新增地點', above), pool);
        const poolEnd = await endGap('.poolpage .card, .tripcontent .card');
        report('pool: at the scroll end, the button is below the last card and did not move', poolEnd.scrolled && poolEnd.gap >= 0 && poolEnd.bottom === above, poolEnd);

        await tab('行程');
        await p.locator('nav.dates button', { hasText: '總覽' }).tap();
        await wait();
        const overview = await p.evaluate(() => ({ floating: document.querySelectorAll('.fa').length, days: document.querySelectorAll('.dayhead').length, buttons: [...document.querySelectorAll('.dayhead button')].filter((b) => b.textContent.includes('加入行程')).length }));
        report('overview: one button per day, no floating button', overview.floating === 0 && overview.days > 1 && overview.buttons === overview.days, overview);
        await p.locator('nav.dates button', { hasText: 'D1' }).tap();
        await wait();

        // 長按拖移：按鈕淡出，放下後回來
        const cdp = await p.context().newCDPSession(p);
        const card = await p.locator('.daylist [data-drag-id="sensoji"]').boundingBox();
        const [x, y] = [card.x + 60, card.y + 20];
        const touch = (type, dy = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }] });
        await touch('touchStart');
        await wait(600);
        for (let i = 1; i <= 6; i++) {
            await touch('touchMove', i * 6);
            await wait(30);
        }
        await wait(400);
        const state = () => p.evaluate(() => ({ dragging: 'dragging' in document.documentElement.dataset, opacity: getComputedStyle(document.querySelector('.fa')).opacity, events: getComputedStyle(document.querySelector('.fa button')).pointerEvents }));
        const during = await state();
        await touch('touchEnd');
        await wait();
        const rest = await state();
        report('drag: the button is hidden and comes back', during.dragging && during.opacity === '0' && during.events === 'none' && !rest.dragging && rest.opacity === '1' && rest.events !== 'none', { during, rest });

        // 每一種詳細畫面和表單的按鈕位置相同
        const sheet = async (name, texts) => {
            const list = (await floats()).filter((b) => !b.text.startsWith('＋ 加入') && !b.text.startsWith('＋ 新增地點'));
            const inside = await p.locator('.sheet .fa button').count();
            report(`${name}: ${texts} at the bottom right of the sheet`, inside === list.length && placed(list, texts, 16), list);
        };
        for (const [item, name] of [['行程', 'new item'], ['交通班次', 'new transit'], ['飯店', 'new hotel']]) {
            await fa('＋ 加入行程').tap();
            await wait(400);
            await p.getByRole('menuitem', { name: item }).tap();
            await wait();
            await sheet(name, '取消,加入');
            await tapFa('取消');
        }
        await p.locator('.travel').first().tap();
        await wait();
        await sheet('travel', '關閉,編輯');
        await tapFa('編輯');
        await sheet('travel edit', '取消,儲存');
        await tapFa('取消');
        await tapFa('關閉');
        report('travel: 關閉 closes the sheet', (await p.locator('.sheet').count()) === 0);

        await p.locator('.daylist [data-drag-id="sensoji"]').tap();
        await wait();
        await sheet('detail', '關閉,編輯');

        // 檢視：純清單，文字和區塊標題的左邊對齊，不能點
        const plain = await p.evaluate(() => {
            const rows = [...document.querySelectorAll('.sheet .partbox .row')];
            const clear = (e) => /, 0\)$|transparent/.test(getComputedStyle(e).backgroundColor);
            const bare = rows.every((r) => {
                for (let e = r; e && !e.matches('.cards'); e = e.parentElement) if (!clear(e) || getComputedStyle(e).boxShadow !== 'none') return false;
                return true;
            });
            return { n: rows.length, bare, tappable: rows.filter((r) => r.matches('button, [role="button"], [tabindex]') || getComputedStyle(r).cursor === 'pointer').length, x: rows.map((r) => Math.round(r.querySelector('.name').getBoundingClientRect().x)) };
        });
        report('parts, view: no background, no shadow, not tappable', plain.n >= 2 && plain.bare && plain.tappable === 0, plain);

        await tapFa('編輯');
        await sheet('detail edit', '取消,儲存');
        const cards = await p.evaluate(() => {
            const boxes = [...document.querySelectorAll('.sheet .partbox')];
            return {
                n: boxes.length,
                filled: boxes.every((b) => !/, 0\)$/.test(getComputedStyle(b).backgroundColor)),
                shadows: boxes.flatMap((b) => [b, ...b.querySelectorAll('*')]).filter((e) => getComputedStyle(e).boxShadow !== 'none').length,
                pens: boxes.filter((b) => b.querySelector('.pen button')).length,
                x: boxes.map((b) => Math.round(b.querySelector('.name').getBoundingClientRect().x)),
            };
        });
        report('parts, edit: cards without shadow, each with a pencil', cards.n === plain.n && cards.filled && cards.shadows === 0 && cards.pens === cards.n, cards);
        report('parts: the text keeps its place when the edit starts', JSON.stringify(cards.x) === JSON.stringify(plain.x), { view: plain.x, edit: cards.x });

        const box = p.locator('.sheet .partbox').first();
        const opened = () => box.locator('.part').count();
        await box.scrollIntoViewIfNeeded();
        await box.locator('.name').tap();
        await wait();
        report('parts: a tap on the card opens the fields', (await opened()) === 1 && (await box.getByRole('button', { name: '完成', exact: true }).count()) === 1);
        const spot = async (sel) => {
            const r = await box.locator(sel).boundingBox();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2, right: r.x + r.width, left: r.x };
        };
        const cat = await spot('.cat button');
        const trash = await spot('.partacts .top button');
        await p.touchscreen.tap(cat.x, cat.y);
        await wait(500);
        const picker = await p.locator('[role="listbox"]').count();
        await p.keyboard.press('Escape');
        await wait(500);
        report('parts: a tap on the tag opens the list, not the card', picker === 1 && (await opened()) === 1 && (await p.locator('.sheet').count()) === 1, { picker });
        await p.touchscreen.tap((cat.right + trash.left) / 2, cat.y);
        await wait();
        report('parts: a tap on the empty part of the top row closes the card', (await opened()) === 0);
        await box.locator('.pen button').tap();
        await wait();
        const byPen = await opened();
        await box.getByRole('button', { name: '完成', exact: true }).focus();
        await p.keyboard.press('Enter');
        await wait();
        report('parts: the pencil opens the card, Enter on 完成 closes it', byPen === 1 && (await opened()) === 0, { byPen });
        const count = await p.locator('.sheet .partbox').count();
        await box.locator('.name').tap();
        await wait();
        await box.locator('.partacts .top button').tap();
        await confirmDelete(p);
        await wait();
        report('parts: the trash deletes after the question', (await p.locator('.sheet .partbox').count()) === count - 1);

        // 鍵盤打開：按鈕在鍵盤上面，每一個欄位都在按鈕上面
        await p.evaluate((h) => {
            Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => h });
            window.visualViewport.dispatchEvent(new Event('resize'));
        }, VISIBLE);
        const fields = p.locator('.sheet').locator('input:visible:not([type=checkbox]):not([type=radio]), textarea:visible');
        const bad = [];
        const n = await fields.count();
        for (let i = 0; i < n; i++) {
            await fields.nth(i).evaluate((el) => el.focus({ preventScroll: true }));
            await wait(750);
            const q = await p.evaluate(() => {
                const btns = [...document.querySelectorAll('.sheet .fa button')].map((b) => b.getBoundingClientRect());
                const f = document.activeElement.getBoundingClientRect();
                return { label: document.activeElement.getAttribute('aria-label'), field: Math.round(f.bottom), top: Math.round(btns[0].top), bottom: Math.round(btns[0].bottom) };
            });
            if (q.bottom > VISIBLE - 8 || q.field > q.top) bad.push(q);
        }
        report('keyboard: the buttons are above the keyboard, each field is above the buttons', n > 3 && !bad.length, { n, bad });
        await p.context().close();

        // 唯讀連結：沒有新增按鈕
        const Y = await import('yjs');
        const doc = new Y.Doc();
        const root = doc.getMap('trip');
        root.set('schemaVersion', 2);
        root.set('trip', new Y.Map(Object.entries({ title: '唯讀', start: '2027-03-01', end: '2027-03-01', timezone: 'Asia/Tokyo', currency: 'JPY' })));
        root.set('days', Y.Array.from([new Y.Map([['date', '2027-03-01'], ['items', new Y.Array()]])]));
        const state2 = Buffer.from(Y.encodeStateAsUpdate(doc));
        const ro = await device();
        await ro.context().route('**/trip/api/room/viewonly1234**', (route) =>
            new URL(route.request().url()).pathname.endsWith('/state')
                ? route.fulfill({ status: 200, contentType: 'application/octet-stream', body: state2 })
                : route.fulfill({ status: 200, contentType: 'application/json', body: '{"role":"view"}' }),
        );
        await ro.context().routeWebSocket(/\/trip\/api\/room\//, () => {});
        await ro.goto(`${baseUrl}?layout=phone#/k/viewonly1234.viewsecret1234567890`);
        await ro.locator('nav.tabbar').waitFor();
        await ro.waitForTimeout(900);
        const counts = [];
        for (const label of ['行程', '景點']) {
            await ro.locator(`nav.tabbar button[aria-label="${label}"]`).dispatchEvent('click');
            await ro.waitForTimeout(900);
            counts.push(await ro.locator('.fa').count());
        }
        report('read-only: no floating button', counts.join() === '0,0', counts);
    } catch (e) {
        report('no exception', false, e.message.slice(0, 600));
    }
    report('no page errors', errs.length === 0, errs);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
