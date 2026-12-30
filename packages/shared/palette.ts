// 色表（元件總覽用）：直接讀 tokens.css 的原始文字（建置時由 Vite 放進來），解析出每一個顏色變數的淺色和深色值。
// 色表的值永遠和 tokens.css 一致，不用手抄；tokens.css 改了，色表跟著變。
import raw from "./tokens.css?raw";

export type Swatch = {
    name: string;
    // 淺色、深色的值；深色沒有另外寫就和淺色一樣
    light: string;
    dark: string;
    // color 是顏色；shadow 是陰影；value 是百分比、rgb 數字這類不是顏色的值
    kind: "color" | "shadow" | "value";
    note: string;
};
export type Group = { title: string; note: string; items: Swatch[] };

// 取出 selector 後面那一對大括號裡的內容
function blockOf(selector: string): string {
    const i = raw.indexOf(selector);
    if (i === -1) return "";
    const open = raw.indexOf("{", i);
    let depth = 1;
    let k = open + 1;
    while (depth && k < raw.length) {
        if (raw[k] === "{") depth++;
        else if (raw[k] === "}") depth--;
        k++;
    }
    return raw.slice(open + 1, k - 1);
}
function varsOf(block: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const m of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out.set(m[1], m[2].trim());
    return out;
}

// 一個值裡的淺色和深色：var(--if-light, 淺色) var(--if-dark, 深色)；不是這種寫法的話，兩邊相同
function themesOf(value: string): [string, string] {
    const m = value.match(/^var\(--if-light,\s*(.+)\) var\(--if-dark,\s*(.+)\)$/);
    return m ? [m[1], m[2]] : [value, value];
}
const themeVars = (selector: string) => {
    const all = [...varsOf(blockOf(selector))].map(([name, value]) => [name, ...themesOf(value)] as const);
    return { light: new Map(all.map(([name, l]) => [name, l])), dark: new Map(all.map(([name, , d]) => [name, d])) };
};

// 顏色都寫在第一個 :root；尺寸在第二個 :root，不放進色表
const { light, dark } = themeVars(":root {");
const { light: phoneLight, dark: phoneDark } = themeVars(".phone {");

// 每一個變數的用途（色表上的說明）；沒有寫的就只顯示名稱和值
const notes: Record<string, string> = {
    bg: "頁面底色",
    panel: "區塊（景點池、行程表）",
    "panel-clear": "區塊底色的透明版（漸層用）",
    card: "總覽的欄、浮窗",
    fill: "卡片、行程列",
    sub: "灰底的按鈕、選項",
    ink: "文字",
    ink2: "次要文字、小字",
    sep: "分隔線、交通的虛線",
    "map-bg": "地圖底色",
    glass: "手機懸浮分頁列的玻璃",
    "glass-edge": "玻璃的細邊",
    "chip-on": "選中的選項（白底）",
    "pin-off": "地圖上變灰的點",
    accent: "主色：只給可以點的東西",
    "accent-ink": "主色上的字",
    "accent-text": "不能點的強調：固定時間",
    sec: "地圖的點和路線",
    "sec-text": "飯店、班機的圖示和字",
    "sec-soft": "飯店、班機列的底色",
    warn: "警告：晚到、來不及、「!」",
    ok: "同步的綠點",
    "accent-hover": "主色按鈕滑過",
    "accent-press": "主色按鈕按下",
    "sub-hover": "灰底按鈕滑過",
    "sub-press": "灰底按鈕按下、打開中",
    "ghost-hover": "透明的按鈕滑過（疊在底色上）",
    "ghost-press": "透明的按鈕按下、打開中（疊在底色上）",
    "chip-on-hover": "選中的選項滑過",
    "chip-on-press": "選中的選項按下",
    "tint-ink": "行程卡、分頁列按下時混進底色的顏色",
    "tint-hover": "行程卡滑過時混多少",
    "tint-press": "行程卡、分頁列按下時混多少",
    "tab-on": "手機分頁列選中的淡底",
    "swipe-copy": "往左滑開的「複製」",
    "swipe-edit": "往左滑開的「編輯」",
    "swipe-delay": "往右滑開的「延誤」",
    scrim: "底部面板後面的暗色",
    "shadow-rgb": "陰影的顏色（rgb 數字）",
    "code-string": "字串、多行文字",
    "code-value": "數字、日期、時間、true／false",
    "tag-ink": "標籤的字",
    "tag-none": "無標籤",
    "tag-sight": "景點",
    "tag-food": "美食",
    "tag-shop": "購物",
    "tag-other": "其他",
    "tag-pitfall": "踩雷",
    "tag-info": "資訊",
    "tag-must": "必去",
    "tag-want": "想去",
    "tag-booked": "預約",
    "cat-food": "餐飲",
    "cat-transit": "交通",
    "cat-stay": "住宿",
    "cat-ticket": "門票",
    "cat-shop": "購物",
    "cat-other": "其他、自訂的分類",
    "card-shadow": "一般（可以拖的卡片）",
    "card-lift": "滑過、按住",
    "card-float": "拖起來",
    "pop-shadow": "浮窗（總覽的行程資訊）",
};

