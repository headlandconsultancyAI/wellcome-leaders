# Wellcome's leaders on LinkedIn

A monthly performance snapshot of how four Wellcome leaders perform on LinkedIn: stand-out posts, engagement and engagement rate, and notable comments. Styled on Wellcome's brand.

The page lives in `docs/index.html` and is served by GitHub Pages. It refreshes itself on the **20th of every month**.

## How the refresh works

1. `.github/workflows/refresh.yml` runs at 06:17 UTC on the 20th.
2. `scripts/fetch_apify.py` starts the two saved Apify tasks (posts with comments, and profiles for follower counts), waits for them to finish and downloads the results. If a run fails it falls back to that task's last successful run.
3. `scripts/archive.py` adds the new scrape to the running archive in `data/archive/`. Nothing is ever replaced wholesale: new posts and comments are added, and ones seen before are updated with the latest numbers. Follower counts are logged in `data/archive/followers.csv`.
4. `scripts/build.py` builds `data/metrics.json` and `docs/index.html` from the archive, then the workflow commits everything. Each month's snapshot stays in the git history.

Because of the archive, the Apify posts task only needs to cover recent posts. **Set it to at least the last 35 days.** The refresh runs monthly, so a shorter window (7 days, say) would miss most of each month's posts. 35 days also gives last month's posts a final update to their likes, comments and shares.

Everything is **rolling, not calendar based**. The dashboard keeps the 12 months up to the refresh date, and the 7, 30 and 90 day filters count back from that date. So the 20 January refresh covers 21 December to 20 January in the 30 day view.

## One-off setup

1. **Save both scrapers as Apify tasks.** Use the same actors and inputs as the December 2026 pull:
   - the posts scraper, with comments switched on and the four profile URLs from `config/people.json`, set to collect at least the last 35 days of posts (the archive keeps everything older)
   - the profile scraper, with the same four profile URLs
2. **Run each task once by hand in Apify before the first GitHub build.** The workflow's `latest` mode reads each task's last successful run, so it fails if a task has never run.
3. In this repo go to **Settings → Secrets and variables → Actions** and add:
   - secret `APIFY_TOKEN`: your Apify API token
   - variable `APIFY_POSTS_TASK_ID`: the posts task ID
   - variable `APIFY_PROFILES_TASK_ID`: the profiles task ID
4. **Settings → Pages**: deploy from branch `main`, folder `/docs`.
5. **Actions → Monthly refresh → Run workflow** with mode `latest`. When it finishes the dashboard is live.

## Running it by hand

- **Actions → Monthly refresh → Run workflow**
  - `latest` rebuilds from the last successful Apify runs (no scraping cost)
  - `scrape` runs both tasks fresh, the same as the scheduled refresh

## Changing who's tracked

Edit `config/people.json` (name, role, LinkedIn slug and chart colour), and add or remove the same profile URLs in both Apify tasks.

## How the page picks things

- **Engagement** is reactions plus comments plus shares on each person's own posts. Reposts count as activity, not performance.
- **Engagement rate** is average engagement per post divided by followers at the refresh date.
- **Stand-out posts** are each person's top two posts in the selected period, plus the most shared post.
- **Notable comments** are chosen by rules, not AI: senior figures first (going by their LinkedIn headline), then the longest replies. One-word replies, bare links and anyone posting promotional or copy-and-paste comments are left out. The rules can't judge tone, so a substantial critical comment can still appear.
- **Images** load from LinkedIn and those links expire after a few weeks, but each monthly refresh brings in new ones.

## Files

| Path | What it is |
| --- | --- |
| `config/people.json` | The four leaders, their roles and chart colours |
| `scripts/fetch_apify.py` | Pulls the data from Apify |
| `scripts/archive.py` | Adds each scrape to the running archive |
| `scripts/build.py` | Works out the numbers and builds the page from the archive |
| `data/archive/posts/` | Every post and comment collected so far, two files per month |
| `data/archive/followers.csv` | Follower counts at each refresh |
| `site/template.html`, `site/app.js` | The page layout, styling and charts |
| `docs/index.html` | The built page that GitHub Pages serves |
| `data/metrics.json` | The numbers behind the latest snapshot |
