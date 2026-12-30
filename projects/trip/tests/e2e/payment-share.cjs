// 收款方式的加密（畫面和真正的伺服器）：建立旅程並填寫 → 開始共用 → 可編輯和唯讀的連結都看得到 → 修改會同步 → 讀不到的內容不會被蓋掉
// → http 的網頁不能讀也不寫入 → 網路上傳送的內容、伺服器的 SQLite 和 IndexedDB 裡都找不到原本的文字。
// 用法：先建置，再開 npx wrangler dev --persist-to <資料夾>，然後執行
//   node projects/trip/tests/e2e/payment-share.cjs http://localhost:3999 <資料夾> [截圖的資料夾]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const openTrip = require('../design/lib/open.cjs');

const [base = 'http://localhost:3999', state, shots] = process.argv.slice(2);
const APP = `${base}/trip/`;
const { port } = new URL(base);
// 不是 localhost 的 http 網址：瀏覽器不提供 crypto.subtle
const HTTP = `http://trip.test:${port}/trip/`;
// 銀行代號-帳戶
const FIRST = '000-111122223333';
const SECOND = '013-444455556666';
const THIRD = '000-777788889999';
const REMOVED = '000-121234345656';
const NEVER = '000-909080807070';
const WORDS = [FIRST, SECOND, THIRD, REMOVED, NEVER].map((w) => w.slice(4));
const leaks = (bytes) => WORDS.filter((w) => bytes.includes(Buffer.from(w)) || bytes.includes(Buffer.from(w, 'utf16le')) || bytes.includes(Buffer.from(JSON.stringify(w).slice(1, -1))) || bytes.includes(Buffer.from(encodeURIComponent(w))));

