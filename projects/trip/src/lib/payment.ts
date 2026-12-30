// 成員的收款方式。只存在這台裝置的旅程用 payment（原本的文字）；共用的旅程只用 paymentEnc（密文），不寫 payment。
// 加密的金鑰從唯讀的密鑰計算，所以可編輯和唯讀的連結都讀得到。金鑰和解開的文字只留在記憶體，不儲存、不寫進 log、不送出。
import type { Member, TripDoc } from "./schema";
import { viewSecretOf } from "./viewSecret";

const PREFIX = "enc:v1:";
const IV_BYTES = 12;
const utf8 = new TextEncoder();

/** 畫面用的收款方式。loading 正在解密；failed 讀不到，但是可以重新填寫；locked 讀不到，這台裝置也不能加密 */
export interface PaymentView {
    text: string;
    /** 從密文解開的。只存在這台裝置的旅程沒有加密 */
    sealed?: boolean;
    state?: "loading" | "failed" | "locked";
}

/** 行程的 key，以及加密時要一起驗證的旅程 id */
export interface PaymentKey {
    tripId: string;
    key: CryptoKey;
}

/** http 的網頁沒有 crypto.subtle（localhost 除外） */
export const canEncrypt = (): boolean => !!globalThis.crypto?.subtle;

/** 從共用的 key（<tripId>.<secret>）計算加密的金鑰。可以編輯的裝置自己算出唯讀的密鑰，所以離線也能用 */
export async function paymentKeyOf(tripKey: string, role: "edit" | "view"): Promise<PaymentKey> {
    const [tripId, secret] = tripKey.split(".");
    const view = role === "edit" ? await viewSecretOf(tripId, secret) : secret;
    const base = await crypto.subtle.importKey("raw", utf8.encode(view), "HKDF", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: utf8.encode("trip-payment:v1"), info: utf8.encode(`trip-payment-key:v1:${tripId}`) },
        base,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
    );
    return { tripId, key };
}

/** 密文綁定旅程和成員，搬到別的成員或旅程就解不開 */
const params = (tripId: string, memberId: string, iv: Uint8Array<ArrayBuffer>) => ({ name: "AES-GCM", iv, additionalData: utf8.encode(`trip-payment:v1:${tripId}:${memberId}`) });

export async function encryptPayment({ tripId, key }: PaymentKey, memberId: string, text: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const body = new Uint8Array(await crypto.subtle.encrypt(params(tripId, memberId, iv), key, utf8.encode(text)));
    const base64 = btoa(String.fromCharCode(...iv, ...body));
    return PREFIX + base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** 格式不對、內容損壞或金鑰不同時丟出錯誤 */
export async function decryptPayment({ tripId, key }: PaymentKey, memberId: string, stored: string): Promise<string> {
    if (!stored.startsWith(PREFIX)) throw new Error("unknown payment format");
    const raw = atob(stored.slice(PREFIX.length).replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    const body = await crypto.subtle.decrypt(params(tripId, memberId, bytes.slice(0, IV_BYTES)), key, bytes.slice(IV_BYTES));
    return new TextDecoder().decode(body);
}

/** 去掉成員的收款方式，密文也去掉：給 AI 工具、匯出的檔案和行程的版本號使用 */
export function withoutPayments(doc: TripDoc): TripDoc {
    return { ...doc, members: doc.members.map(({ payment: _text, paymentEnc: _enc, ...m }) => m) };
}

/** 匯入時一律保留原本的收款方式：匯出的檔案沒有這個欄位，檔案裡寫的也不使用 */
export function keepPayments(next: TripDoc, current: TripDoc): TripDoc {
    const known = new Map(current.members.map((m) => [m.id, m]));
    const kept = (id: string): Pick<Member, "payment" | "paymentEnc"> => {
        const { payment, paymentEnc } = known.get(id) ?? {};
        return { ...(payment ? { payment } : {}), ...(paymentEnc ? { paymentEnc } : {}) };
    };
    return { ...next, members: withoutPayments(next).members.map((m) => ({ ...m, ...kept(m.id) })) };
}
