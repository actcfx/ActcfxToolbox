// 行程的 key（<tripId>.<secret>）、哪裡可以直接使用它，和行程的 Durable Object
import { getServerByName } from "partyserver";

export { encodeToken, viewSecretOf } from "../src/lib/viewSecret";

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
