"""Builds web/data.json from nba.db: per-game season stats for every player
that has at least one season of data, formatted like the Basketball-Reference
career table.
"""
import json
import sqlite3

DB_PATH = "nba.db"
OUT_PATH = "web/data/nba.json"

NBA_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "age", "label": "Age"}, {"key": "team", "label": "Team"},
    {"key": "g", "label": "G"}, {"key": "gs", "label": "GS"}, {"key": "mp", "label": "MP"},
    {"key": "fg", "label": "FG"}, {"key": "fga", "label": "FGA"}, {"key": "fg_pct", "label": "FG%"},
    {"key": "p3", "label": "3P"}, {"key": "p3a", "label": "3PA"}, {"key": "p3_pct", "label": "3P%"},
    {"key": "p2", "label": "2P"}, {"key": "p2a", "label": "2PA"}, {"key": "p2_pct", "label": "2P%"},
    {"key": "efg_pct", "label": "eFG%"},
    {"key": "ft", "label": "FT"}, {"key": "fta", "label": "FTA"}, {"key": "ft_pct", "label": "FT%"},
    {"key": "orb", "label": "ORB"}, {"key": "drb", "label": "DRB"}, {"key": "trb", "label": "TRB"},
    {"key": "ast", "label": "AST"}, {"key": "stl", "label": "STL"}, {"key": "blk", "label": "BLK"},
    {"key": "tov", "label": "TOV"}, {"key": "pf", "label": "PF"}, {"key": "pts", "label": "PTS"},
]


def per_game(total, gp):
    if gp in (None, 0) or total is None:
        return None
    return round(total / gp, 1)


def pct(value):
    return round(value, 3) if value is not None else None


def build():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row

    players = conn.execute("SELECT * FROM players ORDER BY full_name").fetchall()
    out_players = []

    for p in players:
        rows = conn.execute(
            """SELECT * FROM season_stats WHERE player_id = ? ORDER BY season_id""",
            (p["player_id"],),
        ).fetchall()
        if not rows:
            continue

        # Prefer the TOT row for a season if present (multi-team season).
        by_season = {}
        for r in rows:
            season = r["season_id"]
            if season not in by_season or r["is_total_row"]:
                by_season[season] = r

        seasons = []
        for season in sorted(by_season.keys()):
            r = by_season[season]
            gp = r["gp"] or 0
            fgm, fga, fg3m, fg3a = r["fgm"] or 0, r["fga"] or 0, r["fg3m"] or 0, r["fg3a"] or 0
            twopm, twopa = fgm - fg3m, fga - fg3a
            efg = round((fgm + 0.5 * fg3m) / fga, 3) if fga else None

            seasons.append({
                "season": season,
                "age": r["player_age"],
                "team": r["team_abbreviation"] if r["team_abbreviation"] != "TOT" else "TOT",
                "g": gp,
                "gs": r["gs"],
                "mp": per_game(r["min"], gp),
                "fg": per_game(fgm, gp),
                "fga": per_game(fga, gp),
                "fg_pct": pct(r["fg_pct"]),
                "p3": per_game(fg3m, gp),
                "p3a": per_game(fg3a, gp),
                "p3_pct": pct(r["fg3_pct"]),
                "p2": per_game(twopm, gp),
                "p2a": per_game(twopa, gp),
                "p2_pct": round(twopm / twopa, 3) if twopa else None,
                "efg_pct": efg,
                "ft": per_game(r["ftm"], gp),
                "fta": per_game(r["fta"], gp),
                "ft_pct": pct(r["ft_pct"]),
                "orb": per_game(r["oreb"], gp),
                "drb": per_game(r["dreb"], gp),
                "trb": per_game(r["reb"], gp),
                "ast": per_game(r["ast"], gp),
                "stl": per_game(r["stl"], gp),
                "blk": per_game(r["blk"], gp),
                "tov": per_game(r["tov"], gp),
                "pf": per_game(r["pf"], gp),
                "pts": per_game(r["pts"], gp),
            })

        out_players.append({
            "id": p["player_id"],
            "full_name": p["full_name"],
            "is_active": bool(p["is_active"]),
            "stat_type": "default",
            "seasons": seasons,
        })

    import os
    os.makedirs("web/data", exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump({"columns": {"default": NBA_COLUMNS}, "players": out_players}, f, ensure_ascii=False)

    print(f"Wrote {len(out_players)} players to {OUT_PATH}")


if __name__ == "__main__":
    build()
