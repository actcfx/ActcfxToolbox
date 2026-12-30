<script lang="ts">
    import { underWhite } from "@toolbox/shared/ui";
    import { memberColor } from "../../lib/members";
    import type { Member } from "../../lib/schema";
    import { memberName, moneyParts, type SettlementResult } from "../../lib/split";
    import { costFlow, flowLayout, type FlowBand, type FlowSpot } from "../../design/costFlow";
    import Money from "./Money.svelte";
    import Person from "./Person.svelte";

    // 每個人的花費（電腦的報表）：左邊是付款的人（包含還錢），右邊是花費的人，線的粗細是金額，顏色是付款的人。一個幣別一張圖，幣別寫在外層的標題。
    //   淺色的線是付自己的；深色的線是幫別人付、還沒拿回來的，和欠錢還錢的金額相同，還清後就沒有。
    //   收到的錢比付出的多的人不在左邊，這些錢還要還，所以加在右邊的直條（比較淺的一段），標籤多一行「已收到」。
    //   點人打開詳細；滑過線、用觸控點線，或用鍵盤移到線上時，顯示這條線的文字，其他的線變淡。報讀軟體讀同樣的文字清單。
    //   small：一次有好幾張圖時，比較矮
    let { members, group, small = false, onopen }: { members: Member[]; group: SettlementResult; small?: boolean; onopen: (member: string) => void } = $props();

    // 標籤的高度：名稱和金額各一行，加上按鈕上下的留白（和 --line-s、--space-1 相同）
    const LINE = 20, LABEL = LINE * 2 + 8, GAP = 12;
    const flow = $derived(costFlow(group));
    const map = $derived(flowLayout(flow, { bars: small ? 120 : 200, label: LABEL, line: LINE, gap: GAP }));

    const color = (id: string) => underWhite(memberColor(members, id));
    const money = (amount: number) => moneyParts(amount, group.currency).number;
    const text = (b: FlowBand) => {
        const from = memberName(members, b.from), to = memberName(members, b.to);
        if (b.kind === "own") return `${from} 付自己的 ${money(b.amount)}`;
        return b.kind === "lent" ? `${from} 幫 ${to} 付 ${money(b.amount)}` : `${to} 欠 ${from} ${money(b.amount)}`;
    };
    const path = (l: { y1: number; y2: number; h: number }) =>
        `M0 ${l.y1}C50 ${l.y1} 50 ${l.y2} 100 ${l.y2}V${l.y2 + l.h}C50 ${l.y2 + l.h} 50 ${l.y1 + l.h} 0 ${l.y1 + l.h}Z`;

    let picked = $state("");
    const shown = $derived(map.lines.find((l) => l.key === picked));
    const leave = (key: string) => void (picked === key && (picked = ""));
</script>

<!-- 觸控點線以後，點其他地方關閉 -->
<svelte:window onpointerdown={(e) => picked && !(e.target instanceof SVGPathElement) && (picked = "")} />

