// 地點搜尋與 Google 地圖連結解析狀態：共用給 ItemEditor 與原地編輯的 ItemField。
import { isGoogleMapsUrl, type PlaceCandidate, type PlaceSearchResponse } from "../lib/mapsApi";

export type PlaceLookupHintTone = "muted" | "error";

export interface PlaceLookupOptions {
    onApply: (cand: PlaceCandidate) => void;
    onClearPlace?: () => void;
    getValue: () => string;
    enabled?: () => boolean;
    onSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
    onResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
}

const RESOLVE_DEBOUNCE_MS = 180;
const SEARCH_DEBOUNCE_MS = 350;

export function createPlaceLookup(opts: PlaceLookupOptions) {
    let resolvedPlace = $state<PlaceCandidate | null>(null);
    let suggestions = $state<PlaceCandidate[]>([]);
    let busy = $state(false);
    let hint = $state("");
    let hintTone = $state<PlaceLookupHintTone>("muted");
    let searchDisabled = $state(false);

    let searchTimer: ReturnType<typeof setTimeout> | undefined;
    let resolveTimer: ReturnType<typeof setTimeout> | undefined;
    let reqSeq = 0;
    let destroyed = false;
    let queuedResolve: (() => Promise<void>) | null = null;
    let pendingPromise: Promise<void> | null = null;

    function clearTimers() {
        if (searchTimer !== undefined) {
            clearTimeout(searchTimer);
            searchTimer = undefined;
        }
        if (resolveTimer !== undefined) {
            clearTimeout(resolveTimer);
            resolveTimer = undefined;
        }
        queuedResolve = null;
    }

    function runResolveUrl(q: string, seq: number): Promise<void> {
        const resolve = opts.onResolve;
        if (!resolve || destroyed || seq !== reqSeq) return Promise.resolve();
        let tracked: Promise<void> | null = null;
        tracked = resolve({ url: q })
            .then((cand) => {
                if (destroyed || seq !== reqSeq) return;
                busy = false;
                if (cand) {
                    resolvedPlace = cand;
                    opts.onApply(cand);
                    hintTone = "muted";
                    hint = "已從 Google 地圖帶入地點資訊";
                } else {
                    hintTone = "error";
                    hint = "無法解析這個地圖連結，可直接手動輸入名稱";
                }
            })
            .catch(() => {
                if (destroyed || seq !== reqSeq) return;
                busy = false;
                hintTone = "error";
                hint = "無法解析這個地圖連結，可直接手動輸入名稱";
            })
            .finally(() => {
                if (pendingPromise === tracked) pendingPromise = null;
            });
        pendingPromise = tracked;
        return tracked;
    }

    function handleInput(v: string): void {
        clearTimers();
        if (resolvedPlace && v.trim() !== resolvedPlace.name.trim()) {
            resolvedPlace = null;
            opts.onClearPlace?.();
        }
        suggestions = [];

        const enabled = opts.enabled ? opts.enabled() : true;
        const q = v.trim();
        if (!enabled || !q) {
            reqSeq++;
            pendingPromise = null;
            busy = false;
            hint = "";
            hintTone = "muted";
            return;
        }

        if (isGoogleMapsUrl(q)) {
            if (!opts.onResolve) return;
            const seq = ++reqSeq;
            busy = true;
            hintTone = "muted";
            hint = "正在解析 Google 地圖連結…";
            const fire = () => {
                if (resolveTimer !== undefined) {
                    clearTimeout(resolveTimer);
                    resolveTimer = undefined;
                }
                queuedResolve = null;
                return runResolveUrl(q, seq);
            };
            queuedResolve = fire;
            resolveTimer = setTimeout(() => {
                void fire();
            }, RESOLVE_DEBOUNCE_MS);
            return;
        }

        // 切回一般文字：作廢先前進行中的 URL resolve 或搜尋請求
        reqSeq++;
        pendingPromise = null;
        busy = false;
        hint = "";
        hintTone = "muted";
        if (q.length < 2 || !opts.onSearch || searchDisabled) return;

        const seq = reqSeq;
        searchTimer = setTimeout(() => {
            searchTimer = undefined;
            if (destroyed || seq !== reqSeq || opts.getValue().trim() !== q) return;
            hintTone = "muted";
            hint = "正在搜尋 Google 地圖…";
            opts.onSearch!(q)
                .then((raw) => {
                    if (destroyed || seq !== reqSeq || opts.getValue().trim() !== q) return;
                    const res: PlaceSearchResponse = Array.isArray(raw) ? { status: "ok", places: raw } : raw;
                    if (res.status === "disabled") {
                        searchDisabled = true;
                        suggestions = [];
                        hint = "";
                        hintTone = "muted";
                        return;
                    }
                    if (res.status === "error") {
                        suggestions = [];
                        hintTone = "error";
                        hint = res.message || "搜尋失敗，請稍後再試或直接手動輸入";
                        return;
                    }
                    if (res.places.length > 0) {
                        suggestions = res.places;
                        hint = "";
                        hintTone = "muted";
                    } else {
                        suggestions = [];
                        hintTone = "muted";
                        hint = "Google 地圖查無相符地點，可直接手動輸入";
                    }
                })
                .catch(() => {
                    if (destroyed || seq !== reqSeq) return;
                    suggestions = [];
                    hintTone = "error";
                    hint = "搜尋失敗，請稍後再試或直接手動輸入";
                });
        }, SEARCH_DEBOUNCE_MS);
    }

    async function pickSuggestion(cand: PlaceCandidate): Promise<void> {
        clearTimers();
        suggestions = [];
        resolvedPlace = cand;
        opts.onApply(cand);
        hintTone = "muted";
        if (!opts.onResolve) {
            hint = "已從 Google 地圖帶入地點資訊";
            return;
        }
        const seq = ++reqSeq;
        busy = true;
        hint = "正在帶入詳細資訊…";
        const task = (async () => {
            try {
                const full = await opts.onResolve!({ placeId: cand.googlePlaceId });
                if (destroyed || seq !== reqSeq) return;
                busy = false;
                if (full) {
                    resolvedPlace = full;
                    opts.onApply(full);
                }
                hint = "已從 Google 地圖帶入地點資訊";
            } catch {
                if (destroyed || seq !== reqSeq) return;
                busy = false;
                hint = "已套用基本地點資訊";
            }
        })();
        pendingPromise = task;
        try {
            await task;
        } finally {
            if (pendingPromise === task) pendingPromise = null;
        }
    }

    async function waitPending(): Promise<void> {
        if (queuedResolve) {
            const fire = queuedResolve;
            queuedResolve = null;
            await fire();
        }
        if (pendingPromise) {
            try {
                await pendingPromise;
            } catch {
                // 解析失敗時吞掉錯誤，確保離開或儲存仍會保留使用者輸入的文字
            }
        }
    }

    function reset(): void {
        clearTimers();
        reqSeq++;
        pendingPromise = null;
        resolvedPlace = null;
        suggestions = [];
        busy = false;
        hint = "";
        hintTone = "muted";
    }

    function destroy(): void {
        destroyed = true;
        clearTimers();
        reqSeq++;
        pendingPromise = null;
    }

    return {
        get resolvedPlace() {
            return resolvedPlace;
        },
        get suggestions() {
            return suggestions;
        },
        get busy() {
            return busy;
        },
        get hint() {
            return hint;
        },
        get hintTone() {
            return hintTone;
        },
        get searchDisabled() {
            return searchDisabled;
        },
        get hasPending() {
            return queuedResolve !== null || pendingPromise !== null;
        },
        handleInput,
        pickSuggestion,
        waitPending,
        reset,
        destroy,
    };
}
