"""Patches the 20-ish NBA TOT rows that the first-pass fetcher couldn't split.
Modern player IDs return empty from playercareerstats but populated from
playerprofilev2 — different endpoint, same data shape.
"""
import json
import os
import sys
import time
from curl_cffi import requests as cf_requests

sys.stdout.reconfigure(encoding="utf-8")

JSON_PATH = "web/data/nba.json"
HEADERS = {
    "Referer": "https://www.nba.com/",
    "Origin": "https://www.nba.com",
    "x-nba-stats-origin": "stats",
    "x-nba-stats-token": "true",
    "Accept": "application/json, text/plain, */*",
}


def fetch_v2(player_id):
    r = cf_requests.get(
        "https://stats.nba.com/stats/playerprofilev2",
        params={"LeagueID": "00", "PerMode": "PerGame", "PlayerID": str(player_id)},
        headers=HEADERS, impersonate="chrome124", timeout=45, verify=False,
    )
    r.raise_for_status()
    return r.json()


def per_team_by_season(data):
    for rs in data["resultSets"]:
        if rs["name"] != "SeasonTotalsRegularSeason":
            continue
        cols = rs["headers"]
        idx = {c: cols.index(c) for c in cols}
        out = {}
        for row in rs["rowSet"]:
            s = row[idx["SEASON_ID"]]
            t = row[idx["TEAM_ABBREVIATION"]]
            if t == "TOT":
                continue
            entry = {
                "team": t,
                "g": row[idx["GP"]],
                "gs": row[idx["GS"]],
                "mp": row[idx["MIN"]],
                "fg": row[idx["FGM"]],
                "fga": row[idx["FGA"]],
                "fg_pct": row[idx["FG_PCT"]],
                "p3": row[idx["FG3M"]],
                "p3a": row[idx["FG3A"]],
                "p3_pct": row[idx["FG3_PCT"]],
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
            twop_a = entry["p2a"]
            entry["p2_pct"] = round(entry["p2"] / twop_a, 3) if twop_a else None
            fga = row[idx["FGA"]] or 0
            entry["efg_pct"] = round(
                ((row[idx["FGM"]] or 0) + 0.5 * (row[idx["FG3M"]] or 0)) / fga, 3
            ) if fga else None
            out.setdefault(s, []).append(entry)
        return out
    return {}


def main():
    with open(JSON_PATH, "r", encoding="utf-8") as f:
        nba = json.load(f)

    # Find players with any remaining TOT
    todo = {}
    for p in nba["players"]:
        tot_seasons = [s for s in p["seasons"] if s.get("team") == "TOT"]
        if tot_seasons:
            todo[p["id"]] = (p, [s["season"] for s in tot_seasons])

    print(f"Players still with TOT rows: {len(todo)}")

    fixed = 0
    for pid, (p, seasons) in todo.items():
        try:
            data = fetch_v2(pid)
        except Exception as e:
            print(f"  {p['full_name']} ({pid}) FAILED: {e}")
            continue
        splits = per_team_by_season(data)
        for s in p["seasons"]:
            if s.get("team") != "TOT":
                continue
            season_splits = splits.get(s["season"], [])
            if len(season_splits) >= 2:
                s["team"] = [ts["team"] for ts in season_splits]
                s["team_stats"] = season_splits
                fixed += 1
                print(f"  fixed: {p['full_name']} {s['season']} -> {s['team']}")
        time.sleep(0.7)

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(nba, f, ensure_ascii=False)
    print(f"Done: {fixed} TOT rows converted to multi-team")


if __name__ == "__main__":
    main()
