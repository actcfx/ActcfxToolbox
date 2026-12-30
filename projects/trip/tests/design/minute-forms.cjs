// 原地編輯的分鐘輸入錯誤：不能儲存、游標移到有錯的欄位而且看得到、原本的值還在；改正後可以儲存。行程和子行程，電腦和手機（其他欄位的規則在 minute-errors.test.ts）
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra) => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra === undefined ? '' : '  ' + JSON.stringify(extra)));
    };

    async function run(kind, options) {
        const context = await browser.newContext(options);
        const p = await context.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(kind + ': ' + e.message));
        await offline(p);
        await openTrip(p, `${baseUrl}?layout=${kind}`);
        const wait = (ms = 700) => p.waitForTimeout(ms);
        await wait();
        const detail = p.locator('.detail:visible').last();
        const detailBtn = (label) => kind === 'phone' ? p.locator('.sheet .fa').getByRole('button', { name: label, exact: true }) : detail.locator(`.closebar button[aria-label="${label}"], .editbar button[aria-label="${label}"]`);
        const field = (label, i = 0) => detail.locator(`input[aria-label="${label}"]`).nth(i);
        const save = async () => {
            await detailBtn('儲存').click();
            await wait(400);
        };
        const wrong = async (loc, text) => {
            await loc.click();
            await p.keyboard.press('Control+a');
            await p.keyboard.type(text);
            await loc.blur();
        };
        // 游標在欄位裡，而且欄位和下面的訊息都看得到，沒有被地圖／標題列蓋住
        const focusedInView = (loc) =>
            loc.evaluate((el) => {
                const box = el.closest('.tf');
                const seen = (node) => {
                    const r = node.getBoundingClientRect();
                    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                    return !!top && (node === top || node.contains(top) || box.contains(top));
                };
                return [document.activeElement === el, seen(el), seen(box.querySelector('.hint'))];
            });
        const openDetail = async () => {
            await p.locator('button', { hasText: 'D1' }).first().click();
            await wait();
            await p.locator('[data-drag-id="sensoji"] .name:visible').last().click();
            await wait(900);
        };
        const openEditor = async () => {
            await detailBtn('編輯').click();
            await p.locator('.detail.editing:visible').waitFor();
            await wait(400);
        };

        await openDetail();
        await openEditor();
        for (const [bad, message] of [['a', '請輸入數字'], ['-5', '不可小於 0'], ['1.5', '請輸入整數']]) {
            await wrong(field('停留時間'), bad);
            // 先捲到最下面，確認會捲回有錯的欄位
            await detail.locator('button', { hasText: '刪除行程' }).scrollIntoViewIfNeeded();
            await save();
            const got = [await p.locator('.detail.editing:visible').count(), await field('停留時間').inputValue(), (await detail.locator('.hint').first().innerText()).trim(), await focusedInView(field('停留時間'))];
            report(`${kind}: 停留時間 ${bad} is not saved, the field is focused and visible`, JSON.stringify(got) === JSON.stringify([1, bad, message, [true, true, true]]), got);
        }
        await p.keyboard.press('Control+a');
        await p.keyboard.press('Backspace');
        await field('停留時間').blur();
        report(`${kind}: deleting the wrong text restores the value`, (await field('停留時間').inputValue()) === '90', await field('停留時間').inputValue());

        // 已經填結束時間：停留時間輸入 1.5，結束時間還在
        await field('結束時間').click();
        await p.keyboard.press('Control+a');
        await p.keyboard.type('1700');
        await field('結束時間').blur();
        await wrong(field('停留時間'), '1.5');
        report(`${kind}: a wrong stay keeps the end time`, (await field('停留時間').inputValue()) === '1.5' && (await field('結束時間').inputValue()) === '17:00', await field('結束時間').inputValue());
        await wrong(field('停留時間'), '75');
        report(`${kind}: a correct stay replaces the end time`, (await field('結束時間').inputValue()) === '', await field('結束時間').inputValue());

        // 子行程：收合時有錯，按儲存會自動展開並 focus 有錯的欄位
        const firstSub = detail.locator('[data-edit-part^="subs:"]').first();
        await firstSub.locator('.card').click();
        await wait(350);
        const subStay = firstSub.locator('input[aria-label="停留時間"]');
        await wrong(subStay, 'a');
        await firstSub.locator('button[aria-label="完成"]').click();
        await wait(300);
        await save();
        const stayed = [await p.locator('.detail.editing:visible').count(), await firstSub.locator('.part').count(), await focusedInView(firstSub.locator('input[aria-label="停留時間"]'))];
        report(`${kind}: save auto-opens collapsed sub item with a wrong number`, stayed[0] === 1 && stayed[1] === 1 && stayed[2].every(Boolean), stayed);
        await wrong(firstSub.locator('input[aria-label="停留時間"]'), '12');
        await save();
        const text = (await detail.innerText()).replace(/\s+/g, ' ');
        report(`${kind}: corrected minutes are saved`, /14:23\s*–\s*15:38/.test(text) && text.includes('停留 12 分') && (await p.locator('.detail.editing:visible').count()) === 0, text.slice(0, 200));
        await context.close();
    }

    try {
        await run('desktop', { viewport: { width: 1500, height: 960 } });
        await run('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    } catch (e) {
        report('no exception', false, e.message);
    }
    report('no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
