// 行程狀態的統一入口：畫面元件從這裡引入。程式依功能分開放在 state/ 底下的檔案。
export { dragging, ensureRoom, type SessionState } from "./state/base.svelte";
export { syncTravelCacheFromActiveDoc } from "./state/travelSync.svelte";
export {
    memberPayments, placeDetails, rawMembers, rawTripDoc, shownDays, shownPlaces, tripExpenses, tripInfo, tripMembers, tripMeta,
    tripSettlement,
} from "./state/view.svelte";
export {
    activeEntry, canRedo, canUndo, changeLog, createLocalTrip, deleteLocalTrip, effectiveSessionState, getStore,
    goHome, handleHashChange, importTripYaml, initSession, isReadOnly, isShared, isStoreSynced, loadGrants, loadSnapshots, loadViewKey, meValue,
    previewSnapshotDiff, redo, restoreSnapshot, revokeGrant, saveSnapshotNow, sessionReady,
    setActiveItemPresence, setMe, setNickname, shareLinks, startShare, switchTrip, syncPeers, syncStatus,
    tripEntries, undo, whoName,
} from "./state/session";
export type { GrantInfo } from "../lib/store.svelte";
export {
    addTripMember, changeTransferMethod, deleteExpense, deleteTransfer, recordTransfer, refreshExchangeRates, removeTripMember, renameTripMember,
    saveExpense, setMemberPayment, setSettlementOptions, updateTripRate,
} from "./state/expenses";
export { isPlacesAvailable, resolvePlace, searchPlaces } from "./state/places";
export {
    autoStartOf, createItem, delayDraft, draftForCreate, draftForItem, draftForPart, draftForTransitCreate, duplicateItem, moveItem, moveToDay, removeItem,
    setDelay, updateHotel, updateItem, updatePart, type PartKind,
} from "./state/items";
export { createStay, deleteStay, draftForStayCreate, updateStay } from "./state/stays";
export {
    addPlace, createPoolPlace, draftForPoolCreate, draftForPoolEdit, duplicatePlace, movePlace, movePoolToDay,
    movePoolToPart,
    poolDetail, poolRowOf, removePlace, toPool, updatePoolPlace,
} from "./state/pool";
export {
    autoCalcTravel, detailForTravel, draftForTravel, resetTravel, travelHint, updateTravel,
} from "./state/travelEdit";
export { endDragPreview, keepItem, previewDrop, previewPart, withoutItem } from "./state/dragPreview";
