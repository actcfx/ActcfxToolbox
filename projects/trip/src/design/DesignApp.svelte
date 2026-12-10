<script lang="ts">
    import Desktop from "./Desktop.svelte";
    import Phone from "./Phone.svelte";
    import { toggleTheme } from "./theme";

    // 寬度 760px 以下用手機版；網址加 ?layout=phone 或 ?layout=desktop 可以強制指定（方便測試）
    const forced = new URLSearchParams(location.search).get("layout");
    const mq = matchMedia("(max-width: 760px)");
    let narrow = $state(mq.matches);
    $effect(() => {
        const on = () => (narrow = mq.matches);
        mq.addEventListener("change", on);
        return () => mq.removeEventListener("change", on);
    });
    const phone = $derived(forced ? forced === "phone" : narrow);

</script>

{#if phone}
    <Phone />
{:else}
    <Desktop onTheme={toggleTheme} />
{/if}
