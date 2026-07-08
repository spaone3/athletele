"""Rebuilds MLB data for the whole league, all-time. Two phases:
  1. discover_players(): walk every MLB season 1876-2025 to build the full
     set of player ids that ever appeared (fast, ~150 calls).
  2. fetch_player_stats(): for each unique player, pull their career
     year-by-year stats (hitting or pitching) with team info, using the
     hydrated `person` endpoint (the yearByYear stat type alone omits team).
Resumable: rerunning skips players that already have season rows.
"""
import sqlite3
import sys
import time

import statsapi

sys.stdout.reconfigure(encoding="utf-8")

DB_PATH = "sports.db"
REQUEST_DELAY_SECONDS = 0.3
FIRST_SEASON = 1876
LAST_SEASON = 2025

SCHEMA = """
CREATE TABLE IF NOT EXISTS mlb_players (
    player_id INTEGER PRIMARY KEY,
    full_name TEXT NOT NULL,
    is_pitcher INTEGER NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mlb_hitting_stats (
    player_id INTEGER, season TEXT, team TEXT, age INTEGER,
    g INTEGER, ab INTEGER, r INTEGER, h INTEGER, doubles INTEGER, triples INTEGER,
    hr INTEGER, rbi INTEGER, sb INTEGER, cs INTEGER, bb INTEGER, so INTEGER,
    avg TEXT, obp TEXT, slg TEXT, ops TEXT,
    PRIMARY KEY (player_id, season, team)
);
CREATE TABLE IF NOT EXISTS mlb_pitching_stats (
    player_id INTEGER, season TEXT, team TEXT, age INTEGER,
    g INTEGER, gs INTEGER, w INTEGER, l INTEGER, sv INTEGER, ip TEXT,
    h INTEGER, er INTEGER, bb INTEGER, so INTEGER, era TEXT, whip TEXT,
    PRIMARY KEY (player_id, season, team)
);
CREATE TABLE IF NOT EXISTS mlb_discovered_players (
    player_id INTEGER PRIMARY KEY,
    full_name TEXT,
    is_pitcher INTEGER,
    is_active INTEGER
);
"""


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA)
    return conn


def reset_for_rebuild(conn):
    conn.executescript("""
        DROP TABLE IF EXISTS mlb_players;
        DROP TABLE IF EXISTS mlb_hitting_stats;
        DROP TABLE IF EXISTS mlb_pitching_stats;
        DROP TABLE IF EXISTS mlb_discovered_players;
    """)
    conn.executescript(SCHEMA)
    conn.commit()


def discover_players(conn):
    existing = conn.execute("SELECT COUNT(*) FROM mlb_discovered_players").fetchone()[0]
    if existing > 0:
        print(f"Discovery already done ({existing} players). Skipping.")
        return

    print(f"Discovering players across {FIRST_SEASON}-{LAST_SEASON}...")
    seen = {}
    for year in range(FIRST_SEASON, LAST_SEASON + 1):
        try:
            data = statsapi.get("sports_players", {"season": year, "sportId": 1})
        except Exception as e:
            print(f"  {year}: FAILED {e}")
            continue
        for p in data.get("people", []):
            pid = p["id"]
            if pid in seen:
                continue
            is_pitcher = 1 if p.get("primaryPosition", {}).get("code") == "1" else 0
            is_active = 1 if p.get("active") else 0
            seen[pid] = (p.get("fullName", ""), is_pitcher, is_active)
        if year % 10 == 0:
            print(f"  ...through {year}: {len(seen)} unique players so far")
        time.sleep(0.15)

    for pid, (name, is_pitcher, is_active) in seen.items():
        conn.execute(
            "INSERT INTO mlb_discovered_players (player_id, full_name, is_pitcher, is_active) VALUES (?,?,?,?)",
            (pid, name, is_pitcher, is_active),
        )
    conn.commit()
    print(f"Discovery complete: {len(seen)} unique players.")


def build_team_abbr_map():
    teams = statsapi.get("teams", {"sportId": 1, "activeStatus": "both"})["teams"]
    return {t["id"]: t.get("abbreviation", t.get("name", "")) for t in teams}


def already_fetched(conn, player_id):
    row = conn.execute("SELECT 1 FROM mlb_players WHERE player_id = ?", (player_id,)).fetchone()
    return row is not None


