<script lang="ts">
    import { Button, TextField } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { copyLater, copyText } from "@toolbox/shared/ui/copy";
    import { shareQuiz, tooLarge } from "../../lib/share";

    // 分享題目：下載 .md 檔，或建立短網址並複製。按下「複製連結」才會把題目傳到伺服器。share 只有元件總覽會換成假的。
    let { title, source, phone = false, share = shareQuiz }: { title: string; source: string; phone?: boolean; share?: (source: string) => Promise<string> } = $props();
    const uid = $props.id();
    let url = $state("");
    let status = $state("");
    let failed = $state("");
    const large = $derived(tooLarge(source));

    async function copy() {
        failed = "";
        try {
            let ok: boolean;
            if (url) ok = await copyText(url);
            else {
                status = "建立中";
                const made = share(source);
                ok = await copyLater(made);
                url = await made;
            }
            status = ok ? "已複製" : "無法複製";
        } catch {
            status = "";
            failed = "無法建立連結，請稍後再試，或下載 .md 檔。";
        }
    }
    function download() {
        const href = URL.createObjectURL(new Blob([source], { type: "text/markdown" }));
        const a = document.createElement("a");
        a.href = href;
        a.download = `${title.replace(/[\\/:*?"<>|]+/g, " ").trim()}.md`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(href), 10_000);
    }
</script>

<div class="form" class:onpanel={!phone}>
    {#if url}<TextField id="{uid}-url" label="分享連結" value={url.replace("https://", "")} readonly {phone} />{/if}
    {#if large || failed}
        <p class="warn" role="alert">{failed || "題目超過 100 KB，不能建立連結，請下載 .md 檔。"}</p>
    {:else}
        <p>有連結的人都能看到題目和附的答案。連結保留 1&nbsp;年。</p>
    {/if}
    <div class="end">
        <Button label="下載 .md 檔" variant="soft" size={phone ? "lg" : "md"} onclick={download} />
        <Button label={status || "複製連結"} icon={ic.copy} size={phone ? "lg" : "md"} disabled={large || status === "建立中"} onclick={copy} />
    </div>
</div>

<style>
    .form {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-3);
    }
    .onpanel {
        --field-bg: var(--fill);
    }
    p {
        margin: 0;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
    }
    .warn {
        color: var(--warn);
        font-weight: var(--bold);
    }
    .end {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--space-2);
    }
</style>
