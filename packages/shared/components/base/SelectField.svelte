<script lang="ts" module>
    export interface SelectOption {
        value: string;
        label: string;
        bg?: string;
        // 選單裡接在 label 後面的說明，選好以後欄位只顯示 label（例如 JPY 後面的「日圓」）
        detail?: string;
        // short 的觸發器只顯示圖示；選項若有 icon 則在選單文字前方顯示圖示
        icon?: string;
    }
</script>

<script lang="ts">
    import { tick } from "svelte";
    import Icon from "./Icon.svelte";
    import Tag from "./Tag.svelte";
    import { ic } from "../../icons";
    import { fadeZoom } from "../../ui/motion";

    // 下拉選單：無框圓角觸發器搭配浮動選單，支援彩色標籤選項、電腦（36px）／手機（44px）變體與空間不足時自動往上展開。
    // 有給 search 時可以打字也可以選：點一下打開選單，欄位先清空、把目前的值顯示成提示，直接打字就會篩選。
    //   search(文字) 回傳符合的選項，沒有文字時是全部的選項，所以不用給 options。
    //   Enter 和 Tab 選第一個（或用方向鍵移到的），Esc 恢復原本的值。離開欄位時，只剩一個符合或打了完整的 label 就選它，不然恢復原本的值。
    let {
        value = $bindable(""),
        options = [],
        search,
        label,
        placeholder = "",
        phone = false,
        disabled = false,
        short = false,
        onchange,
    }: {
        value?: string;
        options?: SelectOption[];
        search?: (text: string) => SelectOption[];
        label: string;
        placeholder?: string;
        phone?: boolean;
        disabled?: boolean;
        // short：只放得下圖示或標籤的欄位，保留向下箭頭
        short?: boolean;
        onchange?: (value: string) => void;
    } = $props();

    let open = $state(false);
    let openUp = $state(false);
    let hi = $state(0);
    let rootEl: HTMLDivElement | undefined = $state();
    let trigEl: HTMLElement | undefined = $state();
    let menuEl: HTMLElement | undefined = $state();
    let menuTop = $state("");
    let menuBottom = $state("");
    let menuLeft = $state("0px");
    let menuMinW = $state("0px");
    let menuMaxH = $state("240px");

    // 可以打字的（search）：正在輸入的文字，和有沒有打字或用方向鍵移動過
    const uid = $props.id();
    let text = $state("");
    let touched = $state(false);
    const list = $derived(search ? search(open ? text : "") : options);
    const cur = $derived(list.find((o) => o.value === value));
    const shown = $derived(open && list.length > 0);

    function updatePos(node?: HTMLElement) {
        if (!trigEl || typeof window === "undefined") {
            openUp = false;
            return;
        }
        const rect = (search ? rootEl! : trigEl).getBoundingClientRect();
        const vw = window.innerWidth;
        // 打字時手機的鍵盤會蓋住下半部，只用看得到的範圍
        const vv = search ? window.visualViewport : null;
        const vh = vv ? vv.offsetTop + vv.height : window.innerHeight;
        const gap = 4;
        const margin = 8;
        if (node && !search && (rect.bottom < 0 || rect.top > vh)) {
            open = false;
            return;
        }
        const spaceBelow = vh - rect.bottom - margin;
        const spaceAbove = rect.top - (vv?.offsetTop ?? 0) - margin;
        const wantUp = spaceBelow < 220 && spaceAbove > spaceBelow;
        openUp = wantUp;
        const maxH = Math.max(120, Math.min(240, (wantUp ? spaceAbove : spaceBelow) - gap));
        const w = node ? Math.max(node.offsetWidth, rect.width) : rect.width;
        const left = Math.max(margin, Math.min(rect.left, vw - margin - w));

        menuLeft = `${left}px`;
        menuMinW = `${rect.width}px`;
        menuMaxH = `${maxH}px`;
        if (wantUp) {
            menuTop = "";
            menuBottom = `${window.innerHeight - rect.top + gap}px`;
        } else {
            menuTop = `${rect.bottom + gap}px`;
            menuBottom = "";
        }

        if (node) {
            node.style.left = menuLeft;
            node.style.minWidth = menuMinW;
            node.style.maxHeight = menuMaxH;
            node.style.top = menuTop;
            node.style.bottom = menuBottom;
        }
    }

    function portal(node: HTMLElement) {
        document.body.appendChild(node);
        menuEl = node;
        updatePos(node);
        return {
            destroy() {
                if (menuEl === node) menuEl = undefined;
                node.remove();
            },
        };
    }

    function openMenu() {
        if (disabled || (!search && !options.length)) return;
        updatePos(menuEl);
        text = "";
        touched = false;
        const idx = list.findIndex((o) => o.value === value);
        hi = idx >= 0 ? idx : 0;
        open = true;
    }

    function type(next: string) {
        if (!open) openMenu();
        text = next;
        touched = !!next.trim();
        hi = 0;
        void tick().then(() => updatePos(menuEl));
    }
    // 離開可以打字的欄位
    function leave() {
        if (!open) return;
        const typed = text.trim().toLowerCase();
        const only = typed && (list.length === 1 || list[0]?.label.toLowerCase() === typed) ? list[0] : undefined;
        open = false;
        if (only) commit(only.value);
    }
    function commit(next: string) {
        value = next;
        onchange?.(next);
    }

    function toggle() {
        if (disabled) return;
        if (open) open = false;
        else openMenu();
    }

    function pick(next: string) {
        open = false;
        commit(next);
        // 手機選好以後收起鍵盤
        if (search && phone) trigEl?.blur();
        else trigEl?.focus();
        if (search) void tick().then(() => document.activeElement === trigEl && (trigEl as HTMLInputElement).select());
    }

    function onKeydown(e: KeyboardEvent) {
        if (disabled || e.isComposing) return;
        if (!open) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                openMenu();
            }
            return;
        }
        if (e.key === "ArrowDown") {
            e.preventDefault();
            hi = (hi + 1) % Math.max(1, list.length);
            touched = true;
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            hi = (hi - 1 + list.length) % Math.max(1, list.length);
            touched = true;
        } else if (e.key === "Enter" || (e.key === " " && !search)) {
            const target = list[hi];
            // 沒有符合的：留在欄位裡，不送出外面的表單
            if (search) e.preventDefault();
            if (target) {
                e.preventDefault();
                pick(target.value);
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            open = false;
            trigEl?.focus();
            if (search) void tick().then(() => (trigEl as HTMLInputElement | undefined)?.select());
        } else if (e.key === "Tab") {
            const target = search && touched ? list[hi] : undefined;
            open = false;
            if (target) commit(target.value);
        }
    }

    $effect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const t = e.target as Node | null;
            if (t && (rootEl?.contains(t) || menuEl?.contains(t))) return;
            if (search) leave();
            else open = false;
        };
        const onScroll = (e: Event) => {
            if (menuEl && e.target instanceof Node && menuEl.contains(e.target)) return;
            updatePos(menuEl);
        };
        const onResize = () => updatePos(menuEl);
        window.addEventListener("pointerdown", onDown, true);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onResize);
        const vv = search ? window.visualViewport : null;
        vv?.addEventListener("resize", onResize);
        vv?.addEventListener("scroll", onResize);
        return () => {
            window.removeEventListener("pointerdown", onDown, true);
            window.removeEventListener("scroll", onScroll, true);
            window.removeEventListener("resize", onResize);
            vv?.removeEventListener("resize", onResize);
            vv?.removeEventListener("scroll", onResize);
        };
    });
    // 用方向鍵移動時，選到的一列要看得到
    $effect(() => {
        if (search && shown) menuEl?.children[hi]?.scrollIntoView({ block: "nearest" });
    });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="sel" class:phone class:short class:open class:up={openUp} bind:this={rootEl} onkeydown={onKeydown}>
    {#if search}
        <div class="trigger typed">
            <input
                bind:this={trigEl}
                type="text"
                role="combobox"
                aria-label={label}
                aria-autocomplete="list"
                aria-expanded={shown}
                aria-controls={shown ? uid + "-list" : undefined}
                aria-activedescendant={shown ? `${uid}-${hi}` : undefined}
                autocomplete="off"
                autocapitalize="characters"
                autocorrect="off"
                spellcheck="false"
                enterkeyhint="done"
                {disabled}
                placeholder={open ? value || placeholder : placeholder}
                value={open ? text : cur?.label || value}
                onclick={() => !open && openMenu()}
                oninput={(e) => type(e.currentTarget.value)}
                onblur={leave}
            />
            <span class="chev"><Icon d={ic.chev} size={12} /></span>
        </div>
    {:else}
        <button
            bind:this={trigEl}
            type="button"
            class="trigger"
            aria-label={label}
            aria-haspopup="listbox"
            aria-expanded={open}
            {disabled}
            onclick={toggle}
        >
            <span class="content">
                {#if cur?.bg}
                    <Tag label={cur.label} bg={cur.bg} size={phone || short ? "md" : "sm"} />
                {:else if short && cur?.icon}
                    <Icon d={cur.icon} size={16} label={cur.label} />
                {:else}
                    <span class="val" class:empty={!cur || !cur.value}>{(!cur?.value && placeholder) || cur?.label || "請選擇"}</span>
                {/if}
            </span>
            <span class="chev"><Icon d={ic.chev} size={12} /></span>
        </button>
    {/if}

    {#if shown}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class="menu nest"
            class:phone
            class:up={openUp}
            id={search ? uid + "-list" : undefined}
            role="listbox"
            aria-label={label}
            use:portal
            transition:fadeZoom={{ from: 0.97, to: 0.99 }}
            onkeydown={onKeydown}
            onmousedown={(e) => search && e.preventDefault()}
            style:top={menuTop || undefined}
            style:bottom={menuBottom || undefined}
            style:left={menuLeft}
            style:min-width={menuMinW}
            style:max-height={menuMaxH}
        >
            {#each list as opt, i (opt.value)}
                <button
                    id={search ? `${uid}-${i}` : undefined}
                    tabindex={search ? -1 : undefined}
                    type="button"
                    class="opt"
                    class:on={opt.value === value}
                    class:hi={hi === i}
                    role="option"
                    aria-selected={opt.value === value}
                    onmousemove={() => search && (hi = i)}
                    onmouseenter={() => !search && (hi = i)}
                    onclick={() => pick(opt.value)}
                >
                    {#if opt.bg}
                        <Tag label={opt.label} bg={opt.bg} size={phone ? "md" : "sm"} />
                    {:else}
                        <span class="optmain">
                            {#if opt.icon}<span class="optico"><Icon d={opt.icon} size={16} /></span>{/if}
                            <span class="optlbl" class:empty={!opt.value}>{opt.label}{#if opt.detail}{" "}<span class="optdetail">{opt.detail}</span>{/if}</span>
                        </span>
                    {/if}
                </button>
            {/each}
        </div>
    {/if}
</div>

<style>
    .sel {
        position: relative;
        width: 100%;
        min-width: 0;
    }
    .trigger {
        width: 100%;
        height: var(--control-m);
        box-sizing: border-box;
        padding: 0 var(--space-2);
        border: 0;
        border-radius: var(--radius-s);
        background: var(--field-bg, var(--sub));
        color: var(--ink);
        font-size: var(--text-s);
        font-weight: var(--regular);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        cursor: pointer;
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .phone .trigger {
        height: var(--control-l);
        padding: 0 var(--space-3);
        font-size: var(--text-m);
        line-height: var(--line-m);
    }
    @media (hover: hover) {
        .trigger:not(:disabled):hover {
            background: var(--field-bg-hover, var(--sub-hover));
        }
    }
    .trigger:not(:disabled):active,
    .trigger:not(:disabled)[aria-expanded="true"] {
        background: var(--sub-press);
    }
    .trigger:disabled {
        opacity: 0.48;
        cursor: not-allowed;
    }
    .trigger:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
    }
    /* 可以打字的：輸入框蓋滿整個欄位，箭頭疊在右邊，點哪裡都打開 */
    .trigger.typed {
        position: relative;
        padding: 0;
        cursor: text;
    }
    .typed input {
        width: 100%;
        height: 100%;
        box-sizing: border-box;
        padding: 0 calc(var(--space-6) + var(--space-1)) 0 var(--space-2);
        border: 0;
        border-radius: inherit;
        outline: 0;
        background: transparent;
        color: inherit;
        font-size: inherit;
        line-height: inherit;
    }
    .phone .typed input {
        padding-left: var(--space-3);
    }
    .typed input::placeholder {
        color: var(--ink2);
        opacity: 1;
    }
    .typed .chev {
        position: absolute;
        right: var(--space-2);
        pointer-events: none;
    }
    .phone .typed .chev {
        right: var(--space-3);
    }
    /* 和 TextField 一樣用底色表示正在輸入 */
    .trigger.typed:focus-within {
        background: var(--field-bg-focus, var(--sub-hover));
    }
    .typed:has(input:disabled) {
        opacity: 0.48;
    }
    .optdetail {
        margin-left: var(--space-1);
        color: var(--ink2);
    }
    .content {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        text-align: left;
    }
    .val {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: var(--line-s);
        color: var(--ink);
    }
    .val.empty,
    .optlbl.empty {
        color: var(--ink2);
    }
    .chev {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
        transform: rotate(90deg);
        transition: transform calc(0.2s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .short {
        width: auto;
        flex: none;
    }
    .short .trigger {
        width: auto;
        gap: var(--space-1);
    }
    .short .content {
        flex: none;
        color: var(--ink2);
    }
    .open .chev {
        transform: rotate(-90deg);
    }
    .menu {
        position: fixed;
        width: max-content;
        max-width: 240px;
        max-height: 240px;
        overflow-y: auto;
        z-index: 1000;
        box-sizing: border-box;
        background: var(--fill);
        box-shadow: var(--pop-shadow);
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        transform-origin: top;
    }
    .menu.phone {
        background: var(--chip-on);
    }
    .menu.up {
        transform-origin: bottom;
    }
    .opt {
        width: 100%;
        min-height: var(--control-s);
        box-sizing: border-box;
        padding: var(--space-1) var(--space-2);
        border: 0;
        border-radius: var(--radius-inner);
        background: transparent;
        color: var(--ink);
        font-size: var(--text-s);
        font-weight: var(--regular);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        text-align: left;
        cursor: pointer;
        transition: background-color calc(0.12s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .menu.phone .opt {
        min-height: 40px;
        padding: var(--space-2) var(--space-3);
        font-size: var(--text-m);
    }
    .opt:hover,
    .opt.hi {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-hover), transparent);
    }
    .opt.on {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-press), transparent);
    }
    .optmain {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        min-width: 0;
    }
    .optico {
        flex: none;
        display: inline-flex;
        align-items: center;
        color: var(--ink2);
    }
    .optlbl {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: var(--line-s);
    }
</style>
