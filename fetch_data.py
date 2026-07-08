"""Pulls active NBA players and their season-by-season stats from stats.nba.com
into a local SQLite database. Run once to seed data, rerun to refresh.
"""
import sqlite3
import sys
import time

sys.stdout.reconfigure(encoding="utf-8")

from nba_api.stats.endpoints import playercareerstats, playerprofilev2
from nba_api.stats.static import players

DB_PATH = "nba.db"
REQUEST_DELAY_SECONDS = 0.6  # be polite to the unofficial endpoint

SCHEMA = """
CREATE TABLE IF NOT EXISTS players (
    player_id INTEGER PRIMARY KEY,
    full_name TEXT NOT NULL,
    first_name TEXT,
    last_name TEXT,
    is_active INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS season_stats (
    player_id INTEGER NOT NULL,
    season_id TEXT NOT NULL,
    team_abbreviation TEXT NOT NULL,
    is_total_row INTEGER NOT NULL,
    player_age REAL,
    gp INTEGER,
    gs INTEGER,
    min REAL,
    fgm REAL, fga REAL, fg_pct REAL,
    fg3m REAL, fg3a REAL, fg3_pct REAL,
    ftm REAL, fta REAL, ft_pct REAL,
    oreb REAL, dreb REAL, reb REAL,
    ast REAL, stl REAL, blk REAL, tov REAL, pf REAL, pts REAL,
    PRIMARY KEY (player_id, season_id, team_abbreviation),
    FOREIGN KEY (player_id) REFERENCES players(player_id)
);
"""

COLUMN_MAP = {
    "PLAYER_AGE": "player_age", "GP": "gp", "GS": "gs", "MIN": "min",
    "FGM": "fgm", "FGA": "fga", "FG_PCT": "fg_pct",
    "FG3M": "fg3m", "FG3A": "fg3a", "FG3_PCT": "fg3_pct",
    "FTM": "ftm", "FTA": "fta", "FT_PCT": "ft_pct",
    "OREB": "oreb", "DREB": "dreb", "REB": "reb",
    "AST": "ast", "STL": "stl", "BLK": "blk", "TOV": "tov", "PF": "pf", "PTS": "pts",
}


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA)
    return conn


def upsert_player(conn, player):
    conn.execute(
        """INSERT INTO players (player_id, full_name, first_name, last_name, is_active)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(player_id) DO UPDATE SET
             full_name=excluded.full_name, first_name=excluded.first_name,
             last_name=excluded.last_name, is_active=excluded.is_active""",
        (player["id"], player["full_name"], player["first_name"],
         player["last_name"], int(player["is_active"])),
    )


def upsert_season_rows(conn, player_id, df):
    for _, row in df.iterrows():
        team = row["TEAM_ABBREVIATION"]
        is_total = 1 if team == "TOT" else 0
        values = {COLUMN_MAP[c]: row[c] for c in COLUMN_MAP if c in row}
        columns = ["player_id", "season_id", "team_abbreviation", "is_total_row", *values.keys()]
        placeholders = ", ".join("?" for _ in columns)
        col_list = ", ".join(columns)
        update_clause = ", ".join(f"{c}=excluded.{c}" for c in columns if c not in
                                   ("player_id", "season_id", "team_abbreviation"))
        conn.execute(
            f"""INSERT INTO season_stats ({col_list}) VALUES ({placeholders})
                ON CONFLICT(player_id, season_id, team_abbreviation)
                DO UPDATE SET {update_clause}""",
            (player_id, row["SEASON_ID"], team, is_total, *values.values()),
        )


def already_fetched(conn, player_id):
    row = conn.execute(
        "SELECT 1 FROM season_stats WHERE player_id = ? LIMIT 1", (player_id,)
    ).fetchone()
    return row is not None


def fetch_one_player(player_id, max_retries=3):
    """Returns a stats dataframe for a player, retrying transient failures and
    falling back to PlayerProfileV2 when PlayerCareerStats comes back empty
    (a known NBA API quirk for some recently-traded players)."""
    last_error = None
    for attempt in range(1, max_retries + 1):
        try:
            df = playercareerstats.PlayerCareerStats(player_id=player_id, timeout=30).get_data_frames()[0]
            if df.empty:
                time.sleep(REQUEST_DELAY_SECONDS)
                df = playerprofilev2.PlayerProfileV2(player_id=player_id, timeout=30).get_data_frames()[0]
            return df
        except Exception as e:
            last_error = e
            time.sleep(REQUEST_DELAY_SECONDS * attempt * 2)
    raise last_error


def fetch_players(player_list, skip_existing=True):
    conn = get_connection()
    total = len(player_list)
    print(f"Fetching {total} players (skip_existing={skip_existing})")

    skipped = 0
    for i, player in enumerate(player_list, start=1):
        upsert_player(conn, player)

        if skip_existing and already_fetched(conn, player["id"]):
            skipped += 1
            continue

        try:
            df = fetch_one_player(player["id"])
            upsert_season_rows(conn, player["id"], df)
            conn.commit()
            print(f"[{i}/{total}] {player['full_name']}: {len(df)} season rows")
        except Exception as e:
            print(f"[{i}/{total}] FAILED {player['full_name']}: {e}")
        time.sleep(REQUEST_DELAY_SECONDS)

    print(f"Done. Skipped {skipped} already-fetched players.")
    conn.close()


def fetch_active_players():
    fetch_players(players.get_active_players(), skip_existing=False)


def fetch_all_players():
    fetch_players(players.get_players(), skip_existing=True)


if __name__ == "__main__":
    import sys as _sys
    if len(_sys.argv) > 1 and _sys.argv[1] == "all":
        fetch_all_players()
    else:
        fetch_active_players()
