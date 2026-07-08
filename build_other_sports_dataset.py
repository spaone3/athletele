"""Builds web/data/mlb.json, nfl.json, nhl.json from sports.db. Each file has
a `columns` config (for dynamic table rendering) and a `players` list, where
each player carries a `stat_type` telling the frontend which column set to use
(e.g. MLB hitters vs pitchers, NHL skaters vs goalies).
"""
import json
import sqlite3

DB_PATH = "sports.db"

MLB_HITTING_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "age", "label": "Age"}, {"key": "team", "label": "Team"},
    {"key": "g", "label": "G"}, {"key": "ab", "label": "AB"}, {"key": "r", "label": "R"}, {"key": "h", "label": "H"},
    {"key": "doubles", "label": "2B"}, {"key": "triples", "label": "3B"}, {"key": "hr", "label": "HR"},
    {"key": "rbi", "label": "RBI"}, {"key": "sb", "label": "SB"}, {"key": "cs", "label": "CS"},
    {"key": "bb", "label": "BB"}, {"key": "so", "label": "SO"}, {"key": "avg", "label": "AVG"},
    {"key": "obp", "label": "OBP"}, {"key": "slg", "label": "SLG"}, {"key": "ops", "label": "OPS"},
]
MLB_PITCHING_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "age", "label": "Age"}, {"key": "team", "label": "Team"},
    {"key": "g", "label": "G"}, {"key": "gs", "label": "GS"}, {"key": "w", "label": "W"}, {"key": "l", "label": "L"},
    {"key": "sv", "label": "SV"}, {"key": "ip", "label": "IP"}, {"key": "h", "label": "H"},
    {"key": "er", "label": "ER"}, {"key": "bb", "label": "BB"}, {"key": "so", "label": "SO"},
    {"key": "era", "label": "ERA"}, {"key": "whip", "label": "WHIP"},
]
NFL_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "team", "label": "Team"}, {"key": "position", "label": "Pos"},
    {"key": "g", "label": "G"}, {"key": "pass_att", "label": "PassAtt"}, {"key": "pass_yds", "label": "PassYds"},
    {"key": "pass_td", "label": "PassTD"}, {"key": "interceptions", "label": "INT"},
    {"key": "rush_att", "label": "RushAtt"}, {"key": "rush_yds", "label": "RushYds"}, {"key": "rush_td", "label": "RushTD"},
    {"key": "rec", "label": "Rec"}, {"key": "rec_yds", "label": "RecYds"}, {"key": "rec_td", "label": "RecTD"},
]
NHL_SKATER_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "team", "label": "Team"}, {"key": "gp", "label": "GP"},
    {"key": "g", "label": "G"}, {"key": "a", "label": "A"}, {"key": "pts", "label": "PTS"},
    {"key": "pim", "label": "PIM"}, {"key": "plus_minus", "label": "+/-"}, {"key": "shots", "label": "SOG"},
]
NHL_GOALIE_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "team", "label": "Team"}, {"key": "gp", "label": "GP"},
    {"key": "w", "label": "W"}, {"key": "l", "label": "L"}, {"key": "otl", "label": "OTL"},
    {"key": "ga", "label": "GA"}, {"key": "sa", "label": "SA"}, {"key": "sv_pct", "label": "SV%"},
    {"key": "gaa", "label": "GAA"}, {"key": "so", "label": "SO"},
]


def row_to_dict(row, keys):
    return {k: row[k] for k in keys}


def build_mlb():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    players = conn.execute("SELECT * FROM mlb_players ORDER BY full_name").fetchall()
    out = []
    for p in players:
        is_pitcher = bool(p["is_pitcher"])
        table = "mlb_pitching_stats" if is_pitcher else "mlb_hitting_stats"
        cols = MLB_PITCHING_COLUMNS if is_pitcher else MLB_HITTING_COLUMNS
        keys = [c["key"] for c in cols]
        rows = conn.execute(
            f"SELECT * FROM {table} WHERE player_id = ? ORDER BY season", (p["player_id"],)
        ).fetchall()
        if not rows:
            continue
        out.append({
            "id": p["player_id"],
            "full_name": p["full_name"],
            "is_active": bool(p["is_active"]),
            "stat_type": "pitching" if is_pitcher else "hitting",
            "seasons": [row_to_dict(r, keys) for r in rows],
        })
    return {"columns": {"hitting": MLB_HITTING_COLUMNS, "pitching": MLB_PITCHING_COLUMNS}, "players": out}


def build_nfl():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    players = conn.execute("SELECT * FROM nfl_players ORDER BY full_name").fetchall()
    keys = [c["key"] for c in NFL_COLUMNS]
    out = []
    for p in players:
        rows = conn.execute(
            "SELECT * FROM nfl_season_stats WHERE player_id = ? ORDER BY season", (p["player_id"],)
        ).fetchall()
        if not rows:
            continue
        out.append({
            "id": p["player_id"],
            "full_name": p["full_name"],
            "is_active": bool(p["is_active"]),
            "stat_type": "default",
            "seasons": [row_to_dict(r, keys) for r in rows],
        })
    return {"columns": {"default": NFL_COLUMNS}, "players": out}


def build_nhl():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    players = conn.execute("SELECT * FROM nhl_players ORDER BY full_name").fetchall()
    out = []
    for p in players:
        is_goalie = bool(p["is_goalie"])
        table = "nhl_goalie_stats" if is_goalie else "nhl_skater_stats"
        cols = NHL_GOALIE_COLUMNS if is_goalie else NHL_SKATER_COLUMNS
        keys = [c["key"] for c in cols]
        rows = conn.execute(
            f"SELECT * FROM {table} WHERE player_id = ? ORDER BY season", (p["player_id"],)
        ).fetchall()
        if not rows:
            continue
        out.append({
            "id": p["player_id"],
            "full_name": p["full_name"],
            "is_active": True,
            "stat_type": "goalie" if is_goalie else "skater",
            "seasons": [row_to_dict(r, keys) for r in rows],
        })
    return {"columns": {"skater": NHL_SKATER_COLUMNS, "goalie": NHL_GOALIE_COLUMNS}, "players": out}


if __name__ == "__main__":
    import os
    os.makedirs("web/data", exist_ok=True)

    for name, builder in (("mlb", build_mlb), ("nfl", build_nfl), ("nhl", build_nhl)):
        data = builder()
        with open(f"web/data/{name}.json", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        print(f"Wrote {len(data['players'])} players to web/data/{name}.json")
