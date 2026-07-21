"""Fills in per-team splits for pre-1999 NFL multi-team ("2TM"/"3TM") seasons
by scraping each affected player's Pro-Football-Reference page (via Wayback),
where the split appears as `partial_table` rows beneath the aggregate row.

Updates web/data/nfl.json in place: team becomes ["CHI","PIT"] and team_stats
carries the per-team lines, matching the schema the frontend already renders.
Player pages are cached so re-runs are cheap.
"""
import gzip
import json
import os
import re
import sys
import time
import urllib.request
from bs4 import BeautifulSoup, Comment

sys.stdout.reconfigure(encoding="utf-8")

JSON_PATH = "web/data/nfl.json"
WB = "https://web.archive.org/web/2020/https://www.pro-football-reference.com"
CACHE_DIR = os.path.join(os.environ.get("TEMP", "."), "athletele_pfr_player_cache")
SLEEP = 2.2


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    data = urllib.request.urlopen(req, timeout=90).read()
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    return data.decode("utf-8", errors="replace")


def player_page(pfr_id):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, f"{pfr_id}.html")
    if os.path.exists(path) and os.path.getsize(path) > 10000:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    letter = pfr_id[0].upper()
    html = fetch(f"{WB}/players/{letter}/{pfr_id}.htm")
    with open(path, "w", encoding="utf-8") as f:
        f.write(html)
    time.sleep(SLEEP)
    return html


def toint(s):
    if not s:
        return 0
    try:
        return int(float(s.replace(",", "")))
    except Exception:
        return 0


def _cell(row, key):
    c = row.find(["td", "th"], {"data-stat": key})
    return c.get_text(strip=True) if c else ""


def parse_splits(html):
    """Returns {year(int): {team: {stat: val}}} merged across rush/rec + passing."""
    soup = BeautifulSoup(html, "lxml")
    # PFR hides secondary stat tables inside HTML comments; parse those too.
    for c in soup.find_all(string=lambda t: isinstance(t, Comment)):
        if "table" in c and ("_and_" in c or "passing" in c):
            soup.append(BeautifulSoup(c, "lxml"))
    out = {}

    def walk(table_id, mapping):
        tbl = soup.find("table", id=table_id)
        if not tbl or not tbl.find("tbody"):
            return
        cur_year = None
        for r in tbl.find("tbody").find_all("tr"):
            cls = r.get("class") or []
            if "thead" in cls:
                continue
            year = _cell(r, "year_id")
            team = _cell(r, "team") or _cell(r, "team_name_abbr")
            if "full_table" in cls and year:
                cur_year = int(year[:4]) if year[:4].isdigit() else None
            if "partial_table" in cls and cur_year and team:
                d = out.setdefault(cur_year, {}).setdefault(team, {})
                for src, dst in mapping.items():
                    v = _cell(r, src)
                    if v != "":
                        d[dst] = toint(v)
                d["team"] = team

    walk("rushing_and_receiving", {
        "g": "g", "rush_att": "rush_att", "rush_yds": "rush_yds", "rush_td": "rush_td",
        "rec": "rec", "rec_yds": "rec_yds", "rec_td": "rec_td",
    })
    walk("receiving_and_rushing", {
        "g": "g", "rush_att": "rush_att", "rush_yds": "rush_yds", "rush_td": "rush_td",
        "rec": "rec", "rec_yds": "rec_yds", "rec_td": "rec_td",
    })
    walk("passing", {
        "g": "g", "pass_att": "pass_att", "pass_yds": "pass_yds",
        "pass_td": "pass_td", "pass_int": "interceptions",
    })
    return out


ALL_KEYS = ["g", "pass_att", "pass_yds", "pass_td", "interceptions",
            "rush_att", "rush_yds", "rush_td", "rec", "rec_yds", "rec_td"]

