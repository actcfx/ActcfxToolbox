// 切換深淺主題：錄下每一格畫面，確認顏色只從按鈕往外換一次，不會閃回去；動畫中再按一次時，圓收回去而不是跳成整片
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const sharp = require('sharp');
const offline = require('./lib/offline.cjs');
(async () => {
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + JSON.stringify(x) : ''));
    const p = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await offline(p);
    await openTrip(p, process.argv[2] + '?layout=desktop');
    await p.waitForTimeout(1500);
    const cdp = await p.context().newCDPSession(p);
    let frames = [];
    cdp.on('Page.screencastFrame', (f) => {
        frames.push(f.data);
        cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 720, maxHeight: 450, everyNthFrame: 1 });
    // 沒有內容的底色，由近到遠離開主題按鈕
    const pts = [[1180, 60], [900, 74], [600, 74], [287, 500], [6, 890]];
    const btn = await p.locator('button[aria-label="切換主題"]').boundingBox();
    // 每一格有幾個點是深色
    const run = async (gaps) => {
        await p.mouse.move(btn.x + 16, btn.y + 16);
        await p.waitForTimeout(250);
        frames = [];
        for (const g of gaps) {
            await p.mouse.down();
            await p.mouse.up();
            await p.waitForTimeout(g);
        }
        await p.waitForTimeout(900);
        const seq = [];
        for (const d of frames) {
            const { data, info } = await sharp(Buffer.from(d, 'base64')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
            const n = pts.filter(([x, y]) => data[(Math.floor((y * info.height) / 900) * info.width + Math.floor((x * info.width) / 1440)) * 3] < 128).length;
            if (seq.at(-1) !== n) seq.push(n);
        }
        const state = await p.evaluate(() => ({ theme: document.documentElement.dataset.theme, saved: localStorage.getItem('theme'), left: 'reveal' in document.documentElement.dataset || 'instant' in document.documentElement.dataset }));
        return { seq, ...state };
    };
    const turns = (s) => s.slice(2).filter((v, i) => Math.sign(v - s[i + 1]) !== Math.sign(s[i + 1] - s[i])).length;
    const jump = (s) => Math.max(0, ...s.slice(1).map((v, i) => Math.abs(v - s[i])));
    const done = (r, theme) => r.theme === theme && r.saved === theme && !r.left && r.seq.at(-1) === (theme === 'dark' ? 5 : 0);

    let r = await run([0]);
    report('light -> dark: spreads once, no flash back', done(r, 'dark') && turns(r.seq) === 0 && r.seq.length > 3, r);
    r = await run([0]);
    report('dark -> light: spreads once, no flash back', done(r, 'light') && turns(r.seq) === 0 && r.seq.length > 3, r);
    r = await run([150, 0]);
    report('second click during the animation: circle closes again', done(r, 'light') && turns(r.seq) === 1 && jump(r.seq) <= 3 && r.seq.length > 3, r);
    r = await run([0]);
    report('next click still spreads normally', done(r, 'dark') && turns(r.seq) === 0 && r.seq.length > 3, r);
    r = await run([120, 120, 0]);
    report('three fast clicks end in the other theme without a jump', done(r, 'light') && jump(r.seq) <= 3, r);
    report('no page errors', errs.length === 0, errs);
    await b.close();
})();
