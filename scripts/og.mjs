// npm run og —— 產生連結預覽圖（Open Graph，1200×630）
// public/og/site.png：首頁深色空物件示意圖（404 也用這張；僅在頂欄保留網站圖示與網站名稱）
// public/og/trip.png：旅攜歸深色空物件示意圖（僅在頂欄保留網站圖示與標題「旅攜歸」）
// 兩張示意圖的圖示都用 assets/favicon.svg（為小尺寸放大狐頭的版本，28px 時比較好認）
// public/og/<slug>.png：其他 projects/<slug>/ 頁面實拍（需要密碼的專案不拍，用首頁的圖）
// 截圖時會將字體覆寫為 PingFang TC（Linux 退回 Noto Sans CJK TC）避免缺字混排；網站本體維持 M PLUS 2。
// 流程：npm run build（入口網站和全部專案）→ 在本機開預覽伺服器 → 用 Chromium 截圖。
// 需要 Playwright 的 Chromium：第一次先跑 npx playwright install chromium
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { preview } from "astro";
import { chromium } from "playwright";
import { root, listProjects } from "./projects.mjs";

const outDir = join(root, "public", "og");
const port = 4329;
const OG_FONT = '"PingFang TC", -apple-system, BlinkMacSystemFont, "Noto Sans CJK TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
const OG_JA_FONT = '"Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans CJK JP", sans-serif';

const shots = [{ name: "site", path: "/" }, ...listProjects().filter((p) => !p.meta.private).map((p) => ({ name: p.slug, path: `/${p.slug}/` }))];

