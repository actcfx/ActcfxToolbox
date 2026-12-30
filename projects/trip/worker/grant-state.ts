// AI 的讀取授權和唯讀連結可以拿到的內容：只有目前的行程。
import * as Y from "yjs";
import { TripDoc } from "../src/lib/schema";
import { rootMap, toPlain } from "../src/lib/ydoc";

/**
 * 把目前的行程放進新的 Yjs 文件再編碼，不直接傳送原本的文件：
 * 原本的文件還有變更紀錄（log，包括成員的名稱和已刪除的項目）和編輯的歷史。
 * 只包括行程格式裡的欄位，值都是純資料，所以讀出來的行程和原本的相同。
 * 成員的收款方式：沒有加密的一律去掉；密文只給唯讀連結（sealed），不給 AI。
 */
export function encodeCurrentTrip(doc: Y.Doc, { sealed = false } = {}): Uint8Array {
    const plain = toPlain(doc) as Record<string, unknown>;
    if (Array.isArray(plain.members)) {
        plain.members = plain.members.map((m) => {
            if (!m || typeof m !== "object") return m;
            const { payment: _text, paymentEnc, ...rest } = m as Record<string, unknown>;
            return sealed && paymentEnc !== undefined ? { ...rest, paymentEnc } : rest;
        });
    }
    const copy = new Y.Doc();
    const root = rootMap(copy);
    copy.transact(() => {
        for (const key of Object.keys(TripDoc.shape)) if (key in plain) root.set(key, plain[key]);
    });
    return Y.encodeStateAsUpdate(copy);
}
