<script lang="ts" module>
    export interface SelectOption {
        value: string;
        label: string;
        bg?: string;
        // short 的觸發器只顯示圖示；選項若有 icon 則在選單文字前方顯示圖示
        icon?: string;
    }
</script>

<script lang="ts">
    import Icon from "./Icon.svelte";
    import Tag from "./Tag.svelte";
    import { ic } from "../../icons";
    import { fadeZoom } from "../../ui/motion";

    // 下拉選單：無框圓角觸發器搭配浮動選單，支援彩色標籤選項、電腦（36px）／手機（44px）變體與空間不足時自動往上展開。
    let {
        value = $bindable(""),
        options,
        label,
        placeholder = "",
        phone = false,
        disabled = false,
        short = false,
        onchange,
    }: {
        value?: string;
        options: SelectOption[];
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
    let trigEl: HTMLButtonElement | undefined = $state();
    let menuEl: HTMLElement | undefined = $state();
    let menuTop = $state("");
    let menuBottom = $state("");
    let menuLeft = $state("0px");
    let menuMinW = $state("0px");
    let menuMaxH = $state("240px");

    const cur = $derived(options.find((o) => o.value === value));

    function updatePos(node?: HTMLElement) {
        if (!trigEl || typeof window === "undefined") {
            openUp = false;
            return;
        }
        const rect = trigEl.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const gap = 4;
        const margin = 8;
        if (node && (rect.bottom < 0 || rect.top > vh)) {
            open = false;
            return;
        }
        const spaceBelow = vh - rect.bottom - margin;
        const spaceAbove = rect.top - margin;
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
            menuBottom = `${vh - rect.top + gap}px`;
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
        if (disabled || !options.length) return;
        updatePos(menuEl);
        const idx = options.findIndex((o) => o.value === value);
        hi = idx >= 0 ? idx : 0;
        open = true;
    }

    function toggle() {
        if (disabled) return;
        if (open) open = false;
        else openMenu();
    }

    function pick(next: string) {
        value = next;
        onchange?.(next);
        open = false;
        trigEl?.focus();
    }

    function onKeydown(e: KeyboardEvent) {
        if (disabled) return;
        if (!open) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                openMenu();
            }
            return;
        }
        if (e.key === "ArrowDown") {
            e.preventDefault();
            hi = (hi + 1) % options.length;
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            hi = (hi - 1 + options.length) % options.length;
        } else if (e.key === "Enter" || e.key === " ") {
            const target = options[hi];
            if (target) {
                e.preventDefault();
                pick(target.value);
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            open = false;
            trigEl?.focus();
        } else if (e.key === "Tab") {
            open = false;
        }
    }

    $effect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const t = e.target as Node | null;
            if (t && (rootEl?.contains(t) || menuEl?.contains(t))) return;
            open = false;
        };
        const onScroll = (e: Event) => {
            if (menuEl && e.target instanceof Node && menuEl.contains(e.target)) return;
            updatePos(menuEl);
        };
        const onResize = () => updatePos(menuEl);
        window.addEventListener("pointerdown", onDown, true);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onResize);
        return () => {
            window.removeEventListener("pointerdown", onDown, true);
            window.removeEventListener("scroll", onScroll, true);
            window.removeEventListener("resize", onResize);
        };
    });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="sel" class:phone class:short class:open class:up={openUp} bind:this={rootEl} onkeydown={onKeydown}>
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

    {#if open}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class="menu nest"
            class:phone
            class:up={openUp}
            role="listbox"
            aria-label={label}
            use:portal
            transition:fadeZoom={{ from: 0.97, to: 0.99 }}
            onkeydown={onKeydown}
            style:top={menuTop || undefined}
            style:bottom={menuBottom || undefined}
            style:left={menuLeft}
            style:min-width={menuMinW}
            style:max-height={menuMaxH}
        >
            {#each options as opt, i (opt.value)}
                <button
                    type="button"
                    class="opt"
                    class:on={opt.value === value}
                    class:hi={hi === i}
                    role="option"
                    aria-selected={opt.value === value}
                    onmouseenter={() => (hi = i)}
                    onclick={() => pick(opt.value)}
                >
                    {#if opt.bg}
                        <Tag label={opt.label} bg={opt.bg} size={phone ? "md" : "sm"} />
                    {:else}
                        <span class="optmain">
                            {#if opt.icon}<span class="optico"><Icon d={opt.icon} size={16} /></span>{/if}
                            <span class="optlbl" class:empty={!opt.value}>{opt.label}</span>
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