# Old PFR team codes → current logo-compatible codes (mirrors the historical
# single-team scraper so split codes render logos too).
TEAM_ALIAS = {
    "SFO": "SF", "KAN": "KC", "NOR": "NO", "GNB": "GB", "NWE": "NE", "TAM": "TB",
    "SDG": "LAC", "LAX": "LAC", "OAK": "LV", "RAI": "LV", "LVR": "LV",
    "PHO": "ARI", "STL": "LAR", "RAM": "LAR", "LAM": "LAR",
}


def norm_team(t):
    return TEAM_ALIAS.get(t, t)


def build_team_stats(season_year, splits, aggregate_row):
    """Return ordered list of per-team split dicts for a season, or None."""
    by_team = splits.get(season_year)
    if not by_team or len(by_team) < 2:
        return None
    rows = []
    for team, d in by_team.items():
        row = {"team": norm_team(team)}
        for k in ALL_KEYS:
            row[k] = d.get(k, 0)
        rows.append(row)
    rows.sort(key=lambda r: -r["g"])
    return rows


def renormalize_existing(nfl):
    """Fix already-split seasons whose split codes used old PFR abbreviations."""
    fixed = 0
    for p in nfl["players"]:
        for s in p["seasons"]:
            if isinstance(s.get("team"), list):
                new_list = [norm_team(t) for t in s["team"]]
                if new_list != s["team"]:
                    s["team"] = new_list
                    fixed += 1
                for ts in s.get("team_stats", []):
                    ts["team"] = norm_team(ts["team"])
    return fixed


def construct_pfr_id_candidates(full_name):
    parts = full_name.replace(".", "").replace("'", "").split()
    if len(parts) < 2:
        return []
    first, last = parts[0], parts[-1]
    base = (last[:4] + first[:2])
    base = re.sub(r"[^A-Za-z]", "", base)
    base = base[:6].ljust(6, "x")
    return [f"{base[0].upper()}{base[1:].lower()}0{n}" for n in range(3)]


def main():
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        nfl = json.load(f)

    renorm = renormalize_existing(nfl)
    print(f"Re-normalized {renorm} existing split seasons to current team codes")

    todo = []
    for p in nfl["players"]:
        ntm = [s for s in p["seasons"]
               if int(str(s["season"])[:4]) < 1999
               and isinstance(s.get("team"), str) and s["team"].endswith("TM")]
        if ntm:
            todo.append(p)
    print(f"Players with pre-1999 NTM seasons: {len(todo)}")

    fixed_seasons = 0
    failed = []
    for i, p in enumerate(todo):
        pid = str(p["id"])
        if pid.startswith("pfr-"):
            candidates = [pid[4:]]
        else:
            candidates = construct_pfr_id_candidates(p["full_name"])

        splits = None
        for cand in candidates:
            try:
                html = player_page(cand)
            except Exception:
                continue
            # verify the page is the right player (name appears in <h1>)
            if p["full_name"].split()[-1].lower() not in html.lower():
                continue
            splits = parse_splits(html)
            if splits:
                break
        if not splits:
            failed.append(p["full_name"])
            continue

        for s in p["seasons"]:
            yr = int(str(s["season"])[:4])
            if yr >= 1999 or not (isinstance(s.get("team"), str) and s["team"].endswith("TM")):
                continue
            ts = build_team_stats(yr, splits, s)
            if ts:
                s["team"] = [r["team"] for r in ts]
                s["team_stats"] = ts
                fixed_seasons += 1

        if (i + 1) % 25 == 0:
            print(f"  ...{i+1}/{len(todo)} ({fixed_seasons} seasons fixed)")
            with open(JSON_PATH, "w", encoding="utf-8") as f:
                json.dump(nfl, f, ensure_ascii=False)

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(nfl, f, ensure_ascii=False)
    print(f"Done. {fixed_seasons} seasons split. Failed players: {len(failed)}")
    if failed:
        print("  Failed:", ", ".join(failed[:30]))


if __name__ == "__main__":
    main()
