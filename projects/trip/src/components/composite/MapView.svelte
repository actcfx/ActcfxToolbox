<script lang="ts">
    import { untrack } from "svelte";
    import { Button, Tag } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { acquireSharedMap, hasMapsKey, isMapsAuthFailed, onMapsAuthFailure, type SharedMapHandle } from "../../lib/gmaps";
    import { layoutMapPins, type MapDataset, type MapStop } from "../../design/mapData";
    import type { Pin } from "../../design/timeline";

    // 地圖元件：提供 dataset 時優先使用 Google Maps（若有 PUBLIC_GOOGLE_MAPS_KEY 與座標），
    // 否則依真實經緯度等比例投影並提供導航與地點清單連結；未提供 dataset 時維持原本示意模式（元件總覽用）。
    let {
        height = "100%",
        pins = [],
        route,
        nav = true,
        dataset,
        compact = false,
        onSelect,
    }: {
        height?: string;
        pins?: Pin[];
        route?: { left: number; top: number; w: number; h: number };
        nav?: boolean;
        dataset?: MapDataset;
        compact?: boolean;
        onSelect?: (dayIndex: number, id: string) => void;
    } = $props();

    let mapW = $state(0);
    let mapH = $state(0);
    let listOpen = $state(false);
    let expandedCluster = $state<string | null>(null);
    let mapHost = $state<HTMLDivElement | undefined>();
    let sharedHandle = $state.raw<SharedMapHandle | null>(null);
    let gmapFailed = $state(isMapsAuthFailed());
    let overlays: (google.maps.Marker | google.maps.Polyline)[] = [];

    const coordStops = $derived(
        dataset ? dataset.stops.filter((s) => typeof s.lat === "number" && Number.isFinite(s.lat) && typeof s.lng === "number" && Number.isFinite(s.lng)) : [],
    );
    const useGmap = $derived(!!dataset && hasMapsKey && coordStops.length > 0 && !gmapFailed);

    const pinLayout = $derived(
        dataset
            ? layoutMapPins(dataset.stops, mapW || 420, mapH || 260, {
                  pad: compact ? 28 : 42,
                  minDist: compact ? 28 : 38,
                  clusterMinSize: compact ? 3 : 4,
                  expandedClusterKey: expandedCluster,
              })
            : { raw: [], pins: [], clusters: [] },
    );
    $effect(() => {
        if (expandedCluster && !pinLayout.clusters.some((c) => c.key === expandedCluster)) {
            expandedCluster = null;
        }
    });
    const coordKey = (lat: number, lng: number) => `${lat.toFixed(6)},${lng.toFixed(6)}`;
    const projectedLines = $derived.by(() => {
        if (!dataset || !pinLayout.raw.length) return [];
        const ptMap = new Map<string, { x: number; y: number }>();
        for (const p of pinLayout.raw) {
            if (p.stop.lat !== undefined && p.stop.lng !== undefined) {
                ptMap.set(`${p.stop.dayIndex}:${coordKey(p.stop.lat, p.stop.lng)}`, { x: p.x, y: p.y });
            }
        }
        return dataset.polylines
            .map((line) => ({
                dayIndex: line.dayIndex,
                points: line.points
                    .map((pt) => ptMap.get(`${line.dayIndex}:${coordKey(pt.lat, pt.lng)}`))
                    .filter((pt): pt is { x: number; y: number } => !!pt),
            }))
            .filter((line) => line.points.length >= 2)
            .map((line) => ({
                dayIndex: line.dayIndex,
                attr: line.points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" "),
            }));
    });

    function clearOverlays() {
        for (const o of overlays) o.setMap(null);
        overlays = [];
    }

    function isDarkTheme(): boolean {
        if (typeof document === "undefined") return false;
        const t = document.documentElement.dataset.theme;
        if (t === "dark") return true;
        if (t === "light") return false;
        return typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;
    }

    $effect(() =>
        onMapsAuthFailure(() => {
            gmapFailed = true;
        }),
    );

    $effect(() => {
        const active = useGmap;
        const host = mapHost;
        if (!active || !host) {
            clearOverlays();
            sharedHandle?.release();
            sharedHandle = null;
            return;
        }
        const first = untrack(() => coordStops[0]);
        if (!first) return;
        const isCompact = untrack(() => compact);
        let cancelled = false;
        let acquired: SharedMapHandle | null = null;
        acquireSharedMap(host, {
            center: { lat: first.lat!, lng: first.lng! },
            zoom: 14,
            compact: isCompact,
            dark: isDarkTheme(),
            isCancelled: () => cancelled || !host.isConnected,
        })
            .then((handle) => {
                if (cancelled || !handle) {
                    handle?.release();
                    return;
                }
                acquired = handle;
                sharedHandle = handle;
            })
            .catch(() => {
                if (!cancelled) gmapFailed = true;
            });
        return () => {
            cancelled = true;
            clearOverlays();
            const handle = acquired ?? sharedHandle;
            handle?.release();
            if (sharedHandle === handle) sharedHandle = null;
        };
    });

    $effect(() => {
        const map = sharedHandle?.map;
        const isCompact = compact;
        if (!map) return;
        map.setOptions({
            disableDefaultUI: isCompact,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
        });
    });

    $effect(() => {
        const map = sharedHandle?.map;
        const w = mapW;
        const h = mapH;
        if (!map || !(w > 0 && h > 0)) return;
        globalThis.google?.maps?.event?.trigger?.(map, "resize");
    });

    $effect(() => {
        const handle = sharedHandle;
        const libs = handle?.libs;
        const map = handle?.map;
        const data = dataset;
        const stops = coordStops;
        if (!libs || !map || !data || !useGmap) {
            clearOverlays();
            return;
        }
        clearOverlays();
        const next: (google.maps.Marker | google.maps.Polyline)[] = [];

        for (const line of data.polylines) {
            if (line.points.length < 2) continue;
            const poly = new libs.Polyline({
                path: line.points,
                strokeOpacity: 0,
                icons: [
                    {
                        icon: {
                            path: "M 0,-1 0,1",
                            strokeOpacity: 0.75,
                            strokeColor: "#6aa7c9",
                            scale: 3,
                        },
                        offset: "0",
                        repeat: "12px",
                    },
                ],
                map,
            });
            next.push(poly);
        }

        const bounds = new libs.LatLngBounds();
        for (const s of stops) {
            const pos = { lat: s.lat!, lng: s.lng! };
            bounds.extend(pos);
            const marker = new libs.Marker({
                position: pos,
                map,
                title: s.name,
                label: {
                    text: s.order,
                    color: s.hot ? "#1d1d1f" : "#1d1d1f",
                    fontSize: s.selected ? "12px" : "12px",
                    fontWeight: "700",
                },
                icon: {
                    path: libs.SymbolPath.CIRCLE,
                    scale: s.selected ? (compact ? 14 : 16) : compact ? 11 : 13,
                    fillColor: s.hot ? "#e8c44a" : s.dimmed ? "#8e8e93" : "#6aa7c9",
                    fillOpacity: 1,
                    strokeColor: "#ffffff",
                    strokeWeight: 2,
                },
                zIndex: s.selected ? 10 : 1,
            });
            marker.addListener("click", () => onSelect?.(s.dayIndex, s.id));
            next.push(marker);
        }
        overlays = next;

        globalThis.google?.maps?.event?.trigger?.(map, "resize");
        const focused = stops.find((s) => s.selected);
        if (compact && focused) {
            map.setCenter({ lat: focused.lat!, lng: focused.lng! });
            map.setZoom(15);
        } else if (stops.length === 1) {
            map.setCenter({ lat: stops[0].lat!, lng: stops[0].lng! });
            map.setZoom(15);
        } else if (stops.length > 1) {
            map.fitBounds(bounds, compact ? 32 : 56);
        }

        return () => clearOverlays();
    });

    function pinSize(s: MapStop): number {
        if (compact) return s.selected ? 32 : 24;
        return s.selected ? 36 : 28;
    }

    function handleMapBgClick(e: MouseEvent) {
        if (!expandedCluster) return;
        const target = e.target as Element | null;
        if (target === e.currentTarget || target?.classList.contains("routesvg")) {
            expandedCluster = null;
        }
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="map" style:height bind:clientWidth={mapW} bind:clientHeight={mapH} onclick={handleMapBgClick}>
    {#if dataset}
        {#if useGmap}
            <div class="gmap" bind:this={mapHost}></div>
        {:else if pinLayout.raw.length > 0}
            <svg class="routesvg" viewBox="0 0 {mapW || 420} {mapH || 260}" preserveAspectRatio="none" aria-hidden="true">
                {#each projectedLines as line (line.dayIndex + ":" + line.attr)}
                    <polyline points={line.attr} class="svgroute" />
                {/each}
                {#each pinLayout.pins as p (p.stop.dayIndex + ":" + p.stop.id + ":" + p.stop.order + ":lead")}
                    {#if p.nudged}
                        <line x1={p.anchorX} y1={p.anchorY} x2={p.x} y2={p.y} class="svgleader" />
                        <circle cx={p.anchorX} cy={p.anchorY} r="3" class="svganchor" />
                    {/if}
                {/each}
            </svg>
            {#each pinLayout.pins as p (p.stop.dayIndex + ":" + p.stop.id + ":" + p.stop.order)}
                {@const size = pinSize(p.stop)}
                <button
                    type="button"
                    class="pin pinbtn"
                    class:off={p.stop.dimmed}
                    class:hot={p.stop.hot}
                    class:sel={p.stop.selected}
                    style:left="{p.x - size / 2}px"
                    style:top="{p.y - size / 2}px"
                    style:width="{size}px"
                    style:height="{size}px"
                    title={p.stop.name}
                    aria-label={p.stop.name}
                    onclick={(e) => {
                        e.stopPropagation();
                        onSelect?.(p.stop.dayIndex, p.stop.id);
                    }}
                >
                    <span class="t">{p.stop.order}</span>
                </button>
            {/each}
            {#each pinLayout.clusters as c (c.key)}
                {#if !c.expanded}
                    {@const cSize = compact ? 30 : 34}
                    <button
                        type="button"
                        class="pin clusterbtn"
                        class:off={c.allDimmed}
                        style:left="{c.x - cSize / 2}px"
                        style:top="{c.y - cSize / 2}px"
                        style:width="{cSize}px"
                        style:height="{cSize}px"
                        title="{c.stops.length} 個地點（點擊展開）"
                        aria-label="展開 {c.stops.length} 個重疊地點"
                        onclick={(e) => {
                            e.stopPropagation();
                            expandedCluster = c.key;
                        }}
                    >
                        <span class="t">{c.stops.length}</span>
                    </button>
                {:else}
                    <button
                        type="button"
                        class="clusterclose"
                        style:left="{c.x - 11}px"
                        style:top="{c.y - 11}px"
                        title="收合重疊地點"
                        aria-label="收合重疊地點"
                        onclick={(e) => {
                            e.stopPropagation();
                            expandedCluster = null;
                        }}
                    >×</button>
                {/if}
            {/each}
        {:else if pins.length > 0 || route}
            {#if route}
                <div class="route" style:left="{route.left}px" style:top="{route.top}px" style:width="{route.w}px" style:height="{route.h}px"></div>
            {/if}
            {#each pins as p, i (i)}
                <span class="pin" class:off={!p.on} class:hot={p.hot} style:left="{p.x}px" style:top="{p.y}px" style:width="{p.size}px" style:height="{p.size}px"><span class="t">{p.n}</span></span>
            {/each}
        {:else}
            <div class="empty">尚無座標資料</div>
        {/if}

        {#if !compact && dataset.stops.length > 0}
            <div class="maptools">
                <Button
                    variant="soft"
                    size="sm"
                    icon={ic.list}
                    label="地點清單 {dataset.stops.length}"
                    open={listOpen}
                    onclick={() => (listOpen = !listOpen)}
                />
            </div>
            {#if listOpen}
                <div class="stoplist" role="region" aria-label="地圖地點清單">
                    {#if dataset.missingCoords > 0}
                        <p class="missnote">有 {dataset.missingCoords} 個地點尚未填寫座標，僅列出連結。</p>
                    {/if}
                    {#each dataset.stops as s (s.dayIndex + ":" + s.id + ":" + s.order)}
                        <div class="stoprow" class:sel={s.selected}>
                            <button
                                type="button"
                                class="stoppick"
                                onclick={() => {
                                    onSelect?.(s.dayIndex, s.id);
                                    listOpen = false;
                                }}
                            >
                                <span class="badge" class:hotel={s.kind === "hotel"}>{s.order}</span>
                                <span class="sname">{s.name}</span>
                                {#if s.lat === undefined || s.lng === undefined}
                                    <Tag label="無座標" bg="var(--tag-other)" size="sm" />
                                {/if}
                            </button>
                            <div class="stoplinks">
                                <a href={s.mapsUrl} target="_blank" rel="noopener noreferrer">Google</a>
                                <a href={s.appleUrl} target="_blank" rel="noopener noreferrer">Apple</a>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        {/if}

        {#if nav && dataset.navUrl}
            <div class="nav"><Button variant="primary" size="sm" label="導航" icon={ic.nav} href={dataset.navUrl} external /></div>
        {/if}
    {:else}
        {#if route}
            <div class="route" style:left="{route.left}px" style:top="{route.top}px" style:width="{route.w}px" style:height="{route.h}px"></div>
        {/if}
        {#each pins as p, i (i)}
            <span class="pin" class:off={!p.on} class:hot={p.hot} style:left="{p.x}px" style:top="{p.y}px" style:width="{p.size}px" style:height="{p.size}px"><span class="t">{p.n}</span></span>
        {/each}
        {#if nav}
            <div class="nav"><Button variant="primary" size="sm" label="導航" icon={ic.nav} /></div>
        {/if}
    {/if}
</div>

<style>
    .map {
        position: relative;
        width: 100%;
        overflow: hidden;
        flex: none;
        background: var(--map-bg);
    }
    .gmap {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
    }
    .routesvg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
    }
    .svgroute {
        fill: none;
        stroke: var(--sec);
        stroke-width: 3;
        stroke-dasharray: 8 7;
        stroke-linecap: round;
        stroke-linejoin: round;
        opacity: 0.65;
    }
    .svgleader {
        stroke: var(--ink2);
        stroke-width: 1.5;
        opacity: 0.45;
    }
    .svganchor {
        fill: var(--sec);
        opacity: 0.7;
    }
    .route {
        position: absolute;
        border: 3px dashed var(--sec);
        border-radius: 40px 120px 60px 20px;
        opacity: 0.5;
    }
    .pin {
        position: absolute;
        box-sizing: border-box;
        border-radius: 50%;
        background: var(--sec);
        color: #1d1d1f;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        display: flex;
        align-items: center;
        justify-content: center;
        border: 2px solid #ffffff;
        box-shadow: 0 2px 6px rgba(var(--shadow-rgb), 0.25);
        padding: 0;
    }
    .pinbtn {
        cursor: pointer;
        transition: transform calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .pinbtn:hover {
        transform: scale(1.1);
        z-index: 4;
    }
    .pin.sel {
        z-index: 5;
    }
    .pin.off {
        background: var(--pin-off);
    }
    /* 主題色的點（拖移中的行程） */
    .pin.hot {
        background: var(--accent);
        color: var(--accent-ink);
    }
    .clusterbtn {
        cursor: pointer;
        background: var(--ink);
        color: var(--panel);
        box-shadow: 0 0 0 4px rgba(106, 167, 201, 0.34), 0 2px 6px rgba(var(--shadow-rgb), 0.28);
        z-index: 6;
        transition: transform calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .clusterbtn:hover {
        transform: scale(1.08);
    }
    .clusterclose {
        position: absolute;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 1.5px solid #ffffff;
        background: var(--ink);
        color: var(--panel);
        font-size: var(--text-s);
        line-height: var(--line-s);
        padding: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 6;
        box-shadow: 0 2px 6px rgba(var(--shadow-rgb), 0.25);
    }
    .empty {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--ink2);
        font-size: var(--text-xs);
    }
    .nav {
        position: absolute;
        right: 12px;
        top: 12px;
        z-index: 8;
    }
    .maptools {
        position: absolute;
        left: 12px;
        top: 12px;
        z-index: 8;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        max-width: min(320px, calc(100% - 108px));
    }
    .stoplist {
        position: absolute;
        left: 12px;
        top: 48px;
        z-index: 9;
        width: min(320px, calc(100vw - 48px));
        max-height: calc(100% - 168px);
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding: var(--space-2);
        border-radius: var(--radius-l);
        background: var(--panel);
        box-shadow: var(--card-float);
        box-sizing: border-box;
    }
    .missnote {
        margin: 0 0 2px;
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .stoprow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        padding: var(--space-1) var(--space-2);
        border-radius: var(--radius-s);
        background: var(--chip);
    }
    .stoprow.sel {
        outline: 1.5px solid var(--sec);
    }
    .stoppick {
        flex: 1;
        min-width: 0;
        border: 0;
        background: transparent;
        color: var(--ink);
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding: 0;
        text-align: left;
        cursor: pointer;
        font-size: var(--text-xs);
    }
    .badge {
        flex: none;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: var(--sec);
        color: #1d1d1f;
        font-size: var(--text-xs);
        font-weight: var(--bold);
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }
    .badge.hotel {
        background: var(--accent);
        color: var(--accent-ink);
    }
    .sname {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: var(--bold);
    }
    .stoplinks {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--space-1);
        font-size: var(--text-xs);
    }
    .stoplinks a {
        color: var(--sec);
        text-decoration: none;
        font-weight: var(--bold);
    }
    .stoplinks a:hover {
        text-decoration: underline;
    }
</style>
