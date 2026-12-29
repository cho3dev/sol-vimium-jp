"""Mozc のオープンソース辞書だけから migemo 用のテキスト辞書を作る。
使い方: python3 -I build_dict.py <mozc/src/data> <出力> [コスト上限]
SKK 辞書 (GPL) は使わない。"""
import sys, re, glob, collections
src, out = sys.argv[1], sys.argv[2]
limit = int(sys.argv[3]) if len(sys.argv) > 3 else 7000
kanji = r"[\u3400-\u9fff々〆ヶ]"
# 漢字だけ、または漢字の後にひらがな2文字まで (送りがな)
word = re.compile(rf"^{kanji}{{1,8}}[\u3041-\u3096]{{0,2}}(?:{kanji}{{1,2}}[\u3041-\u3096]{{0,2}})?$")
yomi = re.compile(r"^[\u3041-\u3096ー]+$")
best = {}
for f in sorted(glob.glob(f"{src}/dictionary_oss/dictionary0*.txt")):
    for line in open(f, encoding="utf-8"):
        p = line.rstrip("\n").split("\t")
        if len(p) < 5: continue
        r, cost, w = p[0], int(p[3]), p[4]
        if not yomi.match(r) or not word.match(w): continue
        if cost > limit + (0 if len(w) > 1 else 1500): continue
        k = (r, w)
        if cost < best.get(k, 1 << 30): best[k] = cost
for line in open(f"{src}/single_kanji/single_kanji.tsv", encoding="utf-8"):
    if line.startswith("#") or "\t" not in line: continue
    r, ws = line.rstrip("\n").split("\t")[:2]
    if not yomi.match(r): continue
    for i, w in enumerate(ws):
        if ord(w) < 0x10000 and re.match(kanji, w) and i < 12: best.setdefault((r, w), 9000 + i)
d = collections.defaultdict(list)
for (r, w), c in best.items(): d[r].append((c, w))
with open(out, "w", encoding="utf-8") as o:
    for r in sorted(d):
        o.write(r + "\t" + "\t".join(w for _, w in sorted(d[r])) + "\n")
print(len(d), "readings", len(best), "words")
