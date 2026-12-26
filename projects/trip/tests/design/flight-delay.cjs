// 延誤彈窗：電腦按延誤、手機往右滑 → 輸入分鐘數 → 時間軸顯示新時間、後面的行程跟著延後 → 重新打開還在 → 清除後恢復（班機和一般行程）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };
    // 一張卡片裡每一列的時間：原定的時間，有延誤時後面加上新的時間
    const times = (p, id) =>
        p.locator(`[data-drag-id="${id}"]`).first().evaluate((el) =>
            [...el.querySelectorAll('.row')].map((r) => [r.querySelector('.time'), r.querySelector('.w1 .warn')].map((x) => x?.textContent.trim()).filter(Boolean).join('>')).join(' '),
        );
    const wait = (p, id, want) =>
        p.waitForFunction(
            ([i, w]) => {
                const el = document.querySelector(`[data-drag-id="${i}"]`);
                if (!el) return false;
                return [...el.querySelectorAll('.row')].map((r) => [r.querySelector('.time'), r.querySelector('.w1 .warn')].map((x) => x?.textContent.trim()).filter(Boolean).join('>')).join(' ') === w;
            },
            [id, want],
            { timeout: 4000 },
        ).then(() => true, () => false);

    async function run(kind, options) {
        const context = await browser.newContext(options);
        const p = await context.newPage();
        p.setDefaultTimeout(5000);
        p.on('pageerror', (e) => errs.push(kind + ': ' + e.message));
        await offline(p);
        await openTrip(p, `${baseUrl}?layout=${kind}`);
        const field = p.locator('input[aria-label="延誤時間"]:visible');
        const openDay = async (day) => {
            await p.locator('button', { hasText: day }).first().click();
            await p.waitForTimeout(700);
        };
        const cdp = await context.newCDPSession(p);
        const open = async (id) => {
            const card = p.locator(`[data-drag-id="${id}"]`).first();
            await card.scrollIntoViewIfNeeded();
            if (kind === 'desktop') {
                await card.hover();
                await card.locator('[aria-label="延誤行程"]').click();
            } else {
                const b = await card.boundingBox();
                const [x, y] = [b.x + 60, b.y + b.height / 2];
                const send = (type, dx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }] });
                await send('touchStart', 0);
                for (let i = 1; i <= 10; i++) { await send('touchMove', i * 11); await p.waitForTimeout(16); }
                await send('touchEnd', 0);
                await p.waitForTimeout(600);
                await p.locator('.sw.delay:visible').tap();
            }
            await field.waitFor({ timeout: 4000 });
            await p.waitForTimeout(500);
        };
        const save = async (minutes) => {
            await field.fill(minutes);
            await p.locator('[role=dialog] button', { hasText: /^\s*儲存\s*$/ }).click();
            await field.waitFor({ state: 'hidden', timeout: 4000 });
        };

        await p.waitForTimeout(700);
        await openDay('D1');
        await open('nrt');
        report(`${kind}: delay is empty at first`, (await field.inputValue()) === '');
        await save('40');
        report(`${kind}: arrival and customs move by 40 minutes`, await wait(p, 'nrt', '12:00>12:40 13:40'), await times(p, 'nrt'));
        report(`${kind}: next item follows`, (await times(p, 'sensoji')) === '15:03', await times(p, 'sensoji'));
        // 詳情也顯示兩個時間；打開後關掉，再繼續
        if (kind === 'phone') {
            await p.waitForTimeout(500);
            await p.locator('[data-drag-id="nrt"]').first().click();
            await p.waitForTimeout(700);
            report('phone: detail shows both times', (await p.locator('.range:visible').innerText()).replace(/\s+/g, '') === '12:0012:40');
            await p.touchscreen.tap(195, 60);
            await p.waitForTimeout(700);
        }

        // 重新整理後，彈窗的時間仍然和卡片相同；班機不能切換顯示方式，所以時間不是按鈕
        const shownTime = async () => (await p.locator('[role=dialog] .time').innerText()).replace(/\s+/g, '');
        await p.waitForTimeout(500);
        await p.reload();
        await p.locator('[data-drag-id]').first().waitFor();
        await p.waitForTimeout(700);
        await openDay('D1');
        report(`${kind}: flight delay is kept after a reload`, await wait(p, 'nrt', '12:00>12:40 13:40'), await times(p, 'nrt'));
        await open('nrt');
        report(`${kind}: flight dialog shows the same time as the card`, (await shownTime()) === '12:0012:40', await shownTime());
        report(`${kind}: flight time in the dialog is not a button`, (await p.locator('[role=dialog] button.new').count()) === 0);
        await p.locator('[role=dialog] button', { hasText: '清除延誤' }).click();
        await field.waitFor({ state: 'hidden', timeout: 4000 });
        report(`${kind}: clearing restores the times`, await wait(p, 'nrt', '12:00 13:00'), await times(p, 'nrt'));

        await openDay('D2');
        // 彈窗的時間和卡片一起切換；上野公園原本就有 30 分的延誤，所以打開時欄位顯示 30
        await open('ueno');
        report(`${kind}: dialog shows +N like the card, and the minutes`, (await shownTime()) === '09:20+30' && (await field.inputValue()) === '30' && await wait(p, 'ueno', '09:20>+30'), await shownTime());
        await save('40');
        report(`${kind}: editing keeps the +N display`, await wait(p, 'ueno', '09:20>+40'), await times(p, 'ueno'));
        await open('ueno');
        await p.locator('[role=dialog] button.new').click();
        report(`${kind}: dialog and card both switch to the new time`, (await shownTime()) === '09:2010:00' && await wait(p, 'ueno', '09:20>10:00'), await shownTime());
        await save('45');
        report(`${kind}: editing keeps the applied time`, await wait(p, 'ueno', '09:20>10:05'), await times(p, 'ueno'));
        await open('ueno');
        await p.locator('[role=dialog] button', { hasText: '清除延誤' }).click();
        await field.waitFor({ state: 'hidden', timeout: 4000 });
        await open('ueno');
        await save('20');
        report(`${kind}: a new delay applies at once`, await wait(p, 'ueno', '09:20>09:40'), await times(p, 'ueno'));
        // 底線：可以按的時間才有。電腦滑過時出現，手機一直顯示；班機延誤後的時間不能按，交通時間點了是打開詳情
        const line = (loc) => loc.evaluate((el) => getComputedStyle(el).textDecorationLine);
        const toggle = p.locator('[data-drag-id="ueno"] .warn').first();
        await p.mouse.move(2, 2);
        const idle = await line(toggle);
        if (kind === 'desktop') await toggle.hover();
        report(`${kind}: toggle times are underlined`, idle === (kind === 'phone' ? 'underline' : 'none') && (await line(toggle)) === 'underline', idle);
        const travel = p.locator('.travel.can .total').first();
        if (kind === 'desktop') await travel.hover();
        report(`${kind}: travel time has no underline`, (await line(travel)) === 'none');
        if (kind === 'phone') {
            // 往右滑到底：放開才打開；滑回來或沒滑到門檻不打開
            const card = p.locator('[data-drag-id="ueno"]').first();
            await card.scrollIntoViewIfNeeded();
            const drag = async (path, shot) => {
                const b = await card.boundingBox();
                const [x, y] = [b.x + 20, b.y + b.height / 2];
                const send = (type, dx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }] });
                await send('touchStart', 0);
                let at = 0;
                for (const to of path) {
                    const from = at;
                    for (let i = 1; i <= 12; i++) { at = from + ((to - from) * i) / 12; await send('touchMove', at); await p.waitForTimeout(16); }
                    await p.waitForTimeout(500);
                }
                const box = await p.locator('.sw.delay .swi:visible').first().boundingBox();
                if (shot && process.argv[3]) await p.screenshot({ path: `${process.argv[3]}/${shot}.png` });
                const before = await field.count();
                await send('touchEnd', 0);
                await p.waitForTimeout(700);
                return { before, after: await field.count(), label: Math.round(box.x), card: Math.round((await card.boundingBox()).x - b.x) };
            };
            const part = await drag([200], 'swipe-part');
            report('phone: a partial right swipe only opens the button', part.after === 0 && part.card === 72 && part.label < 60, JSON.stringify(part));
            await card.tap({ position: { x: 250, y: 20 } });
            await p.waitForTimeout(500);
            const back = await drag([300, 150]);
            report('phone: swiping back cancels it', back.after === 0 && back.label < 60, JSON.stringify(back));
            await card.tap({ position: { x: 250, y: 20 } });
            await p.waitForTimeout(500);
            const all = await drag([300], 'swipe-full');
            report('phone: a full right swipe opens the dialog on release', all.before === 0 && all.after === 1 && all.card === 0 && all.label > 200, JSON.stringify(all));
            await p.locator('[role=dialog] button', { hasText: '取消' }).click();
            await field.waitFor({ state: 'hidden', timeout: 4000 });
        }
        report(`${kind}: booked item has no delay action`, (await p.locator('[data-drag-id="lunch"]').first().locator('xpath=..').locator('[aria-label="延誤行程"]').count()) === 0);
        await openDay('D5');
        // 延誤不多時，到機場那一列仍然會晚到（+N）：儲存班機的延誤不會切換它的顯示方式
        await open('flight');
        await save('10');
        report(`${kind}: a flight delay keeps the +N of the airport row`, await wait(p, 'flight', '08:40>+5 11:00>11:10'), await times(p, 'flight'));
        await open('flight');
        await save('12');
        report(`${kind}: editing the flight delay keeps it too`, await wait(p, 'flight', '08:42>+3 11:00>11:12'), await times(p, 'flight'));
        await open('flight');
        await save('90');
        report(`${kind}: departure delay moves the airport time too`, await wait(p, 'flight', '10:00 11:00>12:30'), await times(p, 'flight'));
        report(`${kind}: delayed flight time has no underline`, (await line(p.locator('[data-drag-id="flight"] .warn').first())) === 'none');
        // 電腦的總覽欄位窄，不放延誤按鈕：點卡片中間是打開行程資訊
        if (kind === 'desktop') {
            await openDay('總覽');
            await p.locator('[data-drag-id="sensoji"]').first().click();
            await p.waitForTimeout(700);
            report('desktop: overview has no delay action', (await p.locator('[aria-label="延誤行程"]').count()) === 0);
            report('desktop: clicking the middle of an overview card opens the detail', (await p.locator('.detail:visible').count()) > 0);
        }
        await context.close();
    }

    try {
        await Promise.all([
            run('desktop', { viewport: { width: 1500, height: 960 } }),
            run('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
        ]);
    } catch (e) {
        report('no exception', false, e.message);
    }
    report('no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
