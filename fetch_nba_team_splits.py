"""For each NBA player that has any TOT (multi-team) season in nba.json, fetch
per-team season splits from stats.nba.com and rewrite those TOT rows into the
new schema: team = ["PHX","DAL"], team_stats = [{team:"PHX", ...}, ...].

Single-team seasons are left alone. Per-player responses are cached under
scratchpad/nba_splits_cache/ so re-runs are cheap.
"""
import json
import os
import sys
import time
from curl_cffi import requests as cf_requests

sys.stdout.reconfigure(encoding="utf-8")

JSON_PATH = "web/data/nba.json"
CACHE_DIR = os.path.join(os.environ.get("TEMP", "."), "athletele_nba_splits_cache")
SLEEP_SEC = 0.7

HEADERS = {
    "Referer": "https://www.nba.com/",
    "Origin": "https://www.nba.com",
    "x-nba-stats-origin": "stats",
    "x-nba-stats-token": "true",
    "Accept": "application/json, text/plain, */*",
}


def fetch_player(player_id):
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache = os.path.join(CACHE_DIR, f"{player_id}.json")
    if os.path.exists(cache) and os.path.getsize(cache) > 200:
        with open(cache, "r", encoding="utf-8") as f:
            return json.load(f)
    r = cf_requests.get(
        "https://stats.nba.com/stats/playercareerstats",
        params={"LeagueID": "00", "PerMode": "PerGame", "PlayerID": str(player_id)},
        headers=HEADERS, impersonate="chrome124", timeout=45, verify=False,
    )
    r.raise_for_status()
    data = r.json()
    with open(cache, "w", encoding="utf-8") as f:
        json.dump(data, f)
    time.sleep(SLEEP_SEC)
    return data


def extract_season_splits(data):
    """Returns {season_id: [{team, g, gs, mp, fg, fga, fg_pct, p3, p3a, p3_pct,
    p2, p2a, p2_pct, efg_pct, ft, fta, ft_pct, orb, drb, trb, ast, stl, blk,
    tov, pf, pts}]} for seasons that have MULTIPLE team rows (no TOT included).

    Stats come as PerGame from the API — matches the game's existing schema.
    """
    for rs in data.get("resultSets", []):
        if rs["name"] != "SeasonTotalsRegularSeason":
            continue
        cols = rs["headers"]
        idx = {c: cols.index(c) for c in cols}
        by_season = {}
        for row in rs["rowSet"]:
            s = row[idx["SEASON_ID"]]
            t = row[idx["TEAM_ABBREVIATION"]]
            gp = row[idx["GP"]] or 0
            if t == "TOT":
                continue
            entry = {
                "team": t,
                "g": gp,
                "gs": row[idx["GS"]],
                "mp": row[idx["MIN"]],
                "fg": row[idx["FGM"]],
                "fga": row[idx["FGA"]],
                "fg_pct": row[idx["FG_PCT"]],
                "p3": row[idx["FG3M"]],
                "p3a": row[idx["FG3A"]],
                "p3_pct": row[idx["FG3_PCT"]],
                # 2P computed from FG - 3P
                "p2": (row[idx["FGM"]] or 0) - (row[idx["FG3M"]] or 0),
                "p2a": (row[idx["FGA"]] or 0) - (row[idx["FG3A"]] or 0),
                "ft": row[idx["FTM"]],
                "fta": row[idx["FTA"]],
                "ft_pct": row[idx["FT_PCT"]],
                "orb": row[idx["OREB"]],
                "drb": row[idx["DREB"]],
                "trb": row[idx["REB"]],
                "ast": row[idx["AST"]],
                "stl": row[idx["STL"]],
                "blk": row[idx["BLK"]],
                "tov": row[idx["TOV"]],
                "pf": row[idx["PF"]],
                "pts": row[idx["PTS"]],
            }
            # 2P%, eFG% derived per row
            twop_a = entry["p2a"]
            entry["p2_pct"] = round(entry["p2"] / twop_a, 3) if twop_a else None
            fga = row[idx["FGA"]] or 0
            entry["efg_pct"] = round(
                ((row[idx["FGM"]] or 0) + 0.5 * (row[idx["FG3M"]] or 0)) / fga, 3
            ) if fga else None
            by_season.setdefault(s, []).append(entry)
        return {k: v for k, v in by_season.items() if len(v) >= 2}
    return {}


def main():
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        nba = json.load(f)

    todo = [p for p in nba["players"]
            if any(s.get("team") == "TOT" for s in p["seasons"])]
    print(f"Players with TOT rows: {len(todo)}")

    done = 0
    failed = []
    for p in todo:
        try:
            data = fetch_player(p["id"])
        except Exception as e:
            failed.append((p["id"], p["full_name"], str(e)))
            print(f"  [{p['id']}] {p['full_name']} FAILED: {e}")
            continue
        splits = extract_season_splits(data)
        for s in p["seasons"]:
            if s.get("team") != "TOT":
                continue
            season_splits = splits.get(s["season"], [])
            if len(season_splits) >= 2:
                s["team"] = [ts["team"] for ts in season_splits]
                s["team_stats"] = season_splits
            # If we couldn't find splits, leave "TOT" as-is (fallback).
        done += 1
        if done % 50 == 0:
            print(f"  ...{done}/{len(todo)}")
            # incremental save so we don't lose progress on crash
            with open(JSON_PATH, "w", encoding="utf-8") as f:
                json.dump(nba, f, ensure_ascii=False)

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(nba, f, ensure_ascii=False)
    print(f"Done: {done} processed, {len(failed)} failed")


if __name__ == "__main__":
    main()
