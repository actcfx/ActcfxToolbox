// 打開行程資訊時：其他行程還是可以拖；拖它自己時資訊先收起，放回行程表（同一天）後再打開；放進景點池就不打開
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(800);
    const title = () => p.locator('.detail h2').first().textContent().catch(() => null);
    const drag = async (from, toY, check) => {
        const a = await p.locator(from).boundingBox();
        await p.mouse.move(a.x + 150, a.y + a.height / 2);
        await p.mouse.down();
        await p.mouse.move(a.x + 150, a.y + a.height / 2 + 8, { steps: 3 });
        await p.waitForTimeout(300);
        const during = check ? await check() : null;
        await p.mouse.move(a.x + 150, toY, { steps: 15 });
        await p.waitForTimeout(500);
        await p.mouse.up();
        await p.waitForTimeout(900);
        return during;
    };
    await p.locator('.col .rows [role=button]', { hasText: '淺草寺' }).first().click();
    await p.waitForTimeout(500);
    report('other items stay draggable while the detail is open', (await p.evaluate(() => document.querySelectorAll('.col [data-drag-id]').length)) >= 3);
    // 拖它自己往下（放在晴空塔後面）：拖的時候收起，放下後再打開
    const sk = await p.locator('.col [data-drag-id="skytree"]').boundingBox();
    const closed = await drag('.col [data-drag-id="sensoji"]', sk.y + sk.height - 5, async () => (await p.locator('.detail h2').count()) === 0);
    report('dragging the open item closes the detail during the drag', closed === true);
    report('dropped in the timeline: the detail opens again', (await title()) === '淺草寺', await title());
    const ord = await p.evaluate(() => [...document.querySelectorAll('.col [data-drag-id]')].map((e) => e.dataset.dragId));
    report('…and the item moved', ord.indexOf('sensoji') > ord.indexOf('skytree'), JSON.stringify(ord));
    // 拖別的行程放進行程表：資訊收起
    await drag('.col [data-drag-id="skytree"]', (await p.locator('.col [data-drag-id="in1"]').boundingBox()).y + 6);
    report('dragging another item into the timeline closes the detail', (await p.locator('.detail h2').count()) === 0);
    // 再打開，拖它自己到景點池：不再打開
    await p.locator('.col .rows [role=button]', { hasText: '淺草寺' }).first().click();
    await p.waitForTimeout(500);
    const a = await p.locator('.col [data-drag-id="sensoji"]').boundingBox();
    const f = await p.locator('.placelist [data-drag-id]').first().boundingBox();
    await p.mouse.move(a.x + 150, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(f.x + 100, f.y + 10, { steps: 25 });
    await p.waitForTimeout(500);
    await p.mouse.up();
    await p.waitForTimeout(900);
    report('dropped into the pool: the detail stays closed', (await p.locator('.detail h2').count()) === 0);
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
