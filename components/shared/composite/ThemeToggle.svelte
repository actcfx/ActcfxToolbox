<script lang="ts">
    import IconButton from "../base/IconButton.svelte";
    import { ic } from "@toolbox/shared/icons";
    import { toggleTheme } from "@toolbox/shared/theme";

    let turn = $state(0);
</script>

<IconButton
    icon={ic.theme}
    label="切換主題"
    size="sm"
    {turn}
    onclick={(e) => {
        turn += 180;
        toggleTheme(e);
    }}
/>
