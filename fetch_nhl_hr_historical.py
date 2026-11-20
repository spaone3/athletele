"""Scrapes all-time NHL skater and goalie season stats from Hockey-Reference
via web.archive.org (bypasses HR's Cloudflare bot wall) and writes
web/data/nhl.json.

Fully replaces the existing NHL JSON. HTML is cached under
%TEMP%/athletele_nhl_hr_cache_v2/ so re-runs are cheap. Several Wayback captures
are tried per season because some captures are incomplete (see SNAPSHOT_YEARS).

Coverage: all NHL seasons from 1917-18 through the most recent completed season.
Multi-team seasons collapse to a single "NTM" row (matches MLB behavior).
Active flag = at least one season in the current or most recent season.
"""
import gzip
import json
import os
import re
import sys
import time
import urllib.request
from bs4 import BeautifulSoup

sys.stdout.reconfigure(encoding="utf-8")

# Wayback snapshots to try for each season page, newest first. Some captures of
# HR's league pages are INCOMPLETE — e.g. the 2020 and 2023 captures of the
# 2010-11 skaters page list 578 of ~890 players (no Ovechkin, no Thornton) — and
# a plain "closest to 2020" lookup silently produced ~14 seasons with a third of
# the league missing. So we try several captures and keep the most complete.
SNAPSHOT_YEARS = (2025, 2024, 2018, 2015)


def snapshot_candidates(end_year):
    """Wayback timestamps worth trying for a season, all after the season ended
    (mid-June of a later year, so playoffs are over)."""
    years = [y for y in SNAPSHOT_YEARS if y > end_year]
    if not years:  # the season that just finished: take the latest capture
        years = [end_year + 1]
    return [f"{y}0615" for y in years]


def wayback_url(ts, end_year, kind):
    return (f"https://web.archive.org/web/{ts}/https://www.hockey-reference.com"
            f"/leagues/NHL_{end_year}_{kind}.html")


FIRST_YEAR = 1918  # end-year of first NHL season (1917-18)
LAST_YEAR = 2026   # end-year of most recent season (2025-26 = 2026)
JSON_PATH = "web/data/nhl.json"
# v2: the v1 cache holds incomplete captures for several seasons — don't reuse it.
CACHE_DIR = os.path.join(
    os.environ.get("TEMP", "."), "athletele_nhl_hr_cache_v2"
)
# Stop trying captures once one has at least this share of the previous
# season's player count (rosters don't shrink by a third year over year,
# except the 1967 expansion direction, which only grows).
COMPLETE_RATIO = 0.9
SLEEP_SEC = 2.5
ACTIVE_MIN_END_YEAR = 2025  # any season ending 2025 or 2026 counts as active

SKATER_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "team", "label": "Team"}, {"key": "gp", "label": "GP"},
    {"key": "g", "label": "G"}, {"key": "a", "label": "A"}, {"key": "pts", "label": "PTS"},
    {"key": "pim", "label": "PIM"}, {"key": "plus_minus", "label": "+/-"}, {"key": "shots", "label": "SOG"},
]
GOALIE_COLUMNS = [
    {"key": "season", "label": "Season"}, {"key": "team", "label": "Team"}, {"key": "gp", "label": "GP"},
    {"key": "w", "label": "W"}, {"key": "l", "label": "L"}, {"key": "otl", "label": "OTL"},
    {"key": "ga", "label": "GA"}, {"key": "sa", "label": "SA"}, {"key": "sv_pct", "label": "SV%"},
    {"key": "gaa", "label": "GAA"}, {"key": "so", "label": "SO"},
]

# Historical franchise → modern ESPN slug (extends the aliases in app.js).
# Not used in the JSON — logos still resolve client-side. Just for reference.


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    data = urllib.request.urlopen(req, timeout=90).read()
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    return data.decode("utf-8", errors="replace")


_last_count = {}  # kind -> unique players in the previous season loaded


def _unique_players(html):
    return len({r["_pid"] for r in parse_rows(html)})


def load_html(end_year, kind):
    """kind: 'skaters' | 'goalies'. Tries several Wayback captures and keeps the
    one listing the most players (see SNAPSHOT_YEARS)."""
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, f"{end_year}_{kind}.html")
    if os.path.exists(path) and os.path.getsize(path) > 15_000:
        with open(path, "r", encoding="utf-8") as f:
            html = f.read()
        _last_count[kind] = _unique_players(html)
        return html

    want = COMPLETE_RATIO * _last_count.get(kind, 0)
    best_html, best_n, errors = None, -1, []
    for ts in snapshot_candidates(end_year):
        try:
            html = fetch(wayback_url(ts, end_year, kind))
        except Exception as e:
            errors.append(f"{ts}: {e}")
            time.sleep(SLEEP_SEC)
            continue
        n = _unique_players(html)
        if n > best_n:
            best_html, best_n = html, n
        time.sleep(SLEEP_SEC)
        if n >= want and n > 0:
            break
        print(f"    {end_year} {kind}: capture {ts} has only {n} players, trying another")
    if best_html is None:
        raise RuntimeError("; ".join(errors) or "no capture")
    if best_n < want:
        print(f"  WARNING {end_year} {kind}: best capture has {best_n} players "
              f"(previous season {_last_count.get(kind)}) — check this season")
    with open(path, "w", encoding="utf-8") as f:
        f.write(best_html)
    _last_count[kind] = best_n
    return best_html


