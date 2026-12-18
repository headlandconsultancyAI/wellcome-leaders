"""Turn the raw Apify exports into the dashboard.

Reads the running archive in data/archive (built up by scripts/archive.py), data/raw/meta.json if present,
and config/people.json.
Writes data/metrics.json and docs/index.html.

The window is rolling: everything is measured back from the refresh date, never from a calendar month.
"""
import csv, glob, json, os, re, statistics as st, collections, urllib.parse
from datetime import datetime, timedelta, timezone

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
P = lambda *a: os.path.join(ROOT, *a)
WINDOW_DAYS = 365          # rolling year of posts kept in the dashboard
REFRESH_DAY = 20           # matches the schedule in .github/workflows/refresh.yml

raw = [x for f in sorted(glob.glob(P("data/archive/posts/*.json"))) for x in json.load(open(f, encoding="utf-8"))]
if not raw:
    raise SystemExit("The archive is empty. Run scripts/archive.py first.")
people_cfg = json.load(open(P("config/people.json"), encoding="utf-8"))
meta = json.load(open(P("data/raw/meta.json"))) if os.path.exists(P("data/raw/meta.json")) else {}

norm = lambda s: urllib.parse.unquote(s or "").rstrip("/").split("/")[-1].lower()
SLUG2KEY = {norm(p["slug"]): p["key"] for p in people_cfg}
ORDER = [p["key"] for p in people_cfg]

def who(item):
    return SLUG2KEY.get(norm(item.get("_metadata", {}).get("source_url")))

def parse(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))

# ---------- Refresh date and window ----------
if meta.get("fetchedAt"):
    as_of = parse(meta["fetchedAt"])
else:
    as_of = max(parse(x["_metadata"]["extracted_at"]) for x in raw if x.get("_metadata", {}).get("extracted_at"))
start = as_of - timedelta(days=WINDOW_DAYS)

posts_all = [x for x in raw if x.get("type") == "post" and who(x) and x.get("posted_at")]
posts = [p for p in posts_all if start <= parse(p["posted_at"]) <= as_of]
post_ids = {p["_metadata"]["post_id"] for p in posts}
coms = [x for x in raw if x.get("type") == "comment" and who(x) and x.get("post_id") in post_ids]
own = [p for p in posts if not p.get("is_repost")]
byid = {p["_metadata"]["post_id"]: p for p in posts}

def eng(p):
    e = p.get("engagement") or {}
    return (e.get("total_reactions") or 0) + (e.get("comments") or 0) + (e.get("shares") or 0)

def fmt(p):
    if p.get("video_url"): return "Video"
    if p.get("doc"): return "Document"
    if p.get("images"): return "Image"
    if p.get("article"): return "Link"
    return "Text only"

def visual(p):
    if p.get("images"): return {"kind": "image", "src": p["images"][0], "more": max(0, (p.get("image_count") or len(p["images"])) - 1)}
    d = p.get("doc") or {}
    if d.get("slide_images"): return {"kind": "image", "src": d["slide_images"][0], "more": 0}
    if p.get("video_url"): return {"kind": "video"}
    if p.get("article"): return {"kind": "link", "title": (p["article"] or {}).get("title")}
    return None

# ---------- Followers ----------
followers = {}   # latest logged count for each person
fpath = P("data/archive/followers.csv")
if os.path.exists(fpath):
    for r in sorted(csv.DictReader(open(fpath, encoding="utf-8")), key=lambda r: r["date"]):
        k = SLUG2KEY.get(norm(r["slug"]))
        if k:
            followers[k] = int(r["followers"])

# ---------- Months (calendar buckets covering the rolling window) ----------
months, m = [], datetime(start.year, start.month, 1, tzinfo=timezone.utc)
while m <= as_of:
    months.append(m.strftime("%Y-%m"))
    m = datetime(m.year + (m.month == 12), m.month % 12 + 1, 1, tzinfo=timezone.utc)

people = []
for cfg in people_cfg:
    k = cfg["key"]
    ps = [p for p in own if who(p) == k]
    es = [eng(p) for p in ps]
    monthly, mcount = collections.Counter(), collections.Counter()
    for p in ps:
        monthly[p["posted_at"][:7]] += eng(p); mcount[p["posted_at"][:7]] += 1
    people.append({
        "key": k, "name": cfg["name"], "role": cfg["role"], "color": cfg["color"],
        "profile": "https://www.linkedin.com/in/" + urllib.parse.quote(cfg["slug"]) + "/",
        "followers": followers.get(k, 0),
        "avg": round(st.mean(es)) if es else 0,
        "monthly": [monthly.get(x, 0) for x in months],
        "monthlyPosts": [mcount.get(x, 0) for x in months],
    })

all_posts = [{
    "id": p["_metadata"]["post_id"], "person": who(p), "at": p["posted_at"], "url": p.get("post_url"), "format": fmt(p),
    "reactions": (p.get("engagement") or {}).get("total_reactions") or 0,
    "comments": (p.get("engagement") or {}).get("comments") or 0,
    "shares": (p.get("engagement") or {}).get("shares") or 0,
    "total": eng(p), "text": (p.get("content") or "").strip()[:700], "visual": visual(p),
    "wellcome": bool(re.search("wellcome", p.get("content") or "", re.I))} for p in own]
