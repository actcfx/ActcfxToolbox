<script lang="ts">
    import { Button, IconButton, Tag } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import type { PlaceCandidate, PlaceSearchResponse } from "../../lib/mapsApi";
    import type { Stay, TripDoc } from "../../lib/schema";
    import { onMount } from "svelte";
    import { stayWarnings } from "../../lib/stays";
    import { askDelete } from "../../design/confirmDelete.svelte";
    import { newReminders, tripReminders } from "../../design/stayNotice";
    import {
        stayEmptyDraft,
        stayNightCount,
        stayToDraft,
        type StayDayOption,
        type StayEditorDraft,
        type StayEditorResult,
    } from "../../design/stayPatch";
    import FloatingActions from "./FloatingActions.svelte";
    import StayEditor from "./StayEditor.svelte";

    // 住宿管理面板：顯示所有住宿清單，並提供新增、編輯與刪除飯店功能。未安排的夜晚、日期重疊和退房時間的提醒用通知顯示（onNotice）。
    let {
        phone = false,
        doc,
        days,
        readonly = false,
        onCreate,
        onUpdate,
        onDelete,
        onNotice,
        onPlaceSearch,
        onPlaceResolve,
    }: {
        phone?: boolean;
        doc: TripDoc;
        days: StayDayOption[];
        readonly?: boolean;
        onCreate: (res: StayEditorResult) => void;
        onUpdate: (stayId: string, res: StayEditorResult) => void;
        onDelete: (stayId: string) => void;
        onNotice?: (message: string, remind?: boolean) => void;
        onPlaceSearch?: (query: string) => Promise<PlaceCandidate[] | PlaceSearchResponse>;
        onPlaceResolve?: (input: { url?: string; placeId?: string }) => Promise<PlaceCandidate | null>;
    } = $props();

    type EditState = null | { kind: "create" } | { kind: "edit"; stayId: string };
    let editing = $state<EditState>(null);

    const placeById = $derived(new Map(doc.places.map((p) => [p.id, p])));
    const sortedStays = $derived(
        [...doc.stays].sort((a, b) => a.checkIn.date.localeCompare(b.checkIn.date) || a.checkIn.time.localeCompare(b.checkIn.time)),
    );

    const editDraft = $derived.by((): StayEditorDraft | null => {
        if (!editing || readonly) return null;
        if (editing.kind === "create") {
            return stayEmptyDraft(doc.days, 0);
        }
        const st = doc.stays.find((s) => s.id === editing!.stayId);
        if (!st) return null;
        return stayToDraft(st, placeById.get(st.place));
    });

    function formatDate(iso: string): string {
        const hit = days.find((d) => d.date === iso);
        return hit ? `${hit.n} ${hit.label}` : iso;
    }

    function stayName(st: Stay): string {
        return placeById.get(st.place)?.name || "未命名飯店";
    }

    function stayAddress(st: Stay): string {
        const p = placeById.get(st.place);
        return p?.address?.trim() || p?.info?.find((f) => f.k === "地址" && f.v.trim())?.v.trim() || "";
    }

    function remind(messages: string[]) {
        if (messages.length) onNotice?.(messages.join("\n"), true);
    }
    onMount(() => {
        if (!readonly) remind(tripReminders(doc));
    });

    function create() {
        editing = { kind: "create" };
    }

    function handleSave(res: StayEditorResult) {
        if (!editing) return;
        const cur = editing;
        editing = null;
        remind(
            newReminders(
                () => doc,
                () => (cur.kind === "create" ? onCreate(res) : onUpdate(cur.stayId, res)),
            ),
        );
    }

    function handleDeleteFromEditor() {
        if (!editing || editing.kind !== "edit") return;
        const id = editing.stayId;
        editing = null;
        onDelete(id);
    }
</script>

