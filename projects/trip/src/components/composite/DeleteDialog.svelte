<script lang="ts">
    import { Button } from "@toolbox/shared/ui";
    import { ModalDialog } from "@toolbox/shared/ui/desktop";

    // 刪除前的確認（電腦和手機都是置中的對話框）：標題就是問題，下面是「取消」和「刪除」。
    //   疊在底部面板和其他對話框上面。打開時游標在「取消」，關閉後回到原本的位置；Escape 只取消這個對話框，不關閉下面的面板。
    let {
        title,
        phone = false,
        onanswer,
    }: {
        title: string;
        phone?: boolean;
        onanswer: (ok: boolean) => void;
    } = $props();

    const size = $derived(phone ? "lg" : "sm");

    let root: HTMLDivElement | undefined = $state();
    $effect(() => {
        const before = document.activeElement;
        root?.querySelector("button")?.focus({ preventScroll: true });
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopImmediatePropagation();
            onanswer(false);
        };
        window.addEventListener("keydown", onKey, true);
        return () => {
            window.removeEventListener("keydown", onKey, true);
            // 對話框關閉的動畫期間，游標已經移到別的地方時不搶回來
            const now = document.activeElement;
            if (now && now !== document.body && !root?.contains(now)) return;
            if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
        };
    });
</script>

<ModalDialog {title} width="360px" onclose={() => onanswer(false)}>
    <div class="foot" bind:this={root}>
        <Button variant="soft" {size} label="取消" onclick={() => onanswer(false)} />
        <Button variant="soft" tone="warn" {size} label="刪除" onclick={() => onanswer(true)} />
    </div>
</ModalDialog>

<style>
    .foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
        margin-top: var(--space-2);
    }
</style>