def fetch_player_stats(conn, team_abbr):
    players = conn.execute("SELECT player_id, full_name, is_pitcher, is_active FROM mlb_discovered_players").fetchall()
    total = len(players)
    print(f"Fetching career stats for {total} players...")

    skipped = 0
    for i, (pid, name, is_pitcher, is_active) in enumerate(players, start=1):
        if already_fetched(conn, pid):
            skipped += 1
            continue

        conn.execute(
            """INSERT INTO mlb_players (player_id, full_name, is_pitcher, is_active) VALUES (?, ?, ?, ?)
               ON CONFLICT(player_id) DO UPDATE SET full_name=excluded.full_name,
                 is_pitcher=excluded.is_pitcher, is_active=excluded.is_active""",
            (pid, name, is_pitcher, is_active),
        )

        group = "pitching" if is_pitcher else "hitting"
        try:
            data = statsapi.get("person", {"personId": pid, "hydrate": f"stats(group=[{group}],type=[yearByYear])"})
            people = data.get("people", [])
            splits = []
            if people and people[0].get("stats"):
                splits = people[0]["stats"][0].get("splits", [])

            count = 0
            for s in splits:
                stats = s.get("stat", {})
                season = s.get("season")
                team_id = s.get("team", {}).get("id")
                team_abbreviation = team_abbr.get(team_id, "")

                if is_pitcher:
                    conn.execute(
                        """INSERT INTO mlb_pitching_stats
                           (player_id, season, team, age, g, gs, w, l, sv, ip, h, er, bb, so, era, whip)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                           ON CONFLICT(player_id, season, team) DO UPDATE SET
                             age=excluded.age, g=excluded.g, gs=excluded.gs, w=excluded.w, l=excluded.l,
                             sv=excluded.sv, ip=excluded.ip, h=excluded.h, er=excluded.er, bb=excluded.bb,
                             so=excluded.so, era=excluded.era, whip=excluded.whip""",
                        (pid, season, team_abbreviation, stats.get("age"), stats.get("gamesPlayed"),
                         stats.get("gamesStarted"), stats.get("wins"), stats.get("losses"),
                         stats.get("saves"), stats.get("inningsPitched"), stats.get("hits"),
                         stats.get("earnedRuns"), stats.get("baseOnBalls"), stats.get("strikeOuts"),
                         stats.get("era"), stats.get("whip")),
                    )
                else:
                    conn.execute(
                        """INSERT INTO mlb_hitting_stats
                           (player_id, season, team, age, g, ab, r, h, doubles, triples, hr, rbi, sb, cs, bb, so, avg, obp, slg, ops)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                           ON CONFLICT(player_id, season, team) DO UPDATE SET
                             age=excluded.age, g=excluded.g, ab=excluded.ab, r=excluded.r, h=excluded.h,
                             doubles=excluded.doubles, triples=excluded.triples, hr=excluded.hr, rbi=excluded.rbi,
                             sb=excluded.sb, cs=excluded.cs, bb=excluded.bb, so=excluded.so,
                             avg=excluded.avg, obp=excluded.obp, slg=excluded.slg, ops=excluded.ops""",
                        (pid, season, team_abbreviation, stats.get("age"), stats.get("gamesPlayed"),
                         stats.get("atBats"), stats.get("runs"), stats.get("hits"), stats.get("doubles"),
                         stats.get("triples"), stats.get("homeRuns"), stats.get("rbi"), stats.get("stolenBases"),
                         stats.get("caughtStealing"), stats.get("baseOnBalls"), stats.get("strikeOuts"),
                         stats.get("avg"), stats.get("obp"), stats.get("slg"), stats.get("ops")),
                    )
                count += 1
            conn.commit()
            if i % 50 == 0 or i == total:
                print(f"[{i}/{total}] {name}: {count} seasons (skipped {skipped} already done)")
        except Exception as e:
            print(f"[{i}/{total}] FAILED {name}: {e}")
        time.sleep(REQUEST_DELAY_SECONDS)

    print(f"Done. Skipped {skipped} already-fetched players.")


if __name__ == "__main__":
    conn = get_connection()
    if len(sys.argv) > 1 and sys.argv[1] == "reset":
        reset_for_rebuild(conn)
    discover_players(conn)
    team_abbr_map = build_team_abbr_map()
    fetch_player_stats(conn, team_abbr_map)
    conn.close()