let failed = 0;
const report = (name, ok, extra) => {
    if (!ok) failed++;
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && extra !== undefined ? '  ' + JSON.stringify(extra).slice(0, 600) : ''));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP trip.test 127.0.0.1'] });
    const errors = [];
    const traffic = { frames: 0, bodies: 0, bytes: 0, found: [] };
    const pending = [];
    const scan = (kind, data) => {
        const bytes = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
        traffic[kind]++;
        traffic.bytes += bytes.length;
        traffic.found.push(...leaks(bytes));
    };
    const device = async (options = {}) => {
        const ctx = await browser.newContext({ viewport: { width: 1200, height: 860 }, deviceScaleFactor: 2, serviceWorkers: 'block', ...options });
        const p = await ctx.newPage();
        p.setDefaultTimeout(8000);
        p.on('pageerror', (e) => errors.push(e.message));
        p.on('websocket', (ws) => {
            ws.on('framesent', (f) => scan('frames', f.payload));
            ws.on('framereceived', (f) => scan('frames', f.payload));
        });
        p.on('request', (r) => {
            scan('bodies', r.url());
            if (r.postDataBuffer()) scan('bodies', r.postDataBuffer());
        });
        p.on('response', (r) => {
            if (r.url().includes('/api/')) pending.push(r.body().then((b) => scan('bodies', b), () => {}));
        });
        return p;
    };
    const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
    const isPhone = (p) => p.viewportSize().width < 700;
    const press = (p, loc) => (isPhone(p) ? loc.tap() : loc.click());
    const tab = async (p, name) => {
        await (isPhone(p) ? p.locator(`nav.tabbar button[aria-label="${name}"]`) : p.locator('header button', { hasText: name })).first().dispatchEvent('click');
        await wait(700);
    };
    const shot = async (p, name) => shots && (await p.screenshot({ path: path.join(shots, `${name}.png`) }));
    const settings = (p) => p.locator('[role="dialog"][aria-label="分帳設定"]');
    const openMember = async (p, name) => {
        if (!(await settings(p).count())) {
            await press(p, p.locator('.splitwrap button[aria-label="分帳設定"]'));
            await wait(600);
        }
        await press(p, settings(p).locator('.members button', { hasText: name }));
        await wait(400);
        // 兩個欄位存成一個值
        const [bank, account] = ['銀行代號', '帳戶'].map((label) => settings(p).getByLabel(`${name}的${label}`));
        return {
            bank,
            account,
            value: async () => `${await bank.inputValue()}-${await account.inputValue()}`,
            fill: async (text) => {
                const [code = '', number = ''] = text.split('-');
                await bank.fill(code);
                await account.fill(number);
            },
        };
    };
    const leave = async (p) => {
        await p.keyboard.press('Escape');
        await settings(p).waitFor({ state: 'detached' });
        await wait(300);
    };
    const panel = (p) => p.locator('[role="dialog"]').filter({ has: p.locator('.detail .amount') });
    const debtTo = (p, name) => p.locator('.settle section', { has: p.getByRole('heading', { name: '欠錢還錢', exact: true }) }).locator('.lr').filter({ hasText: new RegExp(`→[\\s\\S]*${name}`) }).first();
    const openDebt = async (p, name) => {
        await press(p, debtTo(p, name).locator('.hit'));
        await panel(p).waitFor();
        await wait(400);
    };
    const closeDebt = async (p) => {
        await p.keyboard.press('Escape');
        await panel(p).waitFor({ state: 'detached' });
        await wait(200);
    };
    /** 收款方式的標題有沒有寫「加密儲存」 */
    const marked = async (p) => (await panel(p).getByRole('heading', { name: /的收款方式/ }).innerText()).endsWith('的收款方式 · 加密儲存');
    const until = async (fn, ms = 15000) => {
        for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await fn().catch(() => false)) return true;
        return false;
    };
    const textIs = (p, text) => until(async () => (await panel(p).locator('.payment .text').allInnerTexts()).join('-') === text);
    /** 本機快取裡的全部內容 */
    const cacheOf = async (p) =>
        Buffer.concat(
            (
                await p.evaluate(async () => {
                    const out = [];
                    for (const { name } of await indexedDB.databases()) {
                        const db = await new Promise((res) => (indexedDB.open(name).onsuccess = (e) => res(e.target.result)));
                        const all = await new Promise((res) => (db.transaction('updates').objectStore('updates').getAll().onsuccess = (e) => res(e.target.result)));
                        db.close();
                        out.push(...all.map((u) => [...u]));
                    }
                    return [...out, [...new TextEncoder().encode(JSON.stringify({ ...localStorage }))]];
                })
            ).map((a) => Buffer.from(a)),
        );

    try {
        // ── 只存在這台裝置的旅程：修改、刪除，再開始共用 ──
        const a = await device();
        await openTrip(a, `${APP}?layout=desktop`);
        await wait(600);
        await tab(a, '分帳');
        const receiver = await debtTo(a, '').locator('.person .t').nth(1).innerText();
        const others = (await a.evaluate(() => [...document.querySelectorAll('.settle .person .t')].map((e) => e.textContent))).filter((n) => n !== receiver);
        const other = others[0];
        for (const [who, text] of [[receiver, FIRST], [other, REMOVED], [other, ''], [receiver, SECOND]]) {
            const field = await openMember(a, who);
            await field.fill(text);
            await press(a, settings(a).getByRole('button', { name: '完成', exact: true }));
            await wait(250);
        }
        await leave(a);
        report('before sharing: the text is only on this device', leaks(await cacheOf(a)).length > 0 && traffic.found.length === 0, traffic);
        await openDebt(a, receiver);
        report('before sharing: the heading does not say it is encrypted', !(await marked(a)));
        await closeDebt(a);
        await tab(a, '更多');
        await a.locator('.morecard', { hasText: '共用' }).first().click();
        await a.getByRole('button', { name: '開啟雲端同步與共用' }).click();
        await a.locator('input[aria-label="唯讀連結"]').waitFor();
        const edit = await a.locator('input[aria-label="可編輯連結"]').inputValue();
        const view = await a.locator('input[aria-label="唯讀連結"]').inputValue();
        report('after sharing: the cache has no readable text', leaks(await cacheOf(a)).length === 0, leaks(await cacheOf(a)));
        await a.keyboard.press('Escape');
        await wait(400);

        // ── 可編輯和唯讀的連結 ──
        const b = await device();
        const c = await device(phone);
        for (const [p, link, kind] of [[b, edit, 'edit link'], [c, view, 'view link, phone']]) {
            await p.goto(link.replace('/trip/', `/trip/?layout=${isPhone(p) ? 'phone' : 'desktop'}`));
            await p.locator('nav.tabbar, header button').first().waitFor();
            await wait(1500);
            await tab(p, '分帳');
            await openDebt(p, receiver);
            report(`${kind}: the payment details are readable`, (await textIs(p, SECOND)) && (await panel(p).getByRole('button', { name: /^複製(銀行代號|帳戶)$/ }).count()) === 2);
            report(`${kind}: the heading says it is encrypted`, await marked(p));
            await shot(p, `e2e-readable-${isPhone(p) ? 'view-phone' : 'edit-desktop'}`);
        }
        await closeDebt(b);

        const key = edit.split('#/k/')[1];
        const [id, secret] = key.split('.');
        const Y = await import('yjs');
        const members = async () => {
            const doc = new Y.Doc();
            Y.applyUpdate(doc, new Uint8Array(await (await fetch(`${base}/trip/api/room/${id}/state`, { headers: { 'x-trip-key': secret } })).arrayBuffer()));
            return doc.getMap('trip').toJSON().members;
        };

        // ── 修改後同步到其他裝置 ──
        await tab(a, '分帳');
        await openDebt(a, receiver);
        const field = await openMember(b, receiver);
        report('settings: the edit link shows the saved text', (await field.value()) === SECOND);
        // 從代號移到帳戶時還沒有儲存：只有代號的內容不會送出去
        const old = await members();
        await field.bank.fill('000');
        await field.account.fill('');
        await wait(800);
        await field.account.blur();
        await wait(800);
        report('a half-filled change is not saved', JSON.stringify(await members()) === JSON.stringify(old) && (await textIs(a, SECOND)));
        await field.fill(THIRD);
        await field.account.blur();
        report('a change on the edit link reaches the first device', await textIs(a, THIRD));
        report('a change on the edit link reaches the view link', await textIs(c, THIRD));
        await leave(b);
        await b.locator('header button[aria-label="復原"]').click();
        report('undo restores the old text on the other device', await textIs(a, SECOND));
        await b.locator('header button[aria-label="重做"]').click();
        report('redo works', await textIs(a, THIRD));
        await closeDebt(a);

        // ── http 的網頁 ──
        const before = await members();
        const sealed = before.find((m) => m.name === receiver).paymentEnc;
        report('the server has only the sealed value', /^enc:v1:/.test(sealed) && before.every((m) => !('payment' in m)), before);
        for (const [options, kind] of [[{}, 'desktop'], [phone, 'phone']]) {
            const h = await device(options);
            await h.goto(`${HTTP}?layout=${kind}#/k/${key}`);
            await h.locator('nav.tabbar, header button').first().waitFor();
            await wait(1500);
            report(`http, ${kind}: no crypto.subtle`, !(await h.evaluate(() => window.isSecureContext || !!crypto.subtle)));
            await tab(h, '分帳');
            await openDebt(h, receiver);
            const text = await panel(h).innerText();
            report(`http, ${kind}: the detail shows the error, without a copy button or the sealed value`, text.includes('無法讀取收款方式') && !text.includes('加密儲存') && !text.includes('複製') && !text.includes('enc:') && (await panel(h).locator('input, textarea').count()) === 0, text);
            await shot(h, `e2e-http-detail-${kind}`);
            await closeDebt(h);
            const locked = await openMember(h, receiver);
            report(`http, ${kind}: the settings show the error and no field`, (await locked.bank.count()) + (await locked.account.count()) === 0 && (await settings(h).innerText()).includes('無法讀取收款方式'));
            await shot(h, `e2e-http-settings-${kind}`);
            const empty = await openMember(h, other);
            await empty.fill(NEVER);
            await empty.account.blur();
            const notice = h.locator('.noticebar');
            await notice.waitFor();
            report(`http, ${kind}: typed text is not saved and a notice says so`, (await notice.innerText()).includes('收款方式未儲存'), await notice.innerText());
            await shot(h, `e2e-http-notice-${kind}`);
            await leave(h);
            await h.context().close();
        }
        report('http: nothing changed on the server', JSON.stringify(await members()) === JSON.stringify(before));

        // ── 損壞的內容：欄位可以重填，沒有填就不會改 ──
        const YProvider = (await import('y-partyserver/provider')).default;
        const doc = new Y.Doc();
        const provider = new YProvider(new URL(base).host, id, doc, { prefix: `/trip/api/room/${id}`, params: { k: secret }, protocol: 'ws', disableBc: true });
        await new Promise((r) => (provider.synced ? r() : provider.once('synced', r)));
        const stored = () => doc.getMap('trip').get('members').toArray().find((m) => m.get('name') === receiver);
        const damaged = sealed.slice(0, -6) + 'AAAAAA';
        stored().set('paymentEnc', damaged);
        const lost = await openMember(b, receiver);
        report('damaged value: the settings say so', await until(async () => (await settings(b).innerText()).includes('無法讀取收款方式')));
        await shot(b, 'e2e-damaged-settings');
        await lost.bank.focus();
        await lost.account.focus();
        await lost.account.blur();
        await leave(b);
        await wait(500);
        report('damaged value: an empty field does not overwrite it', stored().get('paymentEnc') === damaged);
        report('damaged value: the open detail on the view link shows the error', await until(async () => (await panel(c).innerText()).includes('無法讀取收款方式')));
        await (await openMember(b, receiver)).fill(FIRST);
        await leave(b);
        report('damaged value: new text replaces it', (await textIs(c, FIRST)) && stored().get('paymentEnc') !== damaged);
        await a.reload();
        await wait(1500);
        await tab(a, '分帳');
        await openDebt(a, receiver);
        report('after a reload the text is readable', await textIs(a, FIRST));

        // ── AI、YAML 和行事曆 ──
        const viewKey = view.split('#/k/')[1];
        for (const url of [`/yaml/${key}`, `/yaml/${viewKey}`, `/cal/${viewKey}.ics`]) {
            const body = Buffer.from(await (await fetch(`${base}/trip/api${url}`)).arrayBuffer());
            report(`${url.split('/')[1]}: no payment details`, body.length > 100 && leaks(body).length === 0 && !/enc:v1|payment/.test(body.toString()));
        }

        // ── 傳送的內容和伺服器的檔案 ──
        await wait(3000);
        await Promise.all(pending);
        report(`network: no readable text in ${traffic.frames} WebSocket frames and ${traffic.bodies} URLs and bodies`, traffic.frames > 20 && traffic.found.length === 0, traffic);
        // 有問題的程式寫入沒有加密的內容：伺服器不儲存，也從文件裡拿掉（同時在線上的可編輯裝置會先收到，所以放在上面的檢查之後）
        stored().set('payment', REMOVED);
        report('a plaintext value from another program is removed by the server', await until(async () => !stored().has('payment')));
        provider.destroy();
        await wait(1000);
        if (state) {
            const files = fs.readdirSync(state, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
            const data = files.map((f) => [path.basename(f), fs.readFileSync(f)]);
            const hits = data.filter(([, d]) => leaks(d).length).map(([f, d]) => [f, leaks(d)]);
            const withSealed = data.filter(([, d]) => d.includes('enc:v1:')).length;
            report(`server files: no readable text in ${files.length} files (${files.filter((f) => f.endsWith('-wal')).length} WAL)`, withSealed > 0 && hits.length === 0, { hits, withSealed });
        }
    } catch (e) {
        report('no exception', false, e.stack);
    }
    report('no page errors', errors.length === 0, errors);
    await browser.close();
    process.exit(failed ? 1 : 0);
})();
