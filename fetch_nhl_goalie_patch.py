"""Patch broken goalie seasons (2022-23 .. 2025-26) in web/data/nhl.json.

Modern Hockey-Reference snapshots (2024+) renamed the goalie data-stat
attributes, so the original scrape zeroed out gp/w/l/ga/sa/sv% for those
seasons (only GAA, whose data-stat is unchanged, survived). This re-fetches
just the affected league goalie pages, re-parses them with the corrected
alias map now in fetch_nhl_hr_historical.py, and replaces the matching
(hr-pid, season) rows in place. Everything else in the JSON is untouched.
"""
import json

import fetch_nhl_hr_historical as hr

BROKEN_END_YEARS = [2023, 2024, 2025, 2026]  # 2022-23 .. 2025-26
JSON_PATH = "web/data/nhl.json"
GOALIE_KEYS = [c["key"] for c in hr.GOALIE_COLUMNS]


def build_patched_seasons():
    """pid -> {end_year -> collapsed season row} for the broken years."""
    per_pid = {}  # pid -> {end_year: [raw rows]}
    for end_year in BROKEN_END_YEARS:
        html = hr.load_html(end_year, "goalies")
        rows = hr.parse_rows(html)
        print(f"  {end_year} goalies: {len(rows)} rows")
        for r in rows:
            pid = r["_pid"]
            row = {
                "season": hr.to_season_str(end_year),
                "team": r.get("team_id", ""),
                "gp": hr.toint(r.get("games_goalie", "")),
                "w": hr.toint(r.get("wins_goalie", "")),
                "l": hr.toint(r.get("losses_goalie", "")),
                "otl": hr.toint(r.get("losses_goalie_ot", "") or r.get("ties_goalie", "")),
                "ga": hr.toint(r.get("goals_against", "")),
                "sa": hr.toint(r.get("shots_against", "")),
                "sv_pct": hr.tofloat(r.get("save_pct", "")),
                "gaa": hr.tofloat(r.get("goals_against_avg", "")),
                "so": hr.toint(r.get("shutouts", "")),
            }
            per_pid.setdefault(pid, {}).setdefault(end_year, []).append(row)

    patched = {}
    for pid, by_year in per_pid.items():
        collapsed = hr.collapse_seasons(by_year, GOALIE_KEYS)
        patched[pid] = {row["season"]: row for row in collapsed}
    return patched


def main():
    patched = build_patched_seasons()
    broken_seasons = {hr.to_season_str(y) for y in BROKEN_END_YEARS}

    with open(JSON_PATH, encoding="utf-8") as f:
        data = json.load(f)

    replaced = 0
    unmatched = 0
    for p in data["players"]:
        if p.get("stat_type") != "goalie":
            continue
        pid = p["id"][3:] if p["id"].startswith("hr-") else None
        for i, s in enumerate(p["seasons"]):
            if s["season"] not in broken_seasons:
                continue
            new_row = patched.get(pid, {}).get(s["season"]) if pid else None
            if new_row is None:
                unmatched += 1
                continue
            p["seasons"][i] = new_row
            replaced += 1

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)

    print(f"Replaced {replaced} goalie season rows; {unmatched} unmatched (kept as-is).")
    print(f"Wrote {JSON_PATH}")


if __name__ == "__main__":
    main()
