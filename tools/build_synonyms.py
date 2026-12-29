"""Sudachi同義語辞書に読みを付け、resources/synonyms.txt を作る。
使い方: python3 -I build_synonyms.py <synonyms.txt> <mozc/src/data> <出力>

出力は1行が1グループ、語はタブ区切り。語の後ろの「=よみ」はローマ字で引くための読み。
先頭の「'」は、その語からは引けず、グループの他の語から出るだけの語（Sudachiの展開制御フラグ1）。
先頭の「?」は逆に、その語から引けるだけで、結果には出さない語。"""
import csv, glob, re, sys, collections, unicodedata
src, mozc, out = sys.argv[1:4]
# 同じ読みの言葉のうち、これより使われない物は、ローマ字からは引かない（kigen で「機嫌」まで広げない）
RARER = 1200
hira = lambda s: "".join(chr(ord(c) - 0x60) if "\u30a1" <= c <= "\u30f6" else c for c in s)
is_kana = lambda s: re.fullmatch(r"[\u3041-\u3096\u30a1-\u30faー]+", s)

groups = collections.OrderedDict()
for line in open(src, encoding="utf-8"):
    if line.strip():
        r = next(csv.reader([line.rstrip("\n")]))
        # フラグ2は削除された語、「不快」は不快語
        if r[2] != "2" and "不快" not in r[7]:
            groups.setdefault(r[0], []).append((unicodedata.normalize("NFKC", r[8]).strip(), r[2] == "1"))
groups = [g for g in groups.values() if len(g) > 1]
used = collections.Counter(w for g in groups for w, _ in g)
main = {w for g in groups for w, only_result in g if not only_result}

cost, best = collections.defaultdict(dict), {}
for f in sorted(glob.glob(f"{mozc}/dictionary_oss/dictionary0*.txt")):
    for line in open(f, encoding="utf-8"):
        p = line.rstrip("\n").split("\t")
        r, c, w = p[0], int(p[3]), p[4]
        cost[w][r] = min(c, cost[w].get(r, 99999))
        best[r] = min(c, best.get(r, 99999))

def compose(w):
    """辞書にない長い語の読みを、短い語をつないで求める"""
    n = len(w); state = [(0, "")] + [None] * n
    for i in range(n):
        if state[i] is None: continue
        for j in range(i + 1, min(n, i + 8) + 1):
            part = w[i:j]
            options = [(cost[part][r], r) for r in cost[part]] if part in cost else []
            if is_kana(part): options.append((6000, hira(part)))
            if options:
                c, r = min(options); c += state[i][0] + 3000
                if state[j] is None or c < state[j][0]: state[j] = (c, state[i][1] + r)
    return state[n] and state[n][1]

def readings(w):
    if is_kana(w): return [] # そのまま引ける
    if not re.fullmatch(r"[\u3041-\u3096\u30a1-\u30faー々\u4e00-\u9fff]+", w): return []
    if w in cost:
        low = min(cost[w].values())
        return sorted(r for r, c in cost[w].items() if c <= low + 900 and c <= best[r] + RARER)
    r = compose(w)
    # つないだ読みが普通の言葉と同じなら、取り違えになる
    return [r] if r and r not in best else []

lines, stats = [], collections.Counter()
for g in groups:
    cells = []
    for w, only_result in g:
        if re.search(r"[\t=]", w): continue
        # 他のどのグループからも引けない語は、ここから引けるようにする
        trigger = not only_result or w not in main
        # 他の意味が主な英語（通知の information など）は、ページ中が光るので出さない
        ambiguous = only_result and re.fullmatch(r"[ -~\u00c0-\u024f]+", w)
        stats["ambiguous"] += bool(ambiguous)
        if ambiguous and not trigger: continue
        rs = readings(w) if trigger else []
        stats["words"] += 1; stats["readings"] += bool(rs)
        cells.append(("?" if ambiguous else "" if trigger else "'") + "=".join([w, *rs]))
    if len(cells) > 1: lines.append("\t".join(cells))
open(out, "w", encoding="utf-8").write("\n".join(lines) + "\n")
print(len(lines), "groups", dict(stats))
