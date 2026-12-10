// 現在時間（每 30 秒更新，從背景回來時立刻更新）。
// 測試用：網址加上 ?now=2027-03-01T09:50，會以行程時區的這個時間開始，之後照常前進。
import { zonedToEpoch } from "./time";

class Clock {
    now = $state(Date.now());
    #offset = 0;
    #simulated: string | null = null;

    constructor() {
        if (typeof window === "undefined") return;
        this.#simulated = new URLSearchParams(location.search).get("now");
        const tick = () => (this.now = Date.now() + this.#offset);
        setInterval(tick, 30_000);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") tick();
        });
        window.addEventListener("focus", tick);
    }

    get simulated() {
        return !!this.#simulated;
    }

    /** 行程打開時呼叫：用行程時區解讀 ?now= */
    useTimezone(tz: string) {
        const s = this.#simulated;
        if (!s) return;
        const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(s);
        if (!m) return;
        const target = zonedToEpoch(m[1], Number(m[2]) * 60 + Number(m[3]), tz);
        this.#offset = target - Date.now();
        this.now = target;
    }

    refresh() {
        this.now = Date.now() + this.#offset;
    }
}

export const clock = new Clock();
