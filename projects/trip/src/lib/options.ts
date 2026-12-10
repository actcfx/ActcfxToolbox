// 表單選項：常用時區和幣別
export const COMMON_TIMEZONES = [
    "Asia/Taipei", "Asia/Tokyo", "Asia/Seoul", "Asia/Hong_Kong", "Asia/Macau", "Asia/Shanghai",
    "Asia/Bangkok", "Asia/Ho_Chi_Minh", "Asia/Singapore", "Asia/Kuala_Lumpur", "Asia/Manila", "Asia/Jakarta",
    "Asia/Kolkata", "Asia/Dubai", "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Rome",
    "Europe/Madrid", "Europe/Zurich", "Europe/Prague", "Europe/Istanbul", "America/New_York",
    "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Vancouver", "Pacific/Honolulu",
    "Australia/Sydney", "Australia/Melbourne", "Pacific/Auckland",
];

export function allTimezones(): string[] {
    try {
        const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone");
        if (all?.length) return [...new Set([...COMMON_TIMEZONES, ...all])];
    } catch {
        // 舊版瀏覽器
    }
    return COMMON_TIMEZONES;
}

export const COMMON_CURRENCIES = [
    "TWD", "JPY", "KRW", "HKD", "MOP", "CNY", "THB", "VND", "SGD", "MYR", "PHP", "IDR",
    "USD", "EUR", "GBP", "CHF", "AUD", "NZD", "CAD", "CZK", "TRY", "AED", "INR",
];

/** 依時區猜當地幣別 */
export function guessCurrency(tz: string): string {
    const map: Record<string, string> = {
        "Asia/Taipei": "TWD", "Asia/Tokyo": "JPY", "Asia/Seoul": "KRW", "Asia/Hong_Kong": "HKD", "Asia/Macau": "MOP",
        "Asia/Shanghai": "CNY", "Asia/Bangkok": "THB", "Asia/Ho_Chi_Minh": "VND", "Asia/Singapore": "SGD",
        "Asia/Kuala_Lumpur": "MYR", "Asia/Manila": "PHP", "Asia/Jakarta": "IDR", "Europe/London": "GBP",
        "Europe/Zurich": "CHF", "Europe/Prague": "CZK", "Europe/Istanbul": "TRY", "Asia/Dubai": "AED",
        "Asia/Kolkata": "INR", "Australia/Sydney": "AUD", "Australia/Melbourne": "AUD", "Pacific/Auckland": "NZD",
        "America/Vancouver": "CAD",
    };
    if (map[tz]) return map[tz];
    if (tz.startsWith("Europe/")) return "EUR";
    if (tz.startsWith("America/") || tz.startsWith("Pacific/Honolulu")) return "USD";
    return "TWD";
}

export function deviceTimezone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Taipei";
    } catch {
        return "Asia/Taipei";
    }
}
