// 「我是誰」和成員同步（兩個瀏覽器、真正的伺服器）：輸入名稱會新增成員並選取，同名就選取；線上頭像的名字和顏色跟著成員，
// 改名、改顏色、移除成員後馬上更新；沒有選成員的人維持自己的顏色；唯讀連結只改顯示名稱；內容相同時不送出。
// 用法：先建置，再開 npx wrangler dev，然後執行
//   node projects/trip/tests/e2e/member-sync.cjs http://localhost:3999 [截圖的資料夾]
const path = require('path');
const { chromium } = require('playwright');
const openTrip = require('../design/lib/open.cjs');

const [base = 'http://localhost:3999', shots] = process.argv.slice(2);
let failed = 0;
const report = (name, ok, extra) => {
    if (!ok) failed++;
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && extra !== undefined ? '  ' + JSON.stringify(extra).slice(0, 500) : ''));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn().catch(() => false)) return true;
    return false;
};

(async () => {
    const browser = await chromium.launch();
    const errors = [];
    const device = async () => {
        const ctx = await browser.newContext({ viewport: { width: 1200, height: 860 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
        const p = await ctx.newPage();
        p.setDefaultTimeout(8000);
        p.on('pageerror', (e) => errors.push(e.message));
        p.on('websocket', (ws) => ws.on('framesent', () => (p.frames_ = (p.frames_ ?? 0) + 1)));
        return p;
    };
    const share = (p) => p.locator('[role="dialog"]').filter({ has: p.locator('.idcard') });
    const openShare = async (p) => {
        if (!(await share(p).count())) await p.locator('header button', { hasText: '共用' }).last().click();
        await share(p).waitFor();
    };
    const close = async (p) => {
        await p.keyboard.press('Escape');
        await p.locator('[role="dialog"]').waitFor({ state: 'detached' });
        await wait(200);
    };
    const chips = (p) => share(p).getByRole('group', { name: '選擇行程成員' }).locator('button').evaluateAll((els) => els.map((e) => [e.textContent.trim(), e.getAttribute('aria-pressed') === 'true' || e.classList.contains('on')]));
    const apply = async (p, name) => {
        await openShare(p);
        await share(p).getByLabel('自訂顯示名稱').fill(name);
        await share(p).getByRole('button', { name: '套用', exact: true }).click();
        await wait(400);
    };
    const tab = async (p, name) => {
        await p.locator('header button', { hasText: name }).first().dispatchEvent('click');
        await wait(600);
    };
    // 頂欄的線上頭像：完整的名稱和顏色
    const online = (p) => p.locator('header .presencebtn .avatar').evaluateAll((els) => els.map((e) => ({ name: e.title.replace('（檢視中）', ''), color: getComputedStyle(e).backgroundColor })));
    // 分帳設定裡成員的顏色
    const colors = async (p) => {
        await tab(p, '分帳');
        await p.locator('.splitwrap button[aria-label="分帳設定"]').click();
        await wait(500);
        const out = Object.fromEntries(await p.locator('[role="dialog"] .members button').evaluateAll((els) => els.filter((e) => e.querySelector('.avatar')).map((e) => [e.textContent.trim().slice(1), getComputedStyle(e.querySelector('.avatar')).backgroundColor])));
        await close(p);
        return out;
    };
    const rename = async (p, from, to) => {
        await tab(p, '分帳');
        await p.locator('.splitwrap button[aria-label="分帳設定"]').click();
        await wait(500);
        const dialog = p.locator('[role="dialog"][aria-label="分帳設定"]');
        await dialog.locator('.members button', { hasText: from }).click();
        await dialog.getByLabel('成員名稱').fill(to);
        await dialog.getByRole('button', { name: '完成', exact: true }).click();
        await wait(300);
        await close(p);
    };

    try {
        const a = await device();
        await openTrip(a, `${base}/trip/?layout=desktop`);
        await wait(600);
        await openShare(a);
        await share(a).getByRole('button', { name: '開啟雲端同步與共用' }).click();
        await a.locator('input[aria-label="唯讀連結"]').waitFor();
        await until(async () => !!(await a.locator('input[aria-label="唯讀連結"]').inputValue()));
        const edit = await a.locator('input[aria-label="可編輯連結"]').inputValue();
        const view = await a.locator('input[aria-label="唯讀連結"]').inputValue();
        await close(a);
        const b = await device();
        await b.goto(edit.replace('/trip/', '/trip/?layout=desktop'));
        await b.locator('header .presencebtn').waitFor();
        report('two devices are online', await until(async () => (await online(a)).length === 1 && (await online(b)).length === 1));
        const visitor = (await online(a))[0];
        report('nobody chosen: 訪客', visitor.name === '訪客', visitor);

        // ── 選成員：顏色和名字跟著成員 ──
        const palette = await colors(a);
        await openShare(b);
        await share(b).getByRole('group', { name: '選擇行程成員' }).getByRole('button', { name: '美' }).click();
        report('a chosen member: the online avatar has the name', await until(async () => (await online(a))[0].name === '美'), await online(a));
        report('a chosen member: the online avatar has the colour of the member', await until(async () => (await online(a))[0].color === palette['美'], 2000), { online: await online(a), palette });
        await close(b);
        await rename(a, '美', '小美');
        report('a rename on another device updates the online name at once', await until(async () => (await online(a))[0].name === '小美', 3000), await online(a));
        if (shots) await a.screenshot({ path: path.join(shots, 'member-online.png') });

        // ── 重新整理：資料比連線晚載入時也一樣 ──
        await b.reload();
        await b.locator('header .presencebtn').waitFor();
        report('after a reload: the member name and colour', await until(async () => (await online(a)).length === 1 && (await online(a))[0].name === '小美' && (await online(a))[0].color === palette['美'], 6000), await online(a));

        // 沒有選成員時的顏色依連線決定，重新整理後會不同：先取消選擇，記下這次的顏色
        await openShare(b);
        await share(b).getByRole('group', { name: '選擇行程成員' }).getByRole('button', { name: '小美' }).click();
        report('a chosen member can be cleared: 訪客', await until(async () => (await online(a))[0].name === '訪客', 3000), await online(a));
        const again = (await online(a))[0];

        // ── 輸入名稱 ──
        await apply(b, ' 小新 ');
        report('a new name becomes a member and is chosen', JSON.stringify((await chips(b)).filter(([, on]) => on)) === '[["小新",true]]' && (await chips(b)).length === 4, await chips(b));
        report('the split settings have the new member, in the same colour as online', await until(async () => { const c = await colors(a); return !!c['小新'] && (await online(a))[0].name === '小新' && (await online(a))[0].color === c['小新']; }), { online: await online(a), colors: await colors(a) });
        if (shots) await b.screenshot({ path: path.join(shots, 'member-applied.png') });
        await apply(b, '華');
        report('an existing name is chosen, no second member', (await chips(b)).filter(([n]) => n === '華').length === 1 && (await chips(b)).find(([n]) => n === '華')[1] && (await chips(b)).length === 4, await chips(b));
        await apply(b, '小光');
        await close(b);
        await b.locator('header button[aria-label="復原"]').click();
        await wait(400);
        await openShare(b);
        report('one undo removes the new member; the name is 訪客', (await chips(b)).length === 4 && !(await chips(b)).some(([, on]) => on) && (await share(b).locator('.who').innerText()).includes('訪客'), await chips(b));
        report('the removed member is 訪客 online, in the colour of a visitor', await until(async () => (await online(a))[0].name === '訪客' && (await online(a))[0].color === again.color), { online: await online(a), again });
        await close(b);

        // ── 沒有修改時不送出 ──
        await wait(1500);
        const before = [a.frames_, b.frames_];
        await wait(4000);
        report('nothing is sent while nothing changes', a.frames_ - before[0] <= 1 && b.frames_ - before[1] <= 1, { before, after: [a.frames_, b.frames_] });

        // ── 唯讀連結 ──
        const c = await device();
        await c.goto(view.replace('/trip/', '/trip/?layout=desktop'));
        await c.locator('header .presencebtn').waitFor();
        await wait(1500);
        await apply(c, '看的人');
        report('read-only: only the display name', (await share(c).locator('.who').innerText()).includes('看的人') && (await chips(c)).length === 4 && !(await chips(c)).some(([, on]) => on), await chips(c));
        await openShare(a);
        report('read-only: no new member on the other device', (await chips(a)).length === 4, await chips(a));
    } catch (e) {
        report('no exception', false, e.stack);
    }
    report('no page errors', errors.length === 0, errors);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
