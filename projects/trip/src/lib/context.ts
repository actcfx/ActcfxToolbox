// 在元件之間共用目前打開的行程和畫面狀態
import { getContext, setContext } from "svelte";
import type { TripStore } from "./store.svelte";
import type { TripUI } from "./ui.svelte";

const KEY = Symbol("trip");
const UI = Symbol("ui");

export function provideTrip(store: TripStore, ui: TripUI) {
    setContext(KEY, store);
    setContext(UI, ui);
}

export function useTrip(): TripStore {
    return getContext<TripStore>(KEY);
}

export function useUI(): TripUI {
    return getContext<TripUI>(UI);
}
