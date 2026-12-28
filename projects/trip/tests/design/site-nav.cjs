// 入口網站的分頁位置：手機獨立固定在畫面底部，電腦和頂欄放在一起；換頁後選中的分頁會更新，最後的內容不會被擋住
// 也檢查共用頂欄在其他專案的樣子：旅攜歸的電腦版、日語動詞新頁面的手機版
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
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
    report('phone: top bar is one row without tabs', s.headH === 60 && !s.inHead, JSON.stringify(s));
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

    // 首頁沒有分頁，頂欄一樣是手機版，標題對齊頁面左邊 16px；主題按鈕離右邊 8px，所以圖示離右邊 20px
    await p.goto(new URL('/', process.argv[2]).href);
    await p.waitForTimeout(800);
    const home = await p.evaluate(() => {
        const bar = document.querySelector('.site-head header.bar');
        const range = document.createRange();
        range.selectNodeContents(bar.querySelector('.title'));
        return { h: bar.offsetHeight, left: Math.round(range.getBoundingClientRect().left), right: Math.round(innerWidth - bar.querySelector('button svg').getBoundingClientRect().right), wide: document.documentElement.scrollWidth, tabs: document.querySelectorAll('.site-tabs').length };
    });
    report('phone: home uses the same bar, title aligned with the page', home.h === 60 && home.left === 16 && home.right === 20 && home.wide === 402 && home.tabs === 0, JSON.stringify(home));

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
    // 旅攜歸的電腦頂欄：頂欄 56px，按鈕 36px（離上下 10px）；NavBar 外框是 40px（離上下 8px、圓角 12px），分頁 32px（離上下 12px、圓角 8px）
    const t = await open({ viewport: { width: 1280, height: 800 } });
    await openTrip(t, new URL('/trip/', process.argv[2]).href);
    await t.waitForTimeout(800);
    const bar = await t.evaluate(() => {
        const head = [...document.querySelectorAll('header.top')].find((e) => e.offsetWidth);
        const H = head.getBoundingClientRect();
        const scale = parseFloat(getComputedStyle(head).getPropertyValue('--corner-scale')) || 1;
        const one = (e) => {
            const r = e.getBoundingClientRect();
            return { h: r.height, top: r.top - H.top, bottom: H.bottom - r.bottom, right: H.right - r.right, left: r.left, end: r.right, icon: e.querySelector('svg')?.getBoundingClientRect().width, radius: Math.round((parseFloat(getComputedStyle(e).borderTopLeftRadius) / scale) * 10) / 10 };
        };
        const right = [...head.querySelectorAll('.right .ib, .right .btn')].map(one);
        return { headH: H.height, back: one(head.querySelector('.left .ib')), nav: one(head.querySelector('nav')), item: one(head.querySelector('nav .item')), right, gaps: right.slice(1).map((r, i) => Math.round(r.left - right[i].end)) };
    });
    const share = bar.right.at(-1);
    const buttonsRow = [bar.back, ...bar.right];
    report('trip desktop: bar is 56px high, back and right buttons are 36px high and 10px from top/bottom edges', bar.headH === 56 && buttonsRow.every((r) => r.h === 36 && r.top === 10 && r.bottom === 10) && share.right === 8, JSON.stringify({ headH: bar.headH, buttons: buttonsRow.map((r) => [r.h, r.top, r.bottom]), right: share.right }));
    report('trip desktop: nav track is 40px high, 8px from edges, radius 12; tab is 32px high, 12px from edges, radius 8', bar.nav.h === 40 && bar.nav.top === 8 && bar.nav.bottom === 8 && bar.nav.radius === 12 && bar.item.h === 32 && bar.item.top === 12 && bar.item.bottom === 12 && bar.item.radius === 8 && share.radius === 8, JSON.stringify({ nav: [bar.nav.h, bar.nav.top, bar.nav.bottom, bar.nav.radius], item: [bar.item.h, bar.item.top, bar.item.bottom, bar.item.radius], shareRadius: share.radius }));
    report('trip desktop: icons are 16px, back is 20px, 8px before share', bar.back.icon === 20 && bar.right.every((r) => r.icon === 16) && bar.gaps.join() === '4,4,8', JSON.stringify([bar.back.icon, bar.right.map((r) => r.icon), bar.gaps]));

    // 外框是 .nav.nest：四邊留白 4px、border-box、圓角 12px；內層分頁離外框四邊各 4px；選到兩端和中間時，滑塊都和分頁重疊（相差不到 1px）
    const nest = async (p, nav) => {
        const got = [];
        for (const i of [0, 1, 2]) {
            await p.locator(`${nav} .item`).nth(i).click();
            await p.waitForTimeout(1200);
            got.push(await p.evaluate(([sel, n]) => {
                const bar = document.querySelector(sel);
                const css = getComputedStyle(bar);
                const scale = parseFloat(css.getPropertyValue('--corner-scale')) || 1;
                const pads = [css.paddingTop, css.paddingRight, css.paddingBottom, css.paddingLeft].map((v) => parseFloat(v));
                const pad = pads[0];
                const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
                const same = (x, y) => x.every((v, k) => Math.abs(v - y[k]) < 1);
                const [l, t, r, b] = box(bar);
                const inner = [l + pad, t + pad, r - pad, b - pad];
                const tabs = [...bar.querySelectorAll('.item')].map(box);
                return {
                    pads,
                    bgClip: css.backgroundClip,
                    inset: tabs.every((x) => same([x[1], x[3]], [inner[1], inner[3]])) && same([tabs[0][0], tabs.at(-1)[2]], [inner[0], inner[2]]),
                    radius: Math.round((parseFloat(css.borderTopLeftRadius) / scale) * 10) / 10,
                    pill: same(box(bar.querySelector(':scope > span[aria-hidden]')), tabs[n]),
                };
            }, [nav, i]));
        }
        await p.locator(`${nav} .item`).first().click();
        await p.waitForTimeout(1200);
        return [got.every((g) => g.pads.every((v) => v === 4) && g.bgClip === 'border-box' && g.inset && g.pill && g.radius === 12), JSON.stringify(got)];
    };
    report('trip desktop: nav track is a 4px nested pill with aligned slider', ...(await nest(t, 'header.top nav')));

    // 滑過與按下選中的分頁：頂欄裡與頂欄外的 NavBar 都會變色
    for (const colorScheme of ['light', 'dark']) {
        const h = await open({ viewport: { width: 1280, height: 900 }, colorScheme });
        const colors = async (nav) => {
            const pill = () => h.locator(`${nav} > span[aria-hidden]`).evaluate((e) => getComputedStyle(e).backgroundColor);
            const wait = () => h.waitForTimeout(500);
            await h.mouse.move(2, 600);
            await wait();
            const rest = await pill();
            await h.locator(`${nav} .item.on`).hover();
            await wait();
            const hover = await pill();
            await h.mouse.down();
            await wait();
            const press = await pill();
            await h.mouse.move(2, 600);
            await h.mouse.up();
            return { rest, hover, press };
        };
        const inBar = await colors('.site-head nav');
        const outside = await colors('.sections nav');
        report(`hub ${colorScheme}: the selected tab changes color on hover and press`, inBar.hover !== inBar.rest && inBar.press !== inBar.hover && inBar.press !== inBar.rest && outside.hover !== outside.rest && outside.press !== outside.hover, JSON.stringify({ inBar, outside }));
        await h.context().close();
    }

    // 按分頁與外框留白（.item::before 覆蓋的 4px 區域）的上緣和下緣也會換頁，而且不會出現捲軸
    const pressEdge = async (p, nav, label, edge) => {
        const tab = await p.locator(`${nav} .item`, { hasText: label }).boundingBox();
        await p.mouse.click(tab.x + tab.width / 2, edge === 'top' ? tab.y + 1 : tab.y + tab.height - 1);
        await p.waitForTimeout(1200);
        return p.evaluate((sel) => {
            const n = document.querySelector(sel);
            return [n.querySelector('[aria-current="page"]').textContent.trim(), n.scrollHeight - n.clientHeight, n.scrollWidth - n.clientWidth].join();
        }, nav);
    };
    const pressTrackEdge = async (p, nav, label, edge) => {
        const navBox = await p.locator(nav).boundingBox();
        const tab = await p.locator(`${nav} .item`, { hasText: label }).boundingBox();
        await p.mouse.click(tab.x + tab.width / 2, edge === 'top' ? navBox.y + 1 : navBox.y + navBox.height - 1);
        await p.waitForTimeout(1200);
        return p.evaluate((sel) => {
            const n = document.querySelector(sel);
            return [n.querySelector('[aria-current="page"]').textContent.trim(), n.scrollHeight - n.clientHeight, n.scrollWidth - n.clientWidth].join();
        }, nav);
    };
    const hub = await open({ viewport: { width: 1280, height: 900 } });
    report('hub desktop: nav track is a 4px nested pill with aligned slider', ...(await nest(hub, '.site-head nav')));
    const links = [await pressEdge(hub, '.site-head nav', '旅攜歸', 'top'), await pressEdge(hub, '.site-head nav', '共用元件', 'bottom')];
    report('desktop links: the upper and lower edges of the tab bar open the page', links.join(' ') === '旅攜歸,0,0 共用元件,0,0', links.join(' '));
    const linkTrack = [await pressTrackEdge(hub, '.site-head nav', '旅攜歸', 'top'), await pressTrackEdge(hub, '.site-head nav', '共用元件', 'bottom')];
    report('desktop links: 1px inside the outer nav track top and bottom edges opens the page without scrollbars', linkTrack.join(' ') === '旅攜歸,0,0 共用元件,0,0', linkTrack.join(' '));
    const buttons = [await pressEdge(t, 'header.top nav', '分帳', 'top'), await pressEdge(t, 'header.top nav', '行程', 'bottom')];
    report('trip desktop buttons: the upper and lower edges of the tab bar change the page', buttons.join(' ') === '分帳,0,0 行程,0,0', buttons.join(' '));
    const buttonTrack = [await pressTrackEdge(t, 'header.top nav', '分帳', 'top'), await pressTrackEdge(t, 'header.top nav', '行程', 'bottom')];
    report('trip desktop buttons: 1px inside the outer nav track top and bottom edges changes the page without scrollbars', buttonTrack.join(' ') === '分帳,0,0 行程,0,0', buttonTrack.join(' '));

    // 滑過連結時不應出現底線（頂欄標題、頂欄分頁、ListRow 連結、首頁工具卡片）；/components/shared/ 在 1280px 不得橫向捲動
    const noSidewaysShared = await hub.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    report('hub /components/shared/ 1280px: no horizontal overflow', noSidewaysShared);
    const hoverDeco = async (page, sel) => {
        const loc = page.locator(sel).first();
        await loc.scrollIntoViewIfNeeded();
        await loc.hover();
        await page.waitForTimeout(150);
        return loc.evaluate((e) => getComputedStyle(e).textDecorationLine);
    };
    const titleDeco = await hoverDeco(hub, '.site-head a.title');
    report('hover text-decoration: .site-head a.title stays none', titleDeco === 'none', titleDeco);
    const navDeco = await hoverDeco(hub, '.site-head nav a.item');
    report('hover text-decoration: .site-head nav a.item stays none', navDeco === 'none', navDeco);
    const rowCount = await hub.locator('a.hit').count();
    if (rowCount > 0) {
        const rowDeco = await hoverDeco(hub, 'a.hit');
        report(`hover text-decoration: ListRow a.hit stays none (count=${rowCount})`, rowDeco === 'none', rowDeco);
    } else {
        console.log('SKIP hover text-decoration: no ListRow a.hit found on /components/shared/ (count=0)');
    }
    await hub.goto(new URL('/', process.argv[2]).href);
    await hub.waitForTimeout(800);
    const cardDeco = await hoverDeco(hub, 'a.card');
    report('hover text-decoration: home a.card stays none', cardDeco === 'none', cardDeco);
    await hub.context().close();

    // 日語動詞新頁面的頂欄。760px 以下和手機的頂欄一樣：沒有面板，第一列 60px，按鈕 44px、離螢幕 8px，章節連結在第二列並對齊內容；更寬時是電腦的面板。
    // 第二列和旅攜歸的日期列一樣：40px，分頁 32px、14px 的字、下面留 8px；觸控範圍 48px（從第一列按鈕的下緣到細線），不蓋住按鈕和內容
    // 返回連結沒有看不見的外圍，所以本身就要 44px
    for (const width of [320, 390, 541, 700, 760, 761, 800, 865, 880, 900, 1280]) {
        const phone = width <= 760;
        const j = await open({ viewport: { width, height: 844 }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
        await j.goto(new URL('/jp-verbs/new/', process.argv[2]).href);
        await j.waitForTimeout(1000);
        const jp = await j.evaluate(() => {
            const head = document.querySelector('header.top');
            const css = getComputedStyle(head);
            const box = (e) => e.getBoundingClientRect();
            const ib = [...head.querySelectorAll('.ib')].filter((e) => e.offsetWidth);
            const title = head.querySelector('.title');
            const range = document.createRange();
            range.selectNodeContents(title);
            const sticky = getComputedStyle(document.querySelector('.jv-head')).backgroundColor;
            const tab = head.querySelector('nav .item');
            const T = box(tab);
            // 在分頁的中線往下找：按得到這個分頁的範圍。用整數座標，因為小數座標會同時碰到上下兩個像素
            const hit = [];
            for (let y = 0; y < 160; y++) if (document.elementFromPoint(T.left + T.width / 2, y)?.closest('.item') === tab) hit.push(y);
            return {
                buttons: [...new Set(ib.map((e) => [e.offsetWidth, e.offsetHeight, box(e.querySelector('svg')).width].join()))].join(' '),
                top: box(ib[0]).top,
                left: box(ib[0]).left,
                right: innerWidth - box(ib.at(-1)).right,
                title: Math.round(box(range).left),
                nav: T.left,
                tabs: [T.top, T.height, getComputedStyle(tab).fontSize, box(head).bottom].join(),
                touch: [hit[0], hit.at(-1) + 1].join(),
                noScroll: ((n) => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight)(head.querySelector('nav')),
                content: box(document.querySelector('.table')).left,
                rows: T.top >= box(head.querySelector('.left')).bottom,
                panel: css.backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(css.borderTopLeftRadius) > 0,
                opaque: /^rgb\(/.test(sticky) && sticky === getComputedStyle(document.body).backgroundColor,
                fits: title.scrollWidth <= title.clientWidth && document.documentElement.scrollWidth <= innerWidth,
            };
        });
        const looks = phone
            ? jp.buttons === '44,44,20' && jp.top === 8 && jp.left === 8 && jp.right === 8 && jp.title === 56 && jp.nav === jp.content && jp.rows && !jp.panel && jp.tabs === '60,32,14px,100' && jp.touch === '52,100' && jp.noScroll
            : jp.panel && jp.rows === width < 900;
        report(`jp-verbs ${width}px: ${phone ? 'phone bar without a panel, tabs in line with the content' : 'desktop panel'}`, looks && jp.opaque && jp.fits, JSON.stringify(jp));

        // 點章節連結、從課次索引或對照詞的課次跳過去：標題都在頂欄下面，選中的章節也正確
        const land = (id) => j.evaluate((key) => {
            const el = document.getElementById(key);
            const range = document.createRange();
            range.selectNodeContents(el.querySelector('h3, .dic') ?? el);
            const bar = document.querySelector('.jv-head').getBoundingClientRect().bottom;
            return { gap: Math.round(range.getBoundingClientRect().top - bar), on: document.querySelector('header.top nav [aria-current]').textContent.trim() };
        }, id);
        const tabs = j.locator('header.top nav a.item');
        const names = (await tabs.allInnerTexts()).map((t) => t.trim());
        const hits = [];
        for (const i of [1, 0]) {
            if (phone) await tabs.nth(i).tap();
            else await tabs.nth(i).click();
            await j.waitForTimeout(700);
            hits.push({ ...(await land(decodeURIComponent((await tabs.nth(i).getAttribute('href')).slice(1)))), want: names[i] });
        }
        // 索引的刻度很窄，用座標按；索引捲到位置後才改網址，所以等動畫結束
        const tick = await j.locator('nav[aria-label="課次索引"] .grp.open a.tk').nth(8).boundingBox();
        await j.mouse.click(tick.x + tick.width / 2, tick.y + tick.height / 2);
        await j.waitForTimeout(1500);
        const hash = () => j.evaluate(() => decodeURIComponent(location.hash.slice(1)));
        hits.push(await land(await hash()));
        await j.locator('.table a[href^="#v"]').first().evaluate((e) => e.click());
        await j.waitForTimeout(700);
        hits.push(await land(await hash()));
        report(`jp-verbs ${width}px: headings stop below the bar`, hits.length === 4 && hits.every((h) => h.gap >= 8 && (!h.want || h.on === h.want)), JSON.stringify(hits));
        await j.context().close();
    }

    report('no page errors', errs.length === 0, errs.join(' / '));
    await b.close();
})();
