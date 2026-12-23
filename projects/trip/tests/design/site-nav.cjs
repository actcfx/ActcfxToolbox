// 入口網站的分頁位置：手機獨立固定在畫面底部，電腦和頂欄放在一起；換頁後選中的分頁會更新，最後的內容不會被擋住
const { chromium } = require('playwright');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const errs = [];
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const open = async (opt) => {
        const c = await b.newContext(opt);
        const p = await c.newPage();
        p.on('pageerror', (e) => errs.push(e.message));
        await p.goto(process.argv[2]);
        await p.waitForTimeout(1500);
        return p;
    };
    const state = (p) => p.evaluate((width) => {
        const box = (e) => (e && e.offsetWidth ? e.getBoundingClientRect() : null);
        const head = box([...document.querySelectorAll('.site-head header')].find((e) => e.offsetWidth));
        const top = box(document.querySelector('.site-head nav'));
        const tab = box(document.querySelector('.site-tabs nav'));
        return { headH: head.height, inHead: !!top && top.top >= head.top && top.bottom <= head.bottom, tabBottom: tab ? innerHeight - tab.bottom : null, sideways: document.documentElement.scrollWidth > width };
    }, p.viewportSize().width);

    // 手機：頂欄一列、沒有分頁；分頁在底部，捲動時不動
    const p = await open({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const s = await state(p);
    report('phone: top bar is one row without tabs', s.headH === 52 && !s.inHead, JSON.stringify(s));
    report('phone: tabs are fixed at the bottom, page does not scroll sideways', s.tabBottom === 12 && !s.sideways);
    await p.screenshot({ path: `${out}/site-nav-phone.png` });
    await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(500);
    const end = await p.evaluate(() => {
        const last = [...document.querySelectorAll('main > *')].filter((e) => e.offsetHeight).pop().getBoundingClientRect();
        return { tabTop: document.querySelector('.site-tabs nav').getBoundingClientRect().top, last: last.bottom };
    });
    report('phone: tabs stay after scrolling and do not cover the end of the page', (await state(p)).tabBottom === 12 && end.last <= end.tabTop, JSON.stringify(end));

    // 點分頁：馬上選中，不等下一頁載入；換頁後選中的分頁和滑塊仍然正確，上一頁也一樣
    await p.evaluate(() => {
        document.addEventListener('click', () => requestAnimationFrame(() => requestAnimationFrame(() => {
            window.__picked = [location.pathname, document.querySelector('.site-tabs [aria-current="page"]').textContent.trim()];
        })), true);
    });
    await p.locator('.site-tabs a', { hasText: '旅攜歸' }).tap();
    await p.waitForURL('**/components/trip/');
    await p.waitForTimeout(1200);
    const on = await p.evaluate(() => {
        const nav = document.querySelector('.site-tabs nav');
        const cur = nav.querySelector('[aria-current="page"]');
        const pill = nav.querySelector('span[aria-hidden]').getBoundingClientRect();
        return { label: cur.textContent.trim(), off: Math.round(Math.abs(pill.left - cur.getBoundingClientRect().left)) };
    });
    report('phone: tapping a tab opens the page and moves the selection', on.label === '旅攜歸' && on.off <= 1, JSON.stringify(on));

    const picked = await p.evaluate(() => window.__picked);
    report('phone: the tab is selected before the next page loads', picked[0] === '/components/shared/' && picked[1] === '旅攜歸', JSON.stringify(picked));
    await p.goBack();
    await p.waitForTimeout(1200);
    const back = await p.locator('.site-tabs [aria-current="page"]').innerText();
    report('phone: going back restores the selection', back.trim() === '共用元件', back.trim());

    // 首頁沒有分頁，頂欄一樣是手機版，標題和圖示對齊頁面左右 16px
    await p.goto(new URL('/', process.argv[2]).href);
    await p.waitForTimeout(800);
    const home = await p.evaluate(() => {
        const bar = document.querySelector('.site-head header.bar');
        const range = document.createRange();
        range.selectNodeContents(bar.querySelector('.title'));
        return { h: bar.offsetHeight, left: Math.round(range.getBoundingClientRect().left), right: Math.round(innerWidth - bar.querySelector('button svg').getBoundingClientRect().right), wide: document.documentElement.scrollWidth, tabs: document.querySelectorAll('.site-tabs').length };
    });
    report('phone: home uses the same bar, aligned with the page', home.h === 52 && home.left === 16 && home.right === 16 && home.wide === 402 && home.tabs === 0, JSON.stringify(home));

    // 電腦：分頁在頂欄裡、同一列，底部沒有分頁；剛超過切換點的寬度也一樣
    for (const width of [1280, 780]) {
        const d = await open({ viewport: { width, height: 900 } });
        const t = await state(d);
        report(`desktop ${width}px: tabs are in the top bar on one row`, t.inHead && t.headH === 56 && t.tabBottom === null && !t.sideways, JSON.stringify(t));
        await d.screenshot({ path: `${out}/site-nav-${width}.png` });
        // 視窗變窄再變寬：分頁換位置，滑塊仍然在選中的分頁上
        if (width === 1280) {
            await d.setViewportSize({ width: 600, height: 900 });
            await d.waitForTimeout(500);
            const n = await state(d);
            const pillW = await d.locator('.site-tabs nav > span[aria-hidden]').evaluate((e) => e.getBoundingClientRect().width);
            report('resize to 600px: tabs move to the bottom', !n.inHead && n.tabBottom === 12 && pillW > 50, JSON.stringify({ ...n, pillW }));
        }
    }
    report('no page errors', errs.length === 0, errs.join(' / '));
    await b.close();
})();
