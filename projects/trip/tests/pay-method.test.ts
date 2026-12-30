// 還錢方式：只有固定的選項，不記帳號；舊的紀錄沒有，也讀得到比較新的版本寫的內容
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { designSampleDoc } from "../src/design/docAdapter";
import { addTransfer, AUTO_ORIGIN, readDoc, setTransferMethod } from "../src/lib/ops";
import { jsonSchema, PayMethod, type Transfer } from "../src/lib/schema";
import { PAY_METHOD_LABEL } from "../src/lib/split";
import { createUndoManager } from "../src/lib/undo";
import { parseYaml, toYaml } from "../src/lib/yaml";
import { importPlain, logArray, nested, rootMap } from "../src/lib/ydoc";
import { applyTripMutation, MutateRequest } from "../worker/mutate";

const base = { from: "m2", to: "m1", amount: 100, currency: "TWD" };
function make(paid: unknown[]) {
    const y = new Y.Doc();
    const doc = designSampleDoc();
    importPlain(y, { ...doc, settlement: { ...doc.settlement, paid: paid as Transfer[] } }, AUTO_ORIGIN);
    return y;
}
const methods = (y: Y.Doc) => readDoc(y).settlement.paid.map((t) => t.method);
const lastLog = (y: Y.Doc) => logArray(y).toArray().at(-1)?.summary;

describe("還錢方式", () => {
    it("每一個選項都有名稱", () => {
        expect(PayMethod.options.map((m) => PAY_METHOD_LABEL[m])).toEqual(["現金", "轉帳", "行動支付", "其他"]);
    });

    it("新增時可以不填；修改和清除只改這一筆，有變更紀錄，也可以復原", () => {
        const y = make([]);
        addTransfer(y, "我", base, "還錢");
        addTransfer(y, "我", { ...base, method: "cash" }, "還錢");
        expect(methods(y)).toEqual([undefined, "cash"]);
        const undo = createUndoManager(y);
        const [a, b] = readDoc(y).settlement.paid.map((t) => t.id!);
        setTransferMethod(y, "我", a, "transfer", "還錢方式改成轉帳");
        expect(methods(y)).toEqual(["transfer", "cash"]);
        expect(lastLog(y)).toBe("還錢方式改成轉帳");
        undo.stopCapturing();
        setTransferMethod(y, "我", b, null, "清除還錢方式");
        expect(methods(y)).toEqual(["transfer", undefined]);
        expect(rootMap(y).toJSON().settlement.paid[1]).not.toHaveProperty("method");
        undo.undo();
        expect(methods(y)).toEqual(["transfer", "cash"]);
        undo.undo();
        expect(methods(y)).toEqual([undefined, "cash"]);
    });

    it("舊的紀錄沒有 id，用順序找；找不到或沒有改變時不寫入", () => {
        const y = make([{ ...base }, { ...base, amount: 200 }, { ...base, id: "t" }]);
        setTransferMethod(y, "我", "#1", "mobile");
        expect(methods(y)).toEqual([undefined, "mobile", undefined]);
        const logs = logArray(y).length;
        for (const [key, method] of [["#1", "mobile"], ["#2", "cash"], ["none", "cash"], ["t", null]] as const) setTransferMethod(y, "我", key, method);
        expect(methods(y)).toEqual([undefined, "mobile", undefined]);
        expect(logArray(y).length).toBe(logs);
    });

    it("不認得的方式當成沒有填寫，其他內容照常讀取，文件裡的內容不變", () => {
        const y = make([{ ...base, id: "t", method: "cash" }]);
        const s = nested(rootMap(y), "settlement");
        s.set("paid", [{ ...base, id: "new", method: "crypto" }, { ...base, id: "t", method: "cash" }]);
        // 有預設值的欄位仍然補上，表示整份行程通過檢查
        rootMap(y).delete("pool");
        const doc = readDoc(y);
        expect(doc.settlement.paid.map((t) => [t.id, t.method])).toEqual([["new", undefined], ["t", "cash"]]);
        expect(doc.pool).toEqual([]);
        expect(doc.schemaVersion).toBe(2);
        setTransferMethod(y, "我", "t", "other");
        expect(rootMap(y).toJSON().settlement.paid.map((t: { method: string }) => t.method)).toEqual(["crypto", "other"]);
    });

    it("匯出和匯入 YAML 時保留；不對的內容說明可以寫什麼；JSON Schema 列出選項", () => {
        const text = toYaml(readDoc(make([{ ...base, id: "t", method: "mobile" }])));
        const back = parseYaml(text);
        expect(back.ok && back.doc.settlement.paid[0].method).toBe("mobile");
        const bad = parseYaml(text.replace("method: mobile", "method: 街口"));
        expect(!bad.ok && bad.errors).toMatchObject([{ path: "settlement.paid.0.method", message: expect.stringContaining("transfer（轉帳）") }]);
        expect(JSON.stringify(jsonSchema())).toContain('"enum":["cash","transfer","mobile","other"]');
    });

    it("AI 工具：新增時可以填，也可以修改和清除；不對的內容和找不到的紀錄有清楚的錯誤", () => {
        const y = make([]);
        const run = (more: object) => applyTripMutation(y, "AI", MutateRequest.parse({ command: { kind: "manage_expenses_and_members", ...more } }));
        run({ addTransfers: [{ ...base, method: "transfer" }] });
        expect(methods(y)).toEqual(["transfer"]);
        const id = readDoc(y).settlement.paid[0].id!;
        run({ updateTransfers: [{ id, patch: { method: "cash" } }] });
        expect(methods(y)).toEqual(["cash"]);
        run({ updateTransfers: [{ id, patch: { method: null } }] });
        expect(methods(y)).toEqual([undefined]);
        expect(() => run({ updateTransfers: [{ id: "none", patch: { method: "cash" } }] })).toThrow("找不到還錢紀錄：none");
        expect(() => run({ addTransfers: [{ ...base, method: "信用卡" }] })).toThrow("還錢方式只能是 cash（現金）");
        expect(() => run({ updateTransfers: [{ id, patch: { amount: 5 } }] })).toThrow();
    });
});
