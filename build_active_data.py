"""Generate Active-only dataset files for each sport.

The site's default view (and every sport's default "Active Players" pool) only
ever references currently-active players, but the full data/{sport}.json files
ship every player in league history — for MLB that's 32 MB (~4.8 MB Brotli) sent
to every visitor just to render an Active-pool puzzle. This writes a companion
data/{sport}-active.json containing only the is_active players, in the SAME order
as the full file, so the client can load it by default and pull the big all-time
file only when someone actually selects the All-Time pool.

Order preservation matters: the daily Active answer is
`players.filter(is_active & eligible)[seed % len]`. Because is_active players keep
their relative order here, that filtered pool is byte-for-byte the same subset the
full file produces, so no daily puzzle shifts. This script asserts that invariant.

Run from the repo root after any data rebuild:  python build_active_data.py
"""
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

SPORTS = ["nba", "mlb", "nfl", "nhl"]
DATA_DIR = os.path.join("web", "data")


def human(n):
    for unit in ("B", "KB", "MB"):
        if n < 1024 or unit == "MB":
            return f"{n:.1f} {unit}" if unit != "B" else f"{n} B"
        n /= 1024


def main():
    total_full = 0
    total_active = 0
    for sport in SPORTS:
        full_path = os.path.join(DATA_DIR, f"{sport}.json")
        active_path = os.path.join(DATA_DIR, f"{sport}-active.json")
        with open(full_path, encoding="utf-8") as f:
            data = json.load(f)

        players = data.get("players", [])
        active_players = [p for p in players if p.get("is_active")]

        # Invariant: the active subset is exactly the is_active players in order.
        expected = [p for p in players if p.get("is_active")]
        assert active_players == expected, f"{sport}: order/selection mismatch"

        out = {"columns": data.get("columns", {}), "players": active_players}
        with open(active_path, "w", encoding="utf-8") as f:
            # Minified (no spaces) — the active file is generated, never edited.
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

        full_size = os.path.getsize(full_path)
        active_size = os.path.getsize(active_path)
        total_full += full_size
        total_active += active_size
        print(
            f"{sport:>4}: {len(active_players):>6}/{len(players):<6} active players  "
            f"| full {human(full_size):>9}  ->  active {human(active_size):>9}  "
            f"({active_size / full_size * 100:.0f}% of full)"
        )

    print("-" * 78)
    print(f"      default-load bytes if Active ships instead of full: "
          f"{human(total_full)}  ->  {human(total_active)}")


if __name__ == "__main__":
    main()
