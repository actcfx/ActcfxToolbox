// 班機延誤：在編輯表單輸入延誤 → 時間軸和詳情顯示新時間、後面的行程跟著延後 → 重新打開還在 → 填 0 後恢復（電腦和手機）
const { chromium } = require('playwright');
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
        p.on('pageerror', (e) => errs.push(kind + ': ' + e.message));
        await offline(p);
        await p.goto(`${baseUrl}?layout=${kind}`);
        const field = p.locator('input[aria-label="班機延誤"]:visible');
        const openDay = async (day) => {
            await p.locator('button', { hasText: day }).first().click();
            await p.waitForTimeout(700);
        };
        const edit = async (id) => {
            const card = p.locator(`[data-drag-id="${id}"]`).first();
            if (kind === 'desktop') await card.locator('[aria-label="編輯行程"]').first().click({ force: true });
            else {
                if (!(await p.locator('.range:visible').count())) await card.click();
                await p.waitForTimeout(600);
                await p.locator('[aria-label="編輯行程"]:visible').last().click({ force: true });
            }
            await field.waitFor({ timeout: 4000 });
            await p.waitForTimeout(400);
        };
        const save = async (minutes) => {
            await field.fill(minutes);
            await p.locator('button:visible', { hasText: /^\s*儲存\s*$/ }).last().click();
            await field.waitFor({ state: 'hidden', timeout: 4000 });
        };

        await p.waitForTimeout(700);
        await openDay('D1');
        await edit('nrt');
        report(`${kind}: delay is empty at first`, (await field.inputValue()) === '');
        await save('40');
        report(`${kind}: arrival and customs move by 40 minutes`, await wait(p, 'nrt', '12:00>12:40 13:40'), await times(p, 'nrt'));
        report(`${kind}: next item follows`, (await times(p, 'sensoji')) === '15:03', await times(p, 'sensoji'));
        if (kind === 'phone') report('phone: detail shows both times', (await p.locator('.range:visible').innerText()).replace(/\s+/g, '') === '12:0012:40');

        await edit('nrt');
        report(`${kind}: delay is kept when reopened`, (await field.inputValue()) === '40');
        await save('0');
        report(`${kind}: a delay of 0 restores the times`, await wait(p, 'nrt', '12:00 13:00'), await times(p, 'nrt'));

        if (kind === 'phone') {
            await p.touchscreen.tap(195, 60);
            await p.waitForTimeout(700);
        }
        await openDay('D5');
        await edit('flight');
        await save('90');
        report(`${kind}: departure delay moves the airport time too`, await wait(p, 'flight', '10:00 11:00>12:30'), await times(p, 'flight'));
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
