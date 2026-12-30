<script lang="ts">
    import { flushSync } from "svelte";
    import Icon from "./Icon.svelte";
    import { ic } from "../../icons";
    import { displayDate, formatDateInput, parseDateInput, weekdayOf } from "../../ui/dateInput";
    import { highlightYaml } from "../../ui/highlight";
    import { blankResult, cleanNumber, numberError } from "../../ui/numberInput";
    import { scrollHide } from "../../ui/scrollbar";
    import { formatTimeInput, isTimePartiallyInvalid, normalizeTime, parseTimeMin } from "../../ui/timeInput";

    // 通用無框輸入元件：統一搜尋欄與編輯表單輸入，支援 search、text、time、number、textarea、autogrow 與 wrap 自動折行變體。
    //   電腦（預設）：高 36px、字級 14px；手機（phone = true）：高 44px、字級 16px（防止 iOS Safari 聚焦縮放）。
    //   wrap=true 時維持單行無手動換行（阻擋 Enter），文字超出寬度會自動折行並長高；autogrow=true 則允許手動換行並自動延展。
    //   type="search" 會預設顯示搜尋圖示與 role="search" 並啟用清除按鈕；
    //   type="time" 與 type="number" 聚焦先清空草稿方便直接重輸入（未輸入失焦回復原值），
    //   type="time" 自動加上冒號並將 823 轉為 08:23、163 轉為 16:03；
    //   type="date" 的值是 ISO（2026-12-21），一律顯示成 2026/12/21，不受瀏覽器語言影響：
    //     電腦可以直接打 20261221、1221 或 12/21，也可以按日曆圖示選；手機（phone）點一下開啟系統的日期選擇器。
    //     min、max 用 ISO 日期。
    //   type="code" 是程式碼（YAML）：等寬字體、不換行，名稱、字串、數值和註解有不同的顏色；高度是 rows 行，可以往下拉高。
    //   type="password" 預設不顯示內容，按右邊的眼睛按鈕顯示或隱藏；圖示是按下去的動作。瀏覽器可以記住並自動填入密碼。
    //   readonly 只能看和複製：點一下選取全部的字（例如共用連結）。
    //   時間和數字輸入錯誤時，打過的字會留著，value 就是那些字，所以表單用同一個規則檢查就知道不能儲存；
    //     刪掉錯的字再離開，會恢復原本的值。
    //   英文非數字顯示「請輸入數字」，非英數輸入法顯示「請切換為英數輸入」。
    let {
        value = $bindable(""),
        type = "text",
        label,
        placeholder = "",
        prefix = "",
        unit = "",
        icon = "",
        phone = false,
        keep = false,
        textSize = "field",
        tone = "default",
        align = "left",
        clearable,
        disabled = false,
        readonly = false,
        invalid = false,
        hint = "",
        rows = 3,
        autogrow = false,
        wrap = false,
        min,
        max,
        step,
        maxHour = 23,
        inputmode,
        id,
        name,
        oninput,
        onchange,
        onkeydown,
    }: {
        value?: string;
        type?: "text" | "password" | "search" | "time" | "date" | "number" | "textarea" | "code";
        label: string;
        placeholder?: string;
        // prefix 在字的前面（例如幣別 JPY ¥），unit 在後面（例如「分」）
        prefix?: string;
        unit?: string;
        icon?: string;
        phone?: boolean;
        // keep：頁面上的文字原地變成欄位。所有類型的內距相同；點下去時保留原本的字並選取，清除按鈕在輸入時才出現，所以字不會移動
        //   --field-end 是右邊留給按鈕的寬度
        keep?: boolean;
        // 和 keep 一起用：字的大小和原本的文字相同（body 是內文、title 是標題），框的高度不變
        textSize?: "field" | "body" | "title";
        tone?: "default" | "accent";
        align?: "left" | "right";
        clearable?: boolean;
        disabled?: boolean;
        readonly?: boolean;
        invalid?: boolean;
        hint?: string;
        rows?: number;
        autogrow?: boolean;
        wrap?: boolean;
        min?: number | string;
        max?: number | string;
        step?: number;
        // type="time" 可以輸入的最大小時：23，或 29（30 小時制，25:30 是隔天 01:30）
        maxHour?: number;
        inputmode?: "text" | "numeric" | "decimal" | "url" | "search";
        id?: string;
        name?: string;
        oninput?: (value: string) => void;
        onchange?: (value: string) => void;
        onkeydown?: (e: KeyboardEvent) => void;
    } = $props();

    let timeEditing = $state(false);
    let timeDraft = $state("");
    let timeSaved = $state("");
    let timeBlurred = $state(false);
    let numEditing = $state(false);
    let numDraft = $state("");
    let numSaved = $state("");
    let inputWarn = $state<"" | "ime" | "digit">("");
    // 這次輸入出現過錯誤，而且還沒有改成正確的內容；timeSaved、numSaved 是最後一個正確的值
    let sawError = false;
    let composing = false;
    // 日期正在輸入（或輸入錯誤）的文字；null 是沒有在輸入，顯示目前的值
    let dateDraft = $state<string | null>(null);
    let dateEditing = $state(false);
    let dateSaved = "";
    let pickerEl: HTMLInputElement | undefined = $state();
    let areaEl: HTMLTextAreaElement | undefined = $state();
    let inputEl: HTMLInputElement | undefined = $state();
    let revealed = $state(false);

    const isTime = $derived(type === "time");
    const isNumber = $derived(type === "number");
    const isDate = $derived(type === "date");
    const isCode = $derived(type === "code");
    const isPassword = $derived(type === "password");
    // 上色的文字；換行統一成 \n，和 textarea 一樣
    const codeTokens = $derived(isCode ? highlightYaml(value.replace(/\r\n?/g, "\n")) : []);
    // 輸入錯誤時 value 是空的，欄位保留打過的字；外面給了新的值就改顯示新的
    const dateText = $derived(dateDraft !== null && (dateEditing || value === "") ? dateDraft : displayDate(value));
    const isAutoExpand = $derived(autogrow || wrap);
    const isMultiline = $derived(type === "textarea" || isCode || isAutoExpand);
    const isNumericField = $derived(isTime || isNumber);
    // 數字也用 text：type="number" 有錯時讀不到打過的字，看起來和空白一樣
    const htmlType = $derived(isTime || isDate || isNumber || (isPassword && revealed) ? "text" : type);
    const displayValue = $derived(
        isDate ? dateText : isTime && timeEditing ? timeDraft : isNumber && numEditing ? numDraft : value,
    );
    const activeTimeText = $derived(timeEditing ? timeDraft : value);
    const effectivePlaceholder = $derived(placeholder || (isTime ? "HH:MM" : isDate ? "2026/12/21" : ""));
    const effectiveInputmode = $derived(inputmode ?? (isNumber || isTime || isDate ? "numeric" : undefined));
    const timeInvalid = $derived(isTime && (!timeEditing ? !normalizeTime(value, maxHour).valid : timeBlurred ? !normalizeTime(timeDraft, maxHour).valid : isTimePartiallyInvalid(activeTimeText, maxHour)));
    const dateInvalid = $derived(isDate && !dateEditing && value === "" && !!dateDraft);
    const numRule = $derived({ min: min === undefined ? undefined : Number(min), decimal: effectiveInputmode === "decimal" || (step !== undefined && step % 1 !== 0) });
    const numError = $derived(isNumber ? numberError(numEditing ? numDraft : value, { ...numRule, typing: numEditing }) : "");
    const isInvalid = $derived(invalid || timeInvalid || dateInvalid || !!numError || !!inputWarn);
    const activeHint = $derived(
        inputWarn === "ime"
            ? "請切換為英數輸入"
            : inputWarn === "digit"
              ? "請輸入數字"
              : numError || hint
                ? numError || hint
                : timeInvalid
                  ? `時間須為 00:00–${maxHour}:59`
                  : dateInvalid
                    ? "請輸入日期，例如 2026/12/21"
                    : "",
    );
    const leadIcon = $derived(icon || (type === "search" ? ic.search : ""));
    const showClear = $derived((clearable ?? type === "search") && !!displayValue && !disabled && !readonly);

    function syncAreaHeight() {
        if (!isAutoExpand || !areaEl) return;
        const minH = phone ? 44 : 36;
        areaEl.style.height = "0px";
        areaEl.style.height = Math.max(minH, areaEl.scrollHeight) + "px";
    }

    function sanitizeWrap(raw: string): string {
        return wrap && !autogrow ? raw.replace(/[\r\n]+/g, " ") : raw;
    }

    function onKeydownArea(e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
        if (wrap && !autogrow && e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
        }
        onkeydown?.(e);
    }

    $effect(() => {
        void value;
        void phone;
        if (isAutoExpand && areaEl) {
            syncAreaHeight();
        } else if (areaEl) {
            areaEl.style.height = "";
        }
    });

    $effect(() => {
        if (!isAutoExpand || !areaEl || typeof ResizeObserver === "undefined") return;
        const el = areaEl;
        let lastWidth = Math.round(el.getBoundingClientRect().width);
        const ro = new ResizeObserver((entries) => {
            const w = Math.round(entries[0]?.contentRect.width ?? el.getBoundingClientRect().width);
            if (w > 0 && w !== lastWidth) {
                lastWidth = w;
                syncAreaHeight();
            }
        });
        ro.observe(el);
        // 字體載入後字的寬度會變，行數可能不同；欄位的寬度沒有變，所以要另外重算
        document.fonts?.addEventListener("loadingdone", syncAreaHeight);
        return () => {
            ro.disconnect();
            document.fonts?.removeEventListener("loadingdone", syncAreaHeight);
        };
    });

    // 數字欄位只用來分辨輸入法，其他的錯誤由 numberError 判斷
    function classifyNumericWarn(raw: string, isComposing: boolean): "" | "ime" | "digit" {
        let hasBad = false;
        let hasNonAsciiBad = false;
        for (const ch of raw) {
            if (/[0-9０-９\s]/.test(ch)) continue;
            if (isTime && (ch === ":" || ch === "：")) continue;
            if (isNumber && ch.charCodeAt(0) <= 0x7f) continue;
            hasBad = true;
            if (ch.charCodeAt(0) > 0x7f) hasNonAsciiBad = true;
        }
        if (!hasBad) return "";
        return isComposing || hasNonAsciiBad ? "ime" : "digit";
    }

    function handleInput(next: string) {
        value = next;
        oninput?.(next);
    }

    function handleChange(next: string) {
        value = next;
        onchange?.(next);
    }

    function onBeforeInputField(e: InputEvent & { currentTarget: HTMLInputElement }) {
        if (!isTime || !e.data) return;
        const warn = classifyNumericWarn(e.data, e.isComposing || composing);
        if (warn) {
            inputWarn = warn;
        } else if (e.inputType === "insertText" && !e.isComposing) {
            inputWarn = "";
        }
    }

    function onCompositionStartField() {
        composing = true;
    }

    function onCompositionUpdateField(e: CompositionEvent) {
        if (!isNumericField) return;
        const d = e.data ?? "";
        if (d && classifyNumericWarn(d, true)) {
            inputWarn = "ime";
        }
    }

    function onCompositionEndField(e: CompositionEvent & { currentTarget: HTMLInputElement }) {
        composing = false;
        if (!isNumericField) return;
        const el = e.currentTarget;
        const raw = el.value;
        const bad = !!(classifyNumericWarn(raw, true) || (e.data && classifyNumericWarn(e.data, true)));
        if (bad) inputWarn = "ime";
        if (!isTime) return typeNumber(el, raw);
        const next = formatTimeInput(raw, timeDraft, maxHour) || (bad ? raw : "");
        timeEditing = true;
        timeBlurred = false;
        timeDraft = next;
        if (el.value !== next) {
            el.value = next;
            el.setSelectionRange(next.length, next.length);
        }
        reportTime(next);
        if (!bad && next !== "") inputWarn = "";
    }

    // 輸入完成有效的 HH:MM 後再通知外部更新，避免未打完前自動重算閃動。有錯時馬上通知，表單才不能儲存；正在修正時先換回原本的值
    function reportTime(next: string) {
        if (isTimePartiallyInvalid(next, maxHour)) {
            sawError = true;
            handleInput(next);
        } else if (parseTimeMin(next) !== null) {
            sawError = false;
            handleInput(next);
        } else if (!normalizeTime(value, maxHour).valid) {
            handleInput(timeSaved);
            timeSaved = value;
        }
    }

    function typeNumber(el: HTMLInputElement, raw: string) {
        const next = cleanNumber(raw);
        if (el.value !== next) el.value = next;
        numEditing = true;
        numDraft = next;
        inputWarn = classifyNumericWarn(next, false);
        if (next !== "") {
            sawError = numberError(next, { ...numRule, typing: true }) !== "";
            handleInput(next);
        } else if (numberError(value, numRule)) {
            handleInput(numSaved);
            numSaved = value;
        }
    }

    function onInputField(e: Event & { currentTarget: HTMLInputElement }) {
        const el = e.currentTarget;
        if (isDate) {
            const atEnd = el.selectionStart === el.value.length;
            const deleting = typeof InputEvent !== "undefined" && e instanceof InputEvent && e.inputType.startsWith("delete");
            dateDraft = deleting ? el.value : formatDateInput(el.value);
            if (el.value !== dateDraft) {
                el.value = dateDraft;
                if (atEnd) el.setSelectionRange(dateDraft.length, dateDraft.length);
            }
            return;
        }
        if (isNumber) {
            if (!composing) return typeNumber(el, el.value);
            // 輸入法還沒有確定：先不改欄位裡的字
            numEditing = true;
            numDraft = el.value;
            if (el.value !== "" && !numberError(el.value, numRule)) handleInput(el.value);
            return;
        }
        if (!isTime) return handleInput(el.value);
        const raw = el.value;
        const warn = classifyNumericWarn(raw, composing);
        if (composing) {
            timeEditing = true;
            timeBlurred = false;
            timeDraft = raw;
            if (warn) inputWarn = warn;
            return;
        }
        if (warn) {
            inputWarn = warn;
        } else if (raw !== "" || (typeof InputEvent !== "undefined" && e instanceof InputEvent && e.inputType.startsWith("delete"))) {
            inputWarn = "";
        }
        const atEnd = el.selectionStart === raw.length && el.selectionEnd === raw.length;
        const next = formatTimeInput(raw, timeDraft, maxHour) || (warn ? raw : "");
        timeEditing = true;
        timeBlurred = false;
        timeDraft = next;
        if (el.value !== next) {
            el.value = next;
            if (atEnd) el.setSelectionRange(next.length, next.length);
        }
        reportTime(next);
    }

    function commitTimeInput(el: HTMLInputElement, fromEnter = false) {
        if (!isTime || !timeEditing) return;
        if (timeDraft.trim() === "") {
            const next = blankResult(timeSaved, { keep, wrong: sawError });
            sawError = false;
            timeEditing = false;
            if (next !== timeSaved) return clear();
            timeBlurred = false;
            timeDraft = "";
            if (value !== timeSaved) {
                value = timeSaved;
                oninput?.(timeSaved);
            }
            el.value = timeSaved;
            return;
        }
        const res = normalizeTime(timeDraft, maxHour);
        timeBlurred = true;
        if (!fromEnter) timeEditing = false;
        if (res.valid) {
            timeDraft = res.value;
            timeSaved = res.value;
        }
        el.value = res.value;
        handleChange(res.value);
    }

    function commitNumberInput(el: HTMLInputElement, fromEnter = false) {
        if (!isNumber || !numEditing) return;
        if (numDraft.trim() === "") {
            const next = blankResult(numSaved, { keep, wrong: sawError });
            sawError = false;
            numEditing = false;
            if (next !== numSaved) return clear();
            numDraft = "";
            if (value !== numSaved) {
                value = numSaved;
                oninput?.(numSaved);
            }
            el.value = numSaved;
            return;
        }
        if (!fromEnter) numEditing = false;
        if (!numberError(numDraft, numRule)) numSaved = numDraft;
        el.value = numDraft;
        handleChange(numDraft);
    }

    // 離開欄位或按 Enter 才更新：打到一半的日期不通知外面
    function commitDateInput() {
        if (!isDate || dateDraft === null) return;
        const text = dateDraft.trim();
        if (text === "") {
            dateDraft = null;
            return;
        }
        const refYear = Number(dateSaved.slice(0, 4)) || new Date().getFullYear();
        const iso = parseDateInput(text, refYear);
        if (iso) dateDraft = null;
        const next = iso ?? "";
        if (next !== value) {
            handleInput(next);
            onchange?.(next);
        }
        if (iso) dateSaved = iso;
    }

    function pickDate(next: string) {
        if (!next) return;
        dateDraft = null;
        dateSaved = next;
        handleInput(next);
        onchange?.(next);
    }

    function openPicker() {
        try {
            pickerEl?.showPicker();
        } catch {
            // 不支援 showPicker 的瀏覽器：還是可以直接打日期
        }
    }

    function onFocusField(e: FocusEvent & { currentTarget: HTMLInputElement }) {
        if (readonly) {
            e.currentTarget.select();
            return;
        }
        if (isDate) {
            // 選取全部的字：直接打就會換掉，也可以按方向鍵只改一部分
            if (value) dateSaved = value;
            dateEditing = true;
            if (dateDraft === null) dateDraft = displayDate(value);
            const el = e.currentTarget;
            requestAnimationFrame(() => el.select());
            return;
        }
        if (isTime) {
            // 聚焦時間欄先清空草稿方便直接重輸入，未輸入內容時失焦回復原本時間。有錯的內容不清空，才看得到要修正什麼
            sawError = !normalizeTime(value, maxHour).valid;
            if (!sawError) timeSaved = value;
            timeDraft = keep || sawError ? value : "";
            timeEditing = true;
            timeBlurred = false;
            inputWarn = "";
        }
        if (isNumber) {
            sawError = numberError(value, numRule) !== "";
            if (!sawError) numSaved = value;
            numDraft = keep || sawError ? value : "";
            numEditing = true;
            inputWarn = "";
        }
        if (keep || sawError) e.currentTarget.select();
    }

    function onBlurField(e: FocusEvent & { currentTarget: HTMLInputElement }) {
        composing = false;
        inputWarn = "";
        if (isDate) {
            commitDateInput();
            dateEditing = false;
            return;
        }
        commitTimeInput(e.currentTarget, false);
        commitNumberInput(e.currentTarget, false);
    }

    function onKeydownField(e: KeyboardEvent & { currentTarget: HTMLInputElement }) {
        if (isTime && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !composing && e.key.length === 1) {
            const warn = classifyNumericWarn(e.key, false);
            if (warn) inputWarn = warn;
        }
        if (isDate && e.key === "Enter") {
            commitDateInput();
        } else if (isDate && e.key === "Escape") {
            dateDraft = null;
            e.currentTarget.blur();
        } else if (isTime && e.key === "Enter") {
            commitTimeInput(e.currentTarget, true);
        } else if (isNumber && e.key === "Enter") {
            commitNumberInput(e.currentTarget, true);
        } else if (isTime && e.key === "Escape") {
            timeEditing = false;
            timeDraft = "";
            timeBlurred = false;
            inputWarn = "";
            if (value !== timeSaved) {
                value = timeSaved;
                oninput?.(timeSaved);
            }
            e.currentTarget.value = timeSaved;
            e.currentTarget.blur();
        } else if (isNumber && e.key === "Escape") {
            numEditing = false;
            numDraft = "";
            inputWarn = "";
            if (value !== numSaved) {
                value = numSaved;
                oninput?.(numSaved);
            }
            e.currentTarget.value = numSaved;
            e.currentTarget.blur();
        }
        onkeydown?.(e);
    }

    // 點單位：游標放進輸入框，正在輸入時也不會離開
    // keep：點輸入框會選取全部的字（瀏覽器預設會把游標放在點的位置，選取就不見了）；點旁邊的空白會進到輸入框，正在輸入時不會離開
    function onPressField(e: MouseEvent & { currentTarget: HTMLElement }) {
        const el = e.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
        const onUnit = !!(e.target as Element).closest(".unit");
        if (!el || (e.target as Element).closest("button")) return;
        // 正在輸入時點文字，還有多行的文字：由瀏覽器移動游標
        const onText = e.target === el && (isMultiline || el === document.activeElement);
        if (!onUnit && (!keep || onText)) return;
        e.preventDefault();
        el.focus();
    }

    // 換 type 時瀏覽器可能會移動游標，所以放回原本的位置。沒有在輸入時不處理，手機才不會打開鍵盤
    function toggleReveal() {
        const el = inputEl;
        const typing = !!el && el === document.activeElement;
        const [start, end, direction] = [el?.selectionStart ?? null, el?.selectionEnd ?? null, el?.selectionDirection ?? undefined];
        flushSync(() => (revealed = !revealed));
        if (typing) el.setSelectionRange(start, end, direction);
    }

    function clear() {
        if (disabled) return;
        inputWarn = "";
        sawError = false;
        dateDraft = null;
        dateSaved = "";
        timeBlurred = false;
        timeSaved = "";
        timeDraft = "";
        if (!(isTime && timeEditing)) {
            timeEditing = false;
        }
        numSaved = "";
        numDraft = "";
        if (!(isNumber && numEditing)) {
            numEditing = false;
        }
        value = "";
        oninput?.("");
        onchange?.("");
    }