reposts = [{"person": who(p), "at": p["posted_at"]} for p in posts if p.get("is_repost")]

# ---------- Comment candidates (rule-based, no AI) ----------
SENIOR = re.compile(r"\b(CEO|Chief Executive|Chief [A-Z][a-z]+ Officer|Director[- ]General|Director|Minister|MP|President|Professor|Prof\.?|"
                    r"Ambassador|Secretary[- ]General|Permanent Secretary|Dame|Sir|OBE|CBE|Chair|Vice[- ]Chancellor|Dean|Editor[- ]in[- ]Chief)\b")
URL_ONLY = re.compile(r"^\s*(https?://\S+\s*)+$")
SALES = re.compile(r"(tickets?\b|% off|discount|promo code|\bcode:|use code|book a (call|demo)|DM me|check out my|my (new )?(book|course|videos?|app|podcast|newsletter)\b|you should meet)", re.I)
def clean(t): return re.sub(r"\s+", " ", t or "").strip()
letters = lambda t: len(re.findall(r"[A-Za-z]", t))

# The same person posting near-identical long comments under different posts is treated as promotion.
words = lambda t: set(re.findall(r"[a-z]{3,}", t.lower()))
by_person = collections.defaultdict(list)
for c in coms:
    t = clean(c.get("comment_text"))
    if len(t) > 100:
        by_person[(c.get("person") or {}).get("name")].append((c["post_id"], c.get("comment_url"), words(t)))
promo = set()
for name, lst in by_person.items():
    for i in range(len(lst)):
        for j in range(i + 1, len(lst)):
            a, b = lst[i][2], lst[j][2]
            if lst[i][0] != lst[j][0] and a and b and len(a & b) / len(a | b) >= 0.4:
                promo.update({lst[i][1], lst[j][1]})

def trim(t, n=230):
    t = clean(t)
    if len(t) <= n: return t
    return t[:n].rsplit(" ", 1)[0].rstrip(",;:") + "…"

# Anyone caught promoting once is left out entirely.
promoters = {(c.get("person") or {}).get("name") for c in coms
             if c.get("comment_url") in promo or SALES.search(clean(c.get("comment_text")))}

cands = []
for c in coms:
    t = clean(c.get("comment_text"))
    name = (c.get("person") or {}).get("name") or ""
    head = clean((c.get("person") or {}).get("headline"))
    if c.get("is_author_comment") or letters(t) < 25 or URL_ONLY.match(t) or name in promoters:
        continue
    senior = bool(SENIOR.search(head))
    if not senior and len(t) < 160:
        continue
    p = byid[c["post_id"]]
    cands.append({
        "postId": c["post_id"], "person": who(c), "at": c.get("commented_at"), "postAt": p["posted_at"],
        "onRepost": bool(p.get("is_repost")), "name": name, "headline": trim(head.split("|")[0], 90),
        "text": trim(t), "url": c.get("comment_url"),
        "postStart": trim(p.get("content") or "", 80),
        "senior": senior, "score": (3 if senior else 0) + min(len(t), 600) / 200})
cands.sort(key=lambda x: -x["score"])

# ---------- Next refresh (the 20th of the month after the refresh date) ----------
nxt = as_of.replace(day=REFRESH_DAY, hour=7, minute=0, second=0, microsecond=0)
if nxt <= as_of:
    nxt = datetime(as_of.year + (as_of.month == 12), as_of.month % 12 + 1, REFRESH_DAY, 7, tzinfo=timezone.utc)

dates = sorted(p["at"] for p in all_posts) or [as_of.isoformat()]
out = {
    "asOf": as_of.isoformat().replace("+00:00", "Z"), "windowStart": start.isoformat().replace("+00:00", "Z"),
    "nextRefresh": nxt.date().isoformat(), "range": [dates[0][:10], dates[-1][:10]],
    "months": months, "formats": ["Image", "Video", "Link", "Document", "Text only"],
    "people": people, "allPosts": all_posts, "reposts": reposts, "comments": cands[:400],
    "totals": {"comments": len(coms)},
}
os.makedirs(P("docs"), exist_ok=True)
json.dump(out, open(P("data/metrics.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

data = json.dumps(out, ensure_ascii=False).replace("</", "<\\/")
app = open(P("site/app.js"), encoding="utf-8").read()
assert "</script" not in app
html = open(P("site/template.html"), encoding="utf-8").read().replace("/*DATA*/", data).replace('<script src="__APP__"></script>', "<script>\n" + app + "</script>")
open(P("docs/index.html"), "w", encoding="utf-8").write(html)
print(f"Left out all comments from {len(promoters)} promotional commenters")
print(f"Built {len(all_posts)} original posts, {len(reposts)} reposts, {len(cands)} comment candidates; window {start.date()} to {as_of.date()}; next refresh {nxt.date()}")