function escapeHtml(text) {
    return String(text)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function renderTripSchematicHtml({ title, iconSvg, tokensHref }) {
    const cleanIcon = iconSvg.replace(/<title[^>]*>[\s\S]*?<\/title>/, "");
    const safeTitle = escapeHtml(title);
    return `<!doctype html>
<html lang="zh-Hant" data-theme="dark">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=1200, initial-scale=1" />
    <title>${safeTitle}</title>
    <link rel="stylesheet" href="${tokensHref}" />
    <style>
        :root {
            --font: ${OG_FONT};
        }
        /* 示意圖的圓角是一般的圓弧，不用 tokens.css 的 superellipse，圓點才會是圓的 */
        *, *::before, *::after {
            box-sizing: border-box;
            corner-shape: round;
        }
        html, body {
            margin: 0;
            padding: 0;
            width: 1200px;
            height: 630px;
            overflow: hidden;
            background: var(--bg);
            color: var(--ink);
            font-family: ${OG_FONT};
        }
        .app {
            width: 1200px;
            height: 630px;
            padding: 12px;
            display: flex;
            flex-direction: column;
            gap: 12px;
            overflow: hidden;
            background: var(--bg);
        }
        .bar {
            display: block;
            height: 8px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.16);
            flex: none;
        }
        .bar.strong {
            background: rgba(245, 245, 247, 0.72);
            height: 10px;
        }
        .bar.mid {
            background: rgba(245, 245, 247, 0.44);
        }
        .bar.dim {
            background: rgba(245, 245, 247, 0.22);
        }
        .bar.soft {
            background: rgba(245, 245, 247, 0.13);
            height: 7px;
        }
        .bar.blue {
            background: var(--accent-text);
        }
        .bar.blue-dim {
            background: rgba(139, 164, 218, 0.72);
        }
        .bar.dark {
            background: rgba(29, 29, 31, 0.72);
            height: 7px;
        }
        .dot {
            display: block;
            border-radius: 50%;
            flex: none;
        }
        .pill {
            display: inline-block;
            height: 16px;
            border-radius: 999px;
            flex: none;
        }
        .cta {
            height: 30px;
            padding: 0 12px;
            border-radius: 10px;
            background: var(--accent);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            flex: none;
        }
        .plus {
            position: relative;
            width: 10px;
            height: 10px;
            flex: none;
        }
        .plus::before,
        .plus::after {
            content: "";
            position: absolute;
            background: var(--accent-ink);
            border-radius: 1px;
        }
        .plus::before {
            left: 0;
            right: 0;
            top: 4px;
            height: 2px;
        }
        .plus::after {
            top: 0;
            bottom: 0;
            left: 4px;
            width: 2px;
        }

        /* 頂欄（唯一保留圖示與標題文字）：尺寸和電腦的 TopBar、NavBar 相同 */
        .top {
            height: 52px;
            flex: none;
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
            align-items: center;
            gap: 16px;
            padding: 0 8px;
            border-radius: 16px;
            background: var(--panel);
        }
        .top-left,
        .top-right {
            display: flex;
            align-items: center;
            gap: 4px;
            min-width: 0;
        }
        .top-right {
            justify-content: flex-end;
        }
        .brand {
            display: flex;
            align-items: center;
            gap: 8px;
            flex: none;
        }
        .brand-icon {
            width: 28px;
            height: 28px;
            display: block;
            flex: none;
        }
        .brand-icon svg {
            width: 100%;
            height: 100%;
            display: block;
        }
        .brand h1 {
            margin: 0;
            font-size: 18px;
            font-weight: var(--bold);
            line-height: 24px;
            color: var(--ink);
            white-space: nowrap;
        }
        .presence {
            display: flex;
            align-items: center;
            gap: 4px;
            margin-left: 4px;
            padding: 4px;
        }
        .sync-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: var(--ok);
            flex: none;
        }
        .av {
            width: 20px;
            height: 20px;
            border-radius: 50%;
            flex: none;
        }
        .nav {
            display: flex;
            align-items: center;
            gap: 2px;
            border-radius: 8px;
            background: var(--sub);
        }
        .nav-tab {
            height: 36px;
            padding: 0 12px;
            border-radius: 8px;
            display: flex;
            align-items: center;
            gap: 4px;
        }
        .nav-tab.on {
            background: var(--chip-on);
        }
        .nav-sq {
            width: 14px;
            height: 14px;
            margin: 1px;
            border-radius: 3px;
            background: rgba(245, 245, 247, 0.24);
            flex: none;
        }
        .nav-tab.on .nav-sq {
            background: var(--ink);
        }
        .ib {
            width: 36px;
            height: 36px;
            display: flex;
            align-items: center;
            justify-content: center;
            flex: none;
        }
        .ib-dot {
            width: 14px;
            height: 14px;
            border-radius: 50%;
            border: 2px solid rgba(245, 245, 247, 0.42);
        }
        .ib-back {
            width: 10px;
            height: 10px;
            margin-left: 5px;
            border: solid rgba(245, 245, 247, 0.72);
            border-width: 0 0 2px 2px;
            transform: rotate(45deg);
        }
        .share-cta {
            width: 72px;
            height: 36px;
            margin-left: 4px;
            border-radius: 8px;
        }

        /* 主版面：景點池 | 分隔線 | 行程與地圖 */
        .main {
            flex: 1;
            min-height: 0;
            display: flex;
        }
        .pool {
            width: 256px;
            flex: none;
            display: flex;
            flex-direction: column;
            gap: 10px;
            padding: 14px 12px;
            border-radius: 14px;
            background: var(--panel);
            overflow: hidden;
        }
        .pool-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            height: 28px;
        }
        .pool-title {
            display: flex;
            align-items: center;
            gap: 7px;
        }
        .search {
            height: 32px;
            padding: 0 11px;
            border-radius: 10px;
            background: var(--sub);
            display: flex;
            align-items: center;
            gap: 8px;
            flex: none;
        }
        .search-ring {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            border: 1.8px solid rgba(245, 245, 247, 0.34);
            flex: none;
        }
        .filters {
            display: flex;
            align-items: center;
            gap: 5px;
            flex-wrap: nowrap;
            overflow: hidden;
            flex: none;
        }
        .fchip {
            height: 22px;
            border-radius: 999px;
            flex: none;
        }
        .pool-list {
            display: flex;
            flex-direction: column;
            gap: 10px;
            min-height: 0;
        }
        .pcard {
            display: flex;
            flex-direction: column;
            gap: 8px;
            padding: 12px 12px 11px;
            border-radius: 12px;
            background: var(--fill);
            box-shadow: var(--card-shadow);
            flex: none;
        }
        .pcard-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }
        .pcard-tags {
            display: flex;
            align-items: center;
            gap: 4px;
            flex: none;
        }
        .pcard-meta {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .splitter {
            width: 12px;
            flex: none;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .splitter-grip {
            width: 3px;
            height: 34px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.12);
        }

        .trip {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            border-radius: 14px;
            background: var(--panel);
            overflow: hidden;
        }
        .dates {
            height: 48px;
            flex: none;
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 0 12px;
            border-bottom: 1px solid var(--sep);
        }
        .dchip {
            height: 30px;
            padding: 0 12px;
            border-radius: 999px;
            background: var(--sub);
            display: inline-flex;
            align-items: center;
            gap: 6px;
            flex: none;
        }
        .dchip.on {
            background: var(--chip-on);
            box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
        }
        .dsep {
            width: 1px;
            height: 20px;
            background: var(--sep);
            flex: none;
        }

        .daygrid {
            flex: 1;
            min-height: 0;
            display: grid;
            grid-template-columns: minmax(0, 1fr) 368px;
        }
        .timeline {
            min-width: 0;
            min-height: 0;
            display: flex;
            flex-direction: column;
            padding: 16px 22px 12px;
            overflow: hidden;
        }
        .dayhead {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 14px;
            flex: none;
        }
        .dayhead-left {
            display: flex;
            flex-direction: column;
            gap: 9px;
        }
        .dayhead-title {
            display: flex;
            align-items: center;
            gap: 9px;
        }
        .dayhead-meta {
            display: flex;
            align-items: center;
            gap: 14px;
        }
        .meta-pair {
            display: flex;
            align-items: center;
            gap: 5px;
        }

        .tlist {
            display: flex;
            flex-direction: column;
            min-height: 0;
        }
        .travel {
            height: 26px;
            margin-left: 26px;
            padding-left: 16px;
            border-left: 2px dotted var(--sep);
            display: flex;
            align-items: center;
            gap: 6px;
            flex: none;
        }
        .travel.pinned {
            border-left-color: rgba(139, 164, 218, 0.55);
        }
        .tgroup {
            border-radius: 12px;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            gap: 2px;
            box-shadow: var(--card-shadow);
            flex: none;
        }
        .trow {
            display: flex;
            align-items: center;
            gap: 14px;
            padding: 11px 14px;
            background: var(--fill);
        }
        .trow.anchor {
            background: var(--sec-soft);
            padding: 11px 14px;
        }
        .trow.sub {
            padding: 9px 14px;
        }
        .trow.tall {
            padding: 12px 14px;
            align-items: flex-start;
        }
        .timecol {
            width: 48px;
            flex: none;
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding-top: 2px;
        }
        .timecol.center {
            padding-top: 0;
            align-items: flex-start;
        }
        .anchor-badge {
            width: 18px;
            height: 18px;
            border-radius: 6px;
            background: rgba(170, 196, 252, 0.25);
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .anchor-sq {
            width: 8px;
            height: 8px;
            border-radius: 2px;
            background: var(--sec-text);
        }
        .bodycol {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 7px;
        }
        .body-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }
        .body-meta {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        /* 右側地圖欄 */
        .mappane {
            position: relative;
            background: var(--map-bg);
            border-left: 1px solid var(--sep);
            overflow: hidden;
        }
        .mapsvg {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            display: block;
        }
        .map-tool {
            position: absolute;
            left: 12px;
            top: 12px;
            height: 30px;
            padding: 0 11px;
            border-radius: 10px;
            background: rgba(44, 44, 46, 0.92);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
            display: flex;
            align-items: center;
            gap: 7px;
        }
        .list-ic {
            display: flex;
            flex-direction: column;
            gap: 2.5px;
        }
        .list-ic span {
            display: block;
            width: 11px;
            height: 1.6px;
            border-radius: 1px;
            background: rgba(245, 245, 247, 0.72);
        }
        .map-nav {
            position: absolute;
            right: 12px;
            top: 12px;
            height: 30px;
            padding: 0 11px;
            border-radius: 10px;
            background: var(--accent);
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
            display: flex;
            align-items: center;
            gap: 6px;
        }
    </style>
</head>
<body>
    <div class="app">
        <header class="top">
            <div class="top-left">
                <span class="ib" aria-hidden="true"><span class="ib-back"></span></span>
                <div class="brand">
                    <span class="brand-icon" aria-hidden="true">${cleanIcon}</span>
                    <h1>${safeTitle}</h1>
                </div>
                <div class="presence" aria-hidden="true">
                    <span class="sync-dot"></span>
                    <span class="av" style="background: #6aa7c9;"></span>
                    <span class="av" style="background: #d9a441;"></span>
                    <span class="av" style="background: #8e82c4;"></span>
                </div>
            </div>
            <div class="nav" aria-hidden="true">
                <div class="nav-tab on">
                    <span class="nav-sq"></span>
                    <span class="bar mid" style="width: 30px; height: 8px;"></span>
                </div>
                <div class="nav-tab">
                    <span class="nav-sq"></span>
                    <span class="bar dim" style="width: 30px; height: 8px;"></span>
                </div>
                <div class="nav-tab">
                    <span class="nav-sq"></span>
                    <span class="bar dim" style="width: 30px; height: 8px;"></span>
                </div>
            </div>
            <div class="top-right" aria-hidden="true">
                <span class="ib"><span class="ib-dot"></span></span>
                <span class="ib"><span class="ib-dot"></span></span>
                <span class="ib"><span class="ib-dot"></span></span>
                <div class="cta share-cta">
                    <span class="dot" style="width: 10px; height: 10px; background: rgba(29, 29, 31, 0.72);"></span>
                    <span class="bar dark" style="width: 28px;"></span>
                </div>
            </div>
        </header>

        <div class="main">
            <aside class="pool" aria-hidden="true">
                <div class="pool-head">
                    <div class="pool-title">
                        <span class="bar strong" style="width: 48px;"></span>
                        <span class="bar dim" style="width: 16px;"></span>
                    </div>
                    <div class="cta" style="height: 26px; padding: 0 9px; border-radius: 8px;">
                        <span class="plus"></span>
                        <span class="bar dark" style="width: 32px; height: 6px;"></span>
                    </div>
                </div>

                <div class="search">
                    <span class="search-ring"></span>
                    <span class="bar soft" style="width: 96px;"></span>
                </div>

                <div class="filters">
                    <span class="fchip" style="width: 32px; background: color-mix(in srgb, var(--accent) 34%, var(--fill));"></span>
                    <span class="fchip" style="width: 36px; background: var(--tag-sight);"></span>
                    <span class="fchip" style="width: 36px; background: var(--tag-food);"></span>
                    <span class="fchip" style="width: 34px; background: var(--tag-shop);"></span>
                    <span class="fchip" style="width: 34px; background: var(--tag-must);"></span>
                    <span class="fchip" style="width: 34px; background: var(--tag-want);"></span>
                </div>

                <div class="pool-list">
                    <div class="pcard">
                        <div class="pcard-top">
                            <span class="bar strong" style="width: 112px; height: 9px;"></span>
                            <div class="pcard-tags">
                                <span class="pill" style="width: 34px; background: var(--tag-sight);"></span>
                            </div>
                        </div>
                        <div class="pcard-meta">
                            <span class="bar soft" style="width: 68px;"></span>
                            <span class="bar soft" style="width: 42px;"></span>
                        </div>
                    </div>

                    <div class="pcard">
                        <div class="pcard-top">
                            <span class="bar strong" style="width: 94px; height: 9px;"></span>
                            <div class="pcard-tags">
                                <span class="pill" style="width: 32px; background: var(--tag-food);"></span>
                                <span class="pill" style="width: 28px; background: var(--tag-must);"></span>
                            </div>
                        </div>
                        <div class="pcard-meta">
                            <span class="bar soft" style="width: 84px;"></span>
                        </div>
                    </div>

                    <div class="pcard">
                        <div class="pcard-top">
                            <span class="bar strong" style="width: 126px; height: 9px;"></span>
                            <div class="pcard-tags">
                                <span class="pill" style="width: 34px; background: var(--tag-shop);"></span>
                            </div>
                        </div>
                        <div class="pcard-meta">
                            <span class="bar soft" style="width: 56px;"></span>
                            <span class="bar soft" style="width: 48px;"></span>
                        </div>
                    </div>

                    <div class="pcard">
                        <div class="pcard-top">
                            <span class="bar strong" style="width: 86px; height: 9px;"></span>
                            <div class="pcard-tags">
                                <span class="pill" style="width: 34px; background: var(--tag-want);"></span>
                            </div>
                        </div>
                        <div class="pcard-meta">
                            <span class="bar soft" style="width: 74px;"></span>
                        </div>
                    </div>

                    <div class="pcard">
                        <div class="pcard-top">
                            <span class="bar strong" style="width: 104px; height: 9px;"></span>
                            <div class="pcard-tags">
                                <span class="pill" style="width: 34px; background: var(--tag-other);"></span>
                            </div>
                        </div>
                        <div class="pcard-meta">
                            <span class="bar soft" style="width: 62px;"></span>
                        </div>
                    </div>
                </div>
            </aside>

            <div class="splitter" aria-hidden="true">
                <span class="splitter-grip"></span>
            </div>

            <section class="trip" aria-hidden="true">
                <div class="dates">
                    <span class="dchip"><span class="bar dim" style="width: 28px; height: 7px;"></span></span>
                    <span class="dsep"></span>
                    <span class="dchip on">
                        <span class="bar blue-dim" style="width: 16px; height: 7px;"></span>
                        <span class="bar mid" style="width: 34px; height: 7px;"></span>
                    </span>
                    <span class="dchip">
                        <span class="bar dim" style="width: 16px; height: 7px;"></span>
                        <span class="bar soft" style="width: 34px;"></span>
                    </span>
                    <span class="dchip">
                        <span class="bar dim" style="width: 16px; height: 7px;"></span>
                        <span class="bar soft" style="width: 38px;"></span>
                    </span>
                    <span class="dchip">
                        <span class="bar dim" style="width: 16px; height: 7px;"></span>
                        <span class="bar soft" style="width: 30px;"></span>
                    </span>
                    <span class="dchip">
                        <span class="bar dim" style="width: 16px; height: 7px;"></span>
                        <span class="bar soft" style="width: 34px;"></span>
                    </span>
                </div>

                <div class="daygrid">
                    <div class="timeline">
                        <div class="dayhead">
                            <div class="dayhead-left">
                                <div class="dayhead-title">
                                    <span class="bar blue" style="width: 28px; height: 14px;"></span>
                                    <span class="bar strong" style="width: 122px; height: 14px;"></span>
                                </div>
                                <div class="dayhead-meta">
                                    <span class="meta-pair"><span class="dot" style="width: 7px; height: 7px; background: rgba(245, 245, 247, 0.25);"></span><span class="bar soft" style="width: 44px;"></span></span>
                                    <span class="meta-pair"><span class="dot" style="width: 7px; height: 7px; background: rgba(245, 245, 247, 0.25);"></span><span class="bar soft" style="width: 36px;"></span></span>
                                    <span class="meta-pair"><span class="dot" style="width: 7px; height: 7px; background: rgba(245, 245, 247, 0.25);"></span><span class="bar soft" style="width: 52px;"></span></span>
                                </div>
                            </div>
                            <div class="cta" style="height: 28px; padding: 0 11px; border-radius: 9px;">
                                <span class="plus"></span>
                                <span class="bar dark" style="width: 38px; height: 6px;"></span>
                            </div>
                        </div>

                        <div class="tlist">
                            <!-- 飯店出發 -->
                            <div class="tgroup">
                                <div class="trow anchor">
                                    <div class="timecol center">
                                        <span class="anchor-badge"><span class="anchor-sq"></span></span>
                                    </div>
                                    <div class="bodycol">
                                        <div class="body-top">
                                            <span class="bar" style="width: 126px; height: 9px; background: rgba(170, 196, 252, 0.66);"></span>
                                            <span class="bar" style="width: 34px; height: 7px; background: rgba(170, 196, 252, 0.34);"></span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- 交通 1 -->
                            <div class="travel">
                                <span class="dot" style="width: 8px; height: 8px; background: rgba(161, 161, 166, 0.52);"></span>
                                <span class="bar soft" style="width: 6px; height: 3px; background: rgba(161, 161, 166, 0.32);"></span>
                                <span class="dot" style="width: 8px; height: 8px; background: rgba(161, 161, 166, 0.52);"></span>
                                <span class="bar soft" style="width: 48px;"></span>
                            </div>

                            <!-- 景點主列 ＋ 子行程 -->
                            <div class="tgroup">
                                <div class="trow tall">
                                    <div class="timecol">
                                        <span class="bar mid" style="width: 36px; height: 7px;"></span>
                                        <span class="bar soft" style="width: 30px; height: 6px;"></span>
                                    </div>
                                    <div class="bodycol">
                                        <div class="body-top">
                                            <span class="bar strong" style="width: 164px; height: 10px;"></span>
                                            <span class="pill" style="width: 38px; background: var(--tag-sight);"></span>
                                        </div>
                                        <div class="body-meta">
                                            <span class="bar soft" style="width: 72px;"></span>
                                            <span class="bar soft" style="width: 54px;"></span>
                                        </div>
                                    </div>
                                </div>
                                <div class="trow sub">
                                    <div class="timecol"></div>
                                    <div class="bodycol">
                                        <div class="body-top">
                                            <span class="bar mid" style="width: 118px; height: 8px;"></span>
                                            <span class="pill" style="width: 34px; background: var(--tag-info);"></span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- 交通 2（手動藍色） -->
                            <div class="travel pinned">
                                <span class="dot" style="width: 8px; height: 8px; background: var(--accent-text);"></span>
                                <span class="bar blue-dim" style="width: 56px; height: 7px;"></span>
                            </div>

                            <!-- 已預約美食 -->
                            <div class="tgroup">
                                <div class="trow tall">
                                    <div class="timecol">
                                        <span class="bar blue" style="width: 38px; height: 7px;"></span>
                                        <span class="bar soft" style="width: 30px; height: 6px;"></span>
                                    </div>
                                    <div class="bodycol">
                                        <div class="body-top">
                                            <span class="bar strong" style="width: 142px; height: 10px;"></span>
                                            <div class="pcard-tags">
                                                <span class="pill" style="width: 34px; background: var(--tag-food);"></span>
                                                <span class="pill" style="width: 36px; background: var(--tag-booked);"></span>
                                            </div>
                                        </div>
                                        <div class="body-meta">
                                            <span class="bar soft" style="width: 92px;"></span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- 交通 3 -->
                            <div class="travel">
                                <span class="dot" style="width: 8px; height: 8px; background: rgba(161, 161, 166, 0.52);"></span>
                                <span class="bar soft" style="width: 44px;"></span>
                            </div>

                            <!-- 購物 -->
                            <div class="tgroup">
                                <div class="trow tall">
                                    <div class="timecol">
                                        <span class="bar mid" style="width: 36px; height: 7px;"></span>
                                        <span class="bar soft" style="width: 30px; height: 6px;"></span>
                                    </div>
                                    <div class="bodycol">
                                        <div class="body-top">
                                            <span class="bar strong" style="width: 152px; height: 10px;"></span>
                                            <span class="pill" style="width: 38px; background: var(--tag-shop);"></span>
                                        </div>
                                        <div class="body-meta">
                                            <span class="bar soft" style="width: 64px;"></span>
                                            <span class="bar soft" style="width: 44px;"></span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- 交通 4 -->
                            <div class="travel">
                                <span class="dot" style="width: 8px; height: 8px; background: rgba(161, 161, 166, 0.52);"></span>
                                <span class="bar soft" style="width: 52px;"></span>
                            </div>

                            <!-- 返回飯店（底部露出） -->
                            <div class="tgroup">
                                <div class="trow anchor">
                                    <div class="timecol center">
                                        <span class="anchor-badge"><span class="anchor-sq"></span></span>
                                    </div>
                                    <div class="bodycol">
                                        <div class="body-top">
                                            <span class="bar" style="width: 118px; height: 9px; background: rgba(170, 196, 252, 0.66);"></span>
                                            <span class="bar" style="width: 34px; height: 7px; background: rgba(170, 196, 252, 0.34);"></span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="mappane">
                        <svg class="mapsvg" viewBox="0 0 368 489" width="368" height="489" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                            <!-- 公園色塊 -->
                            <polygon points="18,118 96,92 126,158 74,202 22,182" fill="#202b24" />
                            <polygon points="248,266 344,242 362,334 274,352" fill="#202b24" />
                            <polygon points="36,368 124,356 142,438 56,456" fill="#202b24" />

                            <!-- 河流 -->
                            <path d="M-24,432 C68,388 124,308 198,274 C272,240 318,176 392,134" fill="none" stroke="#1b2838" stroke-width="28" stroke-linecap="round" />

                            <!-- 街道網格 -->
                            <g stroke="rgba(255,255,255,0.032)" stroke-width="1">
                                <line x1="0" y1="64" x2="368" y2="96" />
                                <line x1="0" y1="146" x2="368" y2="174" />
                                <line x1="0" y1="226" x2="368" y2="254" />
                                <line x1="0" y1="316" x2="368" y2="342" />
                                <line x1="0" y1="404" x2="368" y2="430" />
                                <line x1="58" y1="0" x2="36" y2="489" />
                                <line x1="146" y1="0" x2="122" y2="489" />
                                <line x1="234" y1="0" x2="210" y2="489" />
                                <line x1="314" y1="0" x2="294" y2="489" />
                            </g>
                            <g stroke="rgba(255,255,255,0.055)" stroke-width="2">
                                <path d="M-10,204 Q168,186 378,216" fill="none" />
                                <path d="M104,-10 Q148,220 184,499" fill="none" />
                                <path d="M268,-10 Q254,230 228,499" fill="none" />
                            </g>

                            <!-- 行程虛線 -->
                            <polyline points="84,128 192,168 258,284 176,374" fill="none" stroke="#8ba4da" stroke-width="3" stroke-dasharray="8 7" stroke-linecap="round" stroke-linejoin="round" opacity="0.72" />

                            <!-- 空物件地標點（不含數字或文字） -->
                            <circle cx="84" cy="128" r="11" fill="#8ba4da" stroke="#ffffff" stroke-width="2" />
                            <circle cx="192" cy="168" r="24" fill="rgba(228,191,61,0.22)" />
                            <circle cx="192" cy="168" r="14.5" fill="#e4bf3d" stroke="#ffffff" stroke-width="2.5" />
                            <circle cx="258" cy="284" r="11" fill="#8ba4da" stroke="#ffffff" stroke-width="2" />
                            <circle cx="176" cy="374" r="11" fill="#8ba4da" stroke="#ffffff" stroke-width="2" />
                            <circle cx="304" cy="196" r="10" fill="#48484a" stroke="#ffffff" stroke-width="2" />
                        </svg>

                        <div class="map-tool" aria-hidden="true">
                            <span class="list-ic"><span></span><span></span><span></span></span>
                            <span class="bar mid" style="width: 44px; height: 7px;"></span>
                        </div>
                        <div class="map-nav" aria-hidden="true">
                            <svg width="11" height="11" viewBox="0 0 16 16" fill="rgba(29,29,31,0.78)" aria-hidden="true">
                                <polygon points="14,2 2,7 7.5,8.5 9,14" />
                            </svg>
                            <span class="bar dark" style="width: 24px;"></span>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    </div>
</body>
</html>`;
}

// 首頁的空物件示意圖：版面照首頁（頂欄、大標題、副標、篩選、專案卡片），文字都換成色條，只有頂欄留圖示和網站名稱
function renderSiteSchematicHtml({ title, iconSvg, tokensHref, cards }) {
    const cleanIcon = iconSvg.replace(/<title[^>]*>[\s\S]*?<\/title>/, "");
    const safeTitle = escapeHtml(title);
    const chips = [56, 56, 48, 48, 48, 48, 64]
        .map((w, i) => `<span class="chip${i === 0 ? " on" : ""}" style="width: ${w}px;"></span>`)
        .join("");
    const cardHtml = cards
        .map(
            (c) => `
            <div class="card">
                <div class="tags">${c.tags.map((t) => `<span class="pill" style="width: ${t.w}px; background: ${t.bg};"></span>`).join("")}</div>
                <span class="bar strong" style="width: ${c.title}px; height: 16px; margin-top: 16px;"></span>
                <div class="desc">${c.desc.map((w) => `<span class="bar dim" style="width: ${w}px;"></span>`).join("")}</div>
                <span class="bar soft" style="width: 64px; margin-top: auto;"></span>
            </div>`,
        )
        .join("");
    return `<!doctype html>
<html lang="zh-Hant" data-theme="dark">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=1200, initial-scale=1" />
    <title>${safeTitle}</title>
    <link rel="stylesheet" href="${tokensHref}" />
    <style>
        /* 示意圖的圓角是一般的圓弧，不用 tokens.css 的 superellipse，圓點才會是圓的 */
        *, *::before, *::after {
            box-sizing: border-box;
            corner-shape: round;
        }
        html, body {
            margin: 0;
            width: 1200px;
            height: 630px;
            overflow: hidden;
            background: var(--bg);
            color: var(--ink);
            font-family: ${OG_FONT};
        }
        .app {
            width: 1200px;
            height: 630px;
            padding: 12px;
            display: flex;
            flex-direction: column;
        }
        .bar {
            display: block;
            height: 8px;
            border-radius: 999px;
            flex: none;
        }
        .bar.strong {
            background: rgba(245, 245, 247, 0.72);
        }
        .bar.mid {
            background: rgba(245, 245, 247, 0.44);
        }
        .bar.dim {
            background: rgba(245, 245, 247, 0.22);
        }
        .bar.soft {
            background: rgba(245, 245, 247, 0.13);
        }
        .top {
            height: 52px;
            flex: none;
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 0 8px 0 16px;
            border-radius: 16px;
            background: var(--panel);
        }
        .brand {
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .brand-icon {
            width: 28px;
            height: 28px;
        }
        .brand-icon svg {
            width: 100%;
            height: 100%;
            display: block;
        }
        .brand h1 {
            margin: 0;
            font-size: 18px;
            line-height: 24px;
            font-weight: var(--bold);
            white-space: nowrap;
        }
        .top-right {
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .ib {
            width: 36px;
            height: 36px;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .ib-dot {
            width: 14px;
            height: 14px;
            border-radius: 50%;
            border: 2px solid rgba(245, 245, 247, 0.44);
        }
        .hero {
            padding: 64px 48px 0;
            display: flex;
            flex-direction: column;
        }
        .chips {
            display: flex;
            gap: 8px;
            margin-top: 40px;
        }
        .chip {
            height: 32px;
            border-radius: 999px;
            background: var(--sub);
        }
        .chip.on {
            background: color-mix(in srgb, var(--accent) 40%, var(--panel));
        }
        .cards {
            display: flex;
            gap: 20px;
            margin-top: 20px;
        }
        .card {
            width: 344px;
            height: 232px;
            padding: 24px;
            border-radius: 16px;
            background: var(--panel);
            display: flex;
            flex-direction: column;
        }
        .tags {
            display: flex;
            gap: 8px;
        }
        .pill {
            height: 20px;
            border-radius: 999px;
        }
        .desc {
            display: flex;
            flex-direction: column;
            gap: 12px;
            margin-top: 16px;
        }
    </style>
</head>
<body>
    <div class="app">
        <header class="top">
            <div class="brand">
                <span class="brand-icon" aria-hidden="true">${cleanIcon}</span>
                <h1>${safeTitle}</h1>
            </div>
            <div class="top-right" aria-hidden="true">
                <span class="bar dim" style="width: 48px;"></span>
                <span class="ib"><span class="ib-dot"></span></span>
            </div>
        </header>
        <div class="hero" aria-hidden="true">
            <span class="bar strong" style="width: 360px; height: 40px;"></span>
            <span class="bar mid" style="width: 192px; height: 14px; margin-top: 20px;"></span>
            <div class="chips">${chips}</div>
            <div class="cards">${cardHtml}</div>
        </div>
    </div>
</body>
</html>`;
}

const iconSvg = await readFile(join(root, "assets", "favicon.svg"), "utf8");
const tripMeta = JSON.parse(await readFile(join(root, "projects", "trip", "project.json"), "utf8"));
const siteMeta = JSON.parse(await readFile(join(root, "packages", "shared", "site.json"), "utf8"));
// 首頁卡片的色條：標籤顏色照 HomeGrid 的 FIXED_TAG_BG（旅遊、工具；日語、學習）
const siteCards = [
    { tags: [{ w: 44, bg: "var(--tag-sight)" }, { w: 44, bg: "var(--tag-booked)" }], title: 96, desc: [280, 288, 64] },
    { tags: [{ w: 44, bg: "var(--tag-food)" }, { w: 44, bg: "var(--tag-info)" }], title: 144, desc: [272, 200] },
];

const built = spawnSync("node", [join(root, "scripts", "build.mjs")], { cwd: root, stdio: "inherit" });
if (built.status !== 0) process.exit(built.status ?? 1);

const tripIndexHtml = await readFile(join(root, "dist", "trip", "index.html"), "utf8");
// 建置後 tokens.css 會被併進某個 CSS 檔（檔名不固定）：找出含有設計 token 的那一個
let tokensHref = "";
for (const [, href] of tripIndexHtml.matchAll(/href="(\/trip\/_astro\/[^"]+\.css)"/g)) {
    const css = await readFile(join(root, "dist", href), "utf8");
    if (css.includes("--tag-booked:")) {
        tokensHref = href;
        break;
    }
}
if (!tokensHref) {
    throw new Error("Could not find the stylesheet with the design tokens in dist/trip/index.html");
}

