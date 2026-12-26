#!/bin/sh
# 跑全部的畫面和互動檢查（Playwright）。先開開發伺服器：npm run dev -- trip
# 用法（從 repo 根目錄）：sh projects/trip/tests/design/run-all.sh [網址] [截圖資料夾]
URL="${1:-http://localhost:3006/trip/}"
OUT="${2:-/tmp/trip-design-shots}"
DIR="$(dirname "$0")"
mkdir -p "$OUT"
for f in "$DIR"/*.cjs; do
    name="$(basename "$f" .cjs)"
    # 元件目錄在入口網站，用另外的網址（開發伺服器會轉過去）：色表在共用元件，行程卡在旅攜歸
    case "$name" in
        palette | shared-fields | site-nav) u="${URL%trip/}components/shared/" ;;
        catalog-shot) u="${URL%trip/}components/trip/" ;;
        *) u="$URL" ;;
    esac
    r="$(NODE_PATH="$PWD/node_modules" node "$f" "$u" "$OUT" 2>&1)"
    echo "$name: $(echo "$r" | grep -c '^PASS') pass, $(echo "$r" | grep -c '^FAIL') fail"
    echo "$r" | grep -E '^FAIL|Error' | head -3
done
