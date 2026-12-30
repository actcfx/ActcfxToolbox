// 成員的收款方式：儲存、復原、YAML，以及不給 AI 工具
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { designSampleDoc } from "../src/design/docAdapter";
import { aiPrompt } from "../src/lib/ai";
import { keepPayments, withoutPayments } from "../src/lib/payment";
import { importDocYaml, readDoc, updateMember } from "../src/lib/ops";
import { jsonSchema, Member, PAYMENT_MAX } from "../src/lib/schema";
import { createUndoManager } from "../src/lib/undo";
import { diffDocs, parseYaml, toYaml } from "../src/lib/yaml";
import { importPlain, logArray, rootMap } from "../src/lib/ydoc";
import { applyTripMutation, MutateRequest } from "../worker/mutate";

const FAKE = "銀行代碼 000\n帳號 0000-0000-0000";

function make() {
    const y = new Y.Doc();
    importPlain(y, withoutPayments(designSampleDoc()));
    return y;
}
const paymentOf = (y: Y.Doc, id: string) => readDoc(y).members.find((m) => m.id === id)?.payment;

describe("成員的收款方式", () => {
    it("可以不填，可以有好幾行，超過上限時不接受", () => {
        expect(Member.parse({ id: "a", name: "甲" })).toEqual({ id: "a", name: "甲" });
        expect(Member.parse({ id: "a", name: "甲", payment: FAKE }).payment).toBe(FAKE);
        expect(Member.safeParse({ id: "a", name: "甲", payment: "0".repeat(PAYMENT_MAX) }).success).toBe(true);
        expect(Member.safeParse({ id: "a", name: "甲", payment: "0".repeat(PAYMENT_MAX + 1) }).success).toBe(false);
    });

    it("修改、清空和復原；變更紀錄只寫修改了收款方式", () => {
        const y = make();
        const undo = createUndoManager(y);
        updateMember(y, "我", "m1", { payment: FAKE });
        expect(paymentOf(y, "m1")).toBe(FAKE);
        undo.undo();
        expect(paymentOf(y, "m1")).toBeUndefined();
        undo.redo();
        expect(paymentOf(y, "m1")).toBe(FAKE);

        updateMember(y, "我", "m1", { payment: null });
        expect(readDoc(y).members.find((m) => m.id === "m1")).not.toHaveProperty("payment");

        const log = JSON.stringify(logArray(y).toArray());
        expect(log).toContain("修改收款方式");
        expect(log).not.toContain("0000");
        expect(log).not.toContain("銀行");
    });

    it("匯出的檔案沒有收款方式；匯入時保留原本的，檔案裡寫的不使用", () => {
        const y = make();
        updateMember(y, "我", "m1", { payment: FAKE });
        updateMember(y, "我", "m2", { paymentEnc: "enc:v1:AAAA" });
        const doc = readDoc(y);
        const text = toYaml(doc);
        for (const word of ["payment", "0000-0000", "enc:v1"]) expect(text).not.toContain(word);
        expect(JSON.stringify(jsonSchema())).not.toContain("payment");

        const back = parseYaml(text);
        if (!back.ok) throw new Error("無法匯入");
        expect(back.doc).toEqual(withoutPayments(doc));
        expect(keepPayments(back.doc, doc)).toEqual(doc);

        // 檔案裡有寫、成員換了 id 或是新增的成員
        const other = { ...doc, members: [...doc.members, { id: "new", name: "新" }].map((m) => ({ ...m, payment: "現金", paymentEnc: "enc:v1:BBBB" })) };
        expect(keepPayments(other, doc).members).toEqual([...doc.members, { id: "new", name: "新" }]);
        importDocYaml(y, "我", other);
        expect(readDoc(y).members).toEqual([...doc.members, { id: "new", name: "新" }]);
        expect(JSON.stringify(rootMap(y).toJSON())).not.toMatch(/現金|BBBB/);
    });

    it("差異只列出名稱", () => {
        const y = make();
        const before = readDoc(y);
        updateMember(y, "我", "m1", { payment: FAKE });
        updateMember(y, "我", "m2", { paymentEnc: "enc:v1:AAAA" });
        const lines = diffDocs(before, readDoc(y)).map((d) => d.label);
        expect(lines).toHaveLength(2);
        for (const line of lines) expect(line).toMatch(/（收款方式）$/);
        expect(lines.join()).not.toMatch(/0000|enc:|payment/);
    });

    it("複製給 AI 的文字沒有收款方式", () => {
        const y = make();
        updateMember(y, "我", "m1", { payment: FAKE });
        const text = aiPrompt(toYaml(readDoc(y)));
        expect(text).toContain("members:");
        expect(text).not.toContain("0000-0000");
    });

    it("AI 工具不能填收款方式，修改成員時也不會刪掉", () => {
        const y = make();
        updateMember(y, "我", "m1", { payment: FAKE });
        const change = (member: object) => ({ command: { kind: "manage_expenses_and_members", updateMembers: [member] } });
        applyTripMutation(y, "Claude（AI）", MutateRequest.parse(change({ id: "m1", patch: { name: "小華" } })));
        expect(readDoc(y).members.find((m) => m.id === "m1")).toMatchObject({ name: "小華", payment: FAKE });
        expect(MutateRequest.safeParse(change({ id: "m1", patch: { payment: "x" } })).success).toBe(false);
        expect(MutateRequest.safeParse({ command: { kind: "manage_expenses_and_members", addMembers: [{ name: "新", payment: "x" }] } }).success).toBe(false);
        expect(MutateRequest.safeParse(change({ id: "m1", patch: { paymentEnc: "enc:v1:AAAA" } })).success).toBe(false);
        expect(MutateRequest.safeParse({ command: { kind: "manage_expenses_and_members", addMembers: [{ name: "新", paymentEnc: "enc:v1:AAAA" }] } }).success).toBe(false);
    });
});