// The preview server serves dist/, which holds the hub and every project
const server = await preview({ root, server: { port }, logLevel: "warn" });
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "dark", deviceScaleFactor: 1 });
try {
    for (const s of shots) {
        if (s.name === "trip" || s.name === "site") {
            const html =
                s.name === "trip"
                    ? renderTripSchematicHtml({ title: tripMeta.title, iconSvg, tokensHref })
                    : renderSiteSchematicHtml({ title: siteMeta.title, iconSvg, tokensHref, cards: siteCards });
            const target = `http://localhost:${port}/__og/${s.name}`;
            await page.route(target, (route) =>
                route.fulfill({
                    status: 200,
                    contentType: "text/html; charset=utf-8",
                    body: html,
                }),
            );
            await page.goto(target, { waitUntil: "networkidle" });
            await page.evaluate(() => document.fonts.ready);
            await page.waitForTimeout(150);
            await page.screenshot({ path: join(outDir, `${s.name}.png`) });
            await page.unroute(target);
            console.log(`✓ public/og/${s.name}.png  ←  empty-object schematic`);
            continue;
        }
        await page.goto(`http://localhost:${port}${s.path}`, { waitUntil: "networkidle" });
        await page.addStyleTag({
            content: `:root { --font: ${OG_FONT} !important; } body, h1 { font-family: var(--font) !important; } [lang="ja"] { font-family: ${OG_JA_FONT} !important; } .ch-mark { display: none !important; }`,
        });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(500); // let entrance animations finish
        await page.screenshot({ path: join(outDir, `${s.name}.png`) });
        console.log(`✓ public/og/${s.name}.png  ←  ${s.path}`);
    }
} finally {
    await browser.close();
    await server.stop();
}
