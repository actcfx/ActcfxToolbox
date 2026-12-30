// Yjs 文件裡的收款方式：找出原本的文字、換成密文，並清掉編輯歷史裡的內容。
import * as Y from "yjs";
import { AUTO_ORIGIN } from "./ops";
import { rootMap } from "./ydoc";

function memberMaps(doc: Y.Doc): Y.Map<unknown>[] {
    const members = rootMap(doc).get("members");
    return members instanceof Y.Array ? members.toArray().filter((m): m is Y.Map<unknown> => m instanceof Y.Map) : [];
}

/** 目前還沒有加密的收款方式 */
export function plainPayments(doc: Y.Doc): { id: string; text: string }[] {
    return memberMaps(doc).flatMap((m) => {
        const [id, text] = [m.get("id"), m.get("payment")];
        return typeof id === "string" && typeof text === "string" && text ? [{ id, text }] : [];
    });
}

/** 拿掉全部沒有加密的收款方式；sealed 是成員 id → 密文，有的就換成密文。沒有東西要改時回傳 false */
export function dropPlainPayments(doc: Y.Doc, sealed?: Map<string, string>): boolean {
    const found = memberMaps(doc).filter((m) => m.has("payment"));
    if (!found.length) return false;
    doc.transact(() => {
        for (const m of found) {
            const enc = sealed?.get(m.get("id") as string);
            m.delete("payment");
            if (enc && !m.has("paymentEnc")) m.set("paymentEnc", enc);
        }
    }, AUTO_ORIGIN);
    return true;
}

/** 文件裡有沒有沒加密的收款方式，包括復原紀錄保留的、已經刪除的內容 */
export function hasPaymentHistory(doc: Y.Doc): boolean {
    for (const structs of doc.store.clients.values()) {
        for (const s of structs) if (s instanceof Y.Item && s.parentSub === "payment" && !(s.content instanceof Y.ContentDeleted)) return true;
    }
    return false;
}

/** 清掉全部已經刪除的內容。Yjs 平常就會清掉，只有復原紀錄用到的會留著，所以要先清空復原紀錄 */
export function purgeDeleted(doc: Y.Doc): void {
    const deleted = Y.createDeleteSetFromStructStore(doc.store);
    doc.transact((tr) => {
        Y.iterateDeletedStructs(tr, deleted, (s) => {
            if (s instanceof Y.Item) s.keep = false;
        });
    }, AUTO_ORIGIN);
    Y.tryGc(deleted, doc.store, () => true);
}
