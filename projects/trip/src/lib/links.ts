// 和 Google Maps、Apple Maps 聯動的網址，以及 KML 匯出（可以匯入 Google My Maps）。
// 網址格式：https://developers.google.com/maps/documentation/urls/get-started
import type { Place, TravelMode, TripDoc } from "./schema";
import { CATEGORY_LABEL } from "./schema";
import { placeMap } from "./schedule";

const enc = encodeURIComponent;

function query(p: Place): string {
    if (p.lat !== undefined && p.lng !== undefined && !p.address) return `${p.lat},${p.lng}`;
    return p.address ? `${p.name} ${p.address}` : p.name;
}

export function mapsPlaceUrl(p: Place): string {
    let url = `https://www.google.com/maps/search/?api=1&query=${enc(query(p))}`;
    if (p.googlePlaceId) url += `&query_place_id=${enc(p.googlePlaceId)}`;
    return url;
}

export function appleMapsUrl(p: Place): string {
    if (p.lat !== undefined && p.lng !== undefined) return `https://maps.apple.com/?ll=${p.lat},${p.lng}&q=${enc(p.name)}`;
    return `https://maps.apple.com/?q=${enc(query(p))}`;
}

const GMODE: Record<TravelMode, string> = {
    walk: "walking",
    transit: "transit",
    drive: "driving",
    bicycle: "bicycling",
    flight: "transit",
    other: "transit",
};

function point(p: Place): string {
    return p.lat !== undefined && p.lng !== undefined ? `${p.lat},${p.lng}` : query(p);
}

/** 從 a 到 b 的導航 */
export function directionsUrl(from: Place | undefined, to: Place, mode: TravelMode = "transit"): string {
    let url = `https://www.google.com/maps/dir/?api=1&destination=${enc(point(to))}&travelmode=${GMODE[mode]}`;
    if (to.googlePlaceId) url += `&destination_place_id=${enc(to.googlePlaceId)}`;
    if (from) {
        url += `&origin=${enc(point(from))}`;
        if (from.googlePlaceId) url += `&origin_place_id=${enc(from.googlePlaceId)}`;
    }
    return url;
}

/** 一整天的路線（Google Maps 網址最多 9 個中途點，超過就只取前面的） */
export function dayRouteUrl(stops: Place[], mode: TravelMode = "transit"): string | undefined {
    const pts = stops.filter((p, i) => i === 0 || p.id !== stops[i - 1].id);
    if (pts.length < 2) return undefined;
    const origin = pts[0];
    const dest = pts[pts.length - 1];
    const way = pts.slice(1, -1).slice(0, 9);
    // 大眾運輸模式不支援中途點，所以多點路線用開車模式顯示
    const m = way.length && (mode === "transit" || mode === "flight" || mode === "other") ? "driving" : GMODE[mode];
    let url = `https://www.google.com/maps/dir/?api=1&origin=${enc(point(origin))}&destination=${enc(point(dest))}&travelmode=${m}`;
    if (way.length) url += `&waypoints=${enc(way.map(point).join("|"))}`;
    return url;
}

/** 從 Google Maps 分享網址讀出座標或名稱（例如 .../@35.71,139.79,17z 或 ?q=35.71,139.79） */
export function parseMapsUrl(url: string): { lat?: number; lng?: number; name?: string } | undefined {
    try {
        const u = new URL(url.trim());
        if (!/google\.|goo\.gl|maps\.app|apple\.com/.test(u.hostname)) return undefined;
        const at = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(u.pathname);
        const q = u.searchParams.get("q") || u.searchParams.get("query") || u.searchParams.get("ll");
        const ll = q ? /^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/.exec(q) : null;
        const place = /\/place\/([^/]+)/.exec(u.pathname);
        const name = place ? decodeURIComponent(place[1].replace(/\+/g, " ")) : q && !ll ? q : undefined;
        const lat = at ? Number(at[1]) : ll ? Number(ll[1]) : undefined;
        const lng = at ? Number(at[2]) : ll ? Number(ll[2]) : undefined;
        if (lat === undefined && !name) return undefined;
        return { lat, lng, name };
    } catch {
        return undefined;
    }
}

function xml(s: string) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** KML：每天一個資料夾（依順序編號），景點池另外一個資料夾。可以匯入 Google My Maps。 */
export function toKml(doc: TripDoc): string {
    const places = placeMap(doc);
    const mark = (p: Place, name: string, desc = "") =>
        p.lat === undefined || p.lng === undefined
            ? ""
            : `    <Placemark><name>${xml(name)}</name><description>${xml(desc || CATEGORY_LABEL[p.category ?? "other"])}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>\n`;
    let body = "";
    const used = new Set<string>();
    for (const d of doc.days) {
        let k = 0;
        let marks = "";
        for (const it of d.items) {
            const p = it.place ? places.get(it.place) : undefined;
            if (!p) continue;
            used.add(p.id);
            marks += mark(p, `${++k}. ${p.name}`, [it.start ? `${it.start}` : "", p.notes ?? ""].filter(Boolean).join("\n"));
        }
        if (marks) body += `  <Folder><name>${xml(d.date + (d.title ? ` ${d.title}` : ""))}</name>\n${marks}  </Folder>\n`;
    }
    const pool = doc.places.filter((p) => !used.has(p.id)).map((p) => mark(p, p.name, p.notes)).join("");
    if (pool) body += `  <Folder><name>景點池</name>\n${pool}  </Folder>\n`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>\n  <name>${xml(doc.trip.title)}</name>\n${body}</Document></kml>\n`;
}
