// 驗證行程編輯與新增流程（電腦與手機不產生截圖）：飯店出發重算、純數字時間輸入、取消不改動、新增行程、詳情切換編輯與元件總覽檢查
const { chromium } = require('playwright');
const openTrip = require('./lib/open.cjs');
const offline = require('./lib/offline.cjs');

(async () => {
    const baseUrl = process.argv[2];
    const browser = await chromium.launch();
    const errs = [];
    let failed = 0;
    const report = (name, ok, extra = '') => {
        if (!ok) failed++;
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
    };

    try {
        // 1. 電腦版
        const dp = await browser.newPage({ viewport: { width: 1500, height: 960 } });
        dp.on('pageerror', (e) => errs.push('desktop: ' + e.message));
        await offline(dp);
        await openTrip(dp, baseUrl + '?layout=desktop');
        await dp.waitForTimeout(700);

        await dp.locator('nav.dates button', { hasText: 'D2' }).click();
        await dp.waitForTimeout(550);

        const rowGap = await dp.evaluate(() => {
            const r = document.querySelector('.col [data-drag-id="ueno"] .row');
            const t = r?.querySelector('.time');
            const n = r?.querySelector('.name');
            if (!t || !n) return null;
            return n.getBoundingClientRect().left - t.getBoundingClientRect().right;
        });
        report('desktop: card time-to-name gap is widened (>= 13.5px)', rowGap !== null && rowGap >= 13.5, `gap=${rowGap}`);

        // 編輯早上飯店出發時間（09:00 → 09:30），後續彈性行程一起延後（原地編輯）
        const amEdit = dp.locator('.col .block').first().locator('[aria-label="編輯行程"]');
        await amEdit.click({ force: true });
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(200);
        const hotelEditText = (await dp.locator('.pane .detail.editing').innerText()).replace(/\s+/g, ' ');
        report(
            'desktop: hotel-am edits in place with 飯店名稱 and 出發時間',
            hotelEditText.includes('飯店名稱') && hotelEditText.includes('出發時間') && (await dp.locator('.pane .detail.editing input[aria-label="出發時間"]').count()) === 1,
            hotelEditText,
        );
        await dp.locator('.pane .detail.editing input[aria-label="出發時間"]').click();
        await dp.keyboard.press('Control+a');
        await dp.keyboard.type('930');
        await dp.locator('.pane .detail.editing .editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);

        const uenoStart1 = (await dp.locator('.col [data-drag-id="ueno"] .time').first().innerText()).trim();
        const amTime = (await dp.locator('.col .block').first().locator('.time').first().innerText()).trim();
        report('desktop: hotel departure 09:30 shifts ueno to 09:50', amTime === '09:30' && uenoStart1 === '09:50', JSON.stringify({ amTime, uenoStart1 }));

        // 原地編輯儲存後留在檢視模式；關閉詳細面板後再由列上按鈕編輯 ueno
        await dp.locator('.pane .detail .closebar button[aria-label="關閉詳細資訊"]').click();
        await dp.waitForTimeout(250);

        // 編輯一般行程開始時間：非數字提示、163 → 16:03、不合理結束時間紅字與「？」分、823 → 08:23
        await dp.locator('.col [data-drag-id="ueno"] [aria-label="編輯行程"]').click({ force: true });
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(250);
        const startCol = dp.locator('.detail.editing .cell', { hasText: '開始時間' });
        const endCol = dp.locator('.detail.editing .cell', { hasText: '結束時間' });
        const durCol = dp.locator('.detail.editing .cell', { hasText: '停留時間' });
        const startInput = startCol.locator('input[aria-label="開始時間"]');
        const endInput = endCol.locator('input[aria-label="結束時間"]');
        const durInput = durCol.locator('input[aria-label="停留時間"]');

        await startInput.click();
        await dp.keyboard.type('abc');
        const digitHint = (await startCol.locator('.hint').innerText()).trim();
        const afterDigitVal = await startInput.inputValue();
        report(
            'desktop: ASCII non-numeric typing shows digit hint',
            digitHint === '請輸入數字' && afterDigitVal === 'abc',
            JSON.stringify({ digitHint, afterDigitVal }),
        );

        await startInput.evaluate((el) => {
            el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
            el.value = 'ㄅ';
            el.dispatchEvent(new CompositionEvent('compositionupdate', { data: 'ㄅ', bubbles: true }));
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new CompositionEvent('compositionend', { data: 'ㄅ', bubbles: true }));
        });
        const imeHint = (await startCol.locator('.hint').innerText()).trim();
        const afterImeVal = await startInput.inputValue();
        report(
            'desktop: IME composition non-numeric input shows IME warning hint',
            imeHint === '請切換為英數輸入' && afterImeVal === 'ㄅ',
            JSON.stringify({ imeHint, afterImeVal }),
        );

        await dp.keyboard.type('163');
        await endInput.click();
        const padVal = await startInput.inputValue();
        report('desktop: typed 163 -> 16:03 on blur', padVal === '16:03', padVal);

        const noFixedLabel = (await dp.locator('.detail.editing button', { hasText: '固定時間' }).count()) === 0;
        const bookedChip = dp.locator('.detail.editing .bookrow button.chip', { hasText: '預約' });
        const beforeBookedBg = await bookedChip.evaluate((el) => getComputedStyle(el).backgroundColor);
        await bookedChip.click();
        await dp.mouse.move(10, 10);
        // 底色的動畫是 150 ms × MOTION_SCALE 1.5 = 225 ms，播完再取顏色
        await dp.waitForTimeout(400);
        const bookedVisual = await bookedChip.evaluate((el) => {
            const p = document.createElement('span');
            p.style.background = 'var(--accent)';
            document.body.appendChild(p);
            const accentBg = getComputedStyle(p).backgroundColor;
            p.remove();
            return {
                pressed: el.getAttribute('aria-pressed'),
                bg: getComputedStyle(el).backgroundColor,
                accentBg,
            };
        });
        const holdLbl = dp.locator('.detail.editing .bookrow .hold .lbl');
        const holdInput = dp.locator('.detail.editing .bookrow input[aria-label="保留時間"]');
        const holdVisible = await holdInput.isVisible();
        const rowBox = await dp.locator('.detail.editing .bookrow').boundingBox();
        const chipBox = await bookedChip.boundingBox();
        const lblBox = await holdLbl.boundingBox();
        const holdBox = await holdInput.boundingBox();
        const twoRowBeside =
            !!rowBox &&
            !!chipBox &&
            !!lblBox &&
            !!holdBox &&
            lblBox.y + lblBox.height <= holdBox.y + 1 &&
            holdBox.x > chipBox.x &&
            Math.abs((chipBox.y + chipBox.height / 2) - (rowBox.y + rowBox.height / 2)) < 2;
        const accentApplied =
            bookedVisual.pressed === 'true' &&
            bookedVisual.bg !== beforeBookedBg &&
            bookedVisual.bg === bookedVisual.accentBg;
        await bookedChip.click();
        report(
            'desktop: booked toggle highlights accent color and places 2-line hold field beside chip',
            noFixedLabel && holdVisible && twoRowBeside && accentApplied,
            JSON.stringify({ noFixedLabel, holdVisible, twoRowBeside, accentApplied, beforeBookedBg, bookedVisual, chipBox, lblBox, holdBox }),
        );

        const origDurVal = await durInput.inputValue();
        await durInput.click();
        const keptSelectedOnFocus = await durInput.evaluate((el) => el.value !== '' && el.selectionStart === 0 && el.selectionEnd === el.value.length);
        await dp.locator('.detail.editing .lbl', { hasText: '停留時間' }).click();
        const restoredOnBlur = await durInput.inputValue();
        report(
            'desktop: keep number field selects on focus and preserves value on blur',
            origDurVal !== '' && keptSelectedOnFocus && restoredOnBlur === origDurVal,
            JSON.stringify({ origDurVal, keptSelectedOnFocus, restoredOnBlur }),
        );

        await endInput.click();
        await dp.keyboard.type('0800');
        const endHint = (await endCol.locator('.hint').innerText()).trim();
        const durPh = await durInput.getAttribute('placeholder');
        const endWarnColored = await endCol.evaluate((col) => {
            const inp = col.querySelector('input');
            const hint = col.querySelector('.hint');
            return !!inp && !!hint && getComputedStyle(inp).color === getComputedStyle(hint).color;
        });
        report(
            'desktop: invalid end time renders red text, hint, and "?" duration placeholder',
            endHint === '不可早於開始時間' && durPh === '？' && endWarnColored,
            JSON.stringify({ endHint, durPh, endWarnColored }),
        );

        await endCol.locator('button[aria-label="清除結束時間"]').click();
        await startInput.click();
        await dp.keyboard.type('823');
        const typedVal = await startInput.inputValue();
        await durInput.fill('30');
        await dp.locator('.pane .detail .editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(300);

        const uenoStart2 = (await dp.locator('.col [data-drag-id="ueno"] .time').first().innerText()).trim();
        const uenoEnd2 = (await dp.locator('.col [data-drag-id="ueno"] .end').first().innerText()).trim();
        const ameyokoStart = (await dp.locator('.col [data-drag-id="ameyoko"] .time').first().innerText()).trim();
        report(
            'desktop: typed 823 -> 08:23, 30m stay, downstream ameyoko shifted to 09:05',
            typedVal === '08:23' && uenoStart2 === '08:23' && uenoEnd2 === '08:53' && ameyokoStart === '09:05',
            JSON.stringify({ typedVal, uenoStart2, uenoEnd2, ameyokoStart }),
        );

        // 儲存後原地回到檢視模式：先關閉詳情再點阿美橫町的編輯按鈕，並確認取消也回到檢視模式
        const uenoReturnedToView = (await dp.locator('.pane .detail h2').innerText()).trim() === '上野公園' && (await dp.locator('.pane .detail.editing').count()) === 0;
        await dp.locator('.pane .detail [aria-label="關閉詳細資訊"]').click();
        await dp.waitForTimeout(250);
        // 取消編輯不改動行程（同時檢查 wrap 變體單行起跳、擋掉手動換行、長網址自動折行）
        await dp.locator('.col [data-drag-id="ameyoko"] [aria-label="編輯行程"]').click({ force: true });
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(250);
        report('desktop: saving card-pen edit returns to view mode', uenoReturnedToView);
        const nameArea = dp.locator('.detail.editing textarea[aria-label="行程名稱"]');
        const nameInitBox = await nameArea.boundingBox();
        await nameArea.click();
        await dp.keyboard.press('Enter');
        const afterEnterName = await nameArea.inputValue();
        const longUrl = 'https://maps.app.goo.gl/abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz';
        await nameArea.fill(longUrl);
        const nameGrownBox = await nameArea.boundingBox();
        const wrapOk =
            !!nameInitBox &&
            !!nameGrownBox &&
            Math.abs(nameInitBox.height - 36) <= 1 &&
            !afterEnterName.includes('\n') &&
            nameGrownBox.height > nameInitBox.height + 15;
        report(
            'desktop: wrap field blocks Enter newline and wraps overflowing text without spaces',
            wrapOk,
            JSON.stringify({ initH: nameInitBox?.height, grownH: nameGrownBox?.height, hasNl: afterEnterName.includes('\n') }),
        );
        await nameArea.fill('不應該儲存');
        const cancelBtn = dp.locator('.pane .detail .editbar button[aria-label="取消"]');
        const cancelCentered = await cancelBtn.evaluate((b) => {
            const br = b.getBoundingClientRect();
            const g = b.querySelector('svg');
            if (!g) return { ok: false };
            const tr = g.getBoundingClientRect();
            const dx = Math.abs((tr.left + tr.width / 2) - (br.left + br.width / 2));
            const dy = Math.abs((tr.top + tr.height / 2) - (br.top + br.height / 2));
            return { ok: dx <= 1.5 && dy <= 1.5, dx, dy };
        });
        report('desktop: cancel icon is centered inside button', cancelCentered.ok, JSON.stringify(cancelCentered));
        await cancelBtn.click();
        await dp.waitForTimeout(200);
        const ameyokoTitle = await dp.locator('.col [data-drag-id="ameyoko"] .name').first().innerText();
        const ameyokoCancelView = (await dp.locator('.pane .detail h2').innerText()).trim() === '阿美橫町' && (await dp.locator('.pane .detail.editing').count()) === 0;
        report('desktop: cancel edit preserves original item name and returns to view mode', ameyokoTitle.includes('阿美橫町') && ameyokoCancelView, JSON.stringify({ ameyokoTitle, ameyokoCancelView }));
        await dp.locator('.pane .detail [aria-label="關閉詳細資訊"]').click();
        await dp.waitForTimeout(250);

        // 點「＋ 加入行程」→「行程」，檢查無景點池快選、名稱含 Google 地圖網址提示，改以下拉選單挑彩色標籤並加入
        await dp.locator('.dayhead button', { hasText: '加入行程' }).click();
        await dp.waitForTimeout(100);
        await dp.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await dp.waitForTimeout(200);
        report('desktop: create editor opens without pool picker', (await dp.locator('.pane .formbar h2').innerText()) === '新增行程' && (await dp.locator('.pane .detail.editing h3', { hasText: '從景點池挑選' }).count()) === 0);
        const namePh = (await dp.locator('.pane .detail.editing textarea[aria-label="行程名稱"]').getAttribute('placeholder')) || '';
        report('desktop: name field hints Google Maps URL input', namePh.includes('Google 地圖網址'), namePh);
        await dp.locator('.pane .detail.editing textarea[aria-label="行程名稱"]').fill('墨田水族館');
        await dp.locator('.pane .detail.editing button[aria-label="分類"]').click();
        await dp.locator('[role="listbox"][aria-label="分類"] [role="option"]', { hasText: '美食' }).click();
        await dp.locator('.pane .detail.editing button[aria-label="優先度"]').click();
        await dp.locator('[role="listbox"][aria-label="優先度"] [role="option"]', { hasText: '必去' }).click();
        await dp.locator('.pane .formbar button[aria-label="加入"]').click();
        await dp.waitForTimeout(300);
        const sumidaCard = dp.locator('.col [data-drag-id^="new-"]').filter({ hasText: '墨田水族館' }).first();
        const sumidaText = await sumidaCard.innerText();
        report('desktop: created item appears on timeline with selected tags', sumidaText.includes('墨田水族館') && sumidaText.includes('美食') && sumidaText.includes('必去'), sumidaText);

        // 切換回 D1 原地編輯淺草寺：檢查底下有底按鈕、子行程與備案原地展開／收合與新增、資訊與注意事項扁平列，最後儲存回詳情檢查
        await dp.locator('nav.dates button', { hasText: 'D1' }).click();
        await dp.waitForTimeout(550);
        await dp.locator('.col [data-drag-id="sensoji"] [aria-label="編輯行程"]').click({ force: true });
        await dp.locator('.pane .detail.editing').waitFor();
        await dp.waitForTimeout(250);
        const ed = dp.locator('.pane .detail.editing');
        const footerFilled = await ed.locator('.footer').evaluate((el) => {
            const btns = [...el.querySelectorAll('button')];
            return btns.length >= 2 && btns.every((b) => {
                const bg = getComputedStyle(b).backgroundColor;
                return bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
            });
        });
        report('desktop: footer back and delete buttons have filled background', footerFilled);

        const cardsOnly =
            (await ed.locator('input[aria-label="子行程名稱"]').count()) === 0 &&
            (await ed.locator('input[aria-label="備案名稱"]').count()) === 0;
        report('desktop: main ItemDetail displays sub-items and backups as cards until expanded', cardsOnly);

        const noExtraHeadings =
            (await ed.locator('h3', { hasText: /^時間$/ }).count()) === 0 &&
            (await ed.locator('h3', { hasText: /^排隊與附屬時間$/ }).count()) === 0 &&
            (await ed.locator('h3', { hasText: /^日期$/ }).count()) === 0 &&
            (await ed.locator('h3', { hasText: /^標籤$/ }).count()) === 0;
        const dateBtnText = (await ed.locator('button[aria-label="日期"]').innerText()).trim();
        report(
            'desktop: date dropdown sits inside detail header and redundant headings are removed',
            noExtraHeadings && dateBtnText.startsWith('D1'),
            JSON.stringify({ noExtraHeadings, dateBtnText }),
        );
        const afterItemFieldsRemoved =
            (await ed.locator('textarea[aria-label="結束後行程"]').count()) === 0 &&
            (await ed.locator('input[aria-label="結束後行程時間"]').count()) === 0;
        report('desktop: after-item fields are removed from regular ItemDetail', afterItemFieldsRemoved);

        await ed.locator('button[aria-label="日期"]').click();
        const dateMenuMetrics = await dp.evaluate(() => {
            const val = document.querySelector('.detail.editing button[aria-label="日期"] .val');
            const menu = document.querySelector('[role="listbox"][aria-label="日期"]');
            const opts = menu ? [...menu.querySelectorAll('[role="option"]')] : [];
            const valOk = !!val && val.scrollHeight <= val.clientHeight + 1;
            const topLayer = !!menu && menu.parentElement === document.body && Number(getComputedStyle(menu).zIndex) >= 1000;
            const noDot = !!menu && menu.querySelectorAll('.dot').length === 0;
            const optsOk = opts.length >= 2 && opts.every((opt) => {
                const lbl = opt.querySelector('.optlbl');
                return opt.offsetHeight >= 32 && !!lbl && lbl.scrollHeight <= lbl.clientHeight + 1;
            });
            return { valOk, topLayer, noDot, optsOk, count: opts.length };
        });
        await dp.keyboard.press('Escape');
        report(
            'desktop: SelectField trigger and portaled menu labels do not clip vertically',
            dateMenuMetrics.valOk && dateMenuMetrics.topLayer && dateMenuMetrics.noDot && dateMenuMetrics.optsOk,
            JSON.stringify(dateMenuMetrics),
        );

        const subSec = ed.locator('section').filter({ has: dp.locator('h3', { hasText: /^子行程$/ }) });
        const kaminariKey = await subSec.locator('[data-edit-part^="subs:"]', { hasText: '雷門' }).getAttribute('data-edit-part');
        const kaminariBox = subSec.locator(`[data-edit-part="${kaminariKey}"]`);
        const kaminariCard = kaminariBox.locator('.card');
        await kaminariCard.hover();
        await dp.waitForTimeout(200);
        const editIconLit = await kaminariCard.evaluate((card) => {
            const btn = card.querySelector('button[aria-label="編輯子行程"]');
            const det = card.closest('.detail');
            return !!btn && !!det && getComputedStyle(btn).color === getComputedStyle(det).color;
        });
        report('desktop: hovering clickEdit card highlights edit icon', editIconLit);

        await kaminariCard.click();
        await dp.waitForTimeout(300);
        const directBookingFields =
            (await kaminariBox.locator('textarea[aria-label="集合地點"]').isVisible()) &&
            (await kaminariBox.locator('textarea[aria-label="預約方式"]').isVisible());
        report(
            'desktop: sub-item morphs into PartFields and shows booking fields directly',
            (await kaminariBox.locator('.part').count()) === 1 && (await kaminariBox.locator('.card').count()) === 0 && directBookingFields,
            JSON.stringify({ directBookingFields }),
        );
        await kaminariBox.locator('input[aria-label="停留時間"]').fill('20');
        await kaminariBox.locator('textarea[aria-label="集合地點"]').fill('雷門前');
        await kaminariBox.locator('button[aria-label="收起"]').click();
        await dp.waitForTimeout(250);
        const subAfterEdit = await kaminariCard.innerText();
        report(
            'desktop: collapsing sub-item updates card preview in place',
            (await kaminariBox.locator('.part').count()) === 0 && (await kaminariBox.locator('.card').count()) === 1 && subAfterEdit.includes('停留 20 分') && subAfterEdit.includes('雷門前'),
            subAfterEdit,
        );

        await subSec.locator('button', { hasText: '＋ 新增' }).click();
        await dp.waitForTimeout(250);
        const newSubBox = subSec.locator('[data-edit-part^="subs:"]').last();
        report('desktop: adding sub-item morphs into inline fields', (await newSubBox.locator('.part').count()) === 1 && (await newSubBox.locator('.card').count()) === 0);
        await newSubBox.locator('textarea[aria-label="名稱"]').fill('晴空塔夜景');
        await newSubBox.locator('input[aria-label="時間"]').click();
        await dp.keyboard.type('1540');
        await newSubBox.locator('input[aria-label="停留時間"]').fill('20');
        await newSubBox.locator('button[aria-label="收起"]').click();
        await dp.waitForTimeout(250);
        report('desktop: new sub-item card renders in detail editor', (await subSec.innerText()).includes('晴空塔夜景'));

        const bkSec = ed.locator('section').filter({ has: dp.locator('h3', { hasText: /^備案$/ }) });
        await bkSec.locator('button', { hasText: '＋ 新增' }).click();
        await dp.waitForTimeout(250);
        const newBkBox = bkSec.locator('[data-edit-part^="backups:"]').last();
        report('desktop: adding backup morphs into inline fields', (await newBkBox.locator('.part').count()) === 1 && (await newBkBox.locator('.card').count()) === 0);
        await newBkBox.locator('textarea[aria-label="名稱"]').fill('東武博物館');
        await newBkBox.locator('input[aria-label="停留時間"]').fill('45');
        await newBkBox.locator('button[aria-label="分類"]').click();
        await dp.locator('[role="listbox"][aria-label="分類"] [role="option"]', { hasText: '景點' }).click();
        await newBkBox.locator('textarea[aria-label="備註"]').fill('雨天方案');
        await newBkBox.locator('button[aria-label="收起"]').click();
        await dp.waitForTimeout(250);
        const bkText = await bkSec.innerText();
        report('desktop: new backup card renders in detail editor', bkText.includes('東武博物館') && bkText.includes('雨天方案'), bkText);

        const infoSec = ed.locator('section').filter({ has: dp.locator('h3', { hasText: /^資訊$/ }) });
        await infoSec.locator('button', { hasText: '＋ 新增' }).click();
        await infoSec.locator('.line').last().locator('textarea[aria-label="資訊內容"]').fill('全年無休');

        const noteSec = ed.locator('section').filter({ has: dp.locator('h3', { hasText: /^注意事項$/ }) });
        await noteSec.locator('button', { hasText: '＋ 新增' }).click();
        const lastNote = noteSec.locator('.line').last();
        await lastNote.locator('button[aria-label="注意事項類別"]').click();
        await dp.locator('[role="listbox"][aria-label="注意事項類別"] [role="option"]', { hasText: '踩雷' }).click();
        const noteArea = lastNote.locator('textarea[aria-label="注意事項內容"]');
        const initNoteBox = await noteArea.boundingBox();
        const noteResize = await noteArea.evaluate((el) => getComputedStyle(el).resize);
        await noteArea.fill('https://maps.app.goo.gl/abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz');
        const grownNoteBox = await noteArea.boundingBox();
        report(
            'desktop: wrap note textarea starts at 36px without resize handle and grows on long text',
            !!initNoteBox && !!grownNoteBox && Math.abs(initNoteBox.height - 36) <= 1 && noteResize === 'none' && grownNoteBox.height > initNoteBox.height,
            JSON.stringify({ initH: initNoteBox?.height, grownH: grownNoteBox?.height, noteResize }),
        );
        await noteArea.fill('週末人潮很多');

        const flatRows = await ed.evaluate((el) => {
            const rows = [...el.querySelectorAll('.line')];
            const noNestedCards = el.querySelectorAll('.subcard').length === 0;
            const transparentBg = rows.length >= 2 && rows.every((r) => {
                const bg = getComputedStyle(r).backgroundColor;
                return !bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent';
            });
            return noNestedCards && transparentBg;
        });
        report('desktop: info and note rows render flat without nested subcard container', flatRows);

        await dp.locator('.pane .detail .editbar button[aria-label="儲存"]').click();
        await dp.waitForTimeout(400);
        const detailText = await dp.locator('.pane .detail').innerText();
        const hasEditedDetails = ['停留 20 分', '晴空塔夜景', '東武博物館', '雨天方案', '全年無休', '週末人潮很多'].every((t) => detailText.includes(t));
        report('desktop: edited sub-item, backup, info, and pitfall note render in ItemDetail', hasEditedDetails);

        // 關閉詳情後測試交通詳情（TravelDetail）與編輯（TravelEditor）：時間軸不直接展開也不放編輯按鈕，點擊交通開詳細資訊並從詳細資訊內編輯（含起／終／備註分欄、下班車清單、轉乘／直通運轉、自動計算）
        await dp.locator('.col [data-drag-id="sensoji"]').click();
        await dp.waitForTimeout(250);

        const noTimelineTravelEditBtn = (await dp.locator('.col [aria-label="編輯交通"]').count()) === 0;
        const skytreeBlock = dp.locator('.col .block').filter({ has: dp.locator('[data-drag-id="skytree"]') });
        await skytreeBlock.locator('.travel').click();
        await dp.waitForTimeout(250);
        const skytreeNoInlineLegs = (await skytreeBlock.locator('.travel .leg').count()) === 0;
        const skytreeDetailText = (await dp.locator('.pane .detail').innerText()).trim();
        const skytreeDetailHeadingOk =
            (await dp.locator('.pane .detail h3', { hasText: /^路線$/ }).count()) === 1 &&
            (await dp.locator('.pane .detail h3', { hasText: /^資訊$/ }).count()) === 0;
        const skytreeDetailNoScard = (await dp.locator('.pane .detail .scard').count()) === 0;
        const skytreeDetailFlat = await dp.locator('.pane .detail .steplist .step').evaluateAll((els) =>
            els.length === 3 &&
            els.every((el) => {
                const cs = getComputedStyle(el);
                const bg = cs.backgroundColor;
                return (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') && cs.borderRadius === '0px';
            }),
        );
        const skytreeDetailRailCount = (await dp.locator('.pane .detail .steplist .step .rail .railbot').count()) === 2;
        const skytreeDetailNoDividers = await dp.locator('.pane .detail .steplist .step.has-next .sbody').evaluateAll((els) =>
            els.length === 2 && els.every((el) => getComputedStyle(el).borderBottomWidth === '0px'),
        );
        await dp.locator('.pane .detail [aria-label="編輯交通"]').click();
        await dp.waitForTimeout(200);
        const skytreeStepCount = await dp.locator('.pane .editor .steplist .step').count();
        const skytreeCardCount = await dp.locator('.pane .editor .steplist .card').count();
        const skytreeFlatBg = await dp.locator('.pane .editor .steplist .step').evaluateAll((els) =>
            els.every((el) => {
                const bg = getComputedStyle(el).backgroundColor;
                return !bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent';
            }),
        );
        const skytreeEdRailOk = await dp.locator('.pane .editor .steplist .step').evaluateAll((els) => {
            if (els.length !== 3) return false;
            const tops = els.map((el) => !!el.querySelector('.railtop.on'));
            const bots = els.map((el) => !!el.querySelector('.railbot'));
            const body0 = els[0].querySelector('.stepbody');
            const cs0 = body0 ? getComputedStyle(body0) : null;
            const pad0 = cs0 ? parseFloat(cs0.paddingBottom) || 0 : 0;
            return !tops[0] && tops[1] && tops[2] && bots[0] && bots[1] && !bots[2] && pad0 >= 16 && cs0?.borderBottomWidth === '1px';
        });
        const skytreeLinkCount = await dp.locator('.pane .editor .steplist .linkbar').count();
        const skytreeTotal = (await dp.locator('.pane .editor .totval').innerText()).trim();
        const skytreeStep2 = dp.locator('.pane .editor .steplist .step').nth(1);
        const skytreeStep2Mode = (await skytreeStep2.locator('button[aria-label="交通工具"]').innerText()).trim();
        const skytreeStep2Line = await skytreeStep2.locator('textarea[aria-label="路線"]').inputValue();
        const skytreeStep2Train = await skytreeStep2.locator('textarea[aria-label="車種"]').inputValue();
        const skytreeStep2Min = await skytreeStep2.locator('input[aria-label="交通時間"]').inputValue();
        const skytreeStep2From = await skytreeStep2.locator('textarea[aria-label="起點"]').inputValue();
        const skytreeStep2To = await skytreeStep2.locator('textarea[aria-label="終點"]').inputValue();
        const skytreeStep2Note = await skytreeStep2.locator('textarea[aria-label="備註"]').inputValue();
        const noOldFields =
            (await dp.locator('.pane .editor textarea[aria-label="起訖與備註"]').count()) === 0 &&
            (await dp.locator('.pane .editor textarea[aria-label="時刻表備註"]').count()) === 0;
        await dp.locator('.pane .editor button', { hasText: '取消' }).click();
        await dp.waitForTimeout(200);
        const cancelReturnedToDetail = (await dp.locator('.pane .detail h2').innerText()).includes('大眾運輸');
        await dp.locator('.pane .detail [aria-label="關閉詳細資訊"]').click();
        await dp.waitForTimeout(200);
        report(
            'desktop: TravelDetail opens from timeline click, opens TravelEditor with separated line/from/to/note, and cancel returns to detail',
            noTimelineTravelEditBtn &&
                skytreeNoInlineLegs &&
                ['大眾運輸 15 分', '東武晴空塔線', '淺草 → とうきょうスカイツリー', '1 站'].every((s) => skytreeDetailText.includes(s)) &&
                skytreeDetailHeadingOk &&
                skytreeDetailNoScard &&
                skytreeDetailFlat &&
                skytreeDetailRailCount &&
                skytreeDetailNoDividers &&
                skytreeStepCount === 3 &&
                skytreeCardCount === 0 &&
                skytreeFlatBg &&
                skytreeEdRailOk &&
                skytreeLinkCount === 0 &&
                skytreeTotal === '15 分' &&
                skytreeStep2Mode === '電車' &&
                skytreeStep2Line === '東武晴空塔線' &&
                skytreeStep2Train === '' &&
                skytreeStep2Min === '3' &&
                skytreeStep2From === '淺草' &&
                skytreeStep2To === 'とうきょうスカイツリー' &&
                skytreeStep2Note === '1 站' &&
                noOldFields &&
                cancelReturnedToDetail,
            JSON.stringify({
                noTimelineTravelEditBtn,
                skytreeNoInlineLegs,
                skytreeDetailText,
                skytreeDetailHeadingOk,
                skytreeDetailNoScard,
                skytreeDetailFlat,
                skytreeDetailRailCount,
                skytreeDetailNoDividers,
                skytreeStepCount,
                skytreeCardCount,
                skytreeFlatBg,
                skytreeEdRailOk,
                skytreeLinkCount,
                skytreeTotal,
                skytreeStep2Mode,
                skytreeStep2Line,
                skytreeStep2Train,
                skytreeStep2Min,
                skytreeStep2From,
                skytreeStep2To,
                skytreeStep2Note,
                noOldFields,
                cancelReturnedToDetail,
            }),
        );

        const sensojiBlock = dp.locator('.col .block').filter({ has: dp.locator('[data-drag-id="sensoji"]') });
        await sensojiBlock.locator('.travel').click();
        await dp.waitForTimeout(200);
        const sensojiSingleRouteHeading =
            (await dp.locator('.pane .detail h3', { hasText: /^路線$/ }).count()) === 1 &&
            (await dp.locator('.pane .detail h3', { hasText: /^資訊$/ }).count()) === 0;
        const sensojiSingleFlatRow = await dp.locator('.pane .detail .list .irow').evaluateAll((els) =>
            els.length >= 1 &&
            els.every((el) => {
                const bg = getComputedStyle(el).backgroundColor;
                return !bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent';
            }),
        );
        await dp.locator('.pane .detail [aria-label="編輯交通"]').click();
        await dp.waitForTimeout(200);
        const trHead = (await dp.locator('.pane .editor h2').innerText()).trim();
        const trRoute = (await dp.locator('.pane .editor .route').innerText()).trim();
        const noOldLegsHeading = (await dp.locator('.pane .editor h3', { hasText: /^分段明細$/ }).count()) === 0;
        const topSegOpts = await dp.locator('.pane .editor .seg button').allInnerTexts();
        const topSegOk = ['大眾運輸', '步行', '開車', '飛機'].every((m) => topSegOpts.some((t) => t.trim() === m));

        await dp.locator('.pane .editor .seg button', { hasText: '大眾運輸' }).click();
        const emptyStepsHasManualDur =
            (await dp.locator('.pane .editor h3', { hasText: /^路線$/ }).isVisible()) &&
            (await dp.locator('.pane .editor input[aria-label="交通時間"]').isVisible());

        await dp.locator('.pane .editor button', { hasText: '＋ 新增' }).click();
        await dp.waitForTimeout(150);
        const staysSingleLevel =
            (await dp.locator('.pane .editor h2').innerText()) === '編輯交通' &&
            (await dp.locator('.pane .editor button[aria-label="返回"]').count()) === 0 &&
            (await dp.locator('.pane .editor .steplist .step').count()) === 1 &&
            (await dp.locator('.pane .editor .steplist .card').count()) === 0 &&
            (await dp.locator('.pane .editor > section').first().locator('input[aria-label="交通時間"]').count()) === 0 &&
            (await dp.locator('.pane .editor button', { hasText: '儲存' }).isDisabled());

        const step1 = dp.locator('.pane .editor .steplist .step').nth(0);
        await step1.locator('button[aria-label="交通工具"]').click();
        const stepModeOpts = await dp.locator('[role="listbox"][aria-label="交通工具"] [role="option"]').allInnerTexts();
        const hasAllStepModes = ['電車', '地鐵', '新幹線', '火車', '公車', '計程車', '步行', '飛機'].every((m) =>
            stepModeOpts.some((t) => t.trim() === m),
        );
        await dp.locator('[role="listbox"][aria-label="交通工具"] [role="option"]', { hasText: '計程車' }).click();
        const taxiHidesScheduleButShowsRoute =
            (await step1.locator('textarea[aria-label="路線"]').count()) === 0 &&
            (await step1.locator('textarea[aria-label="車種"]').count()) === 0 &&
            (await step1.locator('.nextsec').count()) === 0 &&
            (await step1.locator('textarea[aria-label="起點"]').isVisible()) &&
            (await step1.locator('textarea[aria-label="終點"]').isVisible()) &&
            (await step1.locator('textarea[aria-label="備註"]').isVisible());

        await step1.locator('button[aria-label="交通工具"]').click();
        await dp.locator('[role="listbox"][aria-label="交通工具"] [role="option"]', { hasText: '新幹線' }).click();
        const shinkansenShowsSchedule =
            (await step1.locator('textarea[aria-label="路線"]').isVisible()) &&
            (await step1.locator('textarea[aria-label="車種"]').isVisible()) &&
            (await step1.locator('textarea[aria-label="車次"]').isVisible()) &&
            (await step1.locator('textarea[aria-label="起點"]').isVisible()) &&
            (await step1.locator('textarea[aria-label="終點"]').isVisible()) &&
            (await step1.locator('textarea[aria-label="備註"]').isVisible()) &&
            (await step1.locator('.nextsec').isVisible());

        await step1.locator('input[aria-label="出發時間"]').click();
        await dp.keyboard.type('1305');
        await step1.locator('input[aria-label="抵達時間"]').click();
        await dp.keyboard.type('1320');
        const autoDurPh = await step1.locator('input[aria-label="交通時間"]').getAttribute('placeholder');
        const autoDurVal = await step1.locator('input[aria-label="交通時間"]').inputValue();
        const afterStep1Total = (await dp.locator('.pane .editor .totval').innerText()).trim();
        const saveEnabledAfterStep1 = !(await dp.locator('.pane .editor button', { hasText: '儲存' }).isDisabled());

        await step1.locator('textarea[aria-label="路線"]').fill('東海道新幹線');
        await step1.locator('textarea[aria-label="車種"]').fill('のぞみ');
        await step1.locator('textarea[aria-label="車次"]').fill('25 號');
        await step1.locator('textarea[aria-label="起點"]').fill('東京');
        await step1.locator('textarea[aria-label="終點"]').fill('新大阪');
        await step1.locator('textarea[aria-label="備註"]').fill('走中央口');

        const nextSec = step1.locator('.nextsec');
        await nextSec.locator('button', { hasText: '＋ 新增' }).click();
        const nt1 = nextSec.locator('.nextitem').nth(0);
        await nt1.locator('input[aria-label="下班車出發時間"]').click();
        await dp.keyboard.type('1335');
        await nt1.locator('input[aria-label="下班車抵達時間"]').click();
        await dp.keyboard.type('1310');
        await step1.locator('textarea[aria-label="車種"]').click();
        const nextInvalidHint = (await nt1.locator('.hint').innerText()).trim();
        // 有錯的欄位：按「儲存」不會關掉表單，游標移到那個欄位
        await dp.locator('.pane .editor button', { hasText: '儲存' }).click();
        await dp.waitForTimeout(150);
        const saveBlockedByInvalidNext =
            (await dp.locator('.pane .editor h2').innerText()) === '編輯交通' &&
            (await nt1.locator('input[aria-label="下班車抵達時間"]').evaluate((el) => el === document.activeElement));
        await dp.keyboard.type('1350');
        await nt1.locator('textarea[aria-label="下班車車種"]').fill('のぞみ');
        await nt1.locator('textarea[aria-label="下班車車次"]').fill('29 號');

        await nextSec.locator('button', { hasText: '＋ 新增' }).click();
        const nextCountAdded = await nextSec.locator('.nextitem').count();
        await nextSec.locator('.nextitem').nth(1).locator('button[aria-label="刪除下班車"]').click();
        const nextCountAfterDel = await nextSec.locator('.nextitem').count();

        await dp.locator('.pane .editor > section').nth(1).locator('.sechead button', { hasText: '＋ 新增' }).click();
        await dp.waitForTimeout(150);
        const step2 = dp.locator('.pane .editor .steplist .step').nth(1);
        await step2.locator('button[aria-label="交通工具"]').click();
        await dp.locator('[role="listbox"][aria-label="交通工具"] [role="option"]', { hasText: '地鐵' }).click();
        await step2.locator('input[aria-label="交通時間"]').fill('5');
        await step2.locator('textarea[aria-label="路線"]').fill('銀座線');

        const link1 = dp.locator('.pane .editor .steplist .linkbar').nth(0);
        const linkCount = await dp.locator('.pane .editor .steplist .linkbar').count();
        const noLinkToggle = (await dp.locator('.pane .editor .steplist .linktoggle').count()) === 0;
        const noDirectOnShinkansen = (await link1.locator('button.chip', { hasText: '直通運轉' }).count()) === 0;
        const link1HasSwapIcon = (await link1.locator('.rail .linkic svg[aria-label="轉乘"]').count()) === 1;
        const link1NoTransferText =
            (await link1.locator('.linktag').count()) === 0 && !(await link1.innerText()).includes('轉乘');
        const link1SameRow = await link1.evaluate((el) => {
            const st = el.querySelector('textarea[aria-label="轉乘站"]');
            const min = el.querySelector('input[aria-label="轉乘時間"]');
            if (!st || !min) return false;
            return Math.abs(st.getBoundingClientRect().top - min.getBoundingClientRect().top) < 12;
        });
        const directLinkInputs =
            (await link1.locator('textarea[aria-label="轉乘站"]').isVisible()) &&
            (await link1.locator('input[aria-label="轉乘時間"]').isVisible());
        await link1.locator('textarea[aria-label="轉乘站"]').fill('東京站');
        await link1.locator('input[aria-label="轉乘時間"]').fill('5');
        const totalWithTransfer = (await dp.locator('.pane .editor .totval').innerText()).trim();

        await dp.locator('.pane .editor > section').nth(1).locator('.sechead button', { hasText: '＋ 新增' }).click();
        await dp.waitForTimeout(150);
        const step3 = dp.locator('.pane .editor .steplist .step').nth(2);
        await step3.locator('button[aria-label="交通工具"]').click();
        await dp.locator('[role="listbox"][aria-label="交通工具"] [role="option"]', { hasText: '電車' }).click();
        await step3.locator('input[aria-label="交通時間"]').fill('10');
        await step3.locator('textarea[aria-label="路線"]').fill('京成線');

        const railLink = dp.locator('.pane .editor .steplist .linkbar').nth(1);
        const railNoTransferChip = (await railLink.locator('button.chip', { hasText: '轉乘' }).count()) === 0;
        const railTransferIconBeforeToggle = (await railLink.locator('.rail .linkic svg[aria-label="轉乘"]').count()) === 1;
        const railHasDirect = (await railLink.locator('button.chip', { hasText: '直通運轉' }).count()) === 1;
        const railTransferSameRow = await railLink.evaluate((el) => {
            const chip = el.querySelector('button.chip');
            const st = el.querySelector('textarea[aria-label="轉乘站"]');
            const min = el.querySelector('input[aria-label="轉乘時間"]');
            if (!chip || !st || !min) return false;
            const cy = chip.getBoundingClientRect().top;
            return Math.abs(cy - st.getBoundingClientRect().top) < 12 && Math.abs(cy - min.getBoundingClientRect().top) < 12;
        });
        await railLink.locator('button.chip', { hasText: '直通運轉' }).click();
        const railDirectHasIcon = (await railLink.locator('.rail .linkic svg[aria-label="直通運轉"]').count()) === 1;
        const directStationVisible = await railLink.locator('textarea[aria-label="直通站名"]').isVisible();
        const railDirectSameRow = await railLink.evaluate((el) => {
            const chip = el.querySelector('button.chip');
            const st = el.querySelector('textarea[aria-label="直通站名"]');
            if (!chip || !st) return false;
            return Math.abs(chip.getBoundingClientRect().top - st.getBoundingClientRect().top) < 12;
        });
        await railLink.locator('textarea[aria-label="直通站名"]').fill('押上站');
        const totalWithRailDirect = (await dp.locator('.pane .editor .totval').innerText()).trim();

        await step3.locator('button[aria-label="刪除分段"]').click();
        await dp.waitForTimeout(150);
        const stepCountAfterDelete = await dp.locator('.pane .editor .steplist .step').count();
        const totalAfterDeleteStep3 = (await dp.locator('.pane .editor .totval').innerText()).trim();

        await step1.locator('textarea[aria-label="車次"]').fill('27 號');

        await dp.locator('.pane .editor button', { hasText: '儲存' }).click();
        await dp.waitForTimeout(300);

        const sensojiTrPinned = await sensojiBlock.locator('.travel').evaluate((el) => el.classList.contains('pinned'));
        const sensojiTrText = (await sensojiBlock.locator('.travel').innerText()).trim();
        const sensojiShiftedTime = (await sensojiBlock.locator('.time').first().innerText()).trim();
        const sensojiNoInlineLegs = (await sensojiBlock.locator('.travel .leg').count()) === 0;
        const savedDetailText = (await dp.locator('.pane .detail').innerText()).trim();
        const savedConnOk = await dp.locator('.pane .detail .connrow').evaluateAll((els) => {
            if (els.length !== 1) return false;
            const row = els[0];
            const hasIcon = !!row.querySelector('.rail .connic svg[aria-label="轉乘"]');
            const connEl = row.querySelector('.conn');
            const connText = (connEl?.textContent || '').trim();
            const noBorder = !!connEl && getComputedStyle(connEl).borderBottomWidth === '0px';
            return hasIcon && noBorder && connText.includes('東京站') && connText.includes('5 分') && !connText.includes('轉乘');
        });
        const savedNextTrainStyleOk = await dp.locator('.pane .detail .ntblock').evaluateAll((els) => {
            if (els.length !== 1) return false;
            const block = els[0];
            const row = block.querySelector('.ntrow');
            return (
                getComputedStyle(block).borderTopWidth === '0px' &&
                !!row &&
                getComputedStyle(row).borderLeftWidth === '2px'
            );
        });
        const detailShowsAllOk =
            [
                '大眾運輸 25 分',
                '新幹線 東海道新幹線 のぞみ 27 號',
                '東京 → 新大阪',
                '13:05–13:20',
                '走中央口',
                '下班車',
                '13:35–13:50',
                'のぞみ 29 號',
                '地鐵 銀座線',
            ].every((s) => savedDetailText.includes(s)) &&
            savedConnOk &&
            savedNextTrainStyleOk;
        report(
            'desktop: TravelEditor edits transit with line/from/to/note, nextTrains, connectors, and saves back to TravelDetail',
            trHead === '編輯交通' &&
                trRoute.includes('淺草寺') &&
                sensojiSingleRouteHeading &&
                sensojiSingleFlatRow &&
                noOldLegsHeading &&
                topSegOk &&
                emptyStepsHasManualDur &&
                staysSingleLevel &&
                hasAllStepModes &&
                taxiHidesScheduleButShowsRoute &&
                shinkansenShowsSchedule &&
                autoDurVal === '' &&
                autoDurPh === '15' &&
                afterStep1Total === '15 分' &&
                saveEnabledAfterStep1 &&
                nextInvalidHint === '不可早於出發時間' &&
                saveBlockedByInvalidNext &&
                nextCountAdded === 2 &&
                nextCountAfterDel === 1 &&
                linkCount === 1 &&
                noLinkToggle &&
                noDirectOnShinkansen &&
                link1HasSwapIcon &&
                link1NoTransferText &&
                link1SameRow &&
                directLinkInputs &&
                totalWithTransfer === '25 分' &&
                railNoTransferChip &&
                railTransferIconBeforeToggle &&
                railHasDirect &&
                railTransferSameRow &&
                railDirectHasIcon &&
                directStationVisible &&
                railDirectSameRow &&
                totalWithRailDirect === '35 分' &&
                stepCountAfterDelete === 2 &&
                totalAfterDeleteStep3 === '25 分' &&
                sensojiTrPinned &&
                sensojiTrText.includes('25 分') &&
                sensojiShiftedTime === '14:40' &&
                sensojiNoInlineLegs &&
                detailShowsAllOk,
            JSON.stringify({
                trHead,
                sensojiSingleRouteHeading,
                sensojiSingleFlatRow,
                noOldLegsHeading,
                topSegOk,
                emptyStepsHasManualDur,
                staysSingleLevel,
                hasAllStepModes,
                taxiHidesScheduleButShowsRoute,
                shinkansenShowsSchedule,
                autoDurVal,
                autoDurPh,
                afterStep1Total,
                saveEnabledAfterStep1,
                nextInvalidHint,
                saveBlockedByInvalidNext,
                nextCountAdded,
                nextCountAfterDel,
                linkCount,
                noLinkToggle,
                noDirectOnShinkansen,
                link1HasSwapIcon,
                link1NoTransferText,
                link1SameRow,
                directLinkInputs,
                totalWithTransfer,
                railNoTransferChip,
                railTransferIconBeforeToggle,
                railHasDirect,
                railTransferSameRow,
                railDirectHasIcon,
                directStationVisible,
                railDirectSameRow,
                totalWithRailDirect,
                stepCountAfterDelete,
                totalAfterDeleteStep3,
                sensojiTrPinned,
                sensojiTrText,
                sensojiShiftedTime,
                sensojiNoInlineLegs,
                savedConnOk,
                savedNextTrainStyleOk,
                savedDetailText,
            }),
        );

        await dp.locator('.pane .detail [aria-label="編輯交通"]').click();
        await dp.waitForTimeout(200);
        // 上面改成了大眾運輸，原本是步行：選回步行，沿用範例行程的 8 分
        await dp.locator('.pane .editor .seg button', { hasText: '步行' }).click();
        await dp.waitForTimeout(150);
        await dp.locator('.pane .editor button', { hasText: '自動計算' }).click();
        await dp.waitForTimeout(300);
        await dp.locator('.pane .detail [aria-label="關閉詳細資訊"]').click();
        await dp.waitForTimeout(200);
        const sensojiTrReset = !(await sensojiBlock.locator('.travel').evaluate((el) => el.classList.contains('pinned')));
        const sensojiResetTime = (await sensojiBlock.locator('.time').first().innerText()).trim();
        report(
            'desktop: auto-calculating sensoji travel clears pinned state and restores 14:23 start',
            sensojiTrReset && sensojiResetTime === '14:23',
            JSON.stringify({ sensojiTrReset, sensojiResetTime }),
        );

        const hotelPmBlock = dp.locator('.col .block').last();
        await hotelPmBlock.locator('.travel').click();
        await dp.waitForTimeout(200);
        await dp.locator('.pane .detail [aria-label="編輯交通"]').click();
        await dp.waitForTimeout(200);
        await dp.locator('.pane .editor input[aria-label="交通時間"]').fill('30');
        await dp.locator('.pane .editor button', { hasText: '儲存' }).click();
        await dp.waitForTimeout(300);
        const hotelPmPinned = await hotelPmBlock.locator('.travel').evaluate((el) => el.classList.contains('pinned'));
        const hotelPmText = (await hotelPmBlock.locator('.travel').innerText()).trim();
        report(
            'desktop: evening hotel return (hotel-pm) travel can be manually edited',
            hotelPmPinned && hotelPmText.includes('30 分'),
            JSON.stringify({ hotelPmPinned, hotelPmText }),
        );

        await dp.locator('nav.dates button', { hasText: 'D3' }).click();
        await dp.waitForTimeout(550);
        const ichiranBlock = dp.locator('.col .block').filter({ has: dp.locator('[data-drag-id="ichiran"]') });
        await ichiranBlock.locator('.travel').click();
        await dp.waitForTimeout(200);
        await dp.locator('.pane .detail [aria-label="編輯交通"]').click();
        await dp.waitForTimeout(200);
        // 飛機沒有「自動計算」；儲存成飛機再打開也沒有，選其他交通方式才出現
        const autoBtn = dp.locator('.pane .editor button', { hasText: '自動計算' });
        const autoCounts = [await autoBtn.count()];
        await dp.locator('.pane .editor .seg button', { hasText: '飛機' }).click();
        await dp.waitForTimeout(150);
        autoCounts.push(await autoBtn.count());
        await dp.locator('.pane .editor button', { hasText: '儲存' }).click();
        await dp.waitForTimeout(300);
        await dp.locator('.pane .detail [aria-label="編輯交通"]').click();
        await dp.waitForTimeout(200);
        autoCounts.push(await autoBtn.count());
        await dp.locator('.pane .editor .seg button', { hasText: '大眾運輸' }).click();
        await dp.waitForTimeout(150);
        autoCounts.push(await autoBtn.count());
        await autoBtn.click();
        await dp.waitForTimeout(950);
        const ichiranMode = (await dp.locator('.pane .detail h2').innerText()).trim();
        const ichiranReset = !(await ichiranBlock.locator('.travel').evaluate((el) => el.classList.contains('pinned')));
        const ichiranTrText = (await ichiranBlock.locator('.travel').innerText()).trim();
        report(
            'desktop: flight has no auto-calculate button; another mode shows it and recalculates the pinned ichiran travel',
            autoCounts.join() === '1,0,0,1' && ichiranMode.includes('大眾運輸') && ichiranReset && !ichiranTrText.includes('計算中') && ichiranTrText.length > 0,
            JSON.stringify({ autoCounts, ichiranMode, ichiranReset, ichiranTrText }),
        );
        await dp.close();

        // 2. 手機版（BottomSheet 原地切換編輯）
        const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
        await offline(ctx);
        const mp = await ctx.newPage();
        mp.on('pageerror', (e) => errs.push('phone: ' + e.message));
        await openTrip(mp, baseUrl + '?layout=phone');
        await mp.waitForTimeout(700);

        await mp.locator('.daylist [data-drag-id="sensoji"]').click();
        await mp.waitForTimeout(450);
        report('phone: detail sheet opens', (await mp.locator('.sheet .detail h2').innerText()) === '淺草寺');

        await mp.locator('.sheet .detail .closebar button[aria-label="編輯"]').click();
        await mp.locator('.sheet .detail.editing').waitFor();
        await mp.waitForTimeout(250);
        const sheetCount = await mp.locator('.sheet').count();
        report('phone: switches in-place to edit mode inside same BottomSheet', sheetCount === 1 && (await mp.locator('.sheet .detail.editing').count()) === 1, `sheets=${sheetCount}`);

        const phoneStartInput = mp.locator('.sheet .detail.editing input[aria-label="開始時間"]');
        await phoneStartInput.click();
        await mp.keyboard.type('1423');
        const phoneTimeRow = await mp.evaluate(() => {
            const s = document.querySelector('.sheet .detail.editing input[aria-label="開始時間"]');
            const e = document.querySelector('.sheet .detail.editing input[aria-label="結束時間"]');
            const d = document.querySelector('.sheet .detail.editing input[aria-label="停留時間"]');
            if (!s || !e || !d) return { ok: false };
            const sb = s.getBoundingClientRect();
            const eb = e.getBoundingClientRect();
            const db = d.getBoundingClientRect();
            const sameRow = Math.abs(sb.y - eb.y) < 2 && Math.abs(sb.y - db.y) < 2;
            const ordered = sb.x < eb.x && eb.x < db.x;
            const noClip = s.scrollWidth <= s.clientWidth + 1;
            return {
                ok: sameRow && ordered && noClip,
                sameRow,
                ordered,
                noClip,
                scrollW: s.scrollWidth,
                clientW: s.clientWidth,
                ys: [sb.y, eb.y, db.y],
                xs: [sb.x, eb.x, db.x],
            };
        });
        await mp.locator('.sheet .detail.editing button[aria-label="清除開始時間"]').click();
        report('phone: start, end, and stay duration fit on one row without clipping time', phoneTimeRow.ok, JSON.stringify(phoneTimeRow));

        await mp.locator('.sheet .detail.editing input[aria-label="停留時間"]').fill('45');
        await mp.locator('.sheet .detail .editbar button[aria-label="儲存"]').click();
        await mp.waitForTimeout(300);

        const returnedToDetail = await mp.locator('.sheet .detail h2').innerText();
        const sensojiText = await mp.locator('.daylist [data-drag-id="sensoji"]').innerText();
        report('phone: save returns to detail and updates card stay to 45m', returnedToDetail === '淺草寺' && sensojiText.includes('停留 45 分'), sensojiText);

        await mp.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await mp.waitForTimeout(550);

        await mp.locator('.dayhead button', { hasText: '加入行程' }).click();
        await mp.waitForTimeout(100);
        await mp.locator('[role="menu"][aria-label="新增項目"] [role="menuitem"]', { hasText: '行程' }).click();
        await mp.waitForTimeout(450);
        await mp.locator('.sheet .detail.editing textarea[aria-label="行程名稱"]').fill('表參道');
        await mp.locator('.sheet .formbar button[aria-label="加入"]').click();
        await mp.waitForTimeout(550);
        const dayText = await mp.locator('.daylist').innerText();
        report('phone: created item appears on timeline', dayText.includes('表參道'));

        const phoneNoTimelineEditBtn = (await mp.locator('.daylist [aria-label="編輯交通"]').count()) === 0;
        const phoneSensoji = mp.locator('.daylist .block').filter({ has: mp.locator('[data-drag-id="sensoji"]') });
        await phoneSensoji.locator('.travel').click();
        await mp.waitForTimeout(450);
        const phoneTrDetailOpen = (await mp.locator('.sheet .detail h2').innerText()).includes('步行');
        await mp.locator('.sheet .detail [aria-label="編輯交通"]').click();
        await mp.waitForTimeout(250);
        const phoneTrSheetCount = await mp.locator('.sheet').count();
        const phoneTrHead = (await mp.locator('.sheet .editor h2').innerText()).trim();
        const phoneTrNoLegs = (await mp.locator('.sheet .editor h3', { hasText: /^分段明細$/ }).count()) === 0;
        const phoneTrTimeRow = await mp.evaluate(() => {
            const s = document.querySelector('.sheet .editor input[aria-label="出發時間"]');
            const e = document.querySelector('.sheet .editor input[aria-label="抵達時間"]');
            const d = document.querySelector('.sheet .editor input[aria-label="交通時間"]');
            if (!s || !e || !d) return { ok: false };
            const sb = s.getBoundingClientRect();
            const eb = e.getBoundingClientRect();
            const db = d.getBoundingClientRect();
            const sameRow = Math.abs(sb.y - eb.y) < 2 && Math.abs(sb.y - db.y) < 2;
            const ordered = sb.x < eb.x && eb.x < db.x;
            const noClip = s.scrollWidth <= s.clientWidth + 1;
            return { ok: sameRow && ordered && noClip, sameRow, ordered, noClip };
        });
        await mp.locator('.sheet .editor input[aria-label="交通時間"]').fill('20');
        await mp.locator('.sheet .editor button', { hasText: '儲存' }).click();
        await mp.waitForTimeout(300);
        const phoneReturnedDetail = (await mp.locator('.sheet .detail h2').innerText()).includes('20 分');
        await mp.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await mp.waitForTimeout(550);
        const sheetClosedAfterTr = (await mp.locator('.sheet').count()) === 0;
        const phoneTrPinned = await phoneSensoji.locator('.travel').evaluate((el) => el.classList.contains('pinned'));
        const phoneTrText = (await phoneSensoji.locator('.travel').innerText()).trim();
        report(
            'phone: clicking travel opens TravelDetail, edits in-place in BottomSheet, and returns to updated detail',
            phoneNoTimelineEditBtn &&
                phoneTrDetailOpen &&
                phoneTrSheetCount === 1 &&
                phoneTrHead === '編輯交通' &&
                phoneTrNoLegs &&
                phoneTrTimeRow.ok &&
                phoneReturnedDetail &&
                sheetClosedAfterTr &&
                phoneTrPinned &&
                phoneTrText.includes('20 分'),
            JSON.stringify({
                phoneNoTimelineEditBtn,
                phoneTrDetailOpen,
                phoneTrSheetCount,
                phoneTrHead,
                phoneTrNoLegs,
                phoneTrTimeRow,
                phoneReturnedDetail,
                sheetClosedAfterTr,
                phoneTrPinned,
                phoneTrText,
            }),
        );

        const phoneSkytree = mp.locator('.daylist .block').filter({ has: mp.locator('[data-drag-id="skytree"]') });
        await phoneSkytree.locator('.travel').click();
        await mp.waitForTimeout(450);
        const phoneSkytreeDetailText = await mp.locator('.sheet .detail').innerText();
        await mp.locator('.sheet .detail [aria-label="編輯交通"]').click();
        await mp.waitForTimeout(250);
        const phoneStepCount = await mp.locator('.sheet .editor .steplist .step').count();
        const phoneStepCardCount = await mp.locator('.sheet .editor .steplist .card').count();
        await mp.locator('.sheet .editor .steplist .step').nth(1).locator('.nextsec button', { hasText: '＋ 新增' }).click();
        await mp.waitForTimeout(150);
        const phoneStepTimeRow = await mp.evaluate(() => {
            const sheet = document.querySelector('.sheet');
            const ed = document.querySelector('.sheet .editor');
            const step2 = document.querySelectorAll('.sheet .editor .steplist .step')[1];
            const nextItem = step2?.querySelector('.nextitem');
            if (!sheet || !ed || !step2 || !nextItem) return { ok: false };
            const s = step2.querySelector('input[aria-label="出發時間"]');
            const e = step2.querySelector('input[aria-label="抵達時間"]');
            const d = step2.querySelector('input[aria-label="交通時間"]');
            const ns = nextItem.querySelector('input[aria-label="下班車出發時間"]');
            const ne = nextItem.querySelector('input[aria-label="下班車抵達時間"]');
            if (!s || !e || !d || !ns || !ne) return { ok: false };
            const sb = s.getBoundingClientRect();
            const eb = e.getBoundingClientRect();
            const db = d.getBoundingClientRect();
            const nsb = ns.getBoundingClientRect();
            const neb = ne.getBoundingClientRect();
            const sameRow = Math.abs(sb.y - eb.y) < 2 && Math.abs(sb.y - db.y) < 2 && Math.abs(nsb.y - neb.y) < 2;
            const ordered = sb.x < eb.x && eb.x < db.x && nsb.x < neb.x;
            const noClip =
                s.scrollWidth <= s.clientWidth + 1 &&
                e.scrollWidth <= e.clientWidth + 1 &&
                ns.scrollWidth <= ns.clientWidth + 1 &&
                ne.scrollWidth <= ne.clientWidth + 1;
            const noOverflow =
                sheet.scrollWidth <= sheet.clientWidth + 1 &&
                step2.getBoundingClientRect().right <= ed.getBoundingClientRect().right + 1 &&
                nextItem.getBoundingClientRect().right <= ed.getBoundingClientRect().right + 1;
            return { ok: sameRow && ordered && noClip && noOverflow, sameRow, ordered, noClip, noOverflow };
        });
        await mp.locator('.sheet .editor button', { hasText: '取消' }).click();
        await mp.waitForTimeout(250);
        const phoneSkytreeReturnedDetail = (await mp.locator('.sheet .detail h2').innerText()).includes('大眾運輸');
        await mp.locator('.scrim').click({ position: { x: 20, y: 20 } });
        await mp.waitForTimeout(450);
        report(
            'phone: TravelDetail and inline TravelEditor steps + nextTrains fit inside BottomSheet without clipping',
            phoneSkytreeDetailText.includes('淺草 → とうきょうスカイツリー') &&
                phoneStepCount === 3 &&
                phoneStepCardCount === 0 &&
                phoneStepTimeRow.ok &&
                phoneSkytreeReturnedDetail,
            JSON.stringify({ phoneStepCount, phoneStepCardCount, phoneStepTimeRow, phoneSkytreeReturnedDetail }),
        );
        await ctx.close();

        // 3. 元件總覽：下拉選單在 /components/shared/，編輯和交通在 /components/trip/
        const cp = await browser.newPage({ viewport: { width: 1400, height: 960 } });
        cp.on('pageerror', (e) => errs.push('catalog: ' + e.message));
        await cp.goto(new URL('/components/shared/', baseUrl).href);
        await cp.waitForTimeout(700);
        const selSec = cp.locator('section.card[data-comp="SelectField"]');
        await selSec.locator('button[aria-label="分類示範"]').click();
        const catMenu = cp.locator('[role="listbox"][aria-label="分類示範"]');
        const hasColoredOption = await catMenu.locator('[role="option"]', { hasText: '美食' }).evaluate((opt) => {
            const tag = opt.querySelector('.tag');
            const bg = tag ? getComputedStyle(tag).backgroundColor : '';
            return !!bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
        });
        await catMenu.locator('[role="option"]', { hasText: '美食' }).click();
        report('catalog: SelectField opens colored tag options', hasColoredOption);

        const priBtn = selSec.locator('button[aria-label="分類示範"]');
        await priBtn.scrollIntoViewIfNeeded();
        await priBtn.click();
        // 選單打開時會放大（250 ms × MOTION_SCALE 1.5 = 375 ms），播完再量
        await cp.waitForTimeout(500);
        const priTopLayer = await cp.evaluate(() => {
            const menu = document.querySelector('[role="listbox"][aria-label="分類示範"]');
            if (!menu) return { ok: false, reason: 'missing' };
            const opts = [...menu.querySelectorAll('[role="option"]')];
            const rects = opts.map((o) => o.getBoundingClientRect());
            const allVisible = rects.length >= 3 && rects.every((r) => r.height >= 32 && r.top >= 0 && r.bottom <= window.innerHeight);
            const zIndex = Number(getComputedStyle(menu).zIndex);
            const inBody = menu.parentElement === document.body;
            return { ok: inBody && zIndex >= 1000 && allVisible, inBody, zIndex, count: opts.length, rects };
        });
        await cp.keyboard.press('Escape');
        report('catalog: portaled SelectField renders on top layer with all options unclipped', priTopLayer.ok, JSON.stringify(priTopLayer));

        await cp.goto(new URL('/components/trip/', baseUrl).href);
        await cp.waitForTimeout(700);
        const edSec = cp.locator('section.card[data-comp="ItemEditor"]');
        await edSec.locator('button.chip', { hasText: '新增行程' }).click();
        await cp.waitForTimeout(150);
        const createCount = await edSec.locator('h2', { hasText: '新增行程' }).count();
        const noPoolHeading = (await edSec.locator('h3', { hasText: '從景點池挑選' }).count()) === 0;
        await edSec.locator('button.chip', { hasText: '子行程' }).click();
        await cp.waitForTimeout(150);
        const subEditCount = await edSec.locator('h2', { hasText: '編輯子行程' }).count();
        await edSec.locator('button.chip', { hasText: '備案' }).click();
        await cp.waitForTimeout(150);
        const bkEditCount = await edSec.locator('h2', { hasText: '編輯備案' }).count();
        report(
            'catalog: ItemEditor section renders desktop and phone variants cleanly',
            createCount >= 2 && noPoolHeading && subEditCount >= 2 && bkEditCount >= 2,
            JSON.stringify({ createCount, subEditCount, bkEditCount }),
        );

        const trDetSec = cp.locator('section.card[data-comp="TravelDetail"]');
        await trDetSec.scrollIntoViewIfNeeded();
        const trDetCount = await trDetSec.locator('h2').count();
        const trDetNoScard = (await trDetSec.locator('.scard').count()) === 0;
        const trDetSteps = await trDetSec.locator('.steplist .step').count();
        const trDetFlat = await trDetSec.locator('.steplist .step').evaluateAll((els) =>
            els.every((el) => {
                const cs = getComputedStyle(el);
                const bg = cs.backgroundColor;
                return (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') && cs.borderRadius === '0px';
            }),
        );
        const trDetRails = (await trDetSec.locator('.steplist .step .rail .railbot').count()) >= 4;

        const trSec = cp.locator('section.card[data-comp="TravelEditor"]');
        await trSec.scrollIntoViewIfNeeded();
        const trCount = await trSec.locator('h2', { hasText: '編輯交通' }).count();
        const noTrLegsHeading = (await trSec.locator('h3', { hasText: /^分段明細$/ }).count()) === 0;
        const autoSteps = await trSec.locator('.steplist .step').count();
        const autoStepCards = await trSec.locator('.steplist .card').count();
        const autoLinks = await trSec.locator('.steplist .linkbar').count();
        const autoBtnOnAuto = (await trSec.locator('button', { hasText: '自動計算' }).count()) === 2;
        await trSec.locator('button.chip', { hasText: '手動設定' }).click();
        await cp.waitForTimeout(150);
        const trDetPinnedText = await trDetSec.innerText();
        const trDetPinnedConnOk = await trDetSec.locator('.steplist .connrow').evaluateAll((els) => {
            if (els.length !== 4) return false;
            const directRows = els.filter((el) => (el.textContent || '').includes('直通運轉（押上站）'));
            const swapRows = els.filter((el) => (el.textContent || '').includes('淺草站'));
            const noConnBorders = els.every((el) => {
                const c = el.querySelector('.conn');
                return !!c && getComputedStyle(c).borderBottomWidth === '0px';
            });
            return (
                noConnBorders &&
                directRows.length === 2 &&
                directRows.every((el) => !!el.querySelector('.connic svg[aria-label="直通運轉"]')) &&
                swapRows.length === 2 &&
                swapRows.every((el) => !!el.querySelector('.connic svg[aria-label="轉乘"]') && !(el.querySelector('.conn')?.textContent || '').includes('轉乘'))
            );
        });
        const trDetNextStyleOk = await trDetSec.locator('.ntblock').evaluateAll((els) =>
            els.length === 2 &&
            els.every((block) => {
                const row = block.querySelector('.ntrow');
                return (
                    getComputedStyle(block).borderTopWidth === '0px' &&
                    !!row &&
                    getComputedStyle(row).borderLeftWidth === '2px'
                );
            }),
        );
        const autoBtnOnPinned = (await trSec.locator('button', { hasText: '自動計算' }).count()) === 2;
        const pinnedLinks = await trSec.locator('.steplist .linkbar').count();
        const pinnedDirectChips = await trSec.locator('.steplist .linkbar button.chip', { hasText: '直通運轉' }).count();
        const pinnedNoTransferChipOrTag =
            (await trSec.locator('.steplist .linkbar button.chip', { hasText: '轉乘' }).count()) === 0 &&
            (await trSec.locator('.steplist .linkbar .linktag').count()) === 0;
        const pinnedNoToggle = (await trSec.locator('.steplist .linktoggle').count()) === 0;
        const pinnedLinkIconsOk = await trSec.locator('.steplist .linkbar').evaluateAll((els) => {
            if (els.length !== 4) return false;
            const directBars = els.filter((el) => el.classList.contains('is-direct'));
            const swapBars = els.filter((el) => !el.classList.contains('is-direct'));
            return (
                directBars.length === 2 &&
                directBars.every((el) => {
                    const chip = el.querySelector('button.chip');
                    const st = el.querySelector('textarea[aria-label="直通站名"]');
                    return (
                        !!el.querySelector('.linkic svg[aria-label="直通運轉"]') &&
                        !!chip &&
                        !!st &&
                        Math.abs(chip.getBoundingClientRect().top - st.getBoundingClientRect().top) < 12
                    );
                }) &&
                swapBars.length === 2 &&
                swapBars.every((el) => !!el.querySelector('.linkic svg[aria-label="轉乘"]'))
            );
        });
        const pinnedDirectInputs =
            (await trSec.locator('.steplist .linkbar textarea[aria-label="直通站名"]').count()) >= 2 &&
            (await trSec.locator('.steplist .linkbar textarea[aria-label="轉乘站"]').count()) >= 2;
        const preloadedNextItems = await trSec.locator('.steplist .nextsec .nextitem').count();
        const preloadedNextDep = await trSec.locator('.steplist .nextsec input[aria-label="下班車出發時間"]').first().inputValue();
        const preloadedNextNo = await trSec.locator('.steplist .nextsec textarea[aria-label="下班車車次"]').first().inputValue();
        const preloadedLineVal = await trSec.locator('.steplist .step').first().locator('textarea[aria-label="路線"]').inputValue();
        const preloadedTrainTypeVal = await trSec.locator('.steplist .step').first().locator('textarea[aria-label="車種"]').inputValue();
        const preloadedFromVal = await trSec.locator('.steplist .step').first().locator('textarea[aria-label="起點"]').inputValue();
        const phoneFits = await trSec.locator('.phone .editor').evaluate((ed) => {
            const er = ed.getBoundingClientRect();
            const links = [...ed.querySelectorAll('.linkbar')];
            const linkFields = [...ed.querySelectorAll('.linkbar .linkrow > *')];
            const nexts = [...ed.querySelectorAll('.nextitem')];
            return (
                links.length === 2 &&
                nexts.length === 1 &&
                [...links, ...linkFields, ...nexts].every((el) => el.getBoundingClientRect().right <= er.right + 1)
            );
        });
        await trDetSec.locator('button.chip', { hasText: '單一運具' }).click();
        await cp.waitForTimeout(150);
        const singleDetRouteHeadings =
            (await trDetSec.locator('h3', { hasText: /^路線$/ }).count()) >= 2 &&
            (await trDetSec.locator('h3', { hasText: /^資訊$/ }).count()) === 0;
        const singleDetFlat = await trDetSec.locator('.list .irow').evaluateAll((els) =>
            els.length >= 2 &&
            els.every((el) => {
                const bg = getComputedStyle(el).backgroundColor;
                return !bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent';
            }),
        );
        report(
            'catalog: TravelDetail and TravelEditor render desktop, phone, flat routes, separated fields, nextTrains, connectors, and auto-calculate states cleanly',
            trDetCount >= 2 &&
                trDetNoScard &&
                trDetSteps >= 6 &&
                trDetFlat &&
                trDetRails &&
                trDetPinnedConnOk &&
                trDetNextStyleOk &&
                trDetPinnedText.includes('成田 Sky Access 線 Access 特急') &&
                trDetPinnedText.includes('下班車') &&
                trDetPinnedText.includes('1306K') &&
                singleDetRouteHeadings &&
                singleDetFlat &&
                trCount >= 2 &&
                noTrLegsHeading &&
                autoSteps >= 6 &&
                autoStepCards === 0 &&
                autoLinks === 0 &&
                autoBtnOnAuto &&
                autoBtnOnPinned &&
                pinnedLinks === 4 &&
                pinnedDirectChips === 2 &&
                pinnedNoTransferChipOrTag &&
                pinnedNoToggle &&
                pinnedLinkIconsOk &&
                pinnedDirectInputs &&
                preloadedNextItems >= 2 &&
                preloadedNextDep === '13:20' &&
                preloadedNextNo === '1306K' &&
                preloadedLineVal === '成田 Sky Access 線' &&
                preloadedTrainTypeVal === 'Access 特急' &&
                preloadedFromVal === '成田機場第 2 航廈' &&
                phoneFits,
            JSON.stringify({
                trDetCount,
                trDetNoScard,
                trDetSteps,
                trDetFlat,
                trDetRails,
                trDetPinnedConnOk,
                trDetNextStyleOk,
                singleDetRouteHeadings,
                singleDetFlat,
                trCount,
                noTrLegsHeading,
                autoSteps,
                autoStepCards,
                autoLinks,
                autoBtnOnAuto,
                autoBtnOnPinned,
                pinnedLinks,
                pinnedDirectChips,
                pinnedNoTransferChipOrTag,
                pinnedNoToggle,
                pinnedLinkIconsOk,
                pinnedDirectInputs,
                preloadedNextItems,
                preloadedNextDep,
                preloadedNextNo,
                preloadedLineVal,
                preloadedTrainTypeVal,
                preloadedFromVal,
                phoneFits,
            }),
        );
        await cp.close();

        report('no page errors', errs.length === 0, errs.join('; '));
    } finally {
        await browser.close();
    }

    if (failed > 0 || errs.length > 0) process.exitCode = 1;
})();
