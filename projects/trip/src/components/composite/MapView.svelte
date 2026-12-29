<script lang="ts">
    import { untrack, type Snippet } from "svelte";
    import { Button, ListRow } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { acquireSharedMap, createPinLayer, hasMapsKey, isMapsAuthFailed, onMapsAuthFailure, type PinLayer, type SharedMapHandle } from "../../lib/gmaps";
    import { layoutMapPins, padBelowButton, stackPins, type MapDataset, type MapPile, type MapStop, type ProjectedPin } from "../../design/mapData";
    import type { Pin } from "../../design/timeline";

    // 地圖元件：提供 dataset 時優先使用 Google Maps（若有 PUBLIC_GOOGLE_MAPS_KEY 與座標），
    // 否則依真實經緯度等比例投影並提供路線、導航與地點清單連結；未提供 dataset 時維持原本示意模式（元件總覽用）。
    let {
        height = "100%",
        pins = [],
        route,
        nav = true,
        dataset,
        compact = false,
        belowNav = false,
        onSelect,
        tools,
    }: {
        height?: string;
        pins?: Pin[];
        route?: { left: number; top: number; w: number; h: number };
        nav?: boolean;
        dataset?: MapDataset;
        compact?: boolean;
        /** 地圖很矮時使用：全部的圓點都在「路線」或「導航」按鈕下面 */
        belowNav?: boolean;
        onSelect?: (dayIndex: number, id: string) => void;
        // 和「導航」排在同一組的按鈕。地圖往上捲走時，這一組停在畫面看得到的地方
        tools?: Snippet;
    } = $props();

    let mapW = $state(0);
    let mapH = $state(0);
    let navEl = $state<HTMLDivElement | null>(null);
    let navH = $state(0);
    let listOpen = $state(false);
    let mapHost = $state<HTMLDivElement | undefined>();
    let sharedHandle = $state.raw<SharedMapHandle | null>(null);
    let gmapFailed = $state(isMapsAuthFailed());
    let overlays: google.maps.Polyline[] = [];
    type CoordStop = MapStop & { lat: number; lng: number };
    let pinsEl = $state<HTMLDivElement | null>(null);
    let pinLayer = $state.raw<PinLayer<CoordStop> | null>(null);
    let placed = $state.raw<ProjectedPin[]>([]);

    const coordStops = $derived(
        dataset ? dataset.stops.filter((s): s is CoordStop => typeof s.lat === "number" && Number.isFinite(s.lat) && typeof s.lng === "number" && Number.isFinite(s.lng)) : [],
    );
    const useGmap = $derived(!!dataset && hasMapsKey && coordStops.length > 0 && !gmapFailed);
    const polylinesKey = $derived(
        dataset
            ? dataset.polylines
                  .map((line) => `${line.dayIndex}:${line.points.map((pt) => `${pt.lat.toFixed(6)},${pt.lng.toFixed(6)}`).join(";")}`)
                  .join("|")
            : "",
    );
    const viewportKey = $derived(coordStops.map((s) => `${s.dayIndex}:${s.id}:${s.lat.toFixed(6)},${s.lng.toFixed(6)}`).join("|"));
    const selectedStop = $derived(coordStops.find((s) => s.selected));
    const selectedKey = $derived(
        selectedStop ? `${selectedStop.dayIndex}:${selectedStop.id}:${selectedStop.lat.toFixed(6)},${selectedStop.lng.toFixed(6)}` : "",
    );

    const pinSizes = $derived(compact ? { normal: 24, selected: 32 } : { normal: 28, selected: 36 });
    const pinSize = (s: MapStop) => (s.selected ? pinSizes.selected : pinSizes.normal);
    const pinLayout = $derived(
        dataset
            ? layoutMapPins(dataset.stops, mapW || 420, mapH || 260, {
                  pad: compact ? 28 : 42,
                  padTop: belowNav && navEl && navH ? padBelowButton(navEl.offsetTop + navH, pinSizes.selected) : undefined,
                  size: pinSize,
              })
            : { raw: [], piles: [] },
    );
    const gmapPiles = $derived(stackPins(placed, pinSize));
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
            center: { lat: first.lat, lng: first.lng },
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

    // 折線只跟著路線座標變動重畫，切換選取圖釘時不重建
    $effect(() => {
        const handle = sharedHandle;
        const libs = handle?.libs;
        const map = handle?.map;
        const active = useGmap;
        const key = polylinesKey;
        if (!libs || !map || !active || !key) {
            clearOverlays();
            return;
        }
        clearOverlays();
        const next: google.maps.Polyline[] = [];
        const lines = untrack(() => dataset?.polylines ?? []);

        for (const line of lines) {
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

        overlays = next;
        return () => clearOverlays();
    });

    // 只有換地圖實例、地點集合改變或切換精簡模式時才重新調整範圍；只改選取地點時，只有不在畫面內才平移且不改縮放
    let fittedHandle: SharedMapHandle | null = null;
    let fittedKey = "";
    let fittedCompact: boolean | null = null;
    let pannedSelection = "";

    $effect(() => {
        const handle = sharedHandle;
        const libs = handle?.libs;
        const map = handle?.map;
        const active = useGmap;
        const vKey = viewportKey;
        const sKey = selectedKey;
        const isCompact = compact;
        if (!libs || !map || !active || !vKey) {
            fittedHandle = null;
            fittedKey = "";
            fittedCompact = null;
            pannedSelection = "";
            return;
        }
        const needFit = handle !== fittedHandle || vKey !== fittedKey || isCompact !== fittedCompact;
        if (needFit) {
            fittedHandle = handle;
            fittedKey = vKey;
            fittedCompact = isCompact;
            pannedSelection = sKey;
            untrack(() => {
                const stops = coordStops;
                const focused = selectedStop;
                globalThis.google?.maps?.event?.trigger?.(map, "resize");
                if (isCompact && focused) {
                    map.setCenter({ lat: focused.lat, lng: focused.lng });
                    map.setZoom(15);
                } else if (stops.length === 1) {
                    map.setCenter({ lat: stops[0].lat, lng: stops[0].lng });
                    map.setZoom(15);
                } else if (stops.length > 1) {
                    const bounds = new libs.LatLngBounds();
                    for (const s of stops) {
                        bounds.extend({ lat: s.lat, lng: s.lng });
                    }
                    map.fitBounds(bounds, isCompact ? 32 : 56);
                }
            });
            return;
        }
        if (!sKey) {
            pannedSelection = "";
            return;
        }
        if (sKey !== pannedSelection) {
            pannedSelection = sKey;
            const focused = untrack(() => selectedStop);
            if (!focused) return;
            const pos = { lat: focused.lat, lng: focused.lng };
            const bounds = map.getBounds?.();
            if (!bounds || !bounds.contains(pos)) {
                map.panTo(pos);
            }
        }
    });

    // 地圖換了地點時不重做這一層，按鈕才不會失去鍵盤焦點
    $effect(() => {
        const handle = sharedHandle;
        const el = pinsEl;
        if (!handle || !el) return;
        const layer = createPinLayer<CoordStop>(handle.libs, handle.map, el, (pins) => (placed = pins));
        pinLayer = layer;
        return () => {
            layer.remove();
            pinLayer = null;
            placed = [];
        };
    });

    $effect(() => pinLayer?.update(coordStops));

    // 用鍵盤移到畫面外的圓點時，瀏覽器會捲動地圖的外框，圖磚就會偏掉；改成移動地圖
    function resetScroll(e: Event) {
        const el = e.target as HTMLElement;
        el.scrollTop = 0;
        el.scrollLeft = 0;
    }
    function revealPin(e: FocusEvent) {
        const pin = e.target as HTMLElement;
        if (!mapHost || !pin.matches(".pinbtn:focus-visible")) return;
        const p = pin.getBoundingClientRect();
        const box = mapHost.getBoundingClientRect();
        if (p.left >= box.left && p.right <= box.right && p.top >= box.top && p.bottom <= box.bottom) return;
        sharedHandle?.map.panBy(p.left + p.width / 2 - (box.left + box.width / 2), p.top + p.height / 2 - (box.top + box.height / 2));
    }

    /** 按下以後移動超過這個距離（px）是拖動地圖，不是點圓點 */
    const DRAG_DIST = 10;
    let press = { x: 0, y: 0 };
    function clickPile(e: MouseEvent, pile: MapPile) {
        e.stopPropagation();
        // 用鍵盤按時 detail 是 0，沒有按下的位置
        if (e.detail && Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_DIST) return;
        onSelect?.(pile.next.dayIndex, pile.next.id);
    }

    // 一疊是一個按鈕，所以被蓋住的地點也要讀得到
    function pileLabel(pile: MapPile): string {
        const others = pile.stops.filter((s) => s !== pile.top).map((s) => s.name);
        return others.length ? `${pile.top.name}，和${others.join("、")}重疊` : pile.top.name;
    }
</script>

<!-- Google 地圖會擋住往上傳的點擊，所以用 capture：事件直接綁在按鈕上 -->
{#snippet pinPiles(piles: MapPile[])}
    {#each piles as pile (pile.key)}
        <button
            type="button"
            class="pinbtn"
            style:left="{pile.x}px"
            style:top="{pile.y}px"
            style:width="{pile.size}px"
            style:height="{pile.size}px"
            title={pile.top.name}
            aria-label={pileLabel(pile)}
            aria-current={pile.top.selected ? "true" : undefined}
            onpointerdowncapture={(e) => (press = { x: e.clientX, y: e.clientY })}
            onclickcapture={(e) => clickPile(e, pile)}
        >
            {#each pile.layers as l, i (i)}
                <span
                    class="pin"
                    class:off={l.stop.dimmed}
                    class:hot={l.stop.hot}
                    style:left="{l.offset}px"
                    style:top="{l.offset}px"
                    style:width="{l.size}px"
                    style:height="{l.size}px"
                    style:z-index={l.z}
                >{#if l.stop === pile.top}<span class="t">{l.stop.order}</span>{/if}</span>
            {/each}
        </button>
    {/each}
{/snippet}

<div class="map" style:height bind:clientWidth={mapW} bind:clientHeight={mapH}>
    {#if dataset}
        {#if useGmap}
            <div class="gmap" bind:this={mapHost} onscrollcapture={resetScroll} onfocusincapture={revealPin}></div>
            <!-- createPinLayer 會把裡面那一層移到 Google 地圖上 -->
            <div hidden><div class="pins ongmap" bind:this={pinsEl}>{@render pinPiles(gmapPiles)}</div></div>
        {:else if pinLayout.raw.length > 0}
            <svg class="routesvg" viewBox="0 0 {mapW || 420} {mapH || 260}" preserveAspectRatio="none" aria-hidden="true">
                {#each projectedLines as line (line.dayIndex + ":" + line.attr)}
                    <polyline points={line.attr} class="svgroute" />
                {/each}
            </svg>
            <div class="pins">
                {@render pinPiles(pinLayout.piles)}
            </div>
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
                        <ListRow
                            variant="result"
                            title={s.name}
                            tags={s.lat === undefined || s.lng === undefined ? [{ label: "無座標", bg: "var(--tag-other)" }] : []}
                            selected={s.selected}
                            onclick={() => {
                                onSelect?.(s.dayIndex, s.id);
                                listOpen = false;
                            }}
                        >
                            {#snippet lead()}<span class="badge" class:hotel={s.kind === "hotel"}><span class="t">{s.order}</span></span>{/snippet}
                            {#snippet actions()}
                                <a href={s.mapsUrl} target="_blank" rel="noopener noreferrer">Google</a>
                                <a href={s.appleUrl} target="_blank" rel="noopener noreferrer">Apple</a>
                            {/snippet}
                        </ListRow>
                    {/each}
                </div>
            {/if}
        {/if}

        {#if tools || (nav && dataset.navUrl && dataset.navLabel && dataset.navIcon)}
            <div class="rail" bind:this={navEl}>
                <div class="nav" bind:offsetHeight={navH}>
                    {@render tools?.()}
                    {#if nav && dataset.navUrl && dataset.navLabel && dataset.navIcon}
                        <Button variant="primary" size="sm" label={dataset.navLabel} icon={ic[dataset.navIcon]} href={dataset.navUrl} external />
                    {/if}
                </div>
            </div>
        {/if}
    {:else}
        {#if route}
            <div class="route" style:left="{route.left}px" style:top="{route.top}px" style:width="{route.w}px" style:height="{route.h}px"></div>
        {/if}
        {#each pins as p, i (i)}
            <span class="pin" class:off={!p.on} class:hot={p.hot} style:left="{p.x}px" style:top="{p.y}px" style:width="{p.size}px" style:height="{p.size}px"><span class="t">{p.n}</span></span>
        {/each}
        {#if tools || nav}
            <div class="rail" bind:this={navEl}>
                <div class="nav" bind:offsetHeight={navH}>
                    {@render tools?.()}
                    {#if nav}<Button variant="primary" size="sm" label="導航" icon={ic.nav} />{/if}
                </div>
            </div>
        {/if}
    {/if}
</div>

<style>
    .map {
        position: relative;
        width: 100%;
        /* 不用 hidden：hidden 會讓裡面的 sticky 失效 */
        overflow: clip;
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
        corner-shape: round;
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
    /* 疊放的順序（z-index）只在圓點之間比較，不會蓋住地圖上的按鈕 */
    .pins {
        position: absolute;
        inset: 0;
        isolation: isolate;
        pointer-events: none;
    }
    /* 位置由 createPinLayer 設定。Google 地圖有自己的字體，所以在這裡設回網站的字體 */
    .pins.ongmap {
        inset: auto;
        font-family: var(--font);
    }
    /* 按鈕是整疊的外框，只有圓點本身可以點。按鈕不能有 z-index 或 transform，圓點才能和其他疊的圓點比較上下順序 */
    .pinbtn {
        position: absolute;
        border: 0;
        padding: 0;
        background: none;
        cursor: pointer;
    }
    .pinbtn .pin {
        pointer-events: auto;
        transition: transform calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .pinbtn:hover .pin {
        transform: scale(1.1);
    }
    .pinbtn:focus-visible {
        outline: none;
    }
    .pinbtn:focus-visible .pin:last-child {
        outline: 2px solid var(--ink);
        outline-offset: 2px;
    }
    /* 變灰的圓形在深色模式是深灰色，所以數字跟著主題換成淺色 */
    .pin.off {
        background: var(--pin-off);
        color: var(--ink);
    }
    /* 主題色的點（拖移中的行程） */
    .pin.hot {
        background: var(--accent);
        color: var(--accent-ink);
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
    /* 按鈕可以上下移動的範圍；下面多留一點，不蓋住 Google 地圖的版權文字 */
    .rail {
        position: absolute;
        inset: var(--space-3) var(--space-3) var(--space-4) auto;
        z-index: 8;
        pointer-events: none;
    }
    .nav {
        position: sticky;
        top: var(--space-3);
        display: flex;
        align-items: center;
        gap: var(--space-1);
        pointer-events: auto;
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
        --row-bg: var(--panel);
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
        margin: 0 0 var(--space-1);
        font-size: var(--text-xs);
        color: var(--ink2);
    }
    .badge {
        flex: none;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        corner-shape: round;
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
    .stoplist a {
        color: var(--accent-text);
        font-size: var(--text-xs);
        text-decoration: none;
        font-weight: var(--bold);
    }
    .stoplist a:hover {
        text-decoration: underline;
    }
</style>
