<script lang="ts">
    // 網址（hash）路由：#/ 行程清單；#/t/<localId> 本機行程；#/k/<tripId>.<secret> 共用連結
    import TripList from "./TripList.svelte";
    import TripView from "./TripView.svelte";
    import { entryFromKey, findEntry, type TripEntry } from "../lib/trips";

    let hash = $state(location.hash);
    let entry = $state<TripEntry | undefined>();
    let error = $state("");
    let loading = $state(false);

    $effect(() => {
        const on = () => (hash = location.hash);
        window.addEventListener("hashchange", on);
        return () => window.removeEventListener("hashchange", on);
    });

    $effect(() => {
        const h = hash.replace(/^#\/?/, "");
        error = "";
        entry = undefined;
        if (h.startsWith("t/")) {
            const e = findEntry(decodeURIComponent(h.slice(2)));
            if (e) entry = e;
            else error = "這台裝置上找不到這份行程。";
        } else if (h.startsWith("k/")) {
            const key = decodeURIComponent(h.slice(2));
            loading = true;
            entryFromKey(key)
                .then((e) => {
                    if (!e) error = "連結無效，或是行程已經不存在。";
                    else {
                        entry = e;
                        // 把 key 從網址列拿掉，換成本機 id（避免截圖或分享畫面時外流）
                        history.replaceState(null, "", `#/t/${encodeURIComponent(e.localId)}`);
                    }
                })
                .catch(() => (error = "無法連線到伺服器，請稍後再試。"))
                .finally(() => (loading = false));
        }
    });
</script>

{#if entry}
    {#key entry.localId}
        <TripView {entry} />
    {/key}
{:else if loading}
    <div class="center muted">正在開啟共用行程…</div>
{:else}
    <TripList {error} />
{/if}

<style>
    .center {
        min-height: 100svh;
        display: grid;
        place-items: center;
    }
</style>
