"""Scrapes pre-1999 NFL skill-position season stats from Pro-Football-Reference
via web.archive.org (Wayback bypasses PFR's Cloudflare bot wall) and merges the
rows directly into web/data/nfl.json.

Per-year fetched HTMLs are cached under scratchpad/pfr_html/ so re-running is
cheap after a partial run.

Skill positions only: QB, RB, WR, TE. Multi-team seasons keep PFR's "2TM"/"3TM"
label. Players are matched to existing (post-1999) entries in nfl.json by
normalized name + shared position, so e.g. Emmitt Smith's 1990-1998 seasons
extend his existing entry instead of creating a duplicate.
"""
import gzip
import json
import os
import re
import sys
import time
import unicodedata
import urllib.request
from bs4 import BeautifulSoup

sys.stdout.reconfigure(encoding="utf-8")

WAYBACK_PREFIX = "https://web.archive.org/web/2020/https://www.pro-football-reference.com"
YEARS = range(1970, 1999)  # 1970 through 1998 inclusive
JSON_PATH = "web/data/nfl.json"
CACHE_DIR = os.path.join(
    os.environ.get("TEMP", "."), "athletele_pfr_cache"
)
SLEEP_SEC = 2.5

POS_MAP = {
    "QB": "QB",
    "RB": "RB", "HB": "RB", "FB": "RB",
    "WR": "WR", "SE": "WR", "FL": "WR", "F": "WR",
    "TE": "TE",
}

# PFR historical team codes → nflverse/logo-compatible codes.
# Only obvious franchise-continuity mappings; defunct/relocated teams left as-is.
TEAM_ALIAS = {
    "SFO": "SF", "KAN": "KC", "NOR": "NO", "GNB": "GB",
    "NWE": "NE", "TAM": "TB",
    "SDG": "LAC", "LAX": "LAC",
    "OAK": "LV", "RAI": "LV", "LVR": "LV",
    "PHO": "ARI",
    "STL": "LAR",  # St. Louis Rams (1995-2015)
    "RAM": "LAR", "LAM": "LAR",
    "IND": "IND", "BLT": "BAL",
    "CLE": "CLE",
    "NYJ": "NYJ", "NYG": "NYG",
}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    data = urllib.request.urlopen(req, timeout=90).read()
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    return data.decode("utf-8", errors="replace")


def load_html(year, table_type):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, f"{year}_{table_type}.html")
    if os.path.exists(path) and os.path.getsize(path) > 20_000:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    url = f"{WAYBACK_PREFIX}/years/{year}/{table_type}.htm"
    html = fetch(url)
    with open(path, "w", encoding="utf-8") as f:
        f.write(html)
    time.sleep(SLEEP_SEC)
    return html


def parse_rows(html, table_id):
    soup = BeautifulSoup(html, "lxml")
    tbl = soup.find("table", id=table_id)
    if not tbl:
        return []
    tbody = tbl.find("tbody")
    if not tbody:
        return []
    rows = tbody.find_all("tr", class_=lambda c: c != "thead")
    out = []
    for r in rows:
        rowdict = {}
        pid = None
        for td in r.find_all(["th", "td"]):
            ds = td.get("data-stat", "")
            if not ds or ds == "ranker":
                continue
            val = td.get_text(strip=True)
            rowdict[ds] = val
            if ds == "player":
                a = td.find("a")
                if a and "href" in a.attrs:
                    m = re.search(r"/players/[A-Z]/([A-Za-z0-9]+)\.htm", a["href"])
                    if m:
                        pid = m.group(1)
        if pid:
            rowdict["_pid"] = pid
            out.append(rowdict)
    return out


def toint(s):
    if not s:
        return 0
    s = s.replace(",", "")
    try:
        return int(float(s))
    except Exception:
        return 0


def clean_name(s):
    return s.replace("*", "").replace("+", "").strip()


def norm(name):
    n = unicodedata.normalize("NFD", name)
    n = "".join(c for c in n if not unicodedata.combining(c))
    n = n.lower()
    n = re.sub(r"[^a-z0-9 ]", " ", n)
    n = re.sub(r"\b(jr|sr|iii|ii|iv|v)\b", "", n)
    return re.sub(r"\s+", " ", n).strip()


def normalize_team(t):
    return TEAM_ALIAS.get(t, t)


