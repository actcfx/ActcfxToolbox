// 假的 Google Maps JavaScript API，給 gmap-pins.cjs 使用：不連 Google，也不需要真的金鑰。
// 只有 MapView 用到的部分：Mercator 投影、拖動、滾輪和雙指縮放、OverlayView 的圖層和呼叫順序。
// 測試從 window.fakeMap 讀取：maps（建立過的地圖）、mapClicks（傳到地圖的點擊）、overlays（還在地圖上的圖層）
(() => {
    const log = (window.fakeMap = { maps: [], mapClicks: 0, overlays: new Set() });
    const world = (p) => {
        const s = Math.sin((p.lat * Math.PI) / 180);
        return { x: (256 * (p.lng + 180)) / 360, y: 128 - (Math.log((1 + s) / (1 - s)) * 128) / (2 * Math.PI) };
    };
    const back = (w) => ({ lat: (Math.atan(Math.sinh(((128 - w.y) * 2 * Math.PI) / 256)) * 180) / Math.PI, lng: (w.x * 360) / 256 - 180 });
    const div = (parent, css) => {
        const el = document.createElement("div");
        el.style.cssText = css;
        parent.append(el);
        return el;
    };

    class LatLngBounds {
        points = [];
        extend(p) {
            this.points.push(p);
            return this;
        }
        contains(p) {
            if (!this.points.length) return false;
            const latOf = (q) => (typeof q.lat === "function" ? q.lat() : q.lat);
            const lngOf = (q) => (typeof q.lng === "function" ? q.lng() : q.lng);
            const lat = latOf(p);
            const lng = lngOf(p);
            const lats = this.points.map(latOf);
            const lngs = this.points.map(lngOf);
            return lat >= Math.min(...lats) && lat <= Math.max(...lats) && lng >= Math.min(...lngs) && lng <= Math.max(...lngs);
        }
    }

    class Map {
        layers = new Set();
        /** 可以拖動的那一層離地圖中心的距離；放開後歸零，所以平移也會改變 fromLatLngToDivPixel 的結果 */
        shift = { x: 0, y: 0 };
        constructor(el, opts) {
            log.maps.push(this);
            this.el = el;
            this.center = world(opts.center);
            this.zoom = opts.zoom;
            const dark = opts.colorScheme === "DARK";
            el.style.overflow = "hidden";
            el.style.position = "relative";
            // 和 Google 一樣：地圖裡的字體不是網站的字體，地圖自己處理觸控
            el.tabIndex = 0;
            this.root = div(el, `position:absolute;inset:0;overflow:hidden;touch-action:none;font:400 11px Roboto,Arial,sans-serif;background:${dark ? "#17263c" : "#d5e8eb"}`);
            this.root.className = "gm-style";
            this.drag = div(this.root, "position:absolute;left:50%;top:50%");
            this.lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            this.lines.style.cssText = "position:absolute;overflow:visible;width:1px;height:1px;pointer-events:none";
            this.panes = {};
            ["mapPane", "overlayLayer", "markerLayer", "overlayMouseTarget", "floatPane"].forEach((name, i) => {
                this.panes[name] = div(this.drag, `position:absolute;left:0;top:0;z-index:${100 + i}`);
            });
            // 底圖：格線跟著經緯度移動，看得出地圖有沒有動
            this.grid = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            this.grid.style.cssText = `position:absolute;overflow:visible;width:1px;height:1px;pointer-events:none;stroke:${dark ? "#38507a" : "#ffffff"}`;
            this.panes.mapPane.append(this.grid);
            this.panes.overlayLayer.append(this.lines);
            this.listen();
            this.redraw();
        }
        get size() {
            return { w: this.el.clientWidth, h: this.el.clientHeight };
        }
        /** 經緯度在可拖動那一層的位置 */
        pixel(p) {
            if (!this.size.w || !this.size.h) return null;
            const w = world(p);
            const k = 2 ** this.zoom;
            return { x: (w.x - this.center.x) * k - this.shift.x, y: (w.y - this.center.y) * k - this.shift.y };
        }
        listen() {
            const fingers = new globalThis.Map();
            let moved = false;
            let pinch = 0;
            const gap = () => {
                const [a, b] = [...fingers.values()];
                return Math.hypot(a.x - b.x, a.y - b.y);
            };
            this.root.addEventListener("pointerdown", (e) => {
                fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                moved = false;
                if (fingers.size === 2) pinch = gap();
            });
            window.addEventListener("pointermove", (e) => {
                const last = fingers.get(e.pointerId);
                if (!last) return;
                fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (fingers.size === 2) {
                    const step = Math.round(Math.log2(gap() / pinch) * 2) / 2;
                    if (step) {
                        pinch = gap();
                        this.setZoom(this.zoom + step);
                    }
                    return;
                }
                moved = true;
                this.shift.x += e.clientX - last.x;
                this.shift.y += e.clientY - last.y;
                this.move(last.x - e.clientX, last.y - e.clientY);
            });
            const up = (e) => {
                if (!fingers.delete(e.pointerId) || !moved) return;
                this.shift = { x: 0, y: 0 };
                this.redraw();
            };
            window.addEventListener("pointerup", up);
            window.addEventListener("pointercancel", up);
            this.root.addEventListener("wheel", (e) => {
                e.preventDefault();
                this.setZoom(this.zoom + (e.deltaY < 0 ? 1 : -1));
            }, { passive: false });
            this.root.addEventListener("click", () => log.mapClicks++);
        }
        move(dx, dy) {
            const k = 2 ** this.zoom;
            this.center = { x: this.center.x + dx / k, y: this.center.y + dy / k };
            this.redraw();
        }
        redraw() {
            this.drag.style.transform = `translate(${this.shift.x}px, ${this.shift.y}px)`;
            const k = 2 ** this.zoom;
            const step = 0.25 * (256 / 360);
            const { w, h } = this.size;
            const lines = [];
            for (const [axis, len] of [["x", w], ["y", h]]) {
                const c = this.center[axis];
                for (let i = Math.ceil((c - len / 2 / k) / step); i * step < c + len / 2 / k && lines.length < 400; i++) {
                    const at = (i * step - c) * k - this.shift[axis];
                    lines.push(axis === "x" ? `M${at} ${-h / 2 - this.shift.y}v${h}` : `M${-w / 2 - this.shift.x} ${at}h${w}`);
                }
            }
            this.grid.innerHTML = `<path d="${lines.join("")}"/>`;
            for (const l of this.layers) l.draw();
        }
        setOptions() {}
        setCenter(p) {
            this.center = world(p);
            this.redraw();
        }
        getCenter() {
            return back(this.center);
        }
        getBounds() {
            const { w, h } = this.size;
            if (!w || !h) return undefined;
            const k = 2 ** this.zoom;
            const sw = back({ x: this.center.x - w / 2 / k, y: this.center.y + h / 2 / k });
            const ne = back({ x: this.center.x + w / 2 / k, y: this.center.y - h / 2 / k });
            return new LatLngBounds().extend(sw).extend(ne);
        }
        panTo(p) {
            this.setCenter(p);
        }
        setZoom(z) {
            this.zoom = Math.max(2, Math.min(21, z));
            this.redraw();
        }
        getZoom() {
            return this.zoom;
        }
        panBy(x, y) {
            this.move(x, y);
        }
        fitBounds(bounds, pad) {
            const pts = bounds.points.map(world);
            const xs = pts.map((p) => p.x);
            const ys = pts.map((p) => p.y);
            const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
            const { w, h } = this.size;
            const fit = Math.log2(Math.min((w - pad * 2) / (x1 - x0 || 1e-9), (h - pad * 2) / (y1 - y0 || 1e-9)));
            this.center = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
            this.zoom = Math.max(2, Math.min(21, Math.floor(fit)));
            this.redraw();
        }
    }

    class OverlayView {
        static preventMapHitsFrom(el) {
            el.addEventListener("click", (e) => e.stopPropagation());
        }
        static preventMapHitsAndGesturesFrom(el) {
            for (const type of ["click", "pointerdown", "wheel"]) el.addEventListener(type, (e) => e.stopPropagation());
        }
        setMap(map) {
            this.map = map;
            // 真的 API 也是之後才呼叫，不是在 setMap() 裡面
            requestAnimationFrame(() => {
                if (this.shown && this.shown !== this.map) {
                    this.shown.layers.delete(this);
                    this.shown = null;
                    log.overlays.delete(this);
                    this.onRemove();
                }
                if (!this.map || this.shown) return;
                this.shown = this.map;
                log.overlays.add(this);
                this.onAdd();
                this.shown.layers.add(this);
                this.draw();
            });
        }
        getMap() {
            return this.map;
        }
        getPanes() {
            return this.shown?.panes ?? null;
        }
        getProjection() {
            return this.shown ? { fromLatLngToDivPixel: (p) => this.shown.pixel(p) } : undefined;
        }
    }

    class Polyline {
        constructor(opts) {
            this.path = opts.path;
            this.color = opts.icons?.[0]?.icon.strokeColor ?? "#6aa7c9";
            this.setMap(opts.map);
        }
        setMap(map) {
            this.map?.layers.delete(this);
            this.el?.remove();
            this.map = map;
            if (!map) return;
            this.el = document.createElementNS("http://www.w3.org/2000/svg", "path");
            for (const [k, v] of Object.entries({ fill: "none", stroke: this.color, "stroke-width": 3, "stroke-dasharray": "6 6", "stroke-opacity": 0.75 })) this.el.setAttribute(k, v);
            map.lines.append(this.el);
            map.layers.add(this);
            this.draw();
        }
        draw() {
            const pts = this.path.map((p) => this.map.pixel(p)).filter(Boolean);
            this.el.setAttribute("d", pts.length ? "M" + pts.map((p) => `${p.x} ${p.y}`).join("L") : "");
        }
    }

    const maps = window.google.maps;
    Object.assign(maps, {
        event: { trigger: (map, name) => name === "resize" && map.redraw() },
        importLibrary: async (name) => ({ core: { LatLngBounds, ColorScheme: { DARK: "DARK", LIGHT: "LIGHT" } }, maps: { Map, OverlayView, Polyline } })[name] ?? {},
    });
    maps.__ib__?.();
})();
