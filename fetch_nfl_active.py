"""Resets the NFL tables in sports.db and fetches every active skill-position
player (QB, RB, TE, WR) league-wide, with their full career season stats.
"""
import sqlite3
import sys

import pandas as pd

sys.stdout.reconfigure(encoding="utf-8")

DB_PATH = "sports.db"
SKILL_POSITIONS = ["QB", "RB", "TE", "WR"]
CURRENT_ROSTER_YEAR = 2025

SCHEMA = """
CREATE TABLE IF NOT EXISTS nfl_players (
    player_id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    position TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS nfl_season_stats (
    player_id TEXT, season INTEGER, team TEXT, position TEXT,
    g INTEGER,
    pass_att INTEGER, pass_yds INTEGER, pass_td INTEGER, interceptions INTEGER,
    rush_att INTEGER, rush_yds INTEGER, rush_td INTEGER,
    rec INTEGER, rec_yds INTEGER, rec_td INTEGER,
    PRIMARY KEY (player_id, season)
);
"""


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA)
    return conn


def reset_tables(conn):
    conn.executescript("DROP TABLE IF EXISTS nfl_season_stats; DROP TABLE IF EXISTS nfl_players;")
    conn.executescript(SCHEMA)
    conn.commit()


def fetch_active_skill_players():
    conn = get_connection()
    reset_tables(conn)

    print("Downloading current roster...")
    roster = pd.read_csv(
        f"https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{CURRENT_ROSTER_YEAR}.csv",
        low_memory=False,
    )
    active = roster[(roster["status"] == "ACT") & (roster["position"].isin(SKILL_POSITIONS))]
    active = active.dropna(subset=["gsis_id"])
    player_info = {
        row["gsis_id"]: (row["full_name"], row["position"])
        for _, row in active.iterrows()
    }
    print(f"Found {len(player_info)} active skill-position players")

    print("Downloading full player_stats history (this is a big file)...")
    stats_df = pd.read_csv(
        "https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats.csv",
        low_memory=False,
    )
    career = stats_df[stats_df["player_id"].isin(player_info.keys()) & (stats_df["season_type"] == "REG")]
    grouped = career.groupby(["player_id", "season"])

    count = 0
    for pid, (full_name, position) in player_info.items():
        conn.execute(
            """INSERT INTO nfl_players (player_id, full_name, position, is_active) VALUES (?, ?, ?, 1)
               ON CONFLICT(player_id) DO UPDATE SET full_name=excluded.full_name, position=excluded.position""",
            (pid, full_name, position),
        )

    for (pid, season), group in grouped:
        full_name, position = player_info[pid]
        season_team = group["recent_team"].mode().iat[0] if not group["recent_team"].mode().empty else ""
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

    conn.commit()
    print(f"Wrote {count} player-season rows for {len(player_info)} players")
    conn.close()


if __name__ == "__main__":
    fetch_active_skill_players()
