// /trip/connect/ 授權頁輔助函式與 API 呼叫的單元測試
import { describe, expect, it, vi } from "vitest";
import {
    consentErrorMessage,
    fetchConsentInfo,
    isSafeRedirect,
    lookupTripByKey,
    parseTripKeyInput,
    submitConsentDecision,
    tripGrantErrorMessage,
} from "../src/lib/connect";

const TRIP_ID = "osaka0000000";
const SECRET = "editsecret1234567890";
const KEY = `${TRIP_ID}.${SECRET}`;

const VALID_INFO = {
    handle: "handle-1",
    client: { name: "Claude", domain: "claude.ai" },
    redirect: { host: "claude.ai", local: false },
    scope: ["trip:read", "offline_access"],
};

describe("parseTripKeyInput", () => {
    it("接受純 key、完整共用連結與網址編碼格式", () => {
        expect(parseTripKeyInput(`  ${KEY}  `)).toEqual({ id: TRIP_ID, secret: SECRET, key: KEY });
        expect(parseTripKeyInput(`https://tool.actcfx.net/trip/#/k/${KEY}`)).toEqual({
            id: TRIP_ID,
            secret: SECRET,
            key: KEY,
        });
        expect(parseTripKeyInput(`https://tool.actcfx.net/trip/#/k/${KEY}/extra?foo=1#bar`)).toEqual({
            id: TRIP_ID,
            secret: SECRET,
            key: KEY,
        });
        expect(parseTripKeyInput(`https://tool.actcfx.net/trip/#/k/${TRIP_ID}%2E${SECRET}`)).toEqual({
            id: TRIP_ID,
            secret: SECRET,
            key: KEY,
        });
    });

    it("拒絕空白、無效 id、太短密鑰與錯誤格式，且不會在壞編碼時拋錯", () => {
        expect(parseTripKeyInput("")).toBeUndefined();
        expect(parseTripKeyInput("   ")).toBeUndefined();
        expect(parseTripKeyInput(`${TRIP_ID}.short`)).toBeUndefined();
        expect(parseTripKeyInput(`short.${SECRET}`)).toBeUndefined();
        expect(parseTripKeyInput(`OSAKA0000000.${SECRET}`)).toBeUndefined();
        expect(parseTripKeyInput(`${"a".repeat(33)}.${SECRET}`)).toBeUndefined();
        expect(parseTripKeyInput(`https://tool.actcfx.net/trip/#/k/%E0%A4%A`)).toBeUndefined();
        expect(parseTripKeyInput(`no-dot-here`)).toBeUndefined();
    });
});

describe("isSafeRedirect", () => {
    it("只允許 http 與 https 網址", () => {
        expect(isSafeRedirect("https://app.example.com/callback?code=1")).toBe(true);
        expect(isSafeRedirect("http://127.0.0.1:54321/callback")).toBe(true);
        expect(isSafeRedirect("javascript:alert(1)")).toBe(false);
        expect(isSafeRedirect("data:text/html,hi")).toBe(false);
        expect(isSafeRedirect("not a url")).toBe(false);
        expect(isSafeRedirect("")).toBe(false);
    });
});

