// 只存在這台裝置的設定（不同步）：主題、提醒時間、已關閉的提醒、欄寬。
import { DEFAULT_ALERT_SETTINGS, type AlertSettings } from "./alerts";

function read<T>(key: string, fallback: T): T {
    try {
        const v = localStorage.getItem(key);
        return v === null ? fallback : (JSON.parse(v) as T);
    } catch {
        return fallback;
    }
}

function write(key: string, value: unknown) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // 私密瀏覽模式可能不能寫入
    }
}

export type Theme = "auto" | "light" | "dark";

class Prefs {
    theme = $state<Theme>("auto");
    alerts = $state<AlertSettings>({ ...DEFAULT_ALERT_SETTINGS });
    sidebar = $state(320);
    map = $state(420);
    #dismissed = new Set<string>();

    constructor() {
        if (typeof window === "undefined") return;
        try {
            this.theme = (localStorage.getItem("theme") as Theme | null) ?? "auto";
        } catch {
            this.theme = "auto";
        }
        this.alerts = { ...DEFAULT_ALERT_SETTINGS, ...read("trip-alerts", {}) };
        this.sidebar = read("trip-sidebar", 320);
        this.map = read("trip-map", 420);
        this.#dismissed = new Set(read<string[]>("trip-dismissed", []));
    }

    setTheme(t: Theme) {
        this.theme = t;
        try {
            if (t === "auto") localStorage.removeItem("theme");
            else localStorage.setItem("theme", t);
        } catch {
            // ignore
        }
        if (t === "auto") delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = t;
    }

    setAlerts(a: AlertSettings) {
        this.alerts = a;
        write("trip-alerts", a);
    }

    setWidths(sidebar: number, map: number) {
        this.sidebar = sidebar;
        this.map = map;
        write("trip-sidebar", sidebar);
        write("trip-map", map);
    }

    get dismissed() {
        return this.#dismissed;
    }

    dismiss(id: string) {
        this.#dismissed.add(id);
        // 只保留最近的 500 筆
        write("trip-dismissed", [...this.#dismissed].slice(-500));
    }
}

export const prefs = new Prefs();
