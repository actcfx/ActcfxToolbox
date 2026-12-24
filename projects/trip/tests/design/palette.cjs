// 元件總覽的色表：tokens.css 的每一個顏色變數都在（數量一樣）、值正確（例如 --tag-sight 淺色 #c9eaf2、深色 #395860）；淺色、深色各截一張圖
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
    const out = process.argv[3];
    const b = await chromium.launch();
    const report = (n, ok, x = '') => console.log((ok ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + x : ''));
    const errs = [];
    // tokens.css 的 :root 裡有幾個變數（扣掉深淺色的開關、字體、字重、曲線）
    const css = fs.readFileSync(path.join(__dirname, '../../../../packages/shared/tokens.css'), 'utf8');
    const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
    const want = [...root.matchAll(/--([a-z0-9-]+):/g)].map((m) => m[1]).filter((n) => !['if-light', 'if-dark', 'font', 'font-mono', 'regular', 'bold', 'ease-smooth-out', 'ease-in-out', 'motion-scale'].includes(n));
    const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(process.argv[2]);
    await p.waitForTimeout(1200);
    const shown = await p.evaluate(() => [...document.querySelectorAll('.sw[data-token]')].map((e) => e.dataset.token));
    const missing = want.filter((n) => !shown.includes(n));
    report('every color variable of tokens.css is in the table', missing.length === 0, `${want.length} in tokens.css, missing ${JSON.stringify(missing)}`);
    const sight = await p.evaluate(() => [...document.querySelector('.sw[data-token="tag-sight"]').querySelectorAll('.swval')].map((e) => e.textContent.trim()));
    report('--tag-sight: light #c9eaf2, dark #395860', sight[0].endsWith('#c9eaf2') && sight[1].endsWith('#395860'), JSON.stringify(sight));
    const shadow = await p.evaluate(() => getComputedStyle(document.querySelector('.sw[data-token="card-float"] .shadowcard')).boxShadow);
    report('shadow rows draw a card with that shadow', shadow && shadow !== 'none', shadow);
    // 原始色組：12 個色碼都在，而且照原樣顯示
    const orig = await p.evaluate(() => [...document.querySelectorAll('.sw[data-origin]')].map((e) => e.querySelector('.swname').textContent.trim()));
    const wantOrig = ['#F7CB0F', '#8BA4DA', '#76B1C0', '#FEB66D', '#8575BF', '#CDCADC', '#70142D', '#AED056', '#F1B9BC', '#769595', '#BBDAFA', '#EF454A'];
    report('original palette lists the 12 given colors', wantOrig.every((h) => orig.includes(h)) && orig.length === 12, JSON.stringify(orig));
    if (out) await p.locator('[data-comp="色表：原始色組"]').screenshot({ path: `${out}/palette-original.png` });
    const sec = p.locator('h2', { hasText: '色表 tokens.css' });
    await sec.scrollIntoViewIfNeeded();
    if (out) await p.screenshot({ path: `${out}/palette-light.png`, fullPage: false });
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await p.waitForTimeout(400);
    if (out) await p.screenshot({ path: `${out}/palette-dark.png`, fullPage: false });
    console.log(errs.length ? errs : 'no page errors');
    await b.close();
})();
