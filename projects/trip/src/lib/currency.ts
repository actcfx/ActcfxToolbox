// 幣別的選單：這趟旅程用到的在最前面，再來是常用的；打字時用代碼、中文名稱或符號找，也找得到不常用的幣別。
import { COMMON_CURRENCIES } from "./options";

export interface CurrencyOption {
    value: string;
    label: string;
    /** 中文名稱 */
    detail: string;
}

interface Currency {
    code: string;
    name: string;
    symbols: string[];
}

// 新臺幣和新台幣、全形的￥都找得到
const plain = (text: string) => text.normalize("NFKC").trim().toLowerCase().replaceAll("臺", "台");

const cache = new Map<string, Currency>();
function currency(code: string): Currency {
    let c = cache.get(code);
    if (!c) {
        const symbol = (locale: string, currencyDisplay: "symbol" | "narrowSymbol") => {
            try {
                return new Intl.NumberFormat(locale, { style: "currency", currency: code, currencyDisplay }).formatToParts(0).find((p) => p.type === "currency")?.value ?? "";
            } catch {
                return "";
            }
        };
        let name: string | undefined;
        try {
            name = new Intl.DisplayNames("zh-Hant", { type: "currency", fallback: "none" }).of(code);
        } catch {
            // 舊版瀏覽器：只顯示代碼
        }
        c = { code, name: name ?? "", symbols: [symbol("zh-TW", "narrowSymbol"), symbol("en", "symbol")].map(plain).filter(Boolean) };
        cache.set(code, c);
    }
    return c;
}

function allCodes(): string[] {
    try {
        return Intl.supportedValuesOf("currency");
    } catch {
        return COMMON_CURRENCIES;
    }
}

const option = ({ code, name }: Currency): CurrencyOption => ({ value: code, label: code, detail: name });

/** 符合文字的幣別。used 是旅程用到的幣別；沒有文字時列出 used 和常用的 */
export function searchCurrencies(text: string, used: string[] = []): CurrencyOption[] {
    const query = plain(text);
    const short = [...new Set([...used, ...COMMON_CURRENCIES])].filter(Boolean);
    if (!query) return short.map((c) => option(currency(c)));
    // 越小越前面：代碼完全相同、代碼的開頭、符號、名稱的開頭、名稱裡有
    const rank = (c: Currency) => {
        const [code, name] = [plain(c.code), plain(c.name)];
        if (code === query) return 0;
        if (code.startsWith(query)) return 1;
        if (c.symbols.includes(query)) return 2;
        if (name.startsWith(query)) return 3;
        return name.includes(query) ? 4 : -1;
    };
    // 不常用的排在後面。名稱有年份的已經停用，要打完整的代碼才列出
    const rest = allCodes().filter((c) => !short.includes(c)).map(currency).filter((c) => c.name && (!/\d/.test(c.name) || plain(c.code) === query));
    const find = (list: Currency[]) => list.map((c) => ({ c, r: rank(c) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r);
    const [near, far] = [find(short.map(currency)), find(rest)];
    const exact = far.filter((x) => x.r === 0);
    return [...exact, ...near, ...far.filter((x) => x.r > 0)].map((x) => option(x.c));
}
