// 唯讀的密鑰：瀏覽器和伺服器（worker/key.ts）用同一份計算。

/** key 和 id 用的字元。剛好 32 個，所以每個 byte 取餘數後，每個字元的機率相同 */
export const encodeToken = (bytes: Uint8Array): string => Array.from(bytes, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");

/**
 * 從可編輯的密鑰計算唯讀的密鑰，所以同一個可編輯連結永遠得到同一個唯讀連結。HMAC 是單向的，不能從唯讀的密鑰反推。
 * 不要修改計算方式，否則同一個旅程會得到不同的唯讀連結，已經加密的收款方式也讀不出來。
 */
export async function viewSecretOf(id: string, editSecret: string): Promise<string> {
    const text = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", text.encode(editSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = await crypto.subtle.sign("HMAC", key, text.encode(`trip-view-key:v1:${id}`));
    return encodeToken(new Uint8Array(mac).slice(0, 20));
}
