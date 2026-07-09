"""For each NFL player-season in web/data/nfl.json that has multiple teams
in the underlying nflverse weekly stats (1999-2024) or the 2025 season CSV,
rewrite that row: team = ["KC","SF"], team_stats = [{team, ...}, ...].

Single-team seasons (which is 95%+) are left untouched. Pre-1999 PFR-scraped
rows also stay as-is — HR's season pages don't have per-team splits.
"""
import json
import os
import sys

import pandas as pd

sys.stdout.reconfigure(encoding="utf-8")

JSON_PATH = "web/data/nfl.json"
HIST_CSV = "https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats.csv"
Y2025_CSV = "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_reg_2025.csv"


def collect_historical():
    """Returns {(player_id, season): [{team, g, pass_att, pass_yds, pass_td,
    interceptions, rush_att, rush_yds, rush_td, rec, rec_yds, rec_td}]}
    but only for player-seasons with 2+ teams.
    """
    print(f"Downloading nflverse player_stats.csv (large, may take a minute)...")
    df = pd.read_csv(HIST_CSV, low_memory=False)
    print(f"  rows: {len(df)}")
    df = df[df["season_type"] == "REG"]
    print(f"  regular-season rows: {len(df)}")

    groups = df.groupby(["player_id", "season", "recent_team"])
    per_team = groups.agg(
        first_week=("week", "min"),
        g=("week", "count"),
        pass_att=("attempts", "sum"),
        pass_yds=("passing_yards", "sum"),
        pass_td=("passing_tds", "sum"),
        interceptions=("interceptions", "sum"),
        rush_att=("carries", "sum"),
        rush_yds=("rushing_yards", "sum"),
        rush_td=("rushing_tds", "sum"),
        rec=("receptions", "sum"),
        rec_yds=("receiving_yards", "sum"),
        rec_td=("receiving_tds", "sum"),
    ).reset_index()

    out = {}
    for (pid, season), sub in per_team.groupby(["player_id", "season"]):
        if len(sub) < 2:
            continue
        sub = sub.sort_values("first_week")
        splits = []
        for _, row in sub.iterrows():
            splits.append({
                "team": row["recent_team"],
                "g": int(row["g"]),
                "pass_att": int(row["pass_att"] or 0),
                "pass_yds": int(row["pass_yds"] or 0),
                "pass_td": int(row["pass_td"] or 0),
                "interceptions": int(row["interceptions"] or 0),
                "rush_att": int(row["rush_att"] or 0),
                "rush_yds": int(row["rush_yds"] or 0),
                "rush_td": int(row["rush_td"] or 0),
                "rec": int(row["rec"] or 0),
                "rec_yds": int(row["rec_yds"] or 0),
                "rec_td": int(row["rec_td"] or 0),
            })
        out[(pid, int(season))] = splits
    print(f"  multi-team player-seasons (1999-2024): {len(out)}")
    return out


def collect_2025():
    print("Downloading 2025 season stats...")
    df = pd.read_csv(Y2025_CSV, low_memory=False)
    print(f"  rows: {len(df)}")
    # The 2025 CSV is already season-aggregated per player-team. Different column names.
    # Group by player_id to detect multi-team seasons.
    out = {}
    for pid, sub in df.groupby("player_id"):
        if len(sub) < 2:
            continue
        splits = []
        for _, row in sub.iterrows():
            splits.append({
                "team": row.get("team", ""),
                "g": int(row.get("games", 0) or 0),
                "pass_att": int(row.get("attempts", 0) or 0),
                "pass_yds": int(row.get("passing_yards", 0) or 0),
                "pass_td": int(row.get("passing_tds", 0) or 0),
                "interceptions": int(row.get("passing_interceptions", 0) or 0),
                "rush_att": int(row.get("carries", 0) or 0),
                "rush_yds": int(row.get("rushing_yards", 0) or 0),
                "rush_td": int(row.get("rushing_tds", 0) or 0),
                "rec": int(row.get("receptions", 0) or 0),
                "rec_yds": int(row.get("receiving_yards", 0) or 0),
                "rec_td": int(row.get("receiving_tds", 0) or 0),
            })
        out[(pid, 2025)] = splits
    print(f"  multi-team player-seasons (2025): {len(out)}")
    return out


def main():
    hist = collect_historical()
    y25 = collect_2025()
    combined = {**hist, **y25}

    with open(JSON_PATH, "r", encoding="utf-8") as f:
        nfl = json.load(f)

    patched = 0
    for p in nfl["players"]:
        pid = p["id"]
        for s in p["seasons"]:
            key = (pid, int(s["season"]))
            splits = combined.get(key)
            if splits and len(splits) >= 2:
                s["team"] = [ts["team"] for ts in splits]
                s["team_stats"] = splits
                patched += 1

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(nfl, f, ensure_ascii=False)
    print(f"Patched {patched} multi-team seasons in {JSON_PATH}")


if __name__ == "__main__":
    main()
