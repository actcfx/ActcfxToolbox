<script lang="ts">
    import { prefs, type Theme } from "../lib/prefs.svelte";

    const next: Record<Theme, Theme> = { auto: "light", light: "dark", dark: "auto" };
    const label: Record<Theme, string> = { auto: "跟隨系統", light: "淺色", dark: "深色" };
</script>

<button
    class="ghost icon"
    title={`主題：${label[prefs.theme]}（按一下切換）`}
    aria-label={`主題：${label[prefs.theme]}`}
    onclick={() => prefs.setTheme(next[prefs.theme])}
>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
        {#if prefs.theme === "light"}
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
        {:else if prefs.theme === "dark"}
            <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
        {:else}
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" />
        {/if}
    </svg>
</button>