{#snippet people(title: string, spots: FlowSpot[])}
    <div class="side">
        <span class="head">{title}</span>
        <ul style:height="{map.height}px">
            {#each spots as s (s.member)}
                <li style:top="{s.top}px" style:height="{s.height}px">
                    <button type="button" onclick={() => onopen(s.member)}>
                        <span class="who"><Person {members} id={s.member} /></span>
                        <span><Money amount={s.amount} currency={group.currency} plain /></span>
                        {#if s.received}<span>已收到 <Money amount={s.received} currency={group.currency} plain /></span>{/if}
                    </button>
                </li>
            {/each}
        </ul>
        <!-- 標籤的位置是絕對的，欄寬由看不見的金額決定；名稱用省略號，不撐開 -->
        <div class="size" aria-hidden="true">{#each spots as s (s.member)}<span>{money(s.amount)}</span>{#if s.received}<span>已收到 {money(s.received)}</span>{/if}{/each}</div>
    </div>
{/snippet}

{#if flow.bands.length || flow.spenders.length}
    <div class="flow">
        {@render people("付款", map.left)}
        <div class="draw" style:height="{map.height}px">
            <svg viewBox="0 0 100 {map.height}" preserveAspectRatio="none" aria-hidden="true">
                {#each map.lines as l (l.key)}
                    <path
                        role="presentation"
                        d={path(l)}
                        fill={color(l.from)}
                        class:own={l.kind === "own"}
                        class:dim={shown && shown.key !== l.key}
                        onpointerenter={() => (picked = l.key)}
                        onpointerleave={(e) => e.pointerType === "mouse" && leave(l.key)}
                    />
                {/each}
            </svg>
            {#each map.left as s (s.member)}<span class="node" style:top="{s.y}px" style:height="{s.h}px" style:background={color(s.member)}></span>{/each}
            {#each map.right as s (s.member)}
                <span class="node end" style:top="{s.y}px" style:height="{s.h}px" style:background={color(s.member)}>{#if s.more}<span class="more" style:height="{s.more}px"></span>{/if}</span>
            {/each}
            <ul class="facts" aria-label="付款和花費">
                {#each map.lines as l (l.key)}
                    <!-- 用鍵盤也能看每一條線的文字 -->
                    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                    <li tabindex="0" onfocus={() => (picked = l.key)} onblur={() => leave(l.key)}>{text(l)}</li>
                {/each}
            </ul>
            {#if shown}<span class="tip" aria-hidden="true" style:top="{(shown.y1 + shown.y2 + shown.h) / 2}px">{text(shown)}</span>{/if}
        </div>
        {@render people("花費", map.right)}
    </div>
{:else}
    <p>沒有花費</p>
{/if}

<style>
    .flow {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: var(--space-2);
        align-items: end;
        color: var(--ink2);
        font-size: var(--text-s);
        line-height: var(--line-s);
        font-variant-numeric: tabular-nums;
    }
    .side {
        position: relative;
        min-width: calc(var(--space-16) + var(--space-5));
    }
    .head {
        display: block;
        margin-bottom: var(--space-2);
    }
    ul {
        position: relative;
        margin: 0;
        padding: 0;
        list-style: none;
    }
    .side li {
        position: absolute;
        inset-inline: 0;
        display: flex;
        align-items: center;
    }
    /* 滑過的底色從文字的左邊多一點開始，文字仍然和標題對齊 */
    button {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
        margin: 0 0 0 calc(var(--space-1) * -1);
        padding: var(--space-1);
        border: 0;
        border-radius: var(--radius-s);
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        white-space: nowrap;
        cursor: pointer;
        transition: background-color calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    @media (hover: hover) {
        button:hover {
            background: var(--ghost-hover);
        }
    }
    button:active {
        background: var(--ghost-press);
    }
    button:focus-visible {
        outline: 2px solid var(--ink);
        outline-offset: -2px;
    }
    .who {
        display: flex;
        color: var(--ink);
        font-weight: var(--bold);
    }
    .size {
        height: 0;
        padding-right: var(--space-1);
        overflow: hidden;
        visibility: hidden;
        white-space: nowrap;
        font-kerning: none;
    }
    .size span {
        display: block;
    }
    .draw {
        position: relative;
    }
    /* 線從直條的裡面開始，兩者之間沒有空隙 */
    svg {
        position: absolute;
        inset: 0 3px;
        width: calc(100% - 6px);
        height: 100%;
        overflow: visible;
    }
    path {
        opacity: 0.68;
        transition: opacity calc(0.15s * var(--motion-scale, 1)) var(--ease-smooth-out);
    }
    .own {
        opacity: var(--if-light, 0.22) var(--if-dark, 0.3);
    }
    .dim {
        opacity: 0.1;
    }
    .node {
        position: absolute;
        left: 0;
        width: 6px;
        border-radius: var(--radius-xs);
        overflow: hidden;
    }
    .end {
        left: auto;
        right: 0;
    }
    .more {
        position: absolute;
        inset: auto 0 0;
        background: color-mix(in srgb, var(--panel) 60%, transparent);
    }
    .facts {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
    }
    .tip {
        position: absolute;
        left: 50%;
        z-index: 1;
        width: max-content;
        max-width: calc(100% + var(--space-16) * 2);
        box-sizing: border-box;
        padding: var(--space-1) var(--space-2);
        border-radius: var(--radius-s);
        background: var(--chip-on);
        box-shadow: var(--pop-shadow);
        color: var(--ink);
        overflow-wrap: anywhere;
        translate: -50% -50%;
        pointer-events: none;
    }
    p {
        margin: 0;
        color: var(--ink2);
    }
</style>
