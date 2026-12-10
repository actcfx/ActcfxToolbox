<script lang="ts">
    /// <reference types="google.maps" />
    import { onDestroy } from "svelte";
    import { importLibrary } from "@googlemaps/js-api-loader";
    import { useTrip, useUI } from "../lib/context";
    import { hasMapsKey, loadMaps } from "../lib/gmaps";
    import { prefs } from "../lib/prefs.svelte";
    import { appleMapsUrl, dayRouteUrl, mapsPlaceUrl } from "../lib/links";
    import { formatDate, formatTime } from "../lib/time";
    import type { Place } from "../lib/schema";
    import type { TimedDay } from "../lib/timeline";

    let { timeline }: { timeline: TimedDay[] } = $props();
    const store = useTrip();
    const ui = useUI();
    const data = $derived(store.data!);
    let showPool = $state(true);
    let el: HTMLDivElement;
    let map: google.maps.Map | undefined;
    let markers: google.maps.marker.AdvancedMarkerElement[] = [];
    let line: google.maps.Polyline | undefined;
    let error = $state("");
    let ready = $state(false);

    const day = $derived(timeline.find((d) => d.schedule.date === ui.day) ?? timeline[0]);
    const stops = $derived.by(() => {
        const out: { place: Place; label: string; time?: string }[] = [];
        if (day?.schedule.startPlace) out.push({ place: day.schedule.startPlace, label: "出發" });
        for (const s of day?.slots ?? []) if (s.place && !s.skipped) out.push({ place: s.place, label: s.label, time: formatTime(s.begin) });
        return out;
    });
    const located = $derived(stops.filter((s) => s.place.lat !== undefined && s.place.lng !== undefined));
    const poolPlaces = $derived.by(() => {
        const onDay = new Set(stops.map((s) => s.place.id));
        return data.places.filter((p) => !onDay.has(p.id) && p.lat !== undefined && p.lng !== undefined);
    });
    const routeUrl = $derived(dayRouteUrl(stops.map((s) => s.place)));

    async function init() {
        if (!hasMapsKey || map) return;
        try {
            await loadMaps();
            const { Map } = (await importLibrary("maps")) as google.maps.MapsLibrary;
            await importLibrary("marker");
            const first = located[0]?.place ?? data.places.find((p) => p.lat !== undefined);
            const dark = prefs.theme === "dark" || (prefs.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
            map = new Map(el, {
                mapId: "DEMO_MAP_ID",
                center: first ? { lat: first.lat!, lng: first.lng! } : { lat: 25.04, lng: 121.53 },
                zoom: 13,
                disableDefaultUI: true,
                zoomControl: true,
                fullscreenControl: true,
                gestureHandling: "greedy",
                colorScheme: dark ? google.maps.ColorScheme.DARK : google.maps.ColorScheme.LIGHT,
            });
            ready = true;
        } catch (e) {
            error = (e as Error).message;
        }
    }

    function pin(glyph: string, bg: string, scale = 1) {
        const { PinElement } = google.maps.marker;
        return new PinElement({ glyph, background: bg, borderColor: "#00000033", glyphColor: "#fff", scale }).element;
    }

    function draw() {
        if (!map) return;
        for (const m of markers) m.map = null;
        markers = [];
        line?.setMap(null);
        const { AdvancedMarkerElement } = google.maps.marker;
        const bounds = new google.maps.LatLngBounds();
        located.forEach((s, i) => {
            const pos = { lat: s.place.lat!, lng: s.place.lng! };
            const hotel = s.place.category === "hotel";
            const m = new AdvancedMarkerElement({
                map,
                position: pos,
                title: `${s.time ?? ""} ${s.label}`,
                content: pin(hotel ? "🏨" : String(i + (stops[0]?.label === "出發" ? 0 : 1)), hotel ? "#8e4ec6" : "#0066cc"),
                zIndex: 10,
            });
            m.addListener("click", () => (ui.editPlace = s.place.id));
            markers.push(m);
            bounds.extend(pos);
        });
        if (showPool) {
            for (const p of poolPlaces) {
                const m = new AdvancedMarkerElement({ map, position: { lat: p.lat!, lng: p.lng! }, title: p.name, content: pin("", p.id === ui.focusPlace ? "#e5484d" : "#8a8a92", 0.7) });
                m.addListener("click", () => (ui.editPlace = p.id));
                markers.push(m);
            }
        }
        if (located.length > 1) {
            line = new google.maps.Polyline({
                map,
                path: located.map((s) => ({ lat: s.place.lat!, lng: s.place.lng! })),
                geodesic: true,
                strokeColor: "#0066cc",
                strokeOpacity: 0.7,
                strokeWeight: 3,
            });
        }
        const focus = ui.focusPlace ? data.places.find((p) => p.id === ui.focusPlace) : undefined;
        if (focus?.lat !== undefined) {
            map.panTo({ lat: focus.lat, lng: focus.lng! });
            map.setZoom(16);
        } else if (located.length > 1) map.fitBounds(bounds, 48);
        else if (located.length === 1) map.panTo(bounds.getCenter());
    }

    $effect(() => {
        if (el && hasMapsKey) init();
    });
    $effect(() => {
        // 依賴：日期、地點、景點池開關、強調的地點
        located;
        poolPlaces;
        showPool;
        ui.focusPlace;
        if (ready) draw();
    });
    onDestroy(() => {
        for (const m of markers) m.map = null;
        line?.setMap(null);
    });
</script>

<div class="map-panel">
    <div class="tools row small">
        <strong class="grow">{day ? formatDate(day.schedule.date) : ""} 的路線</strong>
        {#if hasMapsKey}<label class="inline small"><input type="checkbox" bind:checked={showPool} /> 景點池</label>{/if}
        {#if routeUrl}<a class="btn small" href={routeUrl} target="_blank" rel="noopener">Google Maps 導航 ↗</a>{/if}
    </div>
    {#if hasMapsKey}
        <div class="map" bind:this={el}></div>
        {#if error}<p class="note bad small err">地圖載入失敗：{error}</p>{/if}
    {:else}
        <div class="fallback scroll">
            <p class="note small">
                地圖需要 Google Maps API key。在 <code>projects/trip/.env</code> 加上 <code>PUBLIC_GOOGLE_MAPS_KEY=…</code>（記得限制 HTTP referrer），重新建置後就會顯示地圖。
                沒有地圖時，也可以用下面的連結在 Google Maps 或 Apple 地圖開啟。
            </p>
            <ol class="list stops">
                {#each stops as s, i}
                    <li class="card stop">
                        <span class="num">{s.label === "出發" ? "🏨" : i + (stops[0]?.label === "出發" ? 0 : 1)}</span>
                        <span class="grow"><strong>{s.label}</strong>{#if s.time}<span class="faint small"> {s.time}</span>{/if}</span>
                        <a class="small" href={mapsPlaceUrl(s.place)} target="_blank" rel="noopener">Google</a>
                        <a class="small" href={appleMapsUrl(s.place)} target="_blank" rel="noopener">Apple</a>
                    </li>
                {:else}
                    <li class="empty">這天還沒有地點。</li>
                {/each}
            </ol>
        </div>
    {/if}
</div>

<style>
    .map-panel {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        position: relative;
        width: 100%;
    }
    .tools {
        padding: 6px 10px;
        border-bottom: 1px solid var(--sep2);
        flex: none;
    }
    .tools .btn {
        min-height: 32px;
        font-size: 0.8rem;
    }
    .map {
        flex: 1;
        min-height: 240px;
    }
    .err {
        position: absolute;
        left: 10px;
        right: 10px;
        bottom: 10px;
    }
    .fallback {
        flex: 1;
        padding: 10px 12px calc(16px + var(--safe-bottom));
        display: grid;
        align-content: start;
        gap: 10px;
    }
    .stops {
        display: grid;
        gap: 6px;
    }
    .stop {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
    }
    .num {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: var(--accent);
        color: var(--accent-ink);
        display: grid;
        place-items: center;
        font-weight: 700;
        font-size: 0.8rem;
        flex: none;
    }
    code {
        font-size: 0.8em;
    }
</style>