describe("fetchConsentInfo", () => {
    it("200 且格式正確時回傳授權資訊，並帶上 accept、credentials 與 no-store", async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => Response.json(VALID_INFO, { status: 200 }));
        const res = await fetchConsentInfo("?response_type=code&client_id=x", fetchMock);
        expect(res).toEqual({ ok: true, info: VALID_INFO });
        expect(fetchMock).toHaveBeenCalledWith("/trip/api/oauth/authorize?response_type=code&client_id=x", {
            headers: { accept: "application/json" },
            credentials: "same-origin",
            cache: "no-store",
        });
    });

    it("200 但內容缺欄位時視為 server_error", async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ handle: "h" }, { status: 200 }));
        const res = await fetchConsentInfo("?a=1", fetchMock);
        expect(res).toEqual({ ok: false, status: 200, error: "server_error" });
    });

    it("400 錯誤時保留 error 與 redirect", async () => {
        const fetchMock = vi.fn<typeof fetch>(async () =>
            Response.json({ error: "invalid_target", redirect: "https://app.example.com/cb?error=invalid_target" }, { status: 400 }),
        );
        const res = await fetchConsentInfo("?a=1", fetchMock);
        expect(res).toEqual({
            ok: false,
            status: 400,
            error: "invalid_target",
            redirect: "https://app.example.com/cb?error=invalid_target",
        });
    });

    it("網路錯誤時回傳 network_error", async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => {
            throw new Error("offline");
        });
        expect(await fetchConsentInfo("?a=1", fetchMock)).toEqual({ ok: false, status: 0, error: "network_error" });
    });
});

describe("submitConsentDecision", () => {
    it("同意與拒絕成功時回傳 redirect", async () => {
        const fetchMock = vi.fn<typeof fetch>(async () =>
            Response.json({ redirect: "https://app.example.com/callback?code=abc" }, { status: 200 }),
        );
        const approve = await submitConsentDecision({ handle: "handle-1", approve: true, keys: [KEY] }, fetchMock);
        expect(approve).toEqual({ ok: true, redirect: "https://app.example.com/callback?code=abc" });
        expect(fetchMock).toHaveBeenCalledWith("/trip/api/oauth/authorize", {
            method: "POST",
            headers: { "content-type": "application/json" },
            credentials: "same-origin",
            cache: "no-store",
            body: JSON.stringify({ handle: "handle-1", approve: true, keys: [KEY] }),
        });

        const deny = await submitConsentDecision({ handle: "handle-1", approve: false }, fetchMock);
        expect(deny).toEqual({ ok: true, redirect: "https://app.example.com/callback?code=abc" });

        const withTrips = await submitConsentDecision(
            { handle: "handle-1", approve: true, trips: [{ key: KEY, perm: "write" }] },
            fetchMock,
        );
        expect(withTrips).toEqual({ ok: true, redirect: "https://app.example.com/callback?code=abc" });
        expect(fetchMock).toHaveBeenLastCalledWith("/trip/api/oauth/authorize", {
            method: "POST",
            headers: { "content-type": "application/json" },
            credentials: "same-origin",
            cache: "no-store",
            body: JSON.stringify({ handle: "handle-1", approve: true, trips: [{ key: KEY, perm: "write" }] }),
        });
    });

    it("403、409、503 帶完整授權資訊與問題行程清單時回傳 retry: true 與新 handle", async () => {
        for (const [status, error] of [
            [403, "invalid_trip"],
            [409, "too_many_grants"],
            [503, "temporarily_unavailable"],
        ] as const) {
            const fetchMock = vi.fn<typeof fetch>(async () =>
                Response.json({ ...VALID_INFO, handle: `fresh-${status}`, error, trips: [TRIP_ID] }, { status }),
            );
            const res = await submitConsentDecision({ handle: "old", approve: true, keys: [KEY] }, fetchMock);
            expect(res).toEqual({
                ok: false,
                retry: true,
                status,
                error,
                trips: [TRIP_ID],
                ...VALID_INFO,
                handle: `fresh-${status}`,
            });
        }
    });

    it("缺少 handle/trips 的 403、429 與 400 回傳 retry: false", async () => {
        const badOrigin = vi.fn<typeof fetch>(async () => Response.json({ error: "bad_origin" }, { status: 403 }));
        expect(await submitConsentDecision({ handle: "h", approve: false }, badOrigin)).toEqual({
            ok: false,
            retry: false,
            status: 403,
            error: "bad_origin",
        });

        const limited = vi.fn<typeof fetch>(async () => Response.json({ error: "too_many_requests" }, { status: 429 }));
        expect(await submitConsentDecision({ handle: "h", approve: false }, limited)).toEqual({
            ok: false,
            retry: false,
            status: 429,
            error: "too_many_requests",
        });

        const badReq = vi.fn<typeof fetch>(async () =>
            Response.json({ error: "invalid_request", redirect: "https://app.example.com/cb?error=invalid_request" }, { status: 400 }),
        );
        expect(await submitConsentDecision({ handle: "h", approve: false }, badReq)).toEqual({
            ok: false,
            retry: false,
            status: 400,
            error: "invalid_request",
            redirect: "https://app.example.com/cb?error=invalid_request",
        });
    });
});

