"""Updates web/data/mlb.json in place, two jobs in one pass:

  1. Refreshes the CURRENT season (CURRENT_SEASON) — rerun any time to pull
     the latest stats; it replaces that season's rows wholesale.
  2. Tags each season row with `pos`: the player's MOST-PLAYED fielding position
     that year (max games across positions), falling back to the position the
     season-stats split reports when there's no fielding record (e.g. DH).
     Only the current season is re-tagged unless you pass --all-positions.

Talks to the public MLB Stats API directly with `requests` (the statsapi
package isn't installed and isn't needed). Responses are cached under the
scratchpad so re-runs are cheap. Existing seasons other than 2026 keep their
stats untouched — only `pos` is added to them.
"""
import json
import os
import sys
import time
from collections import defaultdict

import requests

sys.stdout.reconfigure(encoding="utf-8")

JSON_PATH = "web/data/mlb.json"
CURRENT_SEASON = 2026
API = "https://statsapi.mlb.com/api/v1"
CACHE_DIR = os.path.join(
    os.environ.get("TEMP", "."), "athletele_mlb_update_cache"
)
SLEEP = 0.15


def get_json(url, cache_key):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, cache_key + ".json")
    if os.path.exists(path) and os.path.getsize(path) > 2:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    r = requests.get(url, timeout=90)
    r.raise_for_status()
    data = r.json()
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f)
    time.sleep(SLEEP)
    return data


def splits(data):
    st = data.get("stats") or []
    return st[0].get("splits", []) if st else []


# ── Phase 1: current-season stats ──────────────────────────────────────────
def hitting_row(season, team, st):
    return {
        "season": str(season), "age": st.get("age"), "team": team,
        "g": st.get("gamesPlayed"), "ab": st.get("atBats"), "r": st.get("runs"),
        "h": st.get("hits"), "doubles": st.get("doubles"), "triples": st.get("triples"),
        "hr": st.get("homeRuns"), "rbi": st.get("rbi"), "sb": st.get("stolenBases"),
        "cs": st.get("caughtStealing"), "bb": st.get("baseOnBalls"), "so": st.get("strikeOuts"),
        "avg": st.get("avg"), "obp": st.get("obp"), "slg": st.get("slg"), "ops": st.get("ops"),
    }


def pitching_row(season, team, st):
    return {
        "season": str(season), "age": st.get("age"), "team": team,
        "g": st.get("gamesPlayed"), "gs": st.get("gamesStarted"), "w": st.get("wins"),
        "l": st.get("losses"), "sv": st.get("saves"), "ip": st.get("inningsPitched"),
        "h": st.get("hits"), "er": st.get("earnedRuns"), "bb": st.get("baseOnBalls"),
        "so": st.get("strikeOuts"), "era": st.get("era"), "whip": st.get("whip"),
    }


BUILD = {"hitting": hitting_row, "pitching": pitching_row}


def fetch_current_season():
    """-> {pid: {"name", "hitting": {"team_rows","agg","pos"}, "pitching": {...}}}

    Hitting and pitching are kept apart: playerPool=ALL returns pitchers' batting
    lines and position players' mop-up pitching, and mixing them into one list
    produced bogus "multi-team" seasons (e.g. a reliever's pitching line stored
    under a hitting row)."""
    teams = get_json(
        f"{API}/teams?sportId=1&season={CURRENT_SEASON}", f"teams_{CURRENT_SEASON}"
    )["teams"]
    print(f"  {len(teams)} teams for {CURRENT_SEASON}")

    out = {}

    def slot(s, group):
        e = out.setdefault(s["player"]["id"], {"name": s["player"]["fullName"]})
        return e.setdefault(group, {"team_rows": [], "agg": None, "pos": None})

    for group in ("hitting", "pitching"):
        # per-team rows (teamId tells us the club; the split itself omits it)
        for t in teams:
            tid, abbr = t["id"], t["abbreviation"]
            url = (f"{API}/stats?stats=season&group={group}&season={CURRENT_SEASON}"
                   f"&sportId=1&teamId={tid}&limit=1000&playerPool=ALL")
            for s in splits(get_json(url, f"{CURRENT_SEASON}_{group}_{tid}")):
                slot(s, group)["team_rows"].append(BUILD[group](CURRENT_SEASON, abbr, s["stat"]))
        # league-wide aggregate (used as the combined row for multi-team players)
        url = (f"{API}/stats?stats=season&group={group}&season={CURRENT_SEASON}"
               f"&sportId=1&limit=5000&playerPool=ALL")
        for s in splits(get_json(url, f"{CURRENT_SEASON}_{group}_agg")):
            g = slot(s, group)
            g["agg"] = BUILD[group](CURRENT_SEASON, "", s["stat"])
            g["pos"] = (s.get("position") or {}).get("abbreviation")
        print(f"  {group}: {sum(1 for v in out.values() if group in v)} players")
    return out


