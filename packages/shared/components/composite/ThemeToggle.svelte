<script lang="ts">
    import IconButton from "../base/IconButton.svelte";
    import { ic } from "../../icons";
    import { toggleTheme } from "../../theme";

    // 電腦頂欄用 sm（預設），手機頂欄用 lg
    let { size = "sm" }: { size?: "sm" | "md" | "lg" } = $props();
    let turn = $state(0);
</script>

<IconButton
    icon={ic.theme}
    label="切換主題"
    {size}
    {turn}
    onclick={(e) => {
        turn += 180;
        toggleTheme(e);
    }}
/>
