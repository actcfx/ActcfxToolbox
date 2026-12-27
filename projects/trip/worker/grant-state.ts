// AI 的讀取授權可以拿到的內容：只有目前的行程。
import * as Y from "yjs";
import { TripDoc } from "../src/lib/schema";
import { rootMap, toPlain } from "../src/lib/ydoc";

/**
 * 把目前的行程放進新的 Yjs 文件再編碼，不直接傳送原本的文件：
 * 原本的文件還有變更紀錄（log，包括成員的名稱和已刪除的項目）和編輯的歷史。
 * 只包括行程格式裡的欄位，值都是純資料，所以讀出來的行程和原本的相同。
 */
export function encodeCurrentTrip(doc: Y.Doc): Uint8Array {
    const plain = toPlain(doc) as Record<string, unknown>;
    const copy = new Y.Doc();
    const root = rootMap(copy);
    copy.transact(() => {
        for (const key of Object.keys(TripDoc.shape)) if (key in plain) root.set(key, plain[key]);
    });
    return Y.encodeStateAsUpdate(copy);
}
