"""Fetches active rosters + season stats for three specific teams (Red Sox/MLB,
Patriots/NFL, Bruins/NHL) into sports.db. Kept narrow on purpose: full
historical pulls for these sports are a later step.
"""
import sqlite3
import sys
import time

import requests
import statsapi

sys.stdout.reconfigure(encoding="utf-8")

DB_PATH = "sports.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS mlb_players (
    player_id INTEGER PRIMARY KEY,
    full_name TEXT NOT NULL,
    is_pitcher INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mlb_hitting_stats (
    player_id INTEGER, season TEXT, team TEXT, age INTEGER,
    g INTEGER, ab INTEGER, r INTEGER, h INTEGER, doubles INTEGER, triples INTEGER,
    hr INTEGER, rbi INTEGER, sb INTEGER, cs INTEGER, bb INTEGER, so INTEGER,
    avg TEXT, obp TEXT, slg TEXT, ops TEXT,
    PRIMARY KEY (player_id, season)
);
CREATE TABLE IF NOT EXISTS mlb_pitching_stats (
    player_id INTEGER, season TEXT, team TEXT, age INTEGER,
    g INTEGER, gs INTEGER, w INTEGER, l INTEGER, sv INTEGER, ip TEXT,
    h INTEGER, er INTEGER, bb INTEGER, so INTEGER, era TEXT, whip TEXT,
    PRIMARY KEY (player_id, season)
);

CREATE TABLE IF NOT EXISTS nfl_players (
    player_id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    position TEXT
);
CREATE TABLE IF NOT EXISTS nfl_season_stats (
    player_id TEXT, season INTEGER, team TEXT, position TEXT,
    g INTEGER,
    pass_att INTEGER, pass_yds INTEGER, pass_td INTEGER, interceptions INTEGER,
    rush_att INTEGER, rush_yds INTEGER, rush_td INTEGER,
    rec INTEGER, rec_yds INTEGER, rec_td INTEGER,
    PRIMARY KEY (player_id, season)
);

CREATE TABLE IF NOT EXISTS nhl_players (
    player_id INTEGER PRIMARY KEY,
    full_name TEXT NOT NULL,
    position TEXT,
    is_goalie INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nhl_skater_stats (
    player_id INTEGER, season TEXT, team TEXT,
    gp INTEGER, g INTEGER, a INTEGER, pts INTEGER, pim INTEGER,
    plus_minus INTEGER, shots INTEGER,
    PRIMARY KEY (player_id, season)
);
CREATE TABLE IF NOT EXISTS nhl_goalie_stats (
    player_id INTEGER, season TEXT, team TEXT,
    gp INTEGER, w INTEGER, l INTEGER, otl INTEGER,
    ga INTEGER, sa INTEGER, sv_pct TEXT, gaa TEXT, so INTEGER,
    PRIMARY KEY (player_id, season)
);
"""


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA)
    return conn


# ---------------- MLB (Red Sox, team id 111) ----------------

def fetch_mlb(conn, team_id=111):
    roster = statsapi.get("team_roster", {"teamId": team_id, "rosterType": "active"})["roster"]
    print(f"MLB: {len(roster)} active Red Sox players")

    for entry in roster:
        pid = entry["person"]["id"]
        name = entry["person"]["fullName"]
        is_pitcher = 1 if entry["position"]["code"] == "1" else 0
        conn.execute(
            """INSERT INTO mlb_players (player_id, full_name, is_pitcher) VALUES (?, ?, ?)
               ON CONFLICT(player_id) DO UPDATE SET full_name=excluded.full_name, is_pitcher=excluded.is_pitcher""",
            (pid, name, is_pitcher),
        )

        group = "pitching" if is_pitcher else "hitting"
        try:
            data = statsapi.player_stat_data(pid, group=group, type="yearByYear")
            rows = [s for s in data["stats"] if s.get("group") == group or "stats" in s]
            count = 0
            for s in data["stats"]:
                stats = s["stats"]
                season = s["season"]
                team_abbrev = s.get("team", {}).get("abbreviation", "") if isinstance(s.get("team"), dict) else ""
                if is_pitcher:
                    conn.execute(
                        """INSERT INTO mlb_pitching_stats
                           (player_id, season, team, age, g, gs, w, l, sv, ip, h, er, bb, so, era, whip)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                           ON CONFLICT(player_id, season) DO UPDATE SET
                             team=excluded.team, age=excluded.age, g=excluded.g, gs=excluded.gs,
                             w=excluded.w, l=excluded.l, sv=excluded.sv, ip=excluded.ip, h=excluded.h,
                             er=excluded.er, bb=excluded.bb, so=excluded.so, era=excluded.era, whip=excluded.whip""",
                        (pid, season, team_abbrev, stats.get("age"), stats.get("gamesPlayed"),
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
                           ON CONFLICT(player_id, season) DO UPDATE SET
                             team=excluded.team, age=excluded.age, g=excluded.g, ab=excluded.ab, r=excluded.r,
                             h=excluded.h, doubles=excluded.doubles, triples=excluded.triples, hr=excluded.hr,
                             rbi=excluded.rbi, sb=excluded.sb, cs=excluded.cs, bb=excluded.bb, so=excluded.so,
                             avg=excluded.avg, obp=excluded.obp, slg=excluded.slg, ops=excluded.ops""",
                        (pid, season, team_abbrev, stats.get("age"), stats.get("gamesPlayed"),
                         stats.get("atBats"), stats.get("runs"), stats.get("hits"), stats.get("doubles"),
                         stats.get("triples"), stats.get("homeRuns"), stats.get("rbi"), stats.get("stolenBases"),
                         stats.get("caughtStealing"), stats.get("baseOnBalls"), stats.get("strikeOuts"),
                         stats.get("avg"), stats.get("obp"), stats.get("slg"), stats.get("ops")),
                    )
                count += 1
            conn.commit()
            print(f"  {name}: {count} seasons")
        except Exception as e:
            print(f"  FAILED {name}: {e}")
        time.sleep(0.3)


