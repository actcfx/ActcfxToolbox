// 手機底部面板裡的刪除按鈕：整顆都看得到才有作用。被浮動的按鈕蓋住一部分或被面板的上緣切掉時，點了只捲到看得到的地方；
// 捲到底時離浮動的按鈕至少 8px；浮動的玻璃整塊都接住點擊。一般的高度和 Safari 有上下工具列時的高度（660px）
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');
const openTrip = require('./lib/open.cjs');

(async () => {
    const base = process.argv[2];
    const out = process.argv[3];
    const browser = await chromium.launch();
    let failed = 0;
    const report = (n, ok, x) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + n + (x === undefined ? '' : '  ' + JSON.stringify(x)));
    };

    const check = async (height) => {
        const errs = [];
        const ctx = await browser.newContext({ viewport: { width: 390, height }, isMobile: true, hasTouch: true });
        await offline(ctx);
        const p = await ctx.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(e.message));
        const wait = (ms = 600) => p.waitForTimeout(ms);
        const dialog = p.locator('[role="dialog"][aria-label^="刪除"]');
        const asked = async () => {
            await wait(500);
            return dialog.count();
        };
        const cancel = async () => {
            await dialog.getByRole('button', { name: '取消', exact: true }).tap();
            await dialog.waitFor({ state: 'detached' });
        };
        const body = p.locator('.sheet > .body');
        const plate = () => p.locator('.sheet .fa > *').first().boundingBox();

        /** 一個在捲動內容裡的刪除按鈕：下面被蓋住、上面被切掉、捲到底 */
        const button = async (name, del, last = true) => {
            const label = `${height}px, ${name}`;
            const place = async (y) => {
                // 讓按鈕的上緣在 y；內容不夠長時捲到最多
                const now = await del.boundingBox();
                await body.evaluate((e, by) => e.scrollBy({ top: by, behavior: 'instant' }), now.y - y);
                await wait(150);
                return del.boundingBox();
            };
            // 找到按鈕裡沒有被蓋住的一點來點
            const tapVisible = async () => {
                const at = await del.evaluate((e) => {
                    const r = e.getBoundingClientRect();
                    for (let y = r.top + 2; y < r.bottom - 1; y += 2) for (let x = r.left + 4; x < r.right - 3; x += 4) if (e.contains(document.elementFromPoint(x, y))) return { x, y };
                    return null;
                });
                if (at) await p.touchscreen.tap(at.x, at.y);
                return at;
            };
            const g = await plate();
            const room = await body.evaluate((e) => e.scrollHeight - e.clientHeight);

            // 捲到底：表單最後的按鈕
            if (last) {
                await body.evaluate((e) => e.scrollTo({ top: e.scrollHeight, behavior: 'instant' }));
                await wait(150);
                const end = await del.boundingBox();
                report(`${label}: at the end the button is above the plate`, g.y - (end.y + end.height) >= 8, { distance: Math.round((g.y - end.y - end.height) * 10) / 10, room });
                if (out) await p.screenshot({ path: `${out}/danger-${height}-${name}-end.png` });
            }

            // 被玻璃蓋住下半部
            if (room > 40) {
                const half = await place(g.y - 20);
                const wide = half.x + half.width > g.x;
                const covered = half.y + half.height > g.y;
                if (covered) {
                    const at = await tapVisible();
                    const first = await asked();
                    const after = await del.boundingBox();
                    // 沒有和玻璃左右重疊時，按鈕全部看得到，直接有作用
                    if (wide) {
                        report(`${label}: partly under the plate: the tap only scrolls`, !!at && first === 0 && after.y + after.height <= g.y, { half, after });
                        await tapVisible();
                        report(`${label}: the next tap asks`, (await asked()) === 1);
                    } else report(`${label}: beside the plate: the tap asks`, first === 1, { half, plate: g });
                    await cancel();
                    await wait(300);
                } else report(`${label}: the form is too short to go under the plate`, true, { half });

                // 被面板的上緣切掉
                const top = (await body.boundingBox()).y;
                const cut = await place(top - 10);
                if (cut.y < top) {
                    const at = await tapVisible();
                    const first = await asked();
                    const after = await del.boundingBox();
                    report(`${label}: cut by the top: the tap only scrolls`, !!at && first === 0 && after.y >= top, { cut, after });
                }
            }
            await del.scrollIntoViewIfNeeded();
        };

        /** 玻璃的邊和兩個按鈕中間都不會點到後面 */
        const takesTaps = async (name) => {
            const g = await plate();
            const hit = await p.evaluate(
                ({ x, y, width, height }) => {
                    const fa = document.querySelector('.sheet .fa');
                    const misses = [];
                    for (let i = 0; i <= 20; i++) for (const t of [0.04, 0.5, 0.96]) {
                        const [px, py] = [x + 8 + ((width - 16) * i) / 20, y + height * t];
                        if (!fa.contains(document.elementFromPoint(px, py))) misses.push([Math.round(px), Math.round(py)]);
                    }
                    return misses;
                },
                g,
            );
            report(`${height}px, ${name}: the whole plate takes the taps`, hit.length === 0, hit);
        };

        try {
            await openTrip(p, `${base}?layout=phone`);
            await wait();

            // 行程的編輯表單（長）
            await p.locator('.daylist .group', { hasText: '淺草寺' }).first().locator('.name').first().tap();
            await wait();
            await p.locator('.sheet .fa button[aria-label="編輯"]').tap();
            await wait();
            await takesTaps('item');
            await button('item', body.getByRole('button', { name: '刪除行程', exact: true }));

            // 打開的子行程：刪除在表單的中間，上面和下面都可能被蓋住
            const box = p.locator('.sheet .partbox').nth(1);
            await box.scrollIntoViewIfNeeded();
            await box.locator('.name').tap();
            await wait();
            await button('sub-item', box.locator('[aria-label="刪除子行程"]'), false);
            await box.getByRole('button', { name: '完成', exact: true }).tap();
            await wait();

            // 用鍵盤移到按鈕：捲出來，Enter 有作用
            const del = body.getByRole('button', { name: '刪除行程', exact: true });
            await body.evaluate((e) => e.scrollTo({ top: 0, behavior: 'instant' }));
            await del.evaluate((e) => {
                const all = [...document.querySelectorAll('.sheet button, .sheet input, .sheet textarea')].filter((x) => x.offsetParent);
                all[all.indexOf(e) - 1].focus({ preventScroll: true });
            });
            await p.keyboard.press('Tab');
            await wait(700);
            const g = await plate();
            const at = await del.boundingBox();
            const focus = await del.evaluate((e) => e === document.activeElement);
            await p.keyboard.press('Enter');
            report(`${height}px, item: the keyboard focus scrolls the button above the plate, Enter asks`, focus && at.y + at.height <= g.y && (await asked()) === 1, { at, plate: g.y });
            await cancel();

            // 鍵盤打開時（模擬看得到的範圍變小）：捲到底仍然在按鈕上面
            await p.evaluate((h) => {
                Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => h });
                window.visualViewport.dispatchEvent(new Event('resize'));
            }, height - 300);
            await wait(400);
            await body.evaluate((e) => e.scrollTo({ top: e.scrollHeight, behavior: 'instant' }));
            await wait(200);
            const kb = { button: await del.boundingBox(), plate: await plate() };
            report(`${height}px, item: above the plate with the keyboard open`, kb.plate.y + kb.plate.height <= height - 300 && kb.plate.y - kb.button.y - kb.button.height >= 8, { plate: kb.plate.y, bottom: kb.button.y + kb.button.height });
            await p.evaluate(() => {
                delete window.visualViewport.height;
                window.visualViewport.dispatchEvent(new Event('resize'));
            });
            await wait(300);
            await p.locator('.sheet .fa').getByRole('button', { name: '取消', exact: true }).tap();
            await wait();
            await p.keyboard.press('Escape');
            if (await p.locator('.sheet').count()) await p.locator('.sheet .fa button[aria-label="關閉"]').tap();
            await p.locator('.sheet').waitFor({ state: 'detached' });
            await wait(300);

            // 帳目、還錢紀錄（短）、成員
            await p.locator('nav.tabbar button[aria-label="分帳"]').dispatchEvent('click');
            await wait();
            await p.locator('.day .lr .hit').first().tap();
            await wait();
            await takesTaps('expense');
            await button('expense', body.getByRole('button', { name: '刪除帳目', exact: true }));
            await p.locator('.sheet .fa').getByRole('button', { name: '取消', exact: true }).tap();
            await p.locator('.sheet').waitFor({ state: 'detached' });

            await p.locator('.settle section', { has: p.getByRole('heading', { name: '還錢紀錄', exact: true }) }).locator('.hit').first().tap();
            await wait();
            await button('record', body.getByRole('button', { name: '取消還錢', exact: true }));
            await p.locator('.sheet .fa button[aria-label="關閉"]').tap();
            await p.locator('.sheet').waitFor({ state: 'detached' });

            // 分帳設定沒有浮動的按鈕，只看上緣
            await p.locator('.splitwrap button[aria-label="分帳設定"]').tap();
            await wait();
            await p.locator('.sheet .members button').first().tap();
            await wait(400);
            const member = body.getByRole('button', { name: '刪除', exact: true });
            await member.scrollIntoViewIfNeeded();
            const top = (await body.boundingBox()).y;
            const now = await member.boundingBox();
            await body.evaluate((e, by) => e.scrollBy({ top: by, behavior: 'instant' }), now.y - (top - 16));
            await wait(200);
            const cut = await member.boundingBox();
            if (cut.y < top) {
                await p.touchscreen.tap(cut.x + cut.width / 2, cut.y + cut.height - 6);
                await wait(500);
                report(`${height}px, member: cut by the top: the tap only scrolls`, (await p.locator('.sheet [role="alert"]').count()) === 0 && (await asked()) === 0 && (await member.boundingBox()).y >= top, { cut });
            } else report(`${height}px, member: the button is always complete`, true, { cut, top });
        } catch (e) {
            report(`${height}px: no exception`, false, e.message.slice(0, 700));
            if (out) await p.screenshot({ path: `${out}/danger-${height}-error.png` }).catch(() => {});
        }
        report(`${height}px: no page errors`, errs.length === 0, errs);
        await ctx.close();
    };

    await check(844);
    await check(660);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