def parse_rows(html):
    """Returns list of {normalized_key: value} for each data row, with _pid attached.
    Normalizes across old (data-stat=player, team_id, games_played, ...) and modern
    (name_display, team_name_abbr, games, ...) HR schemas.
    """
    soup = BeautifulSoup(html, "lxml")
    tbl = (soup.find("table", id="stats")
           or soup.find("table", id="player_stats")
           or soup.find("table", id="goalie_stats"))
    if not tbl:
        return []
    tbody = tbl.find("tbody")
    if not tbody:
        return []
    rows = tbody.find_all("tr", class_=lambda c: c != "thead")
    # Old key -> new key aliases (bidirectional lookup below).
    # Modern HR (2024+ snapshots) renamed the goalie data-stats; map them back
    # to the legacy keys the row builders read so both schemas parse identically.
    ALIAS = {
        "name_display": "player",
        "team_name_abbr": "team_id",
        "games": "games_played",
        "assists_es": "assists_ev",
        # modern goalie schema -> legacy goalie keys
        "goalie_games": "games_goalie",
        "goalie_wins": "wins_goalie",
        "goalie_losses": "losses_goalie",
        "goalie_ties": "ties_goalie",  # post-lockout this column holds OT losses
        "goalie_goals_against": "goals_against",
        "shots_against_goalie": "shots_against",
        "save_pct_goalie": "save_pct",
        "goalie_shutouts": "shutouts",
    }
    out = []
    for r in rows:
        rowdict = {}
        pid = None
        for td in r.find_all(["th", "td"]):
            ds = td.get("data-stat", "")
            if not ds or ds == "ranker":
                continue
            key = ALIAS.get(ds, ds)
            val = td.get_text(strip=True)
            rowdict[key] = val
            if key == "player":
                a = td.find("a")
                if a and "href" in a.attrs:
                    m = re.search(r"/players/[a-z]/([a-z0-9]+)\.html", a["href"])
                    if m:
                        pid = m.group(1)
        if pid:
            rowdict["_pid"] = pid
            out.append(rowdict)
    return out


def toint(s):
    if not s:
        return 0
    s = s.replace(",", "")
    try:
        return int(float(s))
    except Exception:
        return 0


def tofloat(s):
    if not s:
        return None
    try:
        return float(s)
    except Exception:
        return None


def to_season_str(end_year):
    start = end_year - 1
    return f"{start}-{str(end_year)[-2:]}"


def clean_name(s):
    return s.replace("*", "").replace("+", "").strip()


def collect_skaters():
    """pid -> {name, seasons: {end_year: {rows...}}}"""
    players = {}
    for end_year in range(FIRST_YEAR, LAST_YEAR + 1):
        try:
            html = load_html(end_year, "skaters")
        except Exception as e:
            print(f"  {end_year} skaters FAILED: {e}")
            continue
        rows = parse_rows(html)
        print(f"  {end_year} skaters: {len(rows)} rows")
        for r in rows:
            pid = r["_pid"]
            name = clean_name(r.get("player", ""))
            team = r.get("team_id", "")
            row = {
                "season": to_season_str(end_year),
                "team": team,
                "gp": toint(r.get("games_played", "")),
                "g": toint(r.get("goals", "")),
                "a": toint(r.get("assists", "")),
                "pts": toint(r.get("points", "")),
                "pim": toint(r.get("pen_min", "")),
                "plus_minus": toint(r.get("plus_minus", "")),
                "shots": toint(r.get("shots", "")),
            }
            if pid not in players:
                players[pid] = {"name": name, "seasons": {}}
            players[pid]["seasons"].setdefault(end_year, []).append(row)
    return players


def collect_goalies():
    players = {}
    for end_year in range(FIRST_YEAR, LAST_YEAR + 1):
        try:
            html = load_html(end_year, "goalies")
        except Exception as e:
            print(f"  {end_year} goalies FAILED: {e}")
            continue
        rows = parse_rows(html)
        print(f"  {end_year} goalies: {len(rows)} rows")
        for r in rows:
            pid = r["_pid"]
            name = clean_name(r.get("player", ""))
            team = r.get("team_id", "")
            # Older seasons had "ties" instead of OT losses. Post-2005 (lockout),
            # HR's "ties_goalie" data-stat holds OT losses. Use as OTL.
            otl = toint(r.get("losses_goalie_ot", "") or r.get("ties_goalie", ""))
            row = {
                "season": to_season_str(end_year),
                "team": team,
                "gp": toint(r.get("games_goalie", "")),
                "w": toint(r.get("wins_goalie", "")),
                "l": toint(r.get("losses_goalie", "")),
                "otl": otl,
                "ga": toint(r.get("goals_against", "")),
                "sa": toint(r.get("shots_against", "")),
                "sv_pct": tofloat(r.get("save_pct", "")),
                "gaa": tofloat(r.get("goals_against_avg", "")),
                "so": toint(r.get("shutouts", "")),
            }
            if pid not in players:
                players[pid] = {"name": name, "seasons": {}}
            players[pid]["seasons"].setdefault(end_year, []).append(row)
    return players


