// AI 寫入引擎（worker/mutate.ts）：涵蓋全部 9 種寫入指令、保護規則、刪除清單與單筆合併變更紀錄
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { designSampleDoc } from "../src/design/docAdapter";
import { readDoc } from "../src/lib/ops";
import { importPlain, logArray } from "../src/lib/ydoc";
import { applyTripMutation, docRev, dryRunMutation, MutateError, MutateRequest } from "../worker/mutate";

function makeDoc() {
    const y = new Y.Doc();
    importPlain(y, designSampleDoc());
    return y;
}

function run(y: Y.Doc, raw: unknown) {
    const req = MutateRequest.parse(raw);
    const before = Y.encodeStateAsUpdate(y);
    dryRunMutation(before, "Claude（AI）", req);
    return applyTripMutation(y, "Claude（AI）", req);
}

describe("AI 批次寫入與保護規則", () => {
    it("支援景點池、每日項目新增、修改與單筆合併變更紀錄", () => {
        const y = makeDoc();
        const poolRes = run(y, {
            command: {
                kind: "add_to_pool",
                entries: [
                    { name: "備用咖啡店", notes: "下午休息", category: "food" },
                    { place: { name: "新宿御苑", category: "sight", duration: 90 }, priority: "want" },
                ],
            },
        });
        expect(poolRes.created.pool).toHaveLength(2);
        expect(poolRes.created.places).toHaveLength(1);
        expect(logArray(y).length).toBe(1);
        expect(logArray(y).get(0).who).toBe("Claude（AI）");

        const [coffeeId, shinjukuPoolId] = poolRes.created.pool!;
        const addRes = run(y, {
            summary: "排入第二天",
            command: {
                kind: "add_items",
                items: [
                    { day: "D2", fromPoolId: shinjukuPoolId, notes: "記得帶野餐墊" },
                    { day: 2, title: "澀谷散策", duration: 60 },
                ],
            },
        });
        expect(addRes.created.items).toHaveLength(2);
        expect(addRes.deletions).toEqual(["景點池「新宿御苑」"]);
        expect(readDoc(y).pool.some((p) => p.id === shinjukuPoolId)).toBe(false);
        expect(logArray(y).length).toBe(2);
        expect(logArray(y).get(1).summary).toBe("排入第二天");

        const updRes = run(y, {
            command: {
                kind: "update_items",
                items: [{ id: addRes.created.items![1], patch: { title: "澀谷夜遊", notes: null } }],
                pool: [{ id: coffeeId, patch: { notes: "改去這家", priority: "maybe" } }],
            },
        });
        expect(updRes.affectedDays).toEqual(["2027-03-02"]);
        expect(readDoc(y).days[1].items.find((i) => i.id === addRes.created.items![1])?.title).toBe("澀谷夜遊");
        expect(readDoc(y).pool.find((p) => p.id === coffeeId)?.priority).toBe("maybe");
    });

    it("支援移動、景點池互移、整日與景點池重排及互換備案", () => {
        const y = makeDoc();
        const doc = readDoc(y);
        const day2Items = doc.days[1].items;
        const firstNormal = day2Items.find((i) => !i.booked && !i.flight && !i.kind)!;
        const backupItem = doc.days.flatMap((d) => d.items.map((it) => ({ date: d.date, it }))).find((x) => x.it.backups?.length);

        const moveRes = run(y, {
            command: {
                kind: "move_items",
                moves: [
                    { action: "item_to_pool", id: firstNormal.id, fromDay: "2027-03-02" },
                    { action: "reorder_pool", ids: doc.pool.map((p) => p.id).reverse() },
                ],
            },
        });
        expect(moveRes.created.pool).toHaveLength(1);
        expect(readDoc(y).days[1].items.some((i) => i.id === firstNormal.id)).toBe(false);

        const poolBack = run(y, {
            command: {
                kind: "move_items",
                moves: [{ action: "pool_to_day", poolId: moveRes.created.pool![0], toDay: "2027-03-03", duration: 75 }],
            },
        });
        expect(poolBack.created.items).toHaveLength(1);
        const movedId = poolBack.created.items![0];
        expect(readDoc(y).days[2].items.find((i) => i.id === movedId)?.duration).toBe(75);

        run(y, {
            command: {
                kind: "move_items",
                moves: [{ action: "move_item", id: movedId, toDay: "2027-03-02", toIndex: 0 }],
            },
        });
        expect(readDoc(y).days[1].items[0].id).toBe(movedId);

        run(y, {
            command: {
                kind: "move_items",
                moves: [{ action: "reorder_day", day: "2027-03-03", ids: readDoc(y).days[2].items.map((i) => i.id) }],
            },
        });

        if (backupItem) {
            run(y, {
                command: {
                    kind: "move_items",
                    moves: [{ action: "swap_backup", id: backupItem.it.id, day: backupItem.date, backupId: backupItem.it.backups![0].id }],
                },
            });
            const afterSwap = readDoc(y).days.find((d) => d.date === backupItem.date)!.items.find((i) => i.id === backupItem.it.id)!;
            expect(afterSwap.title ?? afterSwap.place).not.toBe(backupItem.it.title ?? backupItem.it.place);
        }
    });

    it("booked 與班機項目：非時間修改可直接執行，時間／移動／重排／刪除預設擋下，帶 force 才放行並附提醒", () => {
        const y = makeDoc();
        const doc = readDoc(y);
        const flightDay = doc.days[4];
        const flight = flightDay.items.find((i) => i.flight === "depart")!;
        const booked = doc.days.flatMap((d) => d.items.map((it) => ({ date: d.date, it }))).find((x) => x.it.booked && !x.it.flight)!;

        // 修改備註不需 force
        run(y, {
            command: {
                kind: "update_items",
                items: [{ id: booked.it.id, patch: { notes: "提早 10 分鐘報到" } }],
            },
        });
        expect(readDoc(y).days.find((d) => d.date === booked.date)!.items.find((i) => i.id === booked.it.id)!.notes).toBe("提早 10 分鐘報到");

        // 未帶 force 時拒絕改時間、移動、刪除與移除包含班機的日期
        const blockedCalls: unknown[] = [
            { command: { kind: "update_items", items: [{ id: booked.it.id, patch: { start: "13:00" } }] } },
            { command: { kind: "move_items", moves: [{ action: "move_item", id: flight.id, toDay: "2027-03-04" }] } },
            { command: { kind: "delete_items", items: [{ id: booked.it.id }] } },
            { command: { kind: "update_trip", removeDays: [flightDay.date] } },
        ];
        if (flightDay.items.length > 1) {
            blockedCalls.push({
                command: {
                    kind: "move_items",
                    moves: [{ action: "reorder_day", day: flightDay.date, ids: flightDay.items.map((i) => i.id).reverse() }],
                },
            });
        }
        const beforeSnap = JSON.stringify(readDoc(y));
        for (const call of blockedCalls) {
            expect(() => run(y, call)).toThrowError(MutateError);
            try {
                run(y, call);
            } catch (e) {
                expect((e as MutateError).status).toBe(409);
                expect((e as MutateError).code).toBe("protected");
            }
        }
        expect(JSON.stringify(readDoc(y))).toBe(beforeSnap);

        // 帶 force: true 後允許修改並產生警告提醒
        const forced = run(y, {
            force: true,
            command: {
                kind: "update_items",
                items: [{ id: flight.id, patch: { delay: 20 } }],
            },
        });
        expect(forced.warnings.some((w) => w.includes("force"))).toBe(true);
        expect(readDoc(y).days[4].items.find((i) => i.id === flight.id)?.delay).toBe(20);
    });

    it("一般刪除直接執行並記錄刪除項目供提醒；住宿自動項目與被住宿使用的地點受保護", () => {
        const y = makeDoc();
        const doc = readDoc(y);
        const stay = doc.stays[0];
        const autoItem = doc.days.flatMap((d) => d.items).find((i) => i.kind === "checkin" && i.stay === stay.id)!;
        const poolItem = doc.pool[0];

        expect(() =>
            run(y, {
                command: { kind: "update_items", items: [{ id: autoItem.id, patch: { start: "15:00" } }] },
            }),
        ).toThrowError(/manage_stays_and_bookings/);

        expect(() =>
            run(y, {
                command: { kind: "delete_items", items: [{ id: autoItem.id }] },
            }),
        ).toThrowError(/manage_stays_and_bookings/);

        expect(() =>
            run(y, {
                command: { kind: "manage_places", remove: [stay.place] },
            }),
        ).toThrowError(/住宿/);

        const delRes = run(y, {
            command: { kind: "delete_items", pool: [poolItem.id] },
        });
        expect(delRes.deletions).toHaveLength(1);
        expect(readDoc(y).pool.some((p) => p.id === poolItem.id)).toBe(false);
    });

    it("支援管理行程設定、地點、住宿（自動同步入住退房）、訂單、成員、花費與結算", async () => {
        const y = makeDoc();
        const doc = readDoc(y);
        const beforeRev = await docRev(doc);

        run(y, {
            command: {
                kind: "update_trip",
                trip: { title: "東京更新版", end: "2027-03-06" },
                days: [{ day: "2027-03-06", patch: { title: "多出來的一天" } }],
            },
        });
        expect(readDoc(y).trip.title).toBe("東京更新版");
        expect(readDoc(y).days.some((d) => d.date === "2027-03-06")).toBe(true);
        expect(await docRev(readDoc(y))).not.toBe(beforeRev);

        const placeRes = run(y, {
            command: {
                kind: "manage_places",
                add: [{ name: "品川飯店", category: "hotel" }],
            },
        });
        const hotelId = placeRes.created.places![0];
        run(y, {
            command: {
                kind: "manage_places",
                update: [{ id: hotelId, patch: { notes: "離車站很近" } }],
            },
        });

        const stayRes = run(y, {
            command: {
                kind: "manage_stays_and_bookings",
                addBookings: [{ provider: "官網", orderNo: "B123", price: 20000, currency: "JPY" }],
                addStays: [
                    {
                        place: hotelId,
                        checkIn: { date: "2027-03-05", time: "15:00" },
                        checkOut: { date: "2027-03-06", time: "11:00" },
                    },
                ],
            },
        });
        const stayId = stayRes.created.stays![0];
        const bookingId = stayRes.created.bookings![0];
        expect(readDoc(y).days.find((d) => d.date === "2027-03-05")!.items.some((i) => i.stay === stayId && i.kind === "checkin")).toBe(true);
        expect(readDoc(y).days.find((d) => d.date === "2027-03-06")!.items.some((i) => i.stay === stayId && i.kind === "checkout")).toBe(true);

        const stayDel = run(y, {
            command: {
                kind: "manage_stays_and_bookings",
                removeStays: [stayId],
                removeBookings: [bookingId],
            },
        });
        expect(stayDel.deletions).toHaveLength(2);
        expect(readDoc(y).days.find((d) => d.date === "2027-03-06")!.items.some((i) => i.stay === stayId)).toBe(false);

        const expRes = run(y, {
            command: {
                kind: "manage_expenses_and_members",
                addMembers: [{ name: "小美" }],
                addExpenses: [
                    {
                        title: "晚餐拉麵",
                        amount: 3200,
                        currency: "JPY",
                        split: { mode: "all", members: doc.members.map((m) => m.id) },
                    },
                ],
                settlement: { currency: "TWD", byCurrency: true },
                addTransfers: [{ from: doc.members[0].id, to: doc.members[1].id, amount: 500, currency: "TWD" }],
            },
        });
        expect(expRes.created.members).toHaveLength(1);
        expect(expRes.created.expenses).toHaveLength(1);
        const afterExp = readDoc(y);
        expect(afterExp.settlement.byCurrency).toBe(true);
        expect(afterExp.settlement.paid).toHaveLength(doc.settlement.paid.length + 1);
        const addedTransferId = afterExp.settlement.paid.find((p) => !doc.settlement.paid.some((old) => old.id === p.id))!.id!;

        run(y, {
            command: {
                kind: "manage_expenses_and_members",
                removeExpenses: expRes.created.expenses,
                removeMembers: expRes.created.members,
                removeTransfers: [addedTransferId],
            },
        });
        expect(readDoc(y).expenses.some((e) => e.id === expRes.created.expenses![0])).toBe(false);
        expect(readDoc(y).members.some((m) => m.id === expRes.created.members![0])).toBe(false);
        expect(readDoc(y).settlement.paid).toHaveLength(doc.settlement.paid.length);
    });

    it("格式驗證失敗或找不到 id 時在試跑階段攔截，不會更動原本文件", () => {
        const y = makeDoc();
        const before = JSON.stringify(readDoc(y));
        expect(() =>
            run(y, {
                command: { kind: "update_items", items: [{ id: "missing-id", patch: { notes: "x" } }] },
            }),
        ).toThrowError(MutateError);
        expect(() =>
            run(y, {
                command: { kind: "update_trip", trip: { timezone: "Invalid/Zone" } },
            }),
        ).toThrowError();
        expect(JSON.stringify(readDoc(y))).toBe(before);
    });
});
