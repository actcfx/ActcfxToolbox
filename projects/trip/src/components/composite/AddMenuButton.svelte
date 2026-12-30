<script lang="ts">
    import { Button, Icon } from "@toolbox/shared/ui";
    import { fadeZoom } from "@toolbox/shared/ui/motion";
    import { ic } from "@toolbox/shared/icons";

    // 「＋ 加入行程」下拉選單按鈕：點擊後展開「行程」、「交通班次」、「飯店」三個新增選項，支援鍵盤操作與空間不足時自動往上展開。
    let {
        phone = false,
        floating = false,
        onAddItem,
        onAddTransit,
        onAddStay,
    }: {
        phone?: boolean;
        // 放在手機的 FloatingActions 裡：44px 的浮動按鈕
        floating?: boolean;
        onAddItem: () => void;
        onAddTransit: () => void;
        onAddStay: () => void;
    } = $props();

    const items = $derived([
        { id: "item", label: "行程", icon: ic.pin, shift: true, action: onAddItem },
        { id: "transit", label: "交通班次", icon: ic.route, shift: false, action: onAddTransit },
        { id: "stay", label: "飯店", icon: ic.bed, shift: false, action: onAddStay },
    ]);

    let open = $state(false);
    let openUp = $state(false);
    let rootEl: HTMLDivElement | undefined = $state();
    let menuEl: HTMLDivElement | undefined = $state();
    let menuTop = $state("");
    let menuBottom = $state("");
    let menuLeft = $state("0px");

    function updatePos(node?: HTMLElement) {
        if (!rootEl || typeof window === "undefined") return;
        const rect = rootEl.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const gap = 4;
        const margin = 8;
        if (node && (rect.bottom < 0 || rect.top > vh)) {
            open = false;
            return;
        }
        const menuW = node ? Math.max(node.offsetWidth, 136) : 136;
        const left = Math.max(margin, Math.min(rect.right - menuW, vw - margin - menuW));
        const spaceBelow = vh - rect.bottom - margin;
        const spaceAbove = rect.top - margin;
        const wantUp = spaceBelow < 180 && spaceAbove > spaceBelow;
        openUp = wantUp;

        menuLeft = `${left}px`;
        if (wantUp) {
            menuTop = "";
            menuBottom = `${vh - rect.top + gap}px`;
        } else {
            menuTop = `${rect.bottom + gap}px`;
            menuBottom = "";
        }

        if (node) {
            node.style.left = menuLeft;
            node.style.top = menuTop;
            node.style.bottom = menuBottom;
        }
    }

    function portal(node: HTMLDivElement) {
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

    function toggle() {
        if (open) {
            open = false;
        } else {
            updatePos();
            open = true;
        }
    }

    function choose(action: () => void) {
        open = false;
        action();
    }

    function onMenuKeydown(e: KeyboardEvent) {
        const buttons = menuEl ? [...menuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')] : [];
        if (!buttons.length) return;
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === "ArrowDown") {
            e.preventDefault();
            const next = idx < 0 ? 0 : (idx + 1) % buttons.length;
            buttons[next].focus();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            const prev = idx < 0 ? buttons.length - 1 : (idx - 1 + buttons.length) % buttons.length;
            buttons[prev].focus();
        } else if (e.key === "Escape") {
            e.preventDefault();
            open = false;
            rootEl?.querySelector("button")?.focus();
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
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                open = false;
                rootEl?.querySelector("button")?.focus();
            }
        };
        const onScroll = () => {
            open = false;
        };
        const onResize = () => updatePos(menuEl);
        document.addEventListener("pointerdown", onDown, true);
        window.addEventListener("keydown", onKey);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onResize);
        requestAnimationFrame(() => {
            menuEl?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
        });
        return () => {
            document.removeEventListener("pointerdown", onDown, true);
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("scroll", onScroll, true);
            window.removeEventListener("resize", onResize);
        };
    });
</script>

<div class="addmenu" bind:this={rootEl}>
    <Button variant={floating ? "floating" : "primary"} size={floating ? "lg" : phone ? "md" : "sm"} label="＋ 加入行程" {open} onclick={toggle} />
</div>

{#if open}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
        class="menu nest"
        class:phone
        class:up={openUp}
        role="menu"
        aria-label="新增項目"
        style:left={menuLeft}
        style:top={menuTop || undefined}
        style:bottom={menuBottom || undefined}
        transition:fadeZoom={{ from: 0.97, to: 0.99 }}
        use:portal
        onkeydown={onMenuKeydown}
    >
        {#each items as it (it.id)}
            <button type="button" role="menuitem" class="menuitem" onclick={() => choose(it.action)}>
                <span class="ico"><Icon d={it.icon} size={phone ? 18 : 16} shift={it.shift} /></span>
                <span>{it.label}</span>
            </button>
        {/each}
    </div>
{/if}

<style>
    .addmenu {
        display: inline-flex;
        flex: none;
    }
    .menu {
        position: fixed;
        z-index: 40;
        min-width: 136px;
        background: var(--fill);
        box-shadow: var(--pop-shadow);
        transform-origin: top;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        box-sizing: border-box;
    }
    .menu.phone {
        background: var(--chip-on);
    }
    .menu.up {
        transform-origin: bottom;
    }
    .menuitem {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        height: var(--control-m);
        padding: 0 var(--space-3);
        border: 0;
        border-radius: var(--radius-inner);
        background: transparent;
        color: var(--ink);
        font-size: var(--text-s);
        font-weight: var(--bold);
        text-align: left;
        white-space: nowrap;
        cursor: pointer;
        transition: background-color calc(0.12s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .menu.phone .menuitem {
        height: var(--control-l);
        padding: 0 var(--space-3);
        font-size: var(--text-s);
    }
    @media (hover: hover) {
        .menuitem:hover {
            background: color-mix(in srgb, var(--tint-ink) var(--tint-hover), transparent);
        }
    }
    .menuitem:active {
        background: color-mix(in srgb, var(--tint-ink) var(--tint-press), transparent);
    }
    .menuitem:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: -2px;
    }
    .ico {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
    }
</style>
