# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.69.1", "brotli==1.2.1"]
# ///
"""把 LINE Seed TW 切成很多小檔，輸出到 packages/shared/fonts/toolbox-sans-tc/。

手動執行，建置時不會執行。需要 uv（https://docs.astral.sh/uv/）：
    uv run scripts/fonts/slice.py           重新產生全部檔案
    uv run scripts/fonts/slice.py --check   不寫入檔案，只比較現有的檔案和來源

更新字體時，修改 SOURCE 的版本和 integrity（npm view <套件>@<版本> dist.integrity）。
來源只在記憶體裡，不會存到專案。

切出來的字型是修改過的版本。授權（OFL）保留了「LINE Seed TW」這個名稱，所以改名為 Toolbox Sans TC。
"""

import base64
import hashlib
import io
import json
import re
import sys
import tarfile
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fontTools import subset
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

SOURCE = (
    "@fontsource/line-seed-tw",
    "5.2.1",
    "sha512-fAPDNnA2E2czb/avWrwejWSYyeAQBlkq4CBH3tlJcTDzbLmbmlL34FyULGSSakU2sdRwMuSO5eVcCf1p2Npc9Q==",
)
# 只使用它的切片範圍（依照使用頻率分組），不使用它的字型
SLICES = (
    "@fontsource-variable/noto-sans-tc",
    "5.3.2",
    "sha512-aNag5M9caPp/WveA3mzC3fjGBDDPoQmV20lDEk9QuXqEb9q7iEyVM095J2RZ8tyagcJVPfShAyKeOHbeljQVBw==",
)
FAMILY = "Toolbox Sans TC"
WEIGHTS = {"400": "Regular", "700": "Bold"}
# 切片範圍沒有的字（罕用字）依照字碼順序，每 110 字一檔
RARE_SIZE = 110
# 行高的數值和 M PLUS 2 相同（1000 個單位）
ASCENT, DESCENT = 1160, 288
OUT = Path(__file__).resolve().parents[2] / "packages/shared/fonts/toolbox-sans-tc"


def download(package):
    name, version, integrity = package
    url = f"https://registry.npmjs.org/{name}/-/{name.split('/')[1]}-{version}.tgz"
    with urllib.request.urlopen(url) as response:
        data = response.read()
    digest = "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()
    if digest != integrity:
        sys.exit(f"{name}@{version} 的 integrity 不相同：{digest}")
    return tarfile.open(fileobj=io.BytesIO(data))


def read(tar, name):
    return tar.extractfile(f"package/{name}").read()


def parse_range(text):
    chars = set()
    for part in text.split(","):
        first, _, last = part.strip()[2:].partition("-")
        chars |= set(range(int(first, 16), int(last or first, 16) + 1))
    return chars


def to_range(chars):
    chars = sorted(chars)
    parts, start, previous = [], chars[0], chars[0]
    for char in [*chars[1:], None]:
        if char is None or char != previous + 1:
            parts.append(f"U+{start:x}" if start == previous else f"U+{start:x}-{previous:x}")
            start = char
        previous = char
    return ",".join(parts)


def plan(chars, slices):
    """每個字只放在一個切片。"""
    left, jobs = set(chars), {}
    for name in sorted(slices, key=lambda n: (n != "latin", not n.isdigit(), int(n) if n.isdigit() else 0, n)):
        if found := slices[name] & left:
            jobs[name] = found
            left -= found
    rest = sorted(left)
    for i in range(0, len(rest), RARE_SIZE):
        jobs[f"rare-{i // RARE_SIZE}"] = set(rest[i : i + RARE_SIZE])
    return jobs


def rename(font, style):
    names = {
        1: FAMILY,
        2: style,
        3: f"{FAMILY} {style}",
        4: f"{FAMILY} {style}",
        6: f"{FAMILY.replace(' ', '')}-{style}",
    }
    table = font["name"]
    # 7 是「LINE Seed TW」的商標說明，16、17、20 是另外的名稱
    table.names = [n for n in table.names if n.nameID not in (7, 16, 17, 20)]
    for record in table.names:
        if record.nameID in names:
            record.string = names[record.nameID]
    cff = font["CFF "].cff
    top = cff.topDictIndex[0]
    cff.fontNames = [names[6]]
    top.FamilyName, top.FullName = FAMILY, names[4]
    for part in getattr(top, "FDArray", []):
        part.FontName = names[6]