def collect():
    """pid -> {name, pos, seasons: {year: rowdict}}"""
    players = {}
    for year in YEARS:
        for table_type in ("passing", "rushing", "receiving"):
            try:
                html = load_html(year, table_type)
            except Exception as e:
                print(f"  {year}/{table_type} FAILED: {e}")
                continue
            rows = parse_rows(html, table_type)
            print(f"  {year}/{table_type}: {len(rows)} rows")
            table_default_pos = {"passing": "QB", "rushing": "RB", "receiving": "WR"}[table_type]
            for r in rows:
                pid = r["_pid"]
                raw_pos = (r.get("pos", "") or "").upper()
                explicit_pos = POS_MAP.get(raw_pos) if raw_pos else None
                pos = explicit_pos or table_default_pos
                if not pos:
                    continue
                team = normalize_team(r.get("team", ""))
                name = clean_name(r.get("player", ""))
                if pid not in players:
                    players[pid] = {"name": name, "pos": pos, "seasons": {}}
                if year not in players[pid]["seasons"]:
                    players[pid]["seasons"][year] = {
                        "season": year, "team": team, "position": pos,
                        "g": toint(r.get("g", "")),
                        "pass_att": 0, "pass_yds": 0, "pass_td": 0, "interceptions": 0,
                        "rush_att": 0, "rush_yds": 0, "rush_td": 0,
                        "rec": 0, "rec_yds": 0, "rec_td": 0,
                        "_pos_explicit": bool(explicit_pos),
                    }
                s = players[pid]["seasons"][year]
                if explicit_pos and not s.get("_pos_explicit"):
                    s["position"] = explicit_pos
                    s["_pos_explicit"] = True
                if team and (not s["team"] or s["team"] in ("2TM", "3TM", "4TM")):
                    s["team"] = team
                s["g"] = max(s["g"], toint(r.get("g", "")))
                if table_type == "passing":
                    s["pass_att"] = toint(r.get("pass_att", "0"))
                    s["pass_yds"] = toint(r.get("pass_yds", "0"))
                    s["pass_td"] = toint(r.get("pass_td", "0"))
                    s["interceptions"] = toint(r.get("pass_int", "0"))
                elif table_type == "rushing":
                    s["rush_att"] = toint(r.get("rush_att", "0"))
                    s["rush_yds"] = toint(r.get("rush_yds", "0"))
                    s["rush_td"] = toint(r.get("rush_td", "0"))
                elif table_type == "receiving":
                    s["rec"] = toint(r.get("rec", "0"))
                    s["rec_yds"] = toint(r.get("rec_yds", "0"))
                    s["rec_td"] = toint(r.get("rec_td", "0"))
    return players


def merge_into_json(players):
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        nfl = json.load(f)

    # Post-collection: for rows where position was defaulted, re-assign based on
    # the stat category with the largest volume.
    for pid, info in players.items():
        for yr, s in info["seasons"].items():
            if s.pop("_pos_explicit", False):
                continue
            best = max(
                (s["pass_yds"], "QB"), (s["rush_yds"], "RB"), (s["rec_yds"], "WR"),
                key=lambda x: x[0],
            )
            s["position"] = best[1]

    # Wipe prior scraper output: remove pfr-* players, drop pre-1999 seasons from
    # existing players. Rerunning stays idempotent.
    nfl["players"] = [p for p in nfl["players"] if not str(p.get("id", "")).startswith("pfr-")]
    for p in nfl["players"]:
        p["seasons"] = [s for s in p["seasons"] if int(s.get("season", 0)) >= 1999]

    by_name = {}
    for p in nfl["players"]:
        by_name.setdefault(norm(p["full_name"]), []).append(p)

    added_players = 0
    added_seasons = 0
    for pid, info in players.items():
        if not info["seasons"]:
            continue
        candidates = by_name.get(norm(info["name"]), [])
        target = None
        pfr_max_year = max(info["seasons"].keys())
        for c in candidates:
            existing_years = [int(str(s.get("season", 0))) for s in c.get("seasons", [])]
            if not existing_years:
                continue
            existing_min = min(existing_years)
            # Only merge if year ranges are contiguous — a 5+ year gap almost
            # always means two different players sharing a name (father/son,
            # coincidence). Threshold: PFR's last year + 3 must reach existing's first.
            if pfr_max_year + 3 < existing_min:
                continue
            positions = {s.get("position") for s in c.get("seasons", [])}
            if info["pos"] in positions:
                target = c
                break
            if target is None:
                target = c  # fall back to same-name-any-position but only when contiguous

        if target is None:
            new_seasons = sorted(info["seasons"].values(), key=lambda s: s["season"])
            nfl["players"].append({
                "id": f"pfr-{pid}",
                "full_name": info["name"],
                "is_active": False,
                "stat_type": "default",
                "seasons": new_seasons,
            })
            added_players += 1
            added_seasons += len(new_seasons)
        else:
            existing_yrs = {int(s["season"]) for s in target.get("seasons", [])}
            for yr, srow in sorted(info["seasons"].items()):
                if yr in existing_yrs:
                    continue
                target["seasons"].append(srow)
                added_seasons += 1
            target["seasons"].sort(key=lambda s: int(s["season"]))

    print(f"Merged: +{added_players} new players, +{added_seasons} new season rows")
    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(nfl, f, ensure_ascii=False)


def main():
    print(f"Cache dir: {CACHE_DIR}")
    players = collect()
    print(f"Total unique historical players collected: {len(players)}")
    merge_into_json(players)


if __name__ == "__main__":
    main()