_AGG_TEAM = re.compile(r"^(TOT|\d+TM)$")


def collapse_seasons(seasons_by_year, keys):
    """Multi-team seasons collapse to one row per year with:
    - team: string for single-team, list of team codes for multi-team
    - team_stats: list of per-team rows (only when multi-team)
    Aggregate stats come from HR's aggregate row (team = 'TOT' or 'NTM'),
    else summed from the per-team rows.
    """
    out = []
    for end_year in sorted(seasons_by_year.keys()):
        rows = seasons_by_year[end_year]
        if len(rows) == 1:
            out.append(rows[0])
            continue
        team_rows = [r for r in rows if r.get("team") and not _AGG_TEAM.match(r["team"])]
        agg = next((r for r in rows if r.get("team") and _AGG_TEAM.match(r["team"])), None)
        if agg:
            merged = dict(agg)
        else:
            merged = dict(rows[0])
            for k in keys:
                if k in ("season", "team", "sv_pct", "gaa"):
                    continue
                merged[k] = sum((r.get(k) or 0) for r in team_rows)
        if len(team_rows) >= 2:
            merged["team"] = [r["team"] for r in team_rows]
            merged["team_stats"] = team_rows
        elif team_rows:
            merged["team"] = team_rows[0]["team"]
        out.append(merged)
    return out


def _defuze(name):
    """Replace U+FFFD (mojibake char) with 'e' — best-effort recovery for the
    common case where Wayback snapshots re-encoded French accents (é/è/ê) badly.
    """
    return name.replace("�", "e") if name else name


def _clean_name(a, b):
    """Pick the name without mojibake when both versions exist; otherwise defuze."""
    if not b:
        return _defuze(a)
    if not a:
        return _defuze(b)
    if "�" in a and "�" not in b:
        return b
    if "�" in b and "�" not in a:
        return a
    return _defuze(a)


def build_json(skaters, goalies):
    players_out = []
    skater_keys = [c["key"] for c in SKATER_COLUMNS]
    goalie_keys = [c["key"] for c in GOALIE_COLUMNS]

    goalie_pids = set(goalies.keys())

    # Goalies first (takes priority — if a player has goalie data anywhere, they're a goalie).
    # This handles Fleury et al. who occasionally show up in a skaters table.
    for pid, info in goalies.items():
        seasons = collapse_seasons(info["seasons"], goalie_keys)
        if not seasons:
            continue
        # Prefer the cleanest name across the two tables when available.
        skater_name = skaters.get(pid, {}).get("name") if pid in skaters else None
        full_name = _clean_name(info["name"], skater_name)
        is_active = any(int(str(s["season"]).split("-")[0]) + 1 >= ACTIVE_MIN_END_YEAR for s in seasons)
        players_out.append({
            "id": f"hr-{pid}",
            "full_name": full_name,
            "is_active": is_active,
            "stat_type": "goalie",
            "seasons": seasons,
        })

    for pid, info in skaters.items():
        if pid in goalie_pids:
            continue  # already emitted as goalie
        seasons = collapse_seasons(info["seasons"], skater_keys)
        if not seasons:
            continue
        is_active = any(int(str(s["season"]).split("-")[0]) + 1 >= ACTIVE_MIN_END_YEAR for s in seasons)
        players_out.append({
            "id": f"hr-{pid}",
            "full_name": _defuze(info["name"]),
            "is_active": is_active,
            "stat_type": "skater",
            "seasons": seasons,
        })

    players_out.sort(key=lambda p: p["full_name"])
    return {"columns": {"skater": SKATER_COLUMNS, "goalie": GOALIE_COLUMNS}, "players": players_out}


def main():
    print(f"Cache dir: {CACHE_DIR}")
    print(f"Fetching seasons {FIRST_YEAR}-{LAST_YEAR}")
    skaters = collect_skaters()
    goalies = collect_goalies()
    print(f"Unique skaters: {len(skaters)}, goalies: {len(goalies)}")
    data = build_json(skaters, goalies)
    active = sum(1 for p in data["players"] if p["is_active"])
    print(f"Total players: {len(data['players'])} ({active} active)")
    os.makedirs("web/data", exist_ok=True)
    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    print(f"Wrote {JSON_PATH}")


if __name__ == "__main__":
    main()
