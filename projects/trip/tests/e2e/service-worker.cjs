// 驗證離線使用（offline/sw.js）：斷線重開、部署新版、兩個設定、緊急停用和下載失敗。
// 先建置：npm run build。測試自己開一個伺服器，內容是 dist/trip/，可以換版本、斷線和回傳錯誤。
// 用法（從 repo 根目錄）：
//   node projects/trip/tests/e2e/service-worker.cjs <dist 資料夾> [--api http://localhost:3999] [--port 3982] [--browser webkit --exec <路徑>] [--shots <資料夾>] [--only <文字>]
// --api 是 wrangler dev 的網址，共用旅程的測試需要；沒有時略過。
const http = require('http');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { createHash } = require('crypto');
const playwright = require('playwright');

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const DIST = path.resolve(args[0]);
const PORT = +opt('port', 3982);
const API = opt('api', '');
const ENGINE = opt('browser', 'chromium');
const SHOTS = opt('shots', '');
const ONLY = opt('only', '');
const URL_ = `http://localhost:${PORT}/trip/`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const report = (name, ok, extra) => {
    if (!ok) failed++;
    if (Array.isArray(extra?.urls)) extra = { ...extra, urls: extra.urls.length };
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && extra !== undefined ? '  ' + JSON.stringify(extra) : ''));
};
/** 等到條件成立，最多 ms 毫秒 */
async function until(fn, ms = 10000) {
    const end = Date.now() + ms;
    for (;;) {
        const v = await Promise.resolve(fn()).catch(() => undefined);
        if (v) return v;
        if (Date.now() > end) return undefined;
        await wait(50);
    }
}

// ── 測試伺服器 ──
const site = { files: new Map(), down: false, answer: () => undefined, log: [] };
function readDist() {
    const files = new Map();
    const walk = (dir, url) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (e.isDirectory()) walk(path.join(dir, e.name), `${url}${e.name}/`);
            else files.set(e.name === 'index.html' ? url : url + e.name, { type: TYPES[path.extname(e.name)] ?? 'application/octet-stream', body: fs.readFileSync(path.join(dir, e.name)) });
        }
    };
    walk(path.join(DIST, 'trip'), '/trip/');
    for (const f of ['favicon.svg', 'favicon.ico', 'icon-192.png', 'icon-512.png']) {
        if (fs.existsSync(path.join(DIST, f))) files.set(`/${f}`, { type: TYPES[path.extname(f)], body: fs.readFileSync(path.join(DIST, f)) });
    }
    return files;
}
const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, URL_);
    site.log.push(`${req.method} ${pathname}`);
    if (pathname.startsWith('/trip/api/')) {
        if (!API) return res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}');
        const to = new URL(req.url, API);
        const out = http.request(to, { method: req.method, headers: { ...req.headers, host: to.host } }, (r) => (res.writeHead(r.statusCode, r.headers), r.pipe(res)));
        out.on('error', () => res.destroy());
        return req.pipe(out);
    }
    const special = site.answer(pathname, req, res);
    if (special) return;
    // 和 Cloudflare 的靜態資源相同：每次都要重新驗證，用 ETag 避免重新下載
    const f = site.files.get(pathname);
    if (!f) return res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><title>404</title><p>找不到頁面</p>');
    const etag = `"${createHash('sha1').update(f.body).digest('hex')}"`;
    const headers = { 'content-type': f.type, 'cache-control': 'public, max-age=0, must-revalidate', etag };
    if (pathname.startsWith('/trip/connect/')) Object.assign(headers, { 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
    if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    res.writeHead(200, headers).end(f.body);
});
server.on('connection', (s) => site.down && s.destroy());
server.on('upgrade', (req, socket, head) => {
    if (!API || site.down) return socket.destroy();
    const to = new URL(API);
    const up = net.connect(+to.port || 80, to.hostname, () => {
        up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries({ ...req.headers, host: to.host }).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
        up.write(head);
        up.pipe(socket).pipe(up);
    });
    const end = () => (up.destroy(), socket.destroy());
    up.on('error', end).on('close', end);
    socket.on('error', end).on('close', end);
    sockets.add(socket);
});
const sockets = new Set();
/** 斷線和恢復：伺服器真的不回應，瀏覽器也標示為離線。marked 是 false 時瀏覽器仍然以為有網路 */
async function network(ctx, on, marked = true) {
    site.down = !on;
    if (!on) {
        server.closeAllConnections();
        for (const s of sockets) s.destroy();
        sockets.clear();
    }
    if (marked) await ctx.setOffline(!on);
}

