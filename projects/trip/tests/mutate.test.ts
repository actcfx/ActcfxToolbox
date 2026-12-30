// AI 寫入引擎（worker/mutate.ts）：涵蓋全部 9 種寫入指令、保護規則、刪除清單與單筆合併變更紀錄
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { designSampleDoc } from "../src/design/docAdapter";
import { readDoc, removePlace } from "../src/lib/ops";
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
        const flight = flightDay.items.find((i) => i.transit?.show === "depart")!;
        const booked = doc.days.flatMap((d) => d.items.map((it) => ({ date: d.date, it }))).find((x) => x.it.booked && !x.it.transit)!;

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

        // transit 也受保護：未帶 force 阻擋，帶 force 才放行
        expect(() =>
            run(y, {
                command: {
                    kind: "update_items",
                    items: [{ id: flight.id, patch: { transit: { mode: "flight", show: "depart", number: "JX805", from: "NRT", fromTerminal: "T2", to: "TPE", toTerminal: "T1" } } }],
                },
            }),
        ).toThrowError(MutateError);
        const forcedInfo = run(y, {
            force: true,
            command: {
                kind: "update_items",
                items: [{ id: flight.id, patch: { transit: { mode: "flight", show: "depart", number: "JX805", from: "NRT", fromTerminal: "T2", to: "TPE", toTerminal: "T1" } } }],
            },
        });
        expect(forcedInfo.warnings.some((w) => w.includes("force"))).toBe(true);
        expect(readDoc(y).days[4].items.find((i) => i.id === flight.id)?.transit?.number).toBe("JX805");

        // add_items 支援只帶 transit（省略 title / placeId / place），也支援鐵道欄位與 fromPlace / toPlace
        const flAdd = run(y, {
            command: {
                kind: "add_items",
                items: [{ day: "D1", transit: { mode: "flight", show: "arrive", number: "JL098", from: "TSA", fromTerminal: "T1", to: "HND", toTerminal: "T3" }, start: "13:00" }],
            },
        });
        const flId = flAdd.created.items![0];
        const createdFl = readDoc(y).days[0].items.find((i) => i.id === flId)!;
        expect(createdFl.transit).toEqual({ mode: "flight", show: "arrive", number: "JL098", from: "TSA", fromTerminal: "T1", to: "HND", toTerminal: "T3" });
        expect(createdFl.title).toBeUndefined();
        expect(createdFl.place).toBeUndefined();

        // 驗證 fromPlace / toPlace 必須存在於 places，且 removePlace 會清除參考
        expect(() =>
            run(y, {
                command: {
                    kind: "add_items",
                    items: [{ day: "D2", transit: { mode: "shinkansen", show: "both", line: "東海道新幹線", from: "東京站", to: "京都站", fromPlace: "missing_p" } }],
                },
            }),
        ).toThrowError(MutateError);

        const railAdd = run(y, {
            command: {
                kind: "add_items",
                items: [{ day: "D2", transit: { mode: "shinkansen", show: "both", line: "東海道新幹線", trainType: "のぞみ", number: "25", car: "7", seat: "12E", from: "東京站", to: "京都站", fromPlace: "p_ueno", toPlace: "p_ameyoko" } }],
            },
        });
        const railId = railAdd.created.items![0];
        expect(readDoc(y).days[1].items.find((i) => i.id === railId)?.transit).toMatchObject({
            mode: "shinkansen",
            car: "7",
            seat: "12E",
            fromPlace: "p_ueno",
            toPlace: "p_ameyoko",
        });

        // removePlace 清除 transit.fromPlace / toPlace 參考
        removePlace(y, "tester", "p_ueno");
        expect(readDoc(y).days[1].items.find((i) => i.id === railId)?.transit?.fromPlace).toBeUndefined();
        expect(readDoc(y).days[1].items.find((i) => i.id === railId)?.transit?.toPlace).toBe("p_ameyoko");

        // 沒有 title/place 的班機被保護擋下時，訊息顯示轉換後的機場名稱
        try {
            run(y, { command: { kind: "delete_items", items: [{ id: flId }] } });
            throw new Error("should have thrown");
        } catch (e) {
            expect(e).toBeInstanceOf(MutateError);
            expect((e as MutateError).message).toContain("羽田機場第 3 航廈");
        }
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

    it("manage_expenses_and_members 更換已有匯率的結算幣別時同步換算匯率與帳目，缺匯率時拋出 400 且不更動文件", () => {
        const y = makeDoc();
        run(y, {
            command: {
                kind: "manage_expenses_and_members",
                settlement: { currency: "JPY" },
            },
        });
        const converted = readDoc(y);
        expect(converted.settlement.currency).toBe("JPY");
        expect("JPY" in converted.trip.rates).toBe(false);
        expect(converted.trip.rates.TWD).toBeCloseTo(1 / 0.21, 10);
        expect(converted.trip.rates.USD).toBeCloseTo(32.1 / 0.21, 10);
        expect(converted.expenses.find((e) => e.id === "e5")?.settledAmount).toBeUndefined();
        expect(converted.expenses.find((e) => e.id === "e6")?.rate).toBeCloseTo(32.5 / 0.21, 10);

        const before = JSON.stringify(readDoc(y));
        try {
            run(y, {
                command: {
                    kind: "manage_expenses_and_members",
                    settlement: { currency: "EUR" },
                },
            });
            throw new Error("should have thrown");
        } catch (e) {
            expect(e).toBeInstanceOf(MutateError);
            expect((e as MutateError).status).toBe(400);
            expect((e as MutateError).code).toBe("bad_request");
        }
        expect(JSON.stringify(readDoc(y))).toBe(before);
    });

    it("manage_expenses_and_members 支援時間與店名，省略 title 時以 shop 取代，皆空時拒絕", () => {
        const y = makeDoc();
        const doc = readDoc(y);
        const res = run(y, {
            command: {
                kind: "manage_expenses_and_members",
                addExpenses: [
                    {
                        title: "壽喜燒",
                        amount: 12000,
                        currency: "JPY",
                        split: { mode: "all", members: doc.members.map((m) => m.id) },
                        day: "2027-03-01",
                        time: "19:30",
                        shop: "淺草今半",
                    },
                    {
                        amount: 1500,
                        currency: "JPY",
                        split: { mode: "all", members: doc.members.map((m) => m.id) },
                        shop: "一蘭拉麵",
                    },
                ],
            },
        });
        const [id1, id2] = res.created.expenses!;
        const afterAdd = readDoc(y);
        expect(afterAdd.expenses.find((e) => e.id === id1)).toMatchObject({ title: "壽喜燒", time: "19:30", shop: "淺草今半" });
        expect(afterAdd.expenses.find((e) => e.id === id2)).toMatchObject({ title: "一蘭拉麵", shop: "一蘭拉麵" });

        run(y, {
            command: {
                kind: "manage_expenses_and_members",
                replaceExpenses: [
                    {
                        id: id1,
                        amount: 12000,
                        currency: "JPY",
                        split: { mode: "all", members: doc.members.map((m) => m.id) },
                        day: "2027-03-01",
                        time: "25:30",
                        shop: "今半別館",
                    },
                ],
            },
        });
        expect(readDoc(y).expenses.find((e) => e.id === id1)).toMatchObject({ title: "今半別館", time: "25:30", shop: "今半別館" });

        const before = JSON.stringify(readDoc(y));
        expect(() =>
            run(y, {
                command: {
                    kind: "manage_expenses_and_members",
                    addExpenses: [
                        {
                            amount: 500,
                            currency: "JPY",
                            split: { mode: "all", members: doc.members.map((m) => m.id) },
                        },
                    ],
                },
            }),
        ).toThrowError(MutateError);
        expect(JSON.stringify(readDoc(y))).toBe(before);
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
