// 用唯讀連結打開同一份行程：讀出目前頁面的行程資料，放進新的裝置，伺服器回應只能檢視。p 是已經打開行程的頁面，me 是「我是誰」的成員
const offline = require('./offline.cjs');

module.exports = async function openReadonly(browser, p, base, options, me) {
    const Y = await import('yjs');
    const id = await p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).find((n) => n.startsWith('trip:')).slice(5));
    const updates = await p.evaluate(
        (name) =>
            new Promise((res) => {
                const open = indexedDB.open(name);
                open.onsuccess = () => {
                    const all = open.result.transaction('updates').objectStore('updates').getAll();
                    all.onsuccess = () => res(all.result.map((u) => [...u]));
                };
            }),
        'trip:' + id,
    );
    const state = [...Y.mergeUpdates(updates.map((u) => new Uint8Array(u)))];
    const ID = 'readonly1234';
    const ctx = await browser.newContext(options);
    await offline(ctx);
    await ctx.route(`**/trip/api/room/${ID}**`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"role":"view"}' }));
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    // 同一個網站的檔案，先寫入資料再打開行程
    await page.goto(new URL('trip.schema.json', base).toString());
    await page.evaluate(
        ([name, bytes, who]) =>
            new Promise((res, rej) => {
                if (who) localStorage.setItem(name.replace('trip:', 'trip-me:'), who);
                const open = indexedDB.open(name, 1);
                open.onupgradeneeded = () => {
                    open.result.createObjectStore('updates', { autoIncrement: true });
                    open.result.createObjectStore('custom');
                };
                open.onsuccess = () => {
                    const t = open.result.transaction('updates', 'readwrite');
                    t.objectStore('updates').add(new Uint8Array(bytes));
                    t.oncomplete = () => (open.result.close(), res());
                    t.onerror = () => rej(t.error);
                };
            }),
        ['trip:' + ID, state, me],
    );
    await page.goto(`${base}?layout=${options.isMobile ? 'phone' : 'desktop'}#/k/${ID}.viewsecret1234567890`);
    await page.locator('.home').waitFor({ state: 'detached' });
    return page;
};