</script>

<div class="tf">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="field"
        class:phone
        class:keep
        class:body={textSize === "body"}
        class:title={textSize === "title"}
        class:time={isTime}
        class:number={isNumber}
        class:daytext={isTime && effectivePlaceholder.length > 5}
        class:multiline={isMultiline}
        class:autogrow={isAutoExpand}
        class:accent={tone === "accent"}
        class:right={align === "right"}
        class:disabled
        class:readonly
        class:date={isDate}
        class:password={isPassword}
        class:invalid={isInvalid}
        role={type === "search" ? "search" : undefined}
        onmousedown={onPressField}
    >
        {#if isCode}
            <!-- 上色的文字在下面，字是透明的 textarea 疊在上面；兩個一樣大，由外層一起捲動，所以不會錯開 -->
            <div class="code inset-scroll" use:scrollHide style:--rows={rows}>
                <div class="codebody">
                    <!-- 最後多一個換行：文字用換行結尾時，最後的空行才有高度 -->
                    <pre aria-hidden="true">{#each codeTokens as t, i (i)}{#if t.kind}<span class="c-{t.kind}">{t.text}</span>{:else}{t.text}{/if}{/each}{"\n"}</pre>
                    <textarea
                        {id}
                        {name}
                        aria-label={label}
                        aria-invalid={isInvalid || undefined}
                        {placeholder}
                        rows="1"
                        wrap="off"
                        spellcheck="false"
                        autocapitalize="off"
                        autocomplete="off"
                        {disabled}
                        {readonly}
                        {value}
                        oninput={(e) => handleInput(e.currentTarget.value)}
                        onchange={(e) => handleChange(e.currentTarget.value)}
                        {onkeydown}
                    ></textarea>
                </div>
            </div>
        {:else if isMultiline}
            {#if isAutoExpand && leadIcon}
                <span class="ico multiico"><span class="icocenter"><Icon d={leadIcon} size={16} /></span></span>
            {/if}
            <textarea
                bind:this={areaEl}
                {id}
                {name}
                aria-label={label}
                aria-invalid={isInvalid || undefined}
                {placeholder}
                rows={isAutoExpand ? 1 : rows}
                enterkeyhint={wrap && !autogrow ? "done" : undefined}
                {disabled}
                {readonly}
                {value}
                oninput={(e) => {
                    const el = e.currentTarget;
                    const clean = sanitizeWrap(el.value);
                    if (el.value !== clean) {
                        const pos = el.selectionStart ?? clean.length;
                        el.value = clean;
                        const nextPos = Math.min(pos, clean.length);
                        el.setSelectionRange(nextPos, nextPos);
                    }
                    handleInput(clean);
                    syncAreaHeight();
                }}
                onchange={(e) => handleChange(sanitizeWrap(e.currentTarget.value))}
                onkeydown={onKeydownArea}
            ></textarea>
            {#if isAutoExpand && showClear}
                <span class="clearwrap multiclear">
                    <button
                        type="button"
                        class="clear"
                        aria-label={"清除" + label}
                        onmousedown={(e) => e.preventDefault()}
                        onclick={clear}
                    >
                        <Icon d={ic.close} size={phone ? 16 : 12} />
                    </button>
                </span>
            {/if}
        {:else}
            {#if leadIcon}
                <span class="ico"><span class="icocenter"><Icon d={leadIcon} size={16} /></span></span>
            {/if}
            {#if prefix}
                <span class="unit">{prefix}</span>
            {/if}
            <!-- 密碼顯示時是一般的文字欄位，所以關掉拼字檢查和自動大寫 -->
            <input
                bind:this={inputEl}
                {id}
                {name}
                type={htmlType}
                autocomplete={isPassword ? "current-password" : undefined}
                autocapitalize={isPassword ? "off" : undefined}
                autocorrect={isPassword ? "off" : undefined}
                spellcheck={isPassword ? "false" : undefined}
                aria-label={label}
                aria-invalid={isInvalid || undefined}
                placeholder={effectivePlaceholder}
                {disabled}
                readonly={readonly || (isDate && phone)}
                tabindex={isDate && phone ? -1 : undefined}
                aria-hidden={isDate && phone ? "true" : undefined}
                inputmode={effectiveInputmode}
                value={displayValue}
                onbeforeinput={onBeforeInputField}
                oncompositionstart={onCompositionStartField}
                oncompositionupdate={onCompositionUpdateField}
                oncompositionend={onCompositionEndField}
                onfocus={onFocusField}
                oninput={onInputField}
                onchange={(e) => !isTime && !isNumber && !isDate && handleChange(e.currentTarget.value)}
                onblur={onBlurField}
                onkeydown={onKeydownField}
            />
            {#if showClear}
                <span class="clearwrap">
                    <button
                        type="button"
                        class="clear"
                        aria-label={"清除" + label}
                        onmousedown={(e) => e.preventDefault()}
                        onclick={clear}
                    >
                        <Icon d={ic.close} size={phone ? 16 : 12} />
                    </button>
                </span>
            {/if}
            {#if unit || (isDate && value)}
                <span class="unit">{unit || weekdayOf(value)}</span>
            {/if}
            {#if isPassword}
                <span class="clearwrap">
                    <button
                        type="button"
                        class="clear"
                        aria-label={revealed ? "隱藏密碼" : "顯示密碼"}
                        {disabled}
                        onmousedown={(e) => e.preventDefault()}
                        onclick={toggleReveal}
                    >
                        <Icon d={revealed ? ic.eyeSlash : ic.eye} size={16} />
                    </button>
                </span>
            {/if}
            {#if isDate && !readonly}
                <!-- 系統的日期選擇器：電腦由日曆按鈕打開（隱藏在按鈕底下，選擇器才會出現在旁邊）；手機蓋住整個欄位，點哪裡都打開 -->
                <span class="pick">
                    <input
                        bind:this={pickerEl}
                        class="native"
                        type="date"
                        aria-label={phone ? label : undefined}
                        aria-hidden={phone ? undefined : "true"}
                        tabindex={phone ? undefined : -1}
                        {disabled}
                        {min}
                        {max}
                        {value}
                        onchange={(e) => pickDate(e.currentTarget.value)}
                    />
                    {#if phone}
                        <span class="calicon"><Icon d={ic.cal} size={16} /></span>
                    {:else}
                        <button type="button" class="clear" aria-label={"選擇" + label} {disabled} onclick={openPicker}><Icon d={ic.cal} size={16} /></button>
                    {/if}
                </span>
            {/if}
        {/if}
    </div>
    {#if activeHint}
        <span class="hint" role="alert">{activeHint}</span>
    {/if}
</div>

<style>
    .tf {
        width: 100%;
        min-width: 0;
        display: flex;
        flex-direction: column;
    }
    .field {
        width: 100%;
        min-width: 0;
        flex: none;
        height: var(--control-m);
        box-sizing: border-box;
        display: flex;
        align-items: baseline;
        gap: var(--space-1);
        padding: 0 var(--space-2);
        border-radius: var(--radius-s);
        background: var(--field-bg, var(--sub));
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .field.phone {
        height: var(--control-l);
        gap: var(--space-2);
        padding: 0 var(--space-3);
        font-size: var(--text-m);
    }
    .field.phone.time {
        padding: 0 var(--space-2);
        gap: var(--space-1);
    }
    /* 自動計算的時間是隔天（11:00 隔天）：keep 的內距比較寬，手機的三欄要小一號才放得下 */
    .keep.phone.daytext input::placeholder {
        font-size: var(--text-s);
    }
    .field.multiline {
        height: auto;
        align-items: stretch;
        padding: 0;
    }
    .field.autogrow {
        height: auto;
        align-items: flex-start;
        padding: 0 var(--space-2);
    }
    .field.phone.autogrow {
        padding: 0 var(--space-3);
    }
    .field.keep {
        --pad: var(--space-2);
        --line: var(--line-s);
        --box: var(--control-m);
    }
    .field.keep,
    .field.keep.phone.time,
    .field.keep.phone.autogrow {
        padding: 0 var(--field-end, var(--pad)) 0 var(--pad);
        gap: var(--space-1);
    }
    .field.keep.phone {
        --pad: var(--space-3);
        --line: var(--line-m);
        --box: var(--control-l);
    }
    .field.keep.body {
        font-size: var(--text-m);
        --line: var(--line-m);
    }
    .field.keep.title {
        font-size: var(--text-h3);
        --line: var(--line-h3);
    }
    .field.keep.title.phone {
        font-size: var(--text-h2);
        --line: var(--line-h2);
    }
    .keep:not(:focus-within) .clearwrap {
        display: none;
    }
    .keep input {
        text-overflow: ellipsis;
    }
    @media (hover: hover) {
        .field:not(.disabled):not(.invalid):hover {
            background: var(--field-bg-hover, var(--sub-hover));
        }
    }
    .field:not(.disabled):not(.invalid):focus-within {
        background: var(--field-bg-focus, var(--sub-hover));
    }
    .field.invalid {
        background: color-mix(in srgb, var(--warn) 12%, var(--field-bg, var(--sub)));
    }
    .field.invalid:not(.disabled):focus-within {
        background: color-mix(in srgb, var(--warn) 16%, var(--field-bg, var(--sub)));
    }
    .field.readonly input,
    .field.readonly textarea {
        color: var(--ink2);
        text-overflow: ellipsis;
    }
    /* 日期：右邊的日曆按鈕，和清除按鈕一樣大 */
    .field.date {
        position: relative;
        font-variant-numeric: tabular-nums;
    }
    .pick {
        flex: none;
        position: relative;
        display: inline-block;
        width: 24px;
        height: 1cap;
    }
    .phone .pick {
        position: static;
        width: 16px;
    }
    .calicon {
        position: absolute;
        right: 12px;
        top: 50%;
        transform: translateY(-50%);
        display: flex;
        pointer-events: none;
    }
    .native {
        position: absolute;
        left: 0;
        top: 50%;
        width: 24px;
        height: 24px;
        margin-top: calc(var(--space-3) * -1);
        opacity: 0;
        pointer-events: none;
    }
    .phone .native {
        inset: 0;
        width: 100%;
        height: 100%;
        margin: 0;
        pointer-events: auto;
        cursor: pointer;
    }
    .phone.date:has(.native:focus-visible) {
        outline: 2px solid var(--ink);
        outline-offset: 2px;
    }
    .field.disabled {
        opacity: 0.48;
        cursor: not-allowed;
    }
    input,
    textarea {
        flex: 1;
        min-width: 0;
        width: 100%;
        padding: 0;
        border: 0;
        outline: none;
        background: transparent;
        color: var(--ink);
        font-family: inherit;
        font-size: inherit;
        font-weight: var(--regular);
        caret-color: var(--ink);
    }
    input {
        height: 100%;
        line-height: inherit;
    }
    textarea {
        padding: var(--space-2) var(--space-2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        resize: vertical;
        box-sizing: border-box;
    }
    .phone textarea {
        padding: var(--space-2) var(--space-3);
        font-size: var(--text-m);
        line-height: var(--line-m);
    }
    .autogrow textarea {
        min-height: var(--control-m);
        padding: var(--space-2) 0;
        line-height: var(--line-s);
        resize: none;
        overflow-y: hidden;
        overflow-wrap: anywhere;
    }
    .phone.autogrow textarea {
        min-height: var(--control-l);
        padding: var(--space-2) 0;
        line-height: var(--line-m);
    }
    /* 上下的留白和單行的欄位相同，所以一行字的時候高度一樣 */
    .field.keep textarea {
        padding: calc((var(--box) - var(--line)) / 2) 0;
        font-size: inherit;
        line-height: var(--line);
    }
    .field.title textarea {
        font-weight: var(--bold);
    }
    /* 程式碼 */
    .code {
        --code-line: var(--line-s);
        /* --scroll-w 不會繼承，用另一個變數傳給裡面的 pre 和 textarea */
        --code-bar: var(--scroll-w);
        --scroll-inset: var(--space-2);
        flex: 1;
        min-width: 0;
        box-sizing: border-box;
        height: calc(var(--rows) * var(--code-line) + 2 * var(--space-2));
        min-height: calc(var(--code-line) + 2 * var(--space-2));
        overflow-x: auto;
        resize: vertical;
        border-radius: inherit;
    }
    .phone .code {
        --code-line: var(--line-m);
    }
    .codebody {
        display: grid;
        width: max-content;
        min-width: 100%;
        min-height: 100%;
    }
    .codebody pre,
    .codebody textarea {
        grid-area: 1 / 1;
        box-sizing: border-box;
        margin: 0;
        padding: var(--space-2) calc(var(--space-3) - var(--code-bar)) var(--space-2) var(--space-3);
        font-family: var(--font-mono);
        font-size: inherit;
        line-height: var(--code-line);
        letter-spacing: normal;
        tab-size: 4;
        white-space: pre;
    }
    .codebody pre {
        color: var(--ink);
        pointer-events: none;
    }
    .codebody textarea {
        width: 100%;
        height: 100%;
        overflow: hidden;
        resize: none;
        -webkit-text-fill-color: transparent;
    }
    .codebody textarea::placeholder {
        -webkit-text-fill-color: currentColor;
        white-space: pre-wrap;
    }
    /* 選取的底色在字的上面，要半透明才看得到字 */
    .codebody textarea::selection {
        background: color-mix(in srgb, var(--sec) 40%, transparent);
    }
    /* iOS Safari 的 textarea 裡面固定多 3px，上色的文字跟著移過去 */
    @supports (-webkit-touch-callout: none) {
        .codebody pre {
            translate: 3px 0;
        }
    }
    .c-key {
        color: var(--sec-text);
    }
    .c-string {
        color: var(--code-string);
    }
    .c-value {
        color: var(--code-value);
    }
    .c-comment {
        color: var(--ink2);
    }
    .accent input,
    .accent textarea {
        color: var(--accent-text);
        font-weight: var(--bold);
    }
    .invalid input,
    .invalid textarea {
        color: var(--warn);
        caret-color: var(--warn);
    }
    .right input {
        text-align: right;
    }
    .time input,
    .number input {
        font-variant-numeric: tabular-nums;
    }
    input[type="search"]::-webkit-search-decoration,
    input[type="search"]::-webkit-search-cancel-button {
        -webkit-appearance: none;
        appearance: none;
    }
    /* Edge 內建的顯示密碼按鈕。分開寫：瀏覽器不認得其中一個時，另一個仍然有效 */
    .password input::-ms-reveal {
        display: none;
    }
    .password input::-ms-clear {
        display: none;
    }
    input::placeholder,
    textarea::placeholder {
        color: var(--ink2);
        transition: color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .invalid input::placeholder,
    .invalid textarea::placeholder {
        color: color-mix(in srgb, var(--warn) 65%, var(--ink2));
    }
    input:focus::placeholder,
    textarea:focus::placeholder,
    .invalid input:focus::placeholder,
    .invalid textarea:focus::placeholder {
        color: transparent;
    }
    input:disabled,
    textarea:disabled {
        cursor: not-allowed;
    }
    .ico {
        flex: none;
        position: relative;
        display: inline-block;
        width: 16px;
        height: 1cap;
        color: var(--ink2);
    }
    .phone .ico {
        width: 16px;
    }
    .ico.multiico {
        height: var(--control-m);
    }
    .phone .ico.multiico {
        height: var(--control-l);
    }
    .icocenter {
        position: absolute;
        left: 0;
        top: 50%;
        transform: translateY(-50%);
        display: flex;
    }
    .unit {
        flex: none;
        font-size: inherit;
        line-height: inherit;
        color: var(--ink2);
        user-select: none;
        cursor: text;
    }
    .disabled .unit {
        cursor: inherit;
    }
    .invalid .unit {
        color: var(--warn);
    }
    .clearwrap {
        flex: none;
        position: relative;
        display: inline-block;
        width: 24px;
        height: 1cap;
    }
    .phone .clearwrap {
        width: 28px;
    }
    .clearwrap.multiclear {
        height: var(--control-m);
    }
    .phone .clearwrap.multiclear {
        height: var(--control-l);
    }
    .clear {
        position: absolute;
        left: 0;
        top: 50%;
        transform: translateY(-50%);
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: var(--radius-xs);
        background: transparent;
        color: var(--ink2);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .phone .clear {
        width: 28px;
        height: var(--control-xs);
    }
    .phone.time .clearwrap {
        width: 20px;
    }
    .phone.time .clear {
        left: 50%;
        transform: translate(-50%, -50%);
    }
    @media (hover: hover) {
        .clear:hover {
            color: var(--ink);
        }
    }
    .clear:active {
        opacity: 0.6;
    }
    .clear:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
    .hint {
        margin-top: var(--space-1);
        padding: 0;
        font-size: var(--text-xs);
        line-height: var(--line-xs);
        color: var(--warn);
    }
</style>