describe("lookupTripByKey", () => {
    it("合法編輯或唯讀連結會用 x-trip-key header 查詢，且不把密鑰放在網址中", async () => {
        for (const role of ["edit", "view"] as const) {
            const calls: { url: string; init?: RequestInit }[] = [];
            const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
                const url = String(input);
                calls.push({ url, init });
                if (url.endsWith("/info")) {
                    return Response.json({ title: "大阪五日遊", start: "2027-03-01", end: "2027-03-05" });
                }
                return Response.json({ role });
            });
            const res = await lookupTripByKey(`https://tool.actcfx.net/trip/#/k/${KEY}`, fetchMock);
            expect(res).toEqual({
                ok: true,
                trip: { id: TRIP_ID, key: KEY, title: "大阪五日遊", start: "2027-03-01", end: "2027-03-05", role },
            });
            expect(calls.map((c) => c.url)).toEqual([`/trip/api/room/${TRIP_ID}`, `/trip/api/room/${TRIP_ID}/info`]);
            for (const call of calls) {
                expect(call.url).not.toContain(SECRET);
                expect(call.init).toEqual({ headers: { "x-trip-key": SECRET }, cache: "no-store" });
            }
        }
    });

    it("格式不正確時不呼叫 fetch", async () => {
        const fetchMock = vi.fn<typeof fetch>();
        const res = await lookupTripByKey("bad-input", fetchMock);
        expect(res).toEqual({
            ok: false,
            error: "格式不正確，請貼上包含 #/k/... 的共用連結或 <tripId>.<secret>",
        });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("403、404、500 與網路錯誤會回傳對應訊息", async () => {
        for (const status of [403, 404]) {
            const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ error: "invalid" }, { status }));
            expect(await lookupTripByKey(KEY, fetchMock)).toEqual({ ok: false, error: "連結無效或已失效" });
        }
        const errRes = vi.fn<typeof fetch>(async () => Response.json({ error: "boom" }, { status: 500 }));
        expect(await lookupTripByKey(KEY, errRes)).toEqual({ ok: false, error: "目前無法驗證這份行程，請稍後再試" });

        const offline = vi.fn<typeof fetch>(async () => {
            throw new Error("network down");
        });
        expect(await lookupTripByKey(KEY, offline)).toEqual({ ok: false, error: "目前無法驗證這份行程，請稍後再試" });
    });
});

describe("錯誤訊息轉換", () => {
    it("回傳繁體中文訊息，未知代碼有預設提示", () => {
        expect(consentErrorMessage("invalid_request")).toContain("過期");
        expect(consentErrorMessage("too_many_requests")).toContain("一分鐘");
        expect(consentErrorMessage("unknown_code")).toContain("重新發起連接");

        expect(tripGrantErrorMessage("invalid_trip")).toContain("無效或已失效");
        expect(tripGrantErrorMessage("write_requires_edit")).toContain("唯讀連結");
        expect(tripGrantErrorMessage("too_many_grants")).toContain("上限 20 個");
        expect(tripGrantErrorMessage("temporarily_unavailable")).toContain("暫時無法連線");
        expect(tripGrantErrorMessage("other")).toContain("無法建立授權");
        expect(consentErrorMessage("write_requires_edit")).toContain("唯讀連結");
    });
});
