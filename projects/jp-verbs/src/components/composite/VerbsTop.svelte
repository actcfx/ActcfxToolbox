<script lang="ts">
    import { Button, IconButton, ThemeToggle, TopBar } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";

    // 日語動詞整理的頂欄：全部用共用元件組成。
    //   左邊：回到首頁（IconButton 連結）、標題（回到頁首）、版本標記、目前看到的課次。
    //   中間：一般動詞和します兩個區段（NavBar 的章節連結，捲動時滑塊跟著換）。
    //   右邊：收起或展開全部對照（Button）、深淺切換（ThemeToggle）。
    let {
        title,
        badge,
        badgeTitle,
        sections,
    }: {
        title: string;
        badge?: string;
        badgeTitle?: string;
        sections: { id: string; label: string }[];
    } = $props();

    // 收起全部對照：送出 jv:foldall 事件，由頁面的 _new.ts 收起或展開每一組；
    // 頁面自己改了展開狀態（全部收起或全部展開）時，送回 jv:foldstate，按鈕的文字跟著換。
    let folded = $state(false);
    function toggleFold() {
        folded = !folded;
        dispatchEvent(new CustomEvent("jv:foldall", { detail: folded }));
    }
    $effect(() => {
        const sync = (e: Event) => (folded = (e as CustomEvent<boolean>).detail);
        addEventListener("jv:foldstate", sync);
        return () => removeEventListener("jv:foldstate", sync);
    });

    // 目前看到的課次：最後一個標題已經捲到頂欄下面的那一課
    let lesson = $state("");
    $effect(() => {
        const heads = [...document.querySelectorAll<HTMLElement>("section.lesson")];
        let frame = 0;
        function sync() {
            frame = 0;
            // 跳到課次時停在 scroll-margin-top 的位置（比頂欄下緣低一點），所以取兩者比較大的
            const bar = document.querySelector(".jv-head")?.getBoundingClientRect().bottom ?? 0;
            const margin = heads[0] ? parseFloat(getComputedStyle(heads[0]).scrollMarginTop) || 0 : 0;
            const limit = Math.max(bar, margin) + 1;
            let current = "";
            for (const h of heads) {
                if (h.getBoundingClientRect().top <= limit) current = h.dataset.title ?? "";
                else break;
            }
            lesson = current;
        }
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(sync);
        };
        sync();
        addEventListener("scroll", schedule, { passive: true });
        addEventListener("resize", schedule);
        return () => {
            cancelAnimationFrame(frame);
            removeEventListener("scroll", schedule);
            removeEventListener("resize", schedule);
        };
    });
</script>

<TopBar
    {title}
    href="#top"
    {badge}
    {badgeTitle}
    navLabel="區段"
    tabs={sections.map((s, i) => ({ label: s.label, href: `#${s.id}`, on: i === 0 }))}
>
    {#snippet leading()}
        <IconButton icon={ic.home} label="回到首頁" href="/" />
    {/snippet}
    {#snippet status()}
        <span class="cur" aria-live="polite">{lesson}</span>
    {/snippet}
    {#snippet actions()}
        <!-- 寬的時候是有文字的按鈕；窄的時候（手機）換成只有箭頭的圖示按鈕，標題才不會被擠掉 -->
        <span class="wide"><Button variant="soft" size="sm" label={folded ? "展開全部對照" : "收起全部對照"} onclick={toggleFold} /></span>
        <span class="narrow"><IconButton icon={ic.chev} turn={folded ? 90 : -90} label={folded ? "展開全部對照" : "收起全部對照"} onclick={toggleFold} /></span>
        <ThemeToggle />
    {/snippet}
</TopBar>

<style>
    .wide,
    .narrow {
        display: contents;
    }
    .narrow {
        display: none;
    }
    @media (max-width: 540px) {
        .wide {
            display: none;
        }
        .narrow {
            display: contents;
        }
    }
    .cur {
        color: var(--ink2);
        font-size: 14px;
        line-height: 20px;
        white-space: nowrap;
    }
</style>
