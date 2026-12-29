// 行程的 key（<tripId>.<secret>）、哪裡可以直接使用它，和行程的 Durable Object
import { getServerByName } from "partyserver";

export const ID_RE = /^[a-z0-9]{10,32}$/;

/** "<tripId>.<secret>" → [tripId, secret] */
export function splitKey(key: string | null | undefined): [string, string] | undefined {
    if (!key) return undefined;
    const i = key.indexOf(".");
    if (i < 0) return undefined;
    const id = key.slice(0, i);
    const secret = key.slice(i + 1);
    return ID_RE.test(id) && secret.length >= 16 ? [id, secret] : undefined;
}

/** key 和 id 用的字元。剛好 32 個，所以每個 byte 取餘數後，每個字元的機率相同 */
export const encodeToken = (bytes: Uint8Array): string => Array.from(bytes, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");

/**
 * 從可編輯的密鑰計算唯讀的密鑰，所以同一個可編輯連結永遠得到同一個唯讀連結。HMAC 是單向的，不能從唯讀的密鑰反推。
 * 不要修改計算方式，否則同一個旅程會得到不同的唯讀連結。
 */
export async function viewSecretOf(id: string, editSecret: string): Promise<string> {
    const text = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", text.encode(editSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = await crypto.subtle.sign("HMAC", key, text.encode(`trip-view-key:v1:${id}`));
    return encodeToken(new Uint8Array(mac).slice(0, 20));
}

/** 只有本機的開發伺服器可以直接用 key */
export function isLocalHost(hostname: string): boolean {
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export async function room(env: Env, id: string) {
    return getServerByName(env.TripRoom, id);
}

/** 直接問一個行程的 TripRoom。key 和密鑰放在 header，不放在網址裡 */
export async function askRoom(env: Env, id: string, path: string, headers: Record<string, string>, init: RequestInit = {}): Promise<Response> {
    const stub = await room(env, id);
    return stub.fetch(new Request(`https://room${path}`, { ...init, headers }));
}