const shadows = ["card-shadow", "card-lift", "card-float", "pop-shadow"];
// 不放進色表的：深淺色的開關、字體、字重、曲線（不是顏色，已經在其他區塊）
const skip = new Set(["if-light", "if-dark", "font", "font-mono", "regular", "bold", "ease-smooth-out", "ease-in-out", "motion-scale"]);
const kindOf = (name: string, v: string): Swatch["kind"] => (shadows.includes(name) ? "shadow" : /^(#|rgb|hsl|color)/.test(v) ? "color" : "value");
const swatch = (name: string, l: Map<string, string>, d: Map<string, string>, fallback?: Map<string, string>): Swatch => {
    const lv = l.get(name) ?? fallback?.get(name) ?? "";
    return { name, light: lv, dark: d.get(name) ?? lv, kind: kindOf(name, lv), note: notes[name] ?? "" };
};

// 依名稱分組
const groupOf = (n: string) =>
    shadows.includes(n) ? "shadow" : n.startsWith("tag-") ? "tag" : n.startsWith("cat-") ? "cat" : n.startsWith("code-") ? "code" : /-(hover|press)$|^tint-|^chip-on-|^tab-on$|^scrim$|^swipe-/.test(n) ? "state" : /^(accent|sec|warn|ok|pin-off)/.test(n) ? "accent" : "base";
const order: [string, string, string][] = [
    ["base", "底色和文字", "越上層越淺（深色模式越上層越亮）；手機另外覆寫的值在最後一組"],
    ["accent", "主色和強調", "黃色只給可以點的東西；藍色的色階只給不能點的強調"],
    ["state", "狀態（滑過、按下）", "每一個狀態都有自己的顏色；行程卡和分頁列用 --tint-* 混進自己的底色，不疊遮罩"],
    ["tag", "標籤", "淺色的底加深色的字；深色模式是低彩度的暗底加淺灰字"],
    ["cat", "圖表的分類", "花費分類的圓環；不能點，旁邊一定有名稱和比例。一個分類固定一個顏色"],
    ["code", "程式碼", "TextField 的 type=\"code\"；名稱用 --sec-text，註解用 --ink2，其他文字用 --ink"],
    ["shadow", "陰影", "淺色帶一點藍（rgb(37, 52, 86)），深色用黑色"],
];

const names = [...light.keys()].filter((n) => !skip.has(n));
export const palette: Group[] = [
    ...order.map(([key, title, note]) => ({ title, note, items: names.filter((n) => groupOf(n) === key).map((n) => swatch(n, light, dark)) })),
    {
        title: "手機另外覆寫的值（.phone）",
        note: "手機沒有區塊這一層；卡片都可以拖，所以陰影比電腦明顯；深色底用 #111113（純黑上看不到陰影）",
        items: [...phoneLight.keys()].map((n) => swatch(n, phoneLight, phoneDark, light)),
    },
];

// 色表裡的顏色變數總數（檢查用：和 tokens.css 的 :root 一樣多）
export const paletteCount = names.length;
// 色塊要放在各自主題的底色上，半透明的顏色才看得準
export const themeBg = { light: light.get("panel") ?? "#f2f2f7", dark: dark.get("panel") ?? "#1c1c1e", lightCard: light.get("fill") ?? "#fff", darkCard: dark.get("fill") ?? "#2c2c2e" };
// 標籤的字色（標籤的色塊上用它寫字，看起來和真的標籤一樣）
export const tagInk = { light: light.get("tag-ink") ?? "#1d1d1f", dark: dark.get("tag-ink") ?? "#e5e5ea" };

// 使用者一開始給的原始色組（2026-12-08、12-09 的對話）：照原樣保留給的色碼，
// 並列出它後來變成哪一個變數（標籤為了和字有足夠的對比，改成同色相的淡色）
export type Origin = { hex: string; use: string; token: string; tokenValue: string; note: string };
const origin = (hex: string, use: string, token: string, note = ""): Origin => ({ hex, use, token, tokenValue: light.get(token) ?? "", note });
export const original: Origin[] = [
    origin("#F7CB0F", "主色", "accent", "程式裡是 #f7cb0d（差 2）"),
    origin("#8BA4DA", "輔色", "sec"),
    origin("#76B1C0", "景點、頭像「美」", "tag-sight", "標籤改成同色相的淡色"),
    origin("#FEB66D", "美食", "tag-food", "標籤改成同色相的淡色"),
    origin("#8575BF", "購物、頭像「華」", "tag-shop", "標籤改成同色相的淡色"),
    origin("#CDCADC", "其他（藕灰）", "tag-other", "標籤改成同色相的淡色"),
    origin("#70142D", "踩雷", "tag-pitfall", "標籤改成同色相的淡色"),
    origin("#AED056", "資訊、同步的綠點", "ok", "原本給 #AED057，12-09 改成 #AED056；資訊標籤用同色相的淡色 --tag-info"),
    origin("#F1B9BC", "必去", "tag-must", "標籤改成同色相的淡色"),
    origin("#769595", "想去（鼠尾草灰綠）", "tag-want", "標籤改成同色相的淡色"),
    origin("#BBDAFA", "飯店、班機列的底色", "sec-soft"),
    origin("#EF454A", "警告紅", "warn", "程式裡改深了"),
];
