#!/bin/sh
# 跑全部的畫面和互動檢查（Playwright）。先開開發伺服器：npm run dev -- trip
# 用法（從 repo 根目錄）：sh projects/trip/tests/design/run-all.sh [網址] [截圖資料夾]
URL="${1:-http://localhost:3001/trip/}"
OUT="${2:-/tmp/trip-design-shots}"
DIR="$(dirname "$0")"
mkdir -p "$OUT"
for f in "$DIR"/*.cjs; do
    name="$(basename "$f" .cjs)"
    # 元件總覽的截圖用另一個網址
    if [ "$name" = "catalog-shot" ] || [ "$name" = "palette" ]; then u="${URL}components/"; else u="$URL"; fi
    r="$(NODE_PATH="$PWD/node_modules" node "$f" "$u" "$OUT" 2>&1)"
    echo "$name: $(echo "$r" | grep -c '^PASS') pass, $(echo "$r" | grep -c '^FAIL') fail"
    echo "$r" | grep -E '^FAIL|Error' | head -3
done
