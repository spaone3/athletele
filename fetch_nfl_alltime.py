"""Adds every NFL skill-position player (QB, RB, TE, WR) from 1999-2024 into
sports.db, on top of the already-fetched active players. Active players keep
is_active=1 (set by fetch_nfl_active.py); everyone newly added here is
is_active=0.
"""
import sqlite3
import sys

import pandas as pd

sys.stdout.reconfigure(encoding="utf-8")

DB_PATH = "sports.db"
SKILL_POSITIONS = ["QB", "RB", "TE", "WR"]


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    return conn


def fetch_all_time():
    conn = get_connection()

    print("Downloading full player_stats history (1999-2024)...")
    stats_df = pd.read_csv(
        "https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats.csv",
        low_memory=False,
    )
    skill = stats_df[
        stats_df["position"].isin(SKILL_POSITIONS) & (stats_df["season_type"] == "REG")
    ]
    print(f"Found {skill['player_id'].nunique()} unique skill-position players in history")

    # Most common name/position per player (names/position group can vary row to row).
    player_meta = (
        skill.groupby("player_id")
        .agg(full_name=("player_display_name", lambda x: x.mode().iat[0]),
             position=("position", lambda x: x.mode().iat[0]))
    )

    grouped = skill.groupby(["player_id", "season"])
    print(f"Writing {len(grouped)} player-season rows...")

    count = 0
    seen_players = set()
    for (pid, season), group in grouped:
        if pid not in seen_players:
            full_name = player_meta.loc[pid, "full_name"]
            position = player_meta.loc[pid, "position"]
            conn.execute(
                """INSERT INTO nfl_players (player_id, full_name, position, is_active)
                   VALUES (?, ?, ?, 0)
                   ON CONFLICT(player_id) DO UPDATE SET
                     full_name=excluded.full_name, position=excluded.position""",
                (pid, full_name, position),
            )
            seen_players.add(pid)

        season_team = group["recent_team"].mode().iat[0] if not group["recent_team"].mode().empty else ""
        position = player_meta.loc[pid, "position"]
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
            (pid, int(season), season_team, position, int(group.shape[0]),
             int(group["attempts"].sum()), int(group["passing_yards"].sum()), int(group["passing_tds"].sum()),
             int(group["interceptions"].sum()), int(group["carries"].sum()), int(group["rushing_yards"].sum()),
             int(group["rushing_tds"].sum()), int(group["receptions"].sum()), int(group["receiving_yards"].sum()),
             int(group["receiving_tds"].sum())),
        )
        count += 1
        if count % 2000 == 0:
            conn.commit()
            print(f"  ...{count} rows written")

    conn.commit()
    total_players = conn.execute("SELECT COUNT(*) FROM nfl_players").fetchone()[0]
    print(f"Done. {count} season rows written. {total_players} total players in nfl_players.")
    conn.close()


if __name__ == "__main__":
    fetch_all_time()
