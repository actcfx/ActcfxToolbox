// 手機的日期列和分頁列：滑塊只在滑動時出現（glide 的 mask）。每個影格都剛好有一個選中的底色，剛選中的按鈕不留下按下的顏色，滑完由按鈕自己畫；
// 電腦的分頁不變，底色一直由滑塊畫
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const isDay = (t) => /^(D\d|總覽)/.test(t);
    const button = (p, t) => (isDay(t) ? p.locator('.page:not(.leaving):not(.off) nav.dates button', { hasText: t }) : p.locator(`nav.tabbar button[aria-label="${t}"]`)).first();

    // 每個影格記錄：自己畫著底色的按鈕、滑塊的透明度、階段，以及選中的按鈕的底色是不是平常的底色
    const record = (p, day) => p.evaluate((day) => {
        const own = (window.__own = {});
        const frames = (window.__frames = []);
        const probe = document.createElement('i');
        const color = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
        document.body.append(probe);
        const mark = color(day ? 'var(--chip-on)' : 'var(--tab-on)');
        const plain = color(day ? 'var(--sub)' : 'transparent');
        probe.remove();
        const tick = () => {
            if (window.__own !== own) return;
            const root = day ? document.querySelector('.tab-stage > .page:not(.leaving):not(.off) nav.dates') : document.querySelector('nav.tabbar');
            if (root) {
                const pill = root.querySelector('span[aria-hidden="true"][style*="translate3d"]');
                const buttons = [...root.querySelectorAll('button')].map((e) => ({ bg: getComputedStyle(e).backgroundColor, on: e.matches('[aria-pressed="true"], [aria-current="page"]') }));
                frames.push({
                    state: root.dataset.glide ?? '',
                    own: buttons.filter((x) => x.bg === mark || (x.on && x.bg !== plain)).length,
                    on: buttons.filter((x) => x.on).length,
                    plain: buttons.filter((x) => x.on).every((x) => x.bg === plain),
                    pill: Number(getComputedStyle(pill).opacity),
                });
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    }, day);

    for (const colorScheme of ['dark', 'light']) for (const reducedMotion of ['no-preference', 'reduce']) {
        const ctx = await b.newContext({ viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true, colorScheme, reducedMotion });
        const p = await ctx.newPage();
        const errs = [];
        p.on('pageerror', (e) => errs.push(e.message));
        await openTrip(p, process.argv[2] + '?layout=phone');
        await p.waitForTimeout(800);
        await button(p, 'D1').tap();
        await p.waitForTimeout(800);
        const title = `${colorScheme}${reducedMotion === 'reduce' ? ', reduced motion' : ''}: `;
        // steps：[按鈕, 之後等多久]；函式是點以外的動作。changes：選中的按鈕有沒有改變
        const check = async (name, day, steps, changes = true) => {
            await record(p, day);
            for (const [what, wait] of steps) {
                if (typeof what === 'function') await what();
                else await button(p, what).tap();
                await p.waitForTimeout(wait);
            }
            await p.waitForTimeout(700);
            const f = await p.evaluate(() => { window.__own = null; return window.__frames; });
            const last = f.at(-1);
            const run = f.filter((x) => x.state === 'run');
            const one = f.every((x) => x.on === 1 && x.own + (x.pill > 0 ? 1 : 0) === 1);
            const rest = last.own === 1 && last.pill === 0 && last.state === '';
            const moved = run.length > 0 === (changes && reducedMotion !== 'reduce');
            report(title + name, one && rest && moved && run.every((x) => x.plain), JSON.stringify({ frames: f.length, run: run.length, bad: f.filter((x) => x.own + (x.pill > 0 ? 1 : 0) !== 1).length, last }));
        };
        const scroll = (left) => p.evaluate((left) => { document.querySelector('.page:not(.off):not(.leaving) .scroller').scrollLeft = left; }, left);
        await check('D1 to D2 always has one mark', true, [['D2', 0]]);
        await check('D2 to overview always has one mark', true, [['總覽', 0]]);
        await check('overview to D1 always has one mark', true, [['D1', 0]]);
        await check('other days during the glide', true, [['D2', 120], ['總覽', 120], ['D1', 0]]);
        await check('back to the first day during the glide', true, [['D2', 100], ['D1', 0]]);
        await check('the selected day stays the same', true, [['D1', 0]], false);
        await check('scroll the strip during the glide', true, [['總覽', 700], ['D2', 120], [() => scroll(60), 0]]);
        await scroll(0);
        await check('a tab change always has one mark', false, [['更多', 0]]);
        await check('other tabs during the glide', false, [['地圖', 120], ['景點', 120], ['行程', 0]]);
        await check('the selected tab stays the same', false, [['行程', 0]], false);
        await check('the strip after a tab change', true, [['景點', 600], ['行程', 0]], false);
        report(title + 'no page errors', errs.length === 0, errs.join(' | '));
        await ctx.close();
    }

    const d = await b.newPage({ viewport: { width: 1600, height: 1000 } });
    await openTrip(d, process.argv[2] + '?layout=desktop');
    await d.waitForTimeout(800);
    const nav = () => d.evaluate(() => {
        const n = document.querySelector('nav.nav');
        return { state: n.dataset.glide ?? '', pill: getComputedStyle(n.querySelector('span[aria-hidden="true"][style*="translate3d"]')).opacity, own: getComputedStyle(n.querySelector('.item.on')).backgroundColor };
    });
    const before = await nav();
    await d.locator('nav.nav .item:not(.on)').first().click();
    await d.waitForTimeout(100);
    const during = await nav();
    report('desktop tabs keep the pill at rest and in the glide', [before, during].every((x) => x.state === '' && x.pill === '1') && before.own === 'rgba(0, 0, 0, 0)', JSON.stringify([before, during]));
    await b.close();
})();
