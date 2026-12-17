"""Pull fresh LinkedIn data from the two saved Apify tasks.

MODE=scrape  (default) starts both tasks, waits for them to finish, then downloads the results.
MODE=latest  skips the scrape and downloads the last successful run of each task.

Needs: APIFY_TOKEN (secret), APIFY_POSTS_TASK_ID and APIFY_PROFILES_TASK_ID (repo variables).
"""
import json, os, sys, time, urllib.request, urllib.error
from datetime import datetime, timezone

API = "https://api.apify.com/v2"
TOKEN = os.environ.get("APIFY_TOKEN", "").strip()
TASKS = {
    "posts": os.environ.get("APIFY_POSTS_TASK_ID", "").strip(),
    "profiles": os.environ.get("APIFY_PROFILES_TASK_ID", "").strip(),
}
MODE = os.environ.get("MODE", "scrape").strip() or "scrape"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "raw")
MAX_WAIT_MIN = 90


def call(method, path, body=None):
    req = urllib.request.Request(API + path, method=method,
                                 headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode())


def wait_for(run_id, label):
    start = time.time()
    while True:
        run = call("GET", f"/actor-runs/{run_id}?waitForFinish=60")["data"]
        status = run["status"]
        if status in ("SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"):
            print(f"{label}: run {run_id} finished with {status}")
            return run
        if time.time() - start > MAX_WAIT_MIN * 60:
            print(f"{label}: still {status} after {MAX_WAIT_MIN} min, giving up on this run")
            return run
        print(f"{label}: {status}, waiting…")


def last_success(task_id, label):
    try:
        run = call("GET", f"/actor-tasks/{task_id}/runs/last?status=SUCCEEDED")["data"]
        print(f"{label}: using last successful run {run['id']} from {run.get('finishedAt')}")
        return run
    except urllib.error.HTTPError as e:
        sys.exit(f"{label}: no successful run found for task {task_id} ({e.code}). "
                 "Run the Apify task once by hand, then re-run this workflow.")


def items(dataset_id):
    out, offset = [], 0
    while True:
        req = urllib.request.Request(f"{API}/datasets/{dataset_id}/items?clean=true&format=json&limit=1000&offset={offset}",
                                     headers={"Authorization": f"Bearer {TOKEN}"})
        with urllib.request.urlopen(req, timeout=120) as r:
            page = json.loads(r.read().decode())
        out += page
        if len(page) < 1000:
            return out
        offset += 1000


def main():
    missing = [n for n, v in [("APIFY_TOKEN", TOKEN), ("APIFY_POSTS_TASK_ID", TASKS["posts"]), ("APIFY_PROFILES_TASK_ID", TASKS["profiles"])] if not v]
    if missing:
        sys.exit("Missing settings: " + ", ".join(missing))
    os.makedirs(OUT, exist_ok=True)
    runs = {}
    if MODE == "scrape":
        started = {k: call("POST", f"/actor-tasks/{t}/runs")["data"]["id"] for k, t in TASKS.items()}
        for k, run_id in started.items():
            run = wait_for(run_id, k)
            runs[k] = run if run["status"] == "SUCCEEDED" else last_success(TASKS[k], k)
    else:
        runs = {k: last_success(t, k) for k, t in TASKS.items()}
    for k, run in runs.items():
        data = items(run["defaultDatasetId"])
        if not data:
            sys.exit(f"{k}: the dataset is empty, so the dashboard was not rebuilt.")
        with open(os.path.join(OUT, f"{k}.json"), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        print(f"{k}: saved {len(data)} items")
    with open(os.path.join(OUT, "meta.json"), "w") as f:
        json.dump({"fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"), "mode": MODE,
                   "runs": {k: r["id"] for k, r in runs.items()}}, f)


if __name__ == "__main__":
    main()
