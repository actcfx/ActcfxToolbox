// 首頁（旅程清單）：第一次使用、建立範例和空白旅程、返回、上一頁和下一頁、重新整理、最近打開的排最前面、移除（電腦和手機）
//   第二個參數是截圖的資料夾（可以不填）
const { chromium } = require('playwright');
const offline = require('./lib/offline.cjs');

(async () => {
    const [baseUrl, shots] = process.argv.slice(2);
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || !extra ? '' : '  ' + extra));
    };

    async function run(kind, options) {
        const context = await browser.newContext({ deviceScaleFactor: 2, ...options });
        const p = await context.newPage();
        p.setDefaultTimeout(6000);
        p.on('pageerror', (e) => errs.push(kind + ': ' + e.message));
        await offline(p);
        const shot = async (name) => shots && (await p.screenshot({ path: `${shots}/${kind}-${name}.png` }));
        const url = `${baseUrl}?layout=${kind}`;
        const hash = () => p.evaluate(() => location.hash);
        const atHome = async () => (await p.locator('.home').count()) === 1 && (await hash()) === '';
        const rows = async () => (await p.locator('.home .lr .hit').allInnerTexts()).map((x) => x.trim().split('\n')[0].trim());
        const title = () => p.locator('header h1:visible').first().innerText();
        const button = (name) => p.locator('button:visible', { hasText: name });
        const popup = p.locator('[role="dialog"]');
        const back = async () => {
            await p.locator('button[aria-label="回到旅程清單"]:visible').click();
            await p.locator('.home').waitFor();
            await p.waitForTimeout(300);
        };
        const opened = async () => {
            await p.locator('.home').waitFor({ state: 'detached' });
            await p.waitForTimeout(500);
        };

        // 第一次使用
        await p.goto(url);
        await button('範例').waitFor();
        await p.waitForTimeout(500);
        report(`${kind}: first visit shows the empty home page and creates nothing`, (await atHome()) && (await p.evaluate(() => JSON.parse(localStorage.getItem('trip-list') || '[]').length)) === 0);
        report(`${kind}: home link goes to the toolbox`, (await p.locator('.home a[aria-label="回到工具箱首頁"]').getAttribute('href')) === '/');
        const empty = await p.locator('.home .empty').evaluate((el) => {
            const buttons = [...el.querySelectorAll('button')];
            const style = getComputedStyle(el);
            const main = el.closest('main').getBoundingClientRect();
            const h2 = el.querySelector('h2').getBoundingClientRect();
            const last = buttons.at(-1).getBoundingClientRect();
            return {
                labels: buttons.map((b) => b.textContent.trim()),
                lefts: buttons.map((b) => b.getBoundingClientRect().left),
                tops: buttons.map((b) => b.getBoundingClientRect().top),
                background: style.backgroundColor,
                shadow: style.boxShadow,
                offset: (h2.top + last.bottom) / 2 - (main.top + main.bottom) / 2,
            };
        });
        const emptyInfo = JSON.stringify(empty);
        report(`${kind}: 範例 is on the left and 建立 is on the right`, empty.labels.join() === '範例,建立' && empty.lefts[0] < empty.lefts[1] && empty.tops[0] === empty.tops[1], emptyInfo);
        report(`${kind}: the empty state has no card`, empty.background === 'rgba(0, 0, 0, 0)' && empty.shadow === 'none', emptyInfo);
        report(`${kind}: the empty state is in the middle of the page`, Math.abs(empty.offset) <= 8, emptyInfo);
        await shot('empty');

        // 範例
        await button('範例').click();
        await opened();
        const first = await hash();
        report(`${kind}: creating the sample opens it with its own address`, (await title()).includes('東京五日遊') && /^#\/t\/local_/.test(first), first);
        await p.reload();
        await p.locator('header h1:visible').first().waitFor();
        await p.waitForTimeout(700);
        report(`${kind}: reload stays in the trip`, (await title()).includes('東京五日遊') && (await hash()) === first);
        if (kind === 'phone') {
            // 手機的頂欄：只有同步點，沒有頭像，也不能點；390px 寬時旅程名稱完整顯示
            await p.setViewportSize({ width: 390, height: 874 });
            await p.waitForTimeout(300);
            const bar = await p.locator('header.bar:visible').evaluate((el) => {
                const dots = [...el.querySelectorAll('.dot')];
                const h1 = el.querySelector('h1');
                return {
                    dots: dots.length,
                    visible: dots.every((d) => d.getBoundingClientRect().width > 0),
                    label: dots[0]?.getAttribute('aria-label') || '',
                    clickable: dots.some((d) => d.closest('button')),
                    avatars: el.querySelectorAll('.avatar').length,
                    title: h1.textContent.trim(),
                    scrollWidth: h1.scrollWidth,
                    clientWidth: h1.clientWidth,
                };
            });
            const info = JSON.stringify(bar);
            report('phone: the top bar shows only the sync dot, without avatars', bar.dots === 1 && bar.visible && bar.label !== '' && !bar.clickable && bar.avatars === 0, info);
            report('phone: the trip title is not cut off at 390px', bar.title === '東京五日遊' && bar.scrollWidth <= bar.clientWidth, info);
            await p.setViewportSize(options.viewport);
            await p.waitForTimeout(300);
        }
        await back();
        report(`${kind}: the back button goes to the home page`, (await atHome()) && (await rows()).length === 1);

        // 空白旅程：表單在彈窗裡
        await button('新旅程').click();
        await popup.waitFor();
        await p.waitForTimeout(500);
        await shot('form');
        await popup.locator('input[aria-label="旅程名稱"]').fill('大阪三日');
        await popup.locator('button', { hasText: /^\s*建立\s*$/ }).click();
        await opened();
        const second = await hash();
        report(`${kind}: creating a blank trip opens it and closes the form`, (await title()).includes('大阪三日') && second !== first && (await popup.count()) === 0);

        // 瀏覽器的上一頁、下一頁
        await p.goBack();
        await p.locator('.home').waitFor();
        await p.waitForTimeout(300);
        report(`${kind}: browser back goes to the home page without the form`, (await atHome()) && (await popup.count()) === 0);
        report(`${kind}: the trip opened last comes first`, (await rows()).join() === '大阪三日,東京五日遊', (await rows()).join());
        await p.goForward();
        await opened();
        report(`${kind}: browser forward opens the trip again`, (await title()).includes('大阪三日') && (await hash()) === second);
        await back();
        await p.goBack();
        await opened();
        report(`${kind}: browser back from the home page returns to the trip`, (await title()).includes('大阪三日') && (await hash()) === second);
        await back();

        await p.locator('.home .lr .hit', { hasText: '東京五日遊' }).click();
        await opened();
        await back();
        report(`${kind}: opening a trip moves it to the top`, (await rows()).join() === '東京五日遊,大阪三日', (await rows()).join());
        const cards = await p.locator('.home .lr').evaluateAll((els) => {
            const box = els.map((e) => e.getBoundingClientRect());
            const corners = els.map((e) => ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((c) => getComputedStyle(e)[`border${c}Radius`]));
            return { gap: box[1].top - box[0].bottom, corners: [...new Set(corners.flat())] };
        });
        report(`${kind}: every trip is a separate card with equal corners`, Math.abs(cards.gap - 12) < 0.5 && cards.corners.length === 1, JSON.stringify(cards));
        await shot('list');

        // 移除
        await p.locator('button[aria-label="移除 大阪三日"]').click();
        await p.waitForTimeout(300);
        await shot('remove');
        await button('取消').click();
        report(`${kind}: cancel keeps the trip`, (await rows()).length === 2);
        await p.locator('button[aria-label="移除 大阪三日"]').click();
        await button('移除旅程').click();
        await p.waitForTimeout(300);
        report(`${kind}: remove takes the trip off the list and stays on the home page`, (await atHome()) && (await rows()).join() === '東京五日遊', (await rows()).join());
        await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
        await p.waitForTimeout(400);
        await shot('dark');

        // 已經移除的旅程網址
        await p.goto(url + second);
        await p.locator('.home .lr').first().waitFor();
        await p.waitForTimeout(300);
        report(`${kind}: the address of a removed trip shows the home page`, (await atHome()) && (await rows()).length === 1);
        report(`${kind}: the page does not scroll sideways`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await context.close();
    }

    try {
        await Promise.all([
            run('desktop', { viewport: { width: 1300, height: 860 } }),
            run('phone', { viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true }),
        ]);
        console.log(errs.length ? errs : 'no page errors');
        if (failed || errs.length) process.exitCode = 1;
    } finally {
        await browser.close();
    }
})();
