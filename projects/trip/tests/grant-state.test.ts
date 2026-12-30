// AI 的讀取授權可以拿到的內容：只有目前的行程，沒有變更紀錄和已刪除的項目；MCP 的工具讀到的結果和原本的文件相同
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { designSampleDoc } from "../src/design/docAdapter";
import { addItem, readDoc, removeItem } from "../src/lib/ops";
import { withoutPayments } from "../src/lib/payment";
import { sampleTrip } from "../src/lib/sample";
import type { TripDoc } from "../src/lib/schema";
import { toYaml } from "../src/lib/yaml";
import { importPlain, logArray, rootMap } from "../src/lib/ydoc";
import { encodeCurrentTrip } from "../worker/grant-state";
import { dayDetail, poolList, tripSummary } from "../worker/mcp";

const decode = (bytes: Uint8Array) => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, bytes);
    return doc;
};
/** 全部的工具對同一份行程的輸出 */
const outputs = (doc: Y.Doc) => {
    const trip = readDoc(doc);
    return { full: toYaml(trip), summary: tripSummary(trip), days: trip.days.map((_, i) => dayDetail(trip, i)), pool: poolList(trip) };
};
const from = (data: TripDoc) => {
    const doc = new Y.Doc();
    importPlain(doc, data);
    return doc;
};

describe("AI 的讀取授權拿到的內容", () => {
    it("沒有變更紀錄、成員的操作和已刪除的項目", () => {
        const doc = from(sampleTrip());
        const date = readDoc(doc).days[0].date;
        const id = addItem(doc, "紀錄的成員", date, { title: "刪除的秘密行程" });
        removeItem(doc, "紀錄的成員", date, id);
        const raw = Buffer.from(Y.encodeStateAsUpdate(doc));
        const sent = Buffer.from(encodeCurrentTrip(doc));
        expect(logArray(doc).length).toBeGreaterThan(0);
        for (const text of ["刪除的秘密行程", "紀錄的成員"]) {
            expect(raw.includes(text)).toBe(true);
            expect(sent.includes(text)).toBe(false);
        }
        const copy = decode(sent);
        expect([...copy.share.keys()]).toEqual(["trip"]);
        expect(outputs(copy)).toEqual(outputs(doc));
    });

    it("MCP 的工具讀到的結果相同", () => {
        for (const data of [sampleTrip(), designSampleDoc()]) {
            const doc = from(data);
            expect(outputs(decode(encodeCurrentTrip(doc)))).toEqual(outputs(doc));
        }
    });

    it("不包括行程格式以外的欄位和其他資料；空的或格式錯誤的行程也可以讀取", () => {
        const doc = from(sampleTrip());
        rootMap(doc).set("draft", "其他欄位");
        doc.getMap("other").set("x", "其他資料");
        const sent = Buffer.from(encodeCurrentTrip(doc));
        for (const text of ["draft", "其他欄位", "其他資料"]) expect(sent.includes(text)).toBe(false);

        expect(readDoc(decode(encodeCurrentTrip(new Y.Doc())))).toEqual(readDoc(new Y.Doc()));
        const broken = from(withoutPayments(sampleTrip()));
        rootMap(broken).set("pool", [null, "x"]);
        expect(readDoc(decode(encodeCurrentTrip(broken)))).toEqual(readDoc(broken));
    });
});
