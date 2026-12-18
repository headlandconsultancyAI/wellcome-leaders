"""Merge the latest Apify scrape into the running archive.

Every scrape adds to data/archive instead of replacing it, so a short scrape (say the last 7 days)
never wipes older posts. A post or comment seen again is updated with the newer numbers.

Posts and their comments are stored in two files per month the post was published:
data/archive/posts/YYYY-MM-1.json (days 1 to 15) and YYYY-MM-2.json (16 to the end). Follower counts are logged in data/archive/followers.csv.

Run with --seed path/to/export.json to load an older full export into the archive.
"""
import csv, glob, json, os, sys, urllib.parse
from datetime import datetime, timedelta, timezone

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
P = lambda *a: os.path.join(ROOT, *a)
ARCH = P("data", "archive", "posts")
KEEP_DAYS = 760   # a little over two years; older months are dropped


def slim(x):
    """Keep only the fields the dashboard uses."""
    m = x.get("_metadata") or {}
    meta = {k: m.get(k) for k in ("post_id", "extracted_at", "source_url") if m.get(k)}
    if x.get("type") == "comment":
        pr = x.get("person") or {}
        return {"type": "comment", "post_id": x.get("post_id"), "comment_url": x.get("comment_url"),
                "commented_at": x.get("commented_at"), "comment_text": x.get("comment_text"),
                "is_author_comment": bool(x.get("is_author_comment")),
                "person": {"name": pr.get("name"), "headline": pr.get("headline")},
                "_metadata": meta}
    doc = x.get("doc") or None
    if doc:
        doc = {"title": doc.get("title"), "slide_images": (doc.get("slide_images") or [])[:1]}
    art = x.get("article") or None
    if art:
        art = {"title": art.get("title"), "url": art.get("url")}
    return {"type": "post", "post_url": x.get("post_url"), "posted_at": x.get("posted_at"),
            "is_repost": bool(x.get("is_repost")), "content": (x.get("content") or "")[:1500],
            "images": (x.get("images") or [])[:1], "image_count": x.get("image_count", len(x.get("images") or [])), "doc": doc, "video_url": x.get("video_url") or None,
            "article": art, "engagement": x.get("engagement") or {}, "_metadata": meta}


def key(x):
    if x.get("type") == "comment":
        return ("c", x.get("comment_url") or f'{x.get("post_id")}|{(x.get("person") or {}).get("name")}|{x.get("commented_at")}')
    return ("p", (x.get("_metadata") or {}).get("post_id"))


def load_archive():
    items = {}
    for f in sorted(glob.glob(os.path.join(ARCH, "*.json"))):
        for x in json.load(open(f, encoding="utf-8")):
            items[key(x)] = x
    return items


def merge(items, new):
    added = updated = 0
    for raw in new:
        if raw.get("type") not in ("post", "comment"):
            continue
        x = slim(raw)
        k = key(x)
        if not k[1]:
            continue
        old = items.get(k)
        if old is None:
            added += 1
            items[k] = x
        elif (x["_metadata"].get("extracted_at") or "") >= (old["_metadata"].get("extracted_at") or ""):
            updated += 1
            items[k] = x
    return added, updated


def save(items, now):
    posts = {k[1]: x for k, x in items.items() if k[0] == "p"}
    cutoff = (now - timedelta(days=KEEP_DAYS)).isoformat()
    shards = {}
    for x in items.values():
        when = x.get("posted_at") if x["type"] == "post" else (posts.get(x.get("post_id")) or {}).get("posted_at")
        when = when or x.get("commented_at") or ""
        if when and when < cutoff:
            continue
        part = (when[:7] + ("-1" if when[8:10] <= "15" else "-2")) if len(when) >= 10 else "undated"
        shards.setdefault(part, []).append(x)
    os.makedirs(ARCH, exist_ok=True)
    for f in glob.glob(os.path.join(ARCH, "*.json")):
        if os.path.basename(f)[:-5] not in shards:
            os.remove(f)
    for month, lst in shards.items():
        lst.sort(key=lambda x: (x["type"] != "post", x.get("posted_at") or x.get("commented_at") or ""))
        with open(os.path.join(ARCH, f"{month}.json"), "w", encoding="utf-8") as f:
            json.dump(lst, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")
    return len(shards)


def log_followers(profiles, date):
    path = P("data", "archive", "followers.csv")
    rows = []
    if os.path.exists(path):
        rows = [r for r in csv.DictReader(open(path, encoding="utf-8")) if r["date"] != date]
    for pr in profiles:
        q = (pr.get("originalQuery") or {}).get("query") or pr.get("linkedinUrl") or ""
        slug = urllib.parse.unquote(q).rstrip("/").split("/")[-1]
        rows.append({"date": date, "slug": slug, "followers": pr.get("followerCount") or 0})
    rows.sort(key=lambda r: (r["date"], r["slug"]))
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["date", "slug", "followers"])
        w.writeheader(); w.writerows(rows)


def main():
    now = datetime.now(timezone.utc)
    items = load_archive()
    before = len(items)
    if len(sys.argv) == 3 and sys.argv[1] == "--seed":
        new = json.load(open(sys.argv[2], encoding="utf-8"))
        label = "seed"
    else:
        new = json.load(open(P("data", "raw", "posts.json"), encoding="utf-8"))
        label = "latest scrape"
        prof = P("data", "raw", "profiles.json")
        if os.path.exists(prof):
            meta = P("data", "raw", "meta.json")
            date = (json.load(open(meta))["fetchedAt"] if os.path.exists(meta) else now.isoformat())[:10]
            log_followers(json.load(open(prof, encoding="utf-8")), date)
    added, updated = merge(items, new)
    n = save(items, now)
    print(f"Archive: {before} items before, {added} added and {updated} refreshed from the {label}, {n} files")


if __name__ == "__main__":
    main()