{#if editDraft && editing}
    {#key editing.kind === "create" ? "stay-new" : `stay-edit:${editing.stayId}`}
        <StayEditor
            {phone}
            draft={editDraft}
            {days}
            onsave={handleSave}
            oncancel={() => (editing = null)}
            ondelete={editing.kind === "edit" ? handleDeleteFromEditor : undefined}
            {onPlaceSearch}
            {onPlaceResolve}
        />
    {/key}
{:else}
    <div class="staysheet" class:phone>
        <div class="listhead">
            <h3>已安排住宿（{sortedStays.length}）</h3>
            {#if !readonly && !phone}<Button size="sm" label="＋ 新增飯店" onclick={create} />{/if}
        </div>

        {#if sortedStays.length === 0}
            <p class="empty">尚未安排任何住宿。</p>
        {:else}
            <div class="items">
                {#each sortedStays as st (st.id)}
                    {@const nights = stayNightCount(st.checkIn.date, st.checkOut.date)}
                    {@const addr = stayAddress(st)}
                    {@const errors = stayWarnings(st).filter((w) => w.kind === "dates")}
                    <div class="staycard">
                        <div class="stayrow">
                            <div class="staymain">
                                <div class="titleline">
                                    <strong>{stayName(st)}</strong>
                                    {#if nights > 0}
                                        <Tag label={`${nights} 晚`} bg="var(--tag-info)" size="sm" />
                                    {/if}
                                    {#if st.luggage?.before}
                                        <Tag label="入住前可寄放" bg="var(--tag-other)" size="sm" />
                                    {/if}
                                    {#if st.luggage?.after}
                                        <Tag label="退房後可寄放" bg="var(--tag-other)" size="sm" />
                                    {/if}
                                </div>
                                <span class="daterange">
                                    {formatDate(st.checkIn.date)} {st.checkIn.time} 入住 → {formatDate(st.checkOut.date)} {st.checkOut.time} 退房
                                </span>
                                {#if st.plannedCheckIn || st.plannedCheckOut}
                                    <span class="meta">
                                        {[
                                            st.plannedCheckIn ? `預計 ${st.plannedCheckIn} 抵達` : "",
                                            st.plannedCheckOut ? `預計 ${st.plannedCheckOut} 退房` : "",
                                        ]
                                            .filter(Boolean)
                                            .join("・")}
                                    </span>
                                {/if}
                                {#if addr}
                                    <span class="meta">{addr}</span>
                                {/if}
                                {#each errors as w (w.kind)}
                                    <span class="warnline">{w.message}</span>
                                {/each}
                            </div>
                            {#if !readonly}
                                <div class="acts bare-ib">
                                    <IconButton
                                        icon={ic.edit}
                                        label={`編輯 ${stayName(st)}`}
                                        size={phone ? "md" : "sm"}
                                        onclick={() => (editing = { kind: "edit", stayId: st.id })}
                                    />
                                    <IconButton
                                        icon={ic.trash}
                                        label={`刪除 ${stayName(st)}`}
                                        size={phone ? "md" : "sm"}
                                        onclick={() => void askDelete(stayName(st), () => onDelete(st.id))}
                                    />
                                </div>
                            {/if}
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </div>
    {#if phone && !readonly}
        <FloatingActions sheet><Button variant="floating" size="lg" label="＋ 新增飯店" onclick={create} /></FloatingActions>
    {/if}
{/if}

<style>
    .staysheet {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        color: var(--ink);
    }
    .listhead {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }
    h3 {
        margin: 0;
        font-size: var(--text-s);
        font-weight: var(--bold);
    }
    .empty {
        margin: var(--space-3) 0;
        text-align: center;
        font-size: var(--text-s);
        color: var(--ink2);
    }
    .items {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }
    .staycard {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3) var(--space-3) var(--space-3) var(--space-3);
        border-radius: var(--radius-m);
        background: var(--card);
    }
    .stayrow {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--space-2);
    }
    .staymain {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
    }
    .titleline {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--space-1);
    }
    .titleline strong {
        font-size: var(--text-s);
    }
    .daterange {
        font-size: var(--text-s);
        color: var(--ink);
        font-variant-numeric: tabular-nums;
    }
    .meta {
        font-size: var(--text-xs);
        color: var(--ink2);
        overflow-wrap: anywhere;
    }
    .warnline {
        font-size: var(--text-xs);
        color: var(--warn);
    }
    .acts {
        flex: none;
        display: flex;
        align-items: center;
        gap: var(--space-1);
    }
</style>
