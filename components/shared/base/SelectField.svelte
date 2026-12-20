<script lang="ts" module>
    export interface SelectOption {
        value: string;
        label: string;
        bg?: string;
    }
</script>

<script lang="ts">
    import Icon from "./Icon.svelte";
    import Tag from "./Tag.svelte";
    import { ic } from "../../../packages/shared/icons";

    // 下拉選單：無框圓角觸發器搭配浮動選單，支援彩色標籤選項、電腦（36px）／手機（44px）變體與空間不足時自動往上展開。
    let {
        value = $bindable(""),
        options,
        label,
        placeholder = "請選擇",
        phone = false,
        disabled = false,
        onchange,
    }: {
        value?: string;
        options: SelectOption[];
        label: string;
        placeholder?: string;
        phone?: boolean;
        disabled?: boolean;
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
        updatePos();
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
<div class="sel" class:phone class:open class:up={openUp} bind:this={rootEl} onkeydown={onKeydown}>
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
                <Tag label={cur.label} bg={cur.bg} size={phone ? "md" : "sm"} />
            {:else}
                <span class="val" class:empty={!cur || !cur.value}>{cur?.label || placeholder}</span>
            {/if}
        </span>
        <span class="chev"><Icon d={ic.chev} size={12} /></span>
    </button>

    {#if open}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class="menu"
            class:phone
            class:up={openUp}
            role="listbox"
            aria-label={label}
            use:portal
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
                        <span class="optlbl" class:empty={!opt.value}>{opt.label}</span>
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
        height: 36px;
        box-sizing: border-box;
        padding: 0 8px;
        border: 0;
        border-radius: 8px;
        background: var(--field-bg, var(--sub));
        color: var(--ink);
        font-size: 14px;
        font-weight: var(--regular);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: pointer;
        transition: background-color 0.15s var(--ease);
    }
    .phone .trigger {
        height: 44px;
        padding: 0 12px;
        font-size: 16px;
        line-height: 24px;
    }
    @media (hover: hover) {
        .trigger:not(:disabled):hover {
            background: var(--field-bg-hover, var(--sub-hover));
        }
    }
    .trigger:not(:disabled):active {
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
        line-height: 20px;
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
        transition: transform 0.2s var(--ease);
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
        padding: 4px;
        border-radius: 12px;
        background: var(--fill);
        box-shadow: var(--pop-shadow);
        display: flex;
        flex-direction: column;
        gap: 4px;
        --menu-from: -4px;
        transform: translate3d(0, 0, 0);
        animation: sel-pop 0.22s var(--ease);
    }
    .menu.phone {
        background: var(--chip-on);
    }
    .menu.up {
        --menu-from: 4px;
    }
    @keyframes sel-pop {
        from {
            opacity: 0;
            transform: translate3d(0, var(--menu-from, -4px), 0);
        }
        to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .menu {
            animation: none;
        }
    }
    .opt {
        width: 100%;
        min-height: 32px;
        box-sizing: border-box;
        padding: 4px 8px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--ink);
        font-size: 14px;
        font-weight: var(--regular);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        text-align: left;
        cursor: pointer;
        transition: background-color 0.12s var(--ease);
    }
    .menu.phone .opt {
        min-height: 40px;
        padding: 8px 12px;
        font-size: 16px;
    }
    .opt:hover,
    .opt.hi {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-hover), transparent);
    }
    .opt.on {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-press), transparent);
    }
    .optlbl {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 20px;
    }
</style>