(async () => {
    const { buildApp, withBuild } = await import(path.join(__dirname, '../../offline/integration.mjs'));
    const v1 = readDist();
    const stopJs = fs.readFileSync(path.join(__dirname, '../../offline/stop.js'));
    const buildIn = (files) => /name="trip-build" content="(\w+)"/.exec(files.get('/trip/').body.toString())?.[1];
    /** 另一個版本：程式的內容和檔名都改變，字體不變 */
    function release(tag) {
        const files = new Map(v1);
        const old = [...files.keys()].find((k) => /\/DesignApp\.[^/]+\.js$/.test(k));
        const name = `/trip/_astro/DesignApp.${tag}.js`;
        files.set(name, { ...files.get(old), body: Buffer.concat([files.get(old).body, Buffer.from(`\nwindow.__release = "${tag}";\n`)]) });
        files.delete(old);
        const html = files.get('/trip/').body.toString().replace(/<meta name="trip-build"[^>]*>/, '').replaceAll(path.basename(old), path.basename(name));
        const assets = new Map([...files].filter(([k]) => k.startsWith('/trip/_astro/')).map(([k, f]) => [k.slice('/trip/_astro/'.length), f.body]));
        const app = buildApp(html, assets, '/trip/');
        files.set('/trip/', { ...v1.get('/trip/'), body: Buffer.from(withBuild(html, app.build)) });
        files.set('/trip/sw.js', { ...v1.get('/trip/sw.js'), body: Buffer.from(v1.get('/trip/sw.js').body.toString().replace(/= \{"build".*\};/, () => `= ${JSON.stringify(app)};`)) });
        return files;
    }
    /** 緊急停用的版本（建置時 TRIP_OFFLINE=off） */
    function stopRelease() {
        const files = new Map(release('stopped'));
        files.set('/trip/', { ...files.get('/trip/'), body: Buffer.from(files.get('/trip/').body.toString().replace(/(name="trip-build" content=")\w+/, '$1off')) });
        files.set('/trip/sw.js', { ...files.get('/trip/sw.js'), body: stopJs });
        return files;
    }
    const v2 = release('second2');
    const v3 = release('third333');

    await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
    const browser = await playwright[ENGINE].launch(opt('exec', '') ? { executablePath: opt('exec') } : {});
    const errs = [];
    const device = async (o = {}) => {
        const phone = o.phone !== false;
        const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 2, ...o.context });
        ctx.setDefaultTimeout(8000);
        // Playwright 的 WebKit 會把已經處理的連線錯誤也當成 pageerror，所以 WebKit 另外用 unhandledrejection 和 error 檢查
        await ctx.addInitScript(() => {
            for (const type of ['unhandledrejection', 'error']) window.addEventListener(type, (e) => console.log('UNHANDLED ' + (e.reason?.message ?? e.message)));
        });
        ctx.on('console', (m) => m.text().startsWith('UNHANDLED') && errs.push(m.text()));
        ctx.on('page', (p) => p.on('pageerror', (e) => ENGINE === 'webkit' || errs.push(e.message)));
        return ctx;
    };
    const open = async (ctx, hash = '') => {
        const p = await ctx.newPage();
        await p.goto(URL_ + hash);
        return p;
    };
    /** 這個來源的 Service Worker 和快取 */
    const state = (p) =>
        p.evaluate(async () => {
            const apps = (await caches.keys()).filter((n) => n.startsWith('trip-app:'));
            const urls = (await Promise.all((await caches.keys()).map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))).flat();
            const regs = (await navigator.serviceWorker.getRegistrations()).map((r) => ({ scope: new URL(r.scope).pathname, active: r.active?.state, busy: !!(r.installing || r.waiting) }));
            return { apps, urls, regs, build: document.querySelector('meta[name="trip-build"]')?.content };
        });
    /** 沒有 Service Worker 和快取。等待移除時不能用 state：它的 caches.open 會再建立剛刪除的快取 */
    const gone = (p) => p.evaluate(async () => !(await navigator.serviceWorker.getRegistrations()).length && !(await caches.keys()).some((n) => n.startsWith('trip-app:')));
    /** 等到只有這個版本的快取，而且檔案完整 */
    const settled = (p, files) =>
        until(async () => {
            const s = await state(p);
            const want = JSON.parse(/= (\{"build".*\});/.exec(files.get('/trip/sw.js').body.toString())[1]);
            return s.regs.length === 1 && s.regs[0].active === 'activated' && !s.regs[0].busy && s.apps.join() === `trip-app:${want.build}` && s.urls.length === want.files.length && s;
        }, 20000);
    /** 檢查更新，等安裝成功或失敗 */
    async function update(p) {
        await p.evaluate(() => navigator.serviceWorker.getRegistration('/trip/').then((r) => r.update()).catch(() => {}));
        await wait(200);
        await until(async () => !(await state(p)).regs[0].busy);
        await wait(300);
    }
    const homeReady = (p) => p.locator('.home').waitFor({ timeout: 8000 }).then(() => true, () => false);
    const tripReady = (p) => p.locator('[data-drag-id]').first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    /** 從首頁打開旅程，沒有旅程時建立範例 */
    const enterSample = async (p) => {
        await homeReady(p);
        const has = await p.locator('.home .lr').count();
        await (has ? p.locator('.home .lr .hit') : p.locator('.home button', { hasText: '範例' })).first().click();
        return tripReady(p);
    };
    const reload = (p) => p.reload({ timeout: 10000 }).then(() => true, () => false);
    const openMore = async (p) => {
        await p.getByRole('button', { name: '更多', exact: true }).last().click();
        await p.locator('.morecard strong', { hasText: '離線使用' }).waitFor();
    };
    // 用標題找，不比對說明文字：「清除快取」的說明也有「離線使用」
    const card = (p, name) => p.locator('.morecard', { has: p.locator('strong', { hasText: name }) });
    const hint = async (p, name) => (await card(p, name).locator('.mchint').innerText()).trim();
    const hintIs = (p, name, text) => until(async () => (await hint(p, name)) === text, 15000);
    const shot = async (p, name) => SHOTS && (await wait(400), await p.screenshot({ path: path.join(SHOTS, `${ENGINE}-${name}.png`) }));
    const reset = (files = v1) => Object.assign(site, { files, down: false, answer: () => undefined, log: [] });

    const tests = {
        async '第一次打開後可以離線使用'() {
            const ctx = await device();
            let p = await open(ctx);
            const s = await settled(p, v1);
            report('第一次打開後安裝完成，全部的檔案都存下來', !!s && s.regs[0].scope === '/trip/', await state(p));
            await enterSample(p);
            const hash = await p.evaluate(() => location.hash);
            const cards = await p.locator('[data-drag-id]').count();
            await network(ctx, false);
            report('斷線後重新整理旅程（#/t/）', (await reload(p)) && (await tripReady(p)) && (await p.locator('[data-drag-id]').count()) === cards);
            await p.close();
            p = await open(ctx).catch(() => undefined);
            report('斷線後開新分頁（/trip/）', !!p && (await homeReady(p)) && (await p.locator('.home .lr').count()) === 1);
            const q = await ctx.newPage();
            await q.goto(`${URL_}?layout=desktop${hash}`).catch(() => {});
            report('斷線後打開有查詢字串的網址', await tripReady(q));
            await ctx.close();
        },

        async '共用旅程'() {
            if (!API) return console.log('SKIP 共用旅程（沒有 --api）');
            const a = await device();
            const p = await open(a);
            await settled(p, v1);
            await enterSample(p);
            await openMore(p);
            await card(p, '雲端同步與共用').click();
            await p.getByRole('button', { name: '開啟雲端同步與共用' }).click();
            const key = await until(() => p.evaluate(() => /^#\/k\/(.+)$/.exec(location.hash)?.[1]), 15000);
            report('建立共用旅程', !!key);
            await until(async () => (await p.locator('.statuscard').innerText()).includes('已同步'));
            await network(a, false);
            await reload(p);
            report('斷線後重新整理共用旅程（#/k/）', await tripReady(p));

            // 斷線時改停留時間，重新整理後還在；恢復網路後另一台裝置看得到
            const other = await device();
            report('斷線時可以修改旅程', await editStay(p));
            await wait(300);
            await reload(p);
            report('斷線修改後重新整理，修改還在', await edited(p));
            await network(a, true);
            const q = await open(other, `#/k/${key}`);
            report('恢復網路後同步到另一台裝置', await edited(q));

            // key 不能出現在快取的網址和內容裡，API 也不能存下來
            const secret = key.split('.')[1];
            const leak = await p.evaluate(async (secret) => {
                const bad = [];
                for (const n of await caches.keys()) {
                    const c = await caches.open(n);
                    for (const r of await c.keys()) {
                        if (r.url.includes(secret) || r.url.includes('/api/') || r.url.includes('#')) bad.push(r.url);
                        const res = await c.match(r);
                        if (/html|javascript|json/.test(res.headers.get('content-type') ?? '') && (await res.text()).includes(secret)) bad.push(r.url);
                    }
                }
                return bad;
            }, secret);
            report('快取裡沒有 API 和旅程的 key', leak.length === 0, leak);
            await a.close();
            await other.close();
        },

        async '部署新版'() {
            const ctx = await device();
            const p = await open(ctx);
            await settled(p, v1);
            await enterSample(p);
            site.files = v2;
            site.log = [];
            const q = await open(ctx);
            report('部署新版後，下一次打開就是新版', (await homeReady(q)) && (await q.evaluate(() => window.__release)) === 'second2');
            await until(async () => (await state(q)).apps.includes(`trip-app:${buildIn(v2)}`) && !(await state(q)).regs[0].busy, 15000);
            await wait(1500);
            const fonts = site.log.filter((l) => l.endsWith('.woff2'));
            report('更新時不重新下載沒有改變的字體', fonts.length === 0, fonts.length);
            // 舊頁面還開著：伺服器已經沒有舊檔案，要從快取拿
            const oldJs = [...v1.keys()].find((k) => /\/DesignApp\.[^/]+\.js$/.test(k));
            const got = await p.evaluate(async (u) => (await fetch(u)).status, oldJs);
            const s = await state(p);
            report('舊頁面還開著時，舊版本的檔案還拿得到', got === 200 && s.apps.length === 2, { got, apps: s.apps });
            await p.getByRole('button', { name: '更多', exact: true }).last().click();
            report('舊頁面可以繼續操作', await card(p, '離線使用').waitFor({ timeout: 3000 }).then(() => true, () => false));
            await reload(p);
            report('舊頁面重新整理後變成新版，舊快取被刪除', !!(await settled(p, v2)) && (await p.evaluate(() => window.__release)) === 'second2', await state(p));
            await network(ctx, false);
            await reload(p);
            await tripReady(p);
            const now = await p.evaluate(() => ({ release: window.__release, build: document.querySelector('meta[name="trip-build"]').content }));
            report('斷線後打開的也是新版，頁面和程式是同一版', now.release === 'second2' && now.build === buildIn(v2), now);
            await ctx.close();
        },

        async '更新下載到一半失敗'() {
            const ctx = await device();
            const p = await open(ctx);
            await settled(p, v1);
            site.files = v2;
            // 頁面用的程式下載到一半斷線
            site.answer = (u, req, res) => {
                if (!u.includes('second2')) return false;
                res.writeHead(200, { 'content-type': 'text/javascript', 'content-length': 999999 });
                res.write('/* 一半 */');
                setTimeout(() => res.destroy(), 30);
                return true;
            };
            await update(p);
            await network(ctx, false);
            await reload(p);
            report('更新失敗後，斷線時仍然打開完整的舊版', (await homeReady(p)) && (await state(p)).build === buildIn(v1), await state(p));
            site.answer = () => undefined;
            await network(ctx, true);
            await reload(p);
            report('下一次打開時更新完成', !!(await settled(p, v2)), await state(p));
            await ctx.close();
        },

        async '第一次下載失敗'() {
            const ctx = await device();
            site.answer = (u, req, res) => (u.endsWith('.woff2') && ++count > 40 ? (res.destroy(), true) : false);
            let count = 0;
            const p = await open(ctx);
            await enterSample(p);
            await openMore(p);
            report('下載失敗時顯示「重試」', !!(await hintIs(p, '離線使用', '重試')), await hint(p, '離線使用'));
            await shot(p, 'more-failed');
            site.answer = () => undefined;
            await card(p, '離線使用').click();
            report('按一下重試後完成', !!(await hintIs(p, '離線使用', '已開啟')) && !!(await settled(p, v1)), await state(p));
            await network(ctx, false);
            report('重試完成後，斷線時可以打開', (await reload(p)) && (await tripReady(p)));
            await ctx.close();
        },

        async '錯誤的回應不會存成頁面'() {
            const ctx = await device();
            const p = await open(ctx);
            await settled(p, v1);
            const pageIs = () => p.evaluate(async () => (await (await (await caches.open((await caches.keys()).find((n) => n.startsWith('trip-app:')))).match('/trip/')).text()).includes('trip-build'));
            const reply = (status, headers = {}) => (site.answer = (u, req, res) => (u === '/trip/' ? (res.writeHead(status, { 'content-type': 'text/html', ...headers }).end('<p id="bad">錯誤</p>'), true) : false));
            reply(503);
            await reload(p);
            report('伺服器錯誤（503）時打開存下來的頁面', await homeReady(p));
            reply(404);
            await reload(p);
            report('404 照原樣顯示，不寫進快取', (await p.locator('#bad').count()) === 1 && (await pageIs()));
            reply(302, { location: '/trip/connect/' });
            await p.goto(URL_).catch(() => {});
            report('重新導向照常執行，不寫進快取', p.url().includes('/trip/connect/') && (await pageIs()), p.url());
            // 網路沒有回應
            site.answer = (u) => u === '/trip/';
            const at = Date.now();
            await p.goto(URL_);
            const ms = Date.now() - at;
            report('網路沒有回應時，約 3 秒後打開存下來的頁面', (await homeReady(p)) && ms > 2500 && ms < 6000, ms);
            // 結束沒有回應的請求，否則 Chromium 會讓同一個網址的下一個請求等待
            server.closeAllConnections();
            // 新版的 sw.js 已經部署，但是頁面還是舊的
            site.answer = () => undefined;
            site.files = new Map([...v1, ['/trip/sw.js', v2.get('/trip/sw.js')], ...[...v2].filter(([k]) => k.includes('second2'))]);
            await reload(p);
            await update(p);
            const tried = site.log.lastIndexOf('GET /trip/') > site.log.lastIndexOf('GET /trip/sw.js');
            await network(ctx, false);
            await reload(p);
            const mixed = await p.evaluate(async () => {
                const bad = [];
                for (const n of (await caches.keys()).filter((n) => n.startsWith('trip-app:'))) {
                    const html = await (await (await caches.open(n)).match('/trip/'))?.text();
                    if (html && !html.includes(`content="${n.slice('trip-app:'.length)}"`)) bad.push(n);
                }
                return bad;
            });
            report('頁面和清單的版本不同時，不使用那個版本', (await homeReady(p)) && (await state(p)).build === buildIn(v1) && tried && mixed.length === 0, { tried, mixed });
            await ctx.close();
        },

        async '離線使用的開關'() {
            const ctx = await device();
            const p = await open(ctx);
            await settled(p, v1);
            await enterSample(p);
            await openMore(p);
            report('預設已開啟，顯示大小', (await hint(p, '離線使用')) === '已開啟' && !!(await until(async () => /^[2-9]\.\d MB$/.test(await hint(p, '清除快取')))), await hint(p, '清除快取'));
            await shot(p, 'more-on');
            const q = await open(ctx);
            await enterSample(q);
            await openMore(q);
            await hintIs(q, '離線使用', '已開啟');
            await p.bringToFront();
            await card(p, '離線使用').click();
            report('關閉後沒有 Service Worker 和快取', (await hint(p, '離線使用')) === '關閉' && !!(await until(() => gone(p))), await state(p));
            report('另一個分頁也顯示關閉', !!(await hintIs(q, '離線使用', '關閉')) && (await gone(q)), await hint(q, '離線使用'));
            await q.close();
            await shot(p, 'more-off');
            await reload(p);
            await tripReady(p);
            await wait(1500);
            await reload(p);
            await wait(500);
            report('重新整理後不會自己再打開，旅程還在', (await tripReady(p)) && (await gone(p)), await state(p));
            await openMore(p);
            report('「清除快取」停用', await card(p, '清除快取').isDisabled());
            await network(ctx, false);
            report('關閉後，斷線時打不開', !(await reload(p)));
            await network(ctx, true);
            await p.goto(URL_);
            await enterSample(p);
            await openMore(p);
            await card(p, '離線使用').click();
            report('再打開後重新下載', !!(await settled(p, v1)) && !!(await hintIs(p, '離線使用', '已開啟')), await state(p));
            // 下載到一半就關閉
            await card(p, '離線使用').click();
            await until(() => gone(p));
            site.answer = (u, req, res) => (u.endsWith('.woff2') ? (setTimeout(() => site.down || (res.writeHead(200, { 'content-type': 'font/woff2' }), res.end(v1.get(u).body)), 150), true) : false);
            await p.evaluate(() => caches.keys());
            await card(p, '離線使用').click();
            report('下載時顯示「下載中」', !!(await hintIs(p, '離線使用', '下載中')));
            await wait(700);
            await shot(p, 'more-loading');
            await card(p, '離線使用').click();
            await wait(2500);
            report('下載到一半關閉，不留下檔案', (await hint(p, '離線使用')) === '關閉' && (await gone(p)), await state(p));
            await ctx.close();
        },

        async '清除快取'() {
            const ctx = await device();
            const p = await open(ctx);
            await settled(p, v1);
            await enterSample(p);
            await openMore(p);
            await p.evaluate(() => (localStorage.setItem('trip-draft-test', '草稿'), localStorage.setItem('trip-clock', '24')));
            const data = () =>
                p.evaluate(async () => {
                    const dbs = (await indexedDB.databases()).map((d) => d.name).filter((n) => n.startsWith('trip:'));
                    return { dbs, list: localStorage.getItem('trip-list'), all: Object.keys(localStorage).sort().join() };
                });
            const mark = (path_) =>
                p.evaluate(async (u) => {
                    const c = await caches.open((await caches.keys()).find((n) => n.startsWith('trip-app:')));
                    await c.put(u, new Response('壞掉的檔案'));
                }, path_);
            const marked = (path_) => p.evaluate(async (u) => (await (await caches.match(u)).text()) === '壞掉的檔案', path_);
            const css = [...v1.keys()].find((k) => /\/time\.[^/]+\.css$/.test(k));
            const before = await data();
            await p.evaluate(() => (window.__same = true));
            await mark(css);
            await card(p, '清除快取').click();
            report('清除快取後，存下來的檔案都是重新下載的', !!(await until(async () => !(await marked(css)) && /MB$/.test(await hint(p, '清除快取')))));
            const after = await data();
            report('旅程、清單、草稿和設定都還在，頁面沒有重新整理', JSON.stringify(after) === JSON.stringify(before) && before.dbs.length === 1 && (await p.evaluate(() => window.__same)), { before, after });

            // 下載到一半失敗：保留原本的檔案
            await mark(css);
            let n = 0;
            site.answer = (u, req, res) => (u.endsWith('.woff2') && ++n > 30 ? (res.destroy(), true) : false);
            await card(p, '清除快取').click();
            report('下載失敗時顯示訊息', !!(await until(async () => (await card(p, '清除快取').innerText()).includes('無法下載'))));
            await shot(p, 'more-clear-failed');
            report('下載失敗時，原本的檔案都還在', (await marked(css)) && (await state(p)).urls.length === JSON.parse(/= (\{"build".*\});/.exec(v1.get('/trip/sw.js').body.toString())[1]).files.length);
            site.answer = () => undefined;
            await card(p, '清除快取').click();
            await until(async () => !(await marked(css)));

            // 斷線時不能清除，恢復後可以按
            await network(ctx, false);
            report('斷線時「清除快取」停用', !!(await until(async () => (await card(p, '清除快取').isDisabled()) && (await card(p, '清除快取').innerText()).includes('連上網路後才能清除'))));
            await shot(p, 'more-clear-offline');
            await network(ctx, true);
            report('恢復網路後「清除快取」可以按', !!(await until(async () => card(p, '清除快取').isEnabled())));

            // 瀏覽器以為有網路，但是連不上網站
            await network(ctx, false, false);
            await card(p, '清除快取').click();
            report('連不上網站時清除快取，顯示訊息', !!(await until(async () => (await card(p, '清除快取').innerText()).includes('無法下載'))));
            await reload(p);
            report('連不上網站時清除快取後，仍然可以打開旅程', await tripReady(p));

            // 有新版時，清除快取直接換成新版
            await network(ctx, true);
            await reload(p);
            await openMore(p);
            await hintIs(p, '離線使用', '已開啟');
            site.files = v2;
            await card(p, '清除快取').click();
            const newest = `trip-app:${buildIn(v2)}`;
            report('有新版時，清除快取會下載新版', !!(await until(async () => (await state(p)).apps.includes(newest) && /MB$/.test(await hint(p, '清除快取')), 20000)), await state(p));
            // 瀏覽器刪掉了一部分檔案
            await reload(p);
            await settled(p, v2);
            await p.evaluate(async (u) => (await caches.open((await caches.keys())[0])).delete(u), css);
            await reload(p);
            report('缺少的檔案在下一次打開時補齊', !!(await settled(p, v2)), await state(p));
            await ctx.close();
        },

        async '不經過快取的請求'() {
            const ctx = await device();
            const p = await open(ctx);
            const s = await settled(p, v1);
            await until(() => p.evaluate(() => !!navigator.serviceWorker.controller));
            site.log = [];
            await p.evaluate(async () => {
                for (const u of ['/trip/api/config', '/trip/api/cal/a.b.ics', '/trip/api/room/x/state', '/trip/trip.schema.json', '/favicon.svg']) await fetch(u).then((r) => r.text());
                await fetch('/trip/_astro/none', { method: 'POST' });
                await fetch('/trip/_astro/none.js');
            });
            const now = await state(p);
            report('API、行事曆、其他檔案和 POST 都送到伺服器，不寫進快取', site.log.length === 7 && now.urls.length === s.urls.length, { log: site.log, urls: now.urls.length - s.urls.length });
            const res = await p.goto(URL_ + 'connect/?a=1');
            const h = res.headers();
            report('授權頁保留原本的標頭，畫面正常', h['x-frame-options'] === 'DENY' && h['content-security-policy']?.includes('frame-ancestors') && h['referrer-policy'] === 'no-referrer' && !!(await until(async () => (await p.locator('body').innerText()).length > 5)), h);
            const saved = (await state(p)).urls.filter((u) => /connect/i.test(u));
            await network(ctx, false);
            const off = await p.goto(URL_ + 'connect/').then(() => 'open', () => 'failed');
            report('授權頁不在快取裡，斷線時打不開', saved.length === 0 && off === 'failed', { saved, off });
            await ctx.close();
        },

        async '緊急停用'() {
            const ctx = await device();
            let p = await open(ctx);
            await settled(p, v1);
            await enterSample(p);
            site.files = stopRelease();
            await reload(p);
            report('部署停用的版本後，打開一次就移除 Service Worker 和快取', (await tripReady(p)) && !!(await until(() => gone(p))), await state(p));
            await openMore(p);
            report('停用時顯示「無法使用」', (await hint(p, '離線使用')) === '無法使用' && (await card(p, '離線使用').isDisabled()));
            await reload(p);
            report('停用後，旅程還在', (await tripReady(p)) && (await gone(p)));
            site.files = v3;
            await reload(p);
            report('恢復後重新安裝', !!(await settled(p, v3)), await state(p));
            await ctx.close();

            // 壞掉的 Service Worker：永遠回傳舊的頁面，不連網路
            const bad = await device();
            site.files = new Map([...v1, ['/trip/sw.js', { ...v1.get('/trip/sw.js'), body: Buffer.from(v1.get('/trip/sw.js').body.toString().replace('const network = fetch(request);', 'const network = new Promise(() => {});').replace('PAGE_WAIT_MS = 3000', 'PAGE_WAIT_MS = 0')) }]]);
            p = await open(bad);
            await settled(p, v1);
            site.files = stopRelease();
            await reload(p);
            const stuck = await p.evaluate(() => window.__release);
            await until(() => gone(p));
            await p.close();
            p = await open(bad);
            report('一直顯示舊版的裝置，部署停用的版本後第二次打開就恢復', stuck === undefined && (await homeReady(p)) && (await p.evaluate(() => window.__release)) === 'stopped' && (await gone(p)), { stuck, s: await state(p) });
            await bad.close();
        },

        async '不支援的瀏覽器'() {
            const ctx = await device({ phone: false });
            await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'serviceWorker', { get: () => undefined }));
            const p = await open(ctx);
            await enterSample(p);
            await p.getByRole('button', { name: '更多', exact: true }).last().click();
            report('不支援時顯示「無法使用」，其他功能正常', (await hint(p, '離線使用')) === '無法使用' && (await card(p, '清除快取').isDisabled()));
            await shot(p, 'more-unavailable');
            await ctx.close();
        },
    };

    /** 把淺草寺的停留時間改成 47 分 */
    async function editStay(p) {
        await p.locator('.daylist [data-drag-id="sensoji"]').click();
        await wait(400);
        await p.locator('.sheet .detail .closebar button[aria-label="編輯"]').click();
        await p.locator('.sheet .detail.editing').waitFor();
        await wait(250);
        await p.locator('.sheet .detail.editing input[aria-label="停留時間"]').fill('47');
        await p.locator('.sheet .detail .editbar button[aria-label="儲存"]').click();
        return edited(p);
    }
    const edited = (p) => until(async () => (await p.locator('.daylist [data-drag-id="sensoji"]').innerText()).includes('停留 47 分'), 15000).then(Boolean);

    for (const [name, run] of Object.entries(tests)) {
        if (ONLY && !name.includes(ONLY)) continue;
        reset();
        const at = Date.now();
        await run().catch((e) => report(`${name}：執行時發生錯誤`, false, e.message.split('\n').slice(0, 4).join(' ')));
        console.log(`     ${name}：${((Date.now() - at) / 1000).toFixed(1)} 秒`);
    }
    report('沒有未處理的錯誤', errs.length === 0, errs.slice(0, 5));
    await browser.close();
    server.close();
    server.closeAllConnections();
    process.exit(failed ? 1 : 0);
})();
