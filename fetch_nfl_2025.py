"""Adds the 2025 NFL season for skill-position players already tracked in
sports.db. The old combined player_stats.csv release stops at 2024; nflverse
moved current-season data to the newer 'stats_player' release, which is
already season-aggregated (one row per player per season) instead of weekly.
"""
import sqlite3
import sys

import pandas as pd

sys.stdout.reconfigure(encoding="utf-8")

DB_PATH = "sports.db"
SKILL_POSITIONS = ["QB", "RB", "TE", "WR"]
SEASON = 2025


def fetch_2025():
    conn = sqlite3.connect(DB_PATH)
    known_players = {row[0] for row in conn.execute("SELECT player_id FROM nfl_players")}

    print("Downloading 2025 season player stats...")
    df = pd.read_csv(
        "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_reg_2025.csv",
        low_memory=False,
    )
    skill = df[df["position"].isin(SKILL_POSITIONS)]

    count = 0
    added_new = 0
    for _, row in skill.iterrows():
        pid = row["player_id"]
        if pid not in known_players:
            conn.execute(
                """INSERT INTO nfl_players (player_id, full_name, position, is_active) VALUES (?, ?, ?, 1)
                   ON CONFLICT(player_id) DO UPDATE SET full_name=excluded.full_name, position=excluded.position""",
                (pid, row["player_display_name"], row["position"]),
            )
            known_players.add(pid)
            added_new += 1
        conn.execute(
            """INSERT INTO nfl_season_stats
               (player_id, season, team, position, g, pass_att, pass_yds, pass_td, interceptions,
                rush_att, rush_yds, rush_td, rec, rec_yds, rec_td)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
               ON CONFLICT(player_id, season) DO UPDATE SET
                 team=excluded.team, position=excluded.position, g=excluded.g,
                 pass_att=excluded.pass_att, pass_yds=excluded.pass_yds, pass_td=excluded.pass_td,
                 interceptions=excluded.interceptions, rush_att=excluded.rush_att, rush_yds=excluded.rush_yds,
                 rush_td=excluded.rush_td, rec=excluded.rec, rec_yds=excluded.rec_yds, rec_td=excluded.rec_td""",
            (pid, SEASON, row["recent_team"], row["position"], int(row["games"]),
             int(row["attempts"]), int(row["passing_yards"]), int(row["passing_tds"]),
             int(row["passing_interceptions"]), int(row["carries"]), int(row["rushing_yards"]),
             int(row["rushing_tds"]), int(row["receptions"]), int(row["receiving_yards"]),
             int(row["receiving_tds"])),
        )
        count += 1

    conn.commit()
    print(f"Wrote {count} 2025 season rows. Added {added_new} new active players not in prior roster snapshot.")
    conn.close()


if __name__ == "__main__":
    fetch_2025()