# ---------------- NFL (Patriots) ----------------

def fetch_nfl(conn, team="NE", seasons=range(2015, 2026)):
    import pandas as pd

    print("NFL: downloading nflverse player_stats + rosters...")
    stats_df = pd.read_csv(
        "https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats.csv",
        low_memory=False,
    )

    patriots_ids = set()
    roster_info = {}
    for year in seasons:
        try:
            roster = pd.read_csv(
                f"https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{year}.csv",
                low_memory=False,
            )
        except Exception:
            continue
        ne = roster[(roster["team"] == team) & (roster["status"] == "ACT")]
        for _, row in ne.iterrows():
            pid = row["gsis_id"]
            if pd.isna(pid):
                continue
            patriots_ids.add(pid)
            roster_info[pid] = (row["full_name"], row["position"])

    print(f"NFL: {len(patriots_ids)} unique active Patriots player-seasons found")

    team_stats = stats_df[stats_df["player_id"].isin(patriots_ids) & (stats_df["season_type"] == "REG")]
    grouped = team_stats.groupby(["player_id", "season"])

    count = 0
    for (pid, season), group in grouped:
        full_name, position = roster_info.get(pid, (group.iloc[0]["player_display_name"], group.iloc[0]["position"]))
        season_team = group["recent_team"].mode().iat[0] if not group["recent_team"].mode().empty else team
        conn.execute(
            """INSERT INTO nfl_players (player_id, full_name, position) VALUES (?, ?, ?)
               ON CONFLICT(player_id) DO UPDATE SET full_name=excluded.full_name, position=excluded.position""",
            (pid, full_name, position),
        )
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
    print(f"NFL: wrote {count} player-season rows")


# ---------------- NHL (Bruins) ----------------

def fetch_nhl(conn, team="BOS"):
    roster = requests.get(f"https://api-web.nhle.com/v1/roster/{team}/current").json()
    all_players = roster.get("forwards", []) + roster.get("defensemen", [])
    goalies = roster.get("goalies", [])
    print(f"NHL: {len(all_players)} skaters, {len(goalies)} goalies on Bruins")

    for p in all_players + goalies:
        pid = p["id"]
        name = f"{p['firstName']['default']} {p['lastName']['default']}"
        is_goalie = 1 if p in goalies else 0
        conn.execute(
            """INSERT INTO nhl_players (player_id, full_name, position, is_goalie) VALUES (?, ?, ?, ?)
               ON CONFLICT(player_id) DO UPDATE SET full_name=excluded.full_name,
                 position=excluded.position, is_goalie=excluded.is_goalie""",
            (pid, name, p.get("positionCode", ""), is_goalie),
        )

        try:
            landing = requests.get(f"https://api-web.nhle.com/v1/player/{pid}/landing").json()
            season_totals = [
                s for s in landing.get("seasonTotals", [])
                if s.get("leagueAbbrev") == "NHL" and s.get("gameTypeId") == 2
            ]
            for s in season_totals:
                season = str(s["season"])
                team_abbrev = s.get("teamCommonName", {}).get("default", "")
                if is_goalie:
                    sa = s.get("shotsAgainst")
                    ga = s.get("goalsAgainst")
                    conn.execute(
                        """INSERT INTO nhl_goalie_stats
                           (player_id, season, team, gp, w, l, otl, ga, sa, sv_pct, gaa, so)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                           ON CONFLICT(player_id, season) DO UPDATE SET
                             team=excluded.team, gp=excluded.gp, w=excluded.w, l=excluded.l, otl=excluded.otl,
                             ga=excluded.ga, sa=excluded.sa, sv_pct=excluded.sv_pct, gaa=excluded.gaa, so=excluded.so""",
                        (pid, season, team_abbrev, s.get("gamesPlayed"), s.get("wins"), s.get("losses"),
                         s.get("otLosses"), ga, sa, s.get("savePctg"), s.get("goalsAgainstAvg"), s.get("shutouts")),
                    )
                else:
                    conn.execute(
                        """INSERT INTO nhl_skater_stats
                           (player_id, season, team, gp, g, a, pts, pim, plus_minus, shots)
                           VALUES (?,?,?,?,?,?,?,?,?,?)
                           ON CONFLICT(player_id, season) DO UPDATE SET
                             team=excluded.team, gp=excluded.gp, g=excluded.g, a=excluded.a, pts=excluded.pts,
                             pim=excluded.pim, plus_minus=excluded.plus_minus, shots=excluded.shots""",
                        (pid, season, team_abbrev, s.get("gamesPlayed"), s.get("goals"), s.get("assists"),
                         s.get("points"), s.get("pim"), s.get("plusMinus"), s.get("shots")),
                    )
            conn.commit()
            print(f"  {name}: {len(season_totals)} NHL seasons")
        except Exception as e:
            print(f"  FAILED {name}: {e}")
        time.sleep(0.3)


if __name__ == "__main__":
    conn = get_connection()
    fetch_mlb(conn)
    fetch_nhl(conn)
    fetch_nfl(conn)
    conn.close()
