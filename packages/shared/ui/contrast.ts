/** 白字在一般大小需要的對比 */
const MIN = 4.5;

const linear = (v: number) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const whiteContrast = ([r, g, b]: number[]) => 1.05 / (0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) + 0.05);

/** 放白字的底色：對比不到 4.5 時調深到剛好足夠，色相不變。已經足夠的顏色和看不懂的寫法（不是 #rgb、#rrggbb）維持原樣 */
export function underWhite(color: string): string {
    const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color.trim())?.[1];
    if (!hex) return color;
    const rgb = (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((c) => parseInt(c, 16));
    if (whiteContrast(rgb) >= MIN) return color;
    let dark = rgb;
    for (let k = 99; whiteContrast(dark) < MIN; k--) dark = rgb.map((v) => Math.round((v * k) / 100));
    return `#${dark.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