def make(weight, source, slices):
    font = TTFont(io.BytesIO(source), recalcTimestamp=False)
    font.flavor = None
    rename(font, WEIGHTS[weight])
    font["hhea"].ascent, font["hhea"].descent = ASCENT, -DESCENT
    font["OS/2"].usWinAscent, font["OS/2"].usWinDescent = ASCENT, DESCENT
    font["OS/2"].sTypoLineGap = 0
    font["head"].macStyle = 1 if WEIGHTS[weight] == "Bold" else 0
    buffer = io.BytesIO()
    font.save(buffer)

    options = subset.Options()
    options.layout_features = ["kern", "halt"]
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.notdef_outline = True
    options.hinting = False
    options.desubroutinize = True
    options.drop_tables += ["meta"]
    files = {}
    for name, chars in plan(font.getBestCmap(), slices).items():
        piece = TTFont(io.BytesIO(buffer.getvalue()), lazy=True, recalcTimestamp=False)
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=chars)
        subsetter.subset(piece)
        # 兩個字共用同一個字形時（例如 ≦ 和 ≤），fontTools 會多留另一個字，所以再刪除一次
        for table in piece["cmap"].tables:
            if hasattr(table, "cmap"):
                table.cmap = {char: glyph for char, glyph in table.cmap.items() if char in chars}
        piece.flavor = "woff2"
        output = io.BytesIO()
        piece.save(output)
        files[name] = (to_range(chars), output.getvalue())
    return files


def check(weight, source, ranges):
    """比較現有的檔案和來源，傳回問題的清單和一行摘要。"""
    problems, seen = [], {}
    original = TTFont(io.BytesIO(source))
    cmap, glyphs = original.getBestCmap(), original.getGlyphSet()

    def outline(font_glyphs, glyph):
        pen = DecomposingRecordingPen(font_glyphs)
        font_glyphs[glyph].draw(pen)
        return font_glyphs[glyph].width, pen.value

    for name, text in ranges.items():
        file = f"{name}-{weight}.woff2"
        font = TTFont(OUT / file)
        chars, piece = font.getBestCmap(), font.getGlyphSet()
        if set(chars) != parse_range(text):
            problems.append(f"{file}：字元和 ranges.json 不相同")
        for char, glyph in chars.items():
            if char in seen:
                problems.append(f"{file}：U+{char:x} 和 {seen[char]} 重複")
            seen[char] = file
            if char in cmap and outline(piece, glyph) != outline(glyphs, cmap[char]):
                problems.append(f"{file}：U+{char:x} 的字形或寬度和來源不相同")
        cff = font["CFF "].cff
        top = cff.topDictIndex[0]
        labels = [str(n) for n in font["name"].names] + cff.fontNames
        labels += [top.FamilyName, top.FullName, *(part.FontName for part in getattr(top, "FDArray", []))]
        if any(re.search(r"line\s*seed", label, re.I) for label in labels):
            problems.append(f"{file}：還有保留的名稱")
        if font["name"].getDebugName(1) != FAMILY or "LY Corporation" not in font["name"].getDebugName(0):
            problems.append(f"{file}：字體名稱或著作權不正確")
    missing, extra = set(cmap) - set(seen), set(seen) - set(cmap)
    if missing or extra:
        problems.append(f"{weight}：少了 {len(missing)} 字，多了 {len(extra)} 字")
    return problems, f"{weight}：來源 {len(cmap)} 字，切片 {len(seen)} 字、{len(ranges)} 檔"


def main():
    source, slices = download(SOURCE), download(SLICES)
    fonts = [read(source, f"files/line-seed-tw-chinese-traditional-{w}-normal.woff2") for w in WEIGHTS]
    groups = {k.strip("[]"): parse_range(v) for k, v in json.loads(read(slices, "unicode.json")).items()}
    ofl = read(source, "LICENSE")

    if "--check" in sys.argv:
        ranges = json.loads((OUT / "ranges.json").read_text())
        expected = {f"{name}-{w}.woff2" for name in ranges for w in WEIGHTS} | {"ranges.json", "OFL.txt"}
        problems = [f"多或少的檔案：{f}" for f in sorted(expected ^ {p.name for p in OUT.iterdir()})]
        if (OUT / "OFL.txt").read_bytes() != ofl:
            problems.append("OFL.txt 和來源不相同")
        with ProcessPoolExecutor(2) as pool:
            for found, summary in pool.map(check, WEIGHTS, fonts, [ranges] * 2):
                problems += found
                print(summary)
        print("\n".join(problems) or "全部正確")
        sys.exit(bool(problems))

    with ProcessPoolExecutor(2) as pool:
        result = dict(zip(WEIGHTS, pool.map(make, WEIGHTS, fonts, [groups] * 2)))
    ranges, other = ({name: text for name, (text, _) in files.items()} for files in result.values())
    if ranges != other:
        sys.exit("兩個字重的字元不相同，不能共用 ranges.json")
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.woff2"):
        old.unlink()
    sizes = []
    for weight, files in result.items():
        for name, (_, data) in files.items():
            sizes.append((OUT / f"{name}-{weight}.woff2").write_bytes(data))
    (OUT / "ranges.json").write_text(json.dumps(ranges, indent=4) + "\n")
    (OUT / "OFL.txt").write_bytes(ofl)
    print(f"{len(sizes)} 檔，{sum(sizes):,} bytes")


if __name__ == "__main__":
    main()