def pick_group(entry, existing_type, fielding_pos):
    """Which stat line to store. Existing players keep their stat_type; new
    players are pitchers if they mostly fielded as P (or only pitched)."""
    if existing_type in entry:
        return existing_type
    if existing_type:  # e.g. a pitcher with only a batting line this year
        return None
    if "pitching" in entry and (fielding_pos == "P" or "hitting" not in entry):
        return "pitching"
    return "hitting" if "hitting" in entry else None


def season_rows(entry):
    """Match the file's convention: single team = one row; multi-team = a
    blank-team aggregate row followed by one row per club."""
    rows = entry["team_rows"]
    if len(rows) <= 1:
        return rows
    agg = entry["agg"] or dict(rows[0], team="")
    return [agg] + rows


# ── Phase 2: most-played position per season ───────────────────────────────
def fetch_positions(seasons):
    """-> {(pid, season_str): 'POS'}"""
    pos = {}
    for i, season in enumerate(seasons, 1):
        # fielding: one split per position played -> pick the most games
        best = defaultdict(lambda: (-1, None))
        try:
            url = (f"{API}/stats?stats=season&group=fielding&season={season}"
                   f"&sportId=1&limit=5000&playerPool=ALL")
            for s in splits(get_json(url, f"field_{season}")):
                pid = s["player"]["id"]
                g = s["stat"].get("games") or 0
                ab = (s.get("position") or {}).get("abbreviation")
                if ab and g > best[pid][0]:
                    best[pid] = (g, ab)
        except Exception as e:
            print(f"    {season} fielding failed: {e}")
        for pid, (_, ab) in best.items():
            if ab:
                pos[(pid, str(season))] = ab
        # fallback for players with no fielding record (DH, etc.)
        for group in ("hitting", "pitching"):
            try:
                url = (f"{API}/stats?stats=season&group={group}&season={season}"
                       f"&sportId=1&limit=5000&playerPool=ALL")
                for s in splits(get_json(url, f"{group}_{season}_agg")):
                    pid = s["player"]["id"]
                    key = (pid, str(season))
                    if key in pos:
                        continue
                    ab = (s.get("position") or {}).get("abbreviation")
                    if ab:
                        pos[key] = ab
            except Exception as e:
                print(f"    {season} {group} failed: {e}")
        if i % 20 == 0 or i == len(seasons):
            print(f"  positions: {i}/{len(seasons)} seasons, {len(pos)} entries")
    return pos


def main():
    all_positions = "--all-positions" in sys.argv
    print(f"Cache: {CACHE_DIR}")
    with open(JSON_PATH, encoding="utf-8") as f:
        data = json.load(f)
    players = {p["id"]: p for p in data["players"]}
    print(f"Loaded {len(players)} players")

    print(f"\nPhase 1: refreshing {CURRENT_SEASON}...")
    cur = fetch_current_season()
    field_pos = fetch_positions([str(CURRENT_SEASON)])
    replaced = added = new_players = dropped = 0
    for pid, entry in cur.items():
        p = players.get(pid)
        group = pick_group(entry, p and p["stat_type"],
                           field_pos.get((pid, str(CURRENT_SEASON))))
        rows = season_rows(entry[group]) if group else []
        if not rows:
            # nothing of this player's type this season: strip any stale
            # wrong-type rows an earlier buggy run may have written
            if p is not None:
                want_pitch = p["stat_type"] == "pitching"
                before = len(p["seasons"])
                p["seasons"] = [s for s in p["seasons"]
                                if str(s["season"]) != str(CURRENT_SEASON)
                                or ("ip" in s) == want_pitch]
                dropped += before - len(p["seasons"])
            continue
        if p is None:
            p = {"id": pid, "full_name": entry["name"], "is_active": True,
                 "stat_type": group, "seasons": []}
            players[pid] = p
            data["players"].append(p)
            new_players += 1
        had = any(str(s["season"]) == str(CURRENT_SEASON) for s in p["seasons"])
        p["seasons"] = [s for s in p["seasons"] if str(s["season"]) != str(CURRENT_SEASON)]
        p["seasons"].extend(rows)
        p["is_active"] = True
        replaced += 1 if had else 0
        added += 0 if had else 1
    print(f"  {replaced} players' {CURRENT_SEASON} refreshed, {added} gained one, "
          f"{new_players} brand-new players, {dropped} stray rows removed")

    # Older seasons were all tagged by an earlier full run; only redo them on request.
    if all_positions:
        seasons = sorted({str(s["season"]) for p in data["players"] for s in p["seasons"]})
    else:
        seasons = [str(CURRENT_SEASON)]
    print(f"\nPhase 2: positions for {len(seasons)} season(s)...")
    pos = fetch_positions(seasons)

    tagged = 0
    for p in data["players"]:
        for s in p["seasons"]:
            ab = pos.get((p["id"], str(s["season"])))
            if ab:
                s["pos"] = ab
                tagged += 1
    print(f"  tagged {tagged} season rows with a position")

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    print(f"\nWrote {JSON_PATH} ({len(data['players'])} players)")


if __name__ == "__main__":
    main()
