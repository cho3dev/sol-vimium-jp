"""tools/meanings.txt に読みを付け、resources/meanings.json を作る。
使い方: python3 -I build_meanings.py <meanings.txt> <mozc/src/data> <出力>"""
import sys, re, glob, json, collections
src, mozc, out = sys.argv[1:4]
groups, need = [], set()
for line in open(src, encoding="utf-8"):
    line = line.strip()
    if not line or line.startswith("#"): continue
    ja, en = line.split("|")
    words = []
    for w in ja.split(","):
        m = re.fullmatch(r"(.+?)\((.+)\)", w)
        words.append((m[1], [m[2]]) if m else (w, None))
        if not m: need.add(w)
    groups.append((words, en.split(",")))
hira = lambda s: "".join(chr(ord(c) - 0x60) if "\u30a1" <= c <= "\u30f6" else c for c in s)
found = collections.defaultdict(dict)
for f in glob.glob(f"{mozc}/dictionary_oss/dictionary0*.txt"):
    for l in open(f, encoding="utf-8"):
        p = l.rstrip("\n").split("\t")
        if len(p) > 4 and p[4] in need:
            r = p[0]; found[p[4]][r] = min(int(p[3]), found[p[4]].get(r, 99999))
result, missing = [], []
for words, en in groups:
    ja = []
    for w, given in words:
        if given: r = given
        elif re.fullmatch(r"[\u3041-\u30ffー]+", w): r = [hira(w)]
        elif w in found:
            best = min(found[w].values())
            # まれな読みは、別の言葉との取り違えになるので入れない
            r = sorted(k for k, c in found[w].items() if c <= best + 900)
        else: missing.append(w); continue
        ja.append([w, *r])
    result.append([ja, en])
json.dump(result, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(len(result), "groups", sum(len(g[0]) for g in result), "ja", sum(len(g[1]) for g in result), "en")
print("missing", " ".join(missing))
