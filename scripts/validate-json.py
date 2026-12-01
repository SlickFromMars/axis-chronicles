import json
import re
import sys
from datetime import date
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parent.parent
CAMPAIGNS_DIR = PROJECT_ROOT / "campaigns"


def load_list(path):
    try:
        with path.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
    except Exception:
        return []
    return data if isinstance(data, list) else []


def check_location_references():
    """Warn (never fail) about location links that will not resolve."""
    warnings = 0

    for locations_file in sorted(CAMPAIGNS_DIR.glob("*/data/locations.json")):
        locations = [item for item in load_list(locations_file) if isinstance(item, dict)]
        characters = load_list(locations_file.parent / "characters.json")

        keys = {}
        for item in locations:
            keys[str(item.get("id", "")).lower()] = item
            keys[str(item.get("name", "")).lower()] = item
        region_keys = {
            key
            for key, item in keys.items()
            if str(item.get("type", "")).lower() == "region"
        }
        character_keys = {
            str(item.get("id", "")).lower()
            for item in characters
            if isinstance(item, dict)
        }

        def warn(item, message):
            nonlocal warnings
            warnings += 1
            print(f"WARNING: {locations_file} - {item.get('id', '?')}: {message}")

        for item in locations:
            region = item.get("region")
            if region and str(region).lower() not in region_keys:
                warn(item, f"region '{region}' is not a known region")

            for entry in item.get("connections") or []:
                ref = entry.get("location") or entry.get("id") if isinstance(entry, dict) else entry
                if str(ref).lower() not in keys:
                    warn(item, f"connection '{ref}' is not a known location")

            for ref in item.get("characters") or []:
                if str(ref).lower() not in character_keys:
                    warn(item, f"character '{ref}' is not in characters.json")

            for axis in ("x", "y"):
                value = item.get(axis)
                if not isinstance(value, (int, float)) or not 0 <= value <= 100:
                    warn(item, f"{axis} should be a number from 0 to 100")

    if warnings:
        print(f"{warnings} location warning(s). These do not fail validation.")


def parse_birthday(value):
    """Return True if value is a usable MM-DD or YYYY-MM-DD birthday.

    The year is a fictional year from the campaign world (it may be 0 or
    negative), so it is never checked against the real calendar. February 29
    is always accepted.
    """
    if not isinstance(value, str):
        return False

    match = re.fullmatch(r"(?:(-?\d{1,6})-)?(\d{1,2})-(\d{1,2})", value.strip())
    if not match:
        return False

    month, day = int(match.group(2)), int(match.group(3))

    try:
        date(2000, month, day)  # 2000 is a leap year
    except ValueError:
        return False
    return True


def check_birthdays():
    """Warn (never fail) about birthdays that the calendar will skip."""
    warnings = 0

    for characters_file in sorted(CAMPAIGNS_DIR.glob("*/data/characters.json")):
        for item in load_list(characters_file):
            if not isinstance(item, dict) or item.get("birthday") in (None, ""):
                continue

            if not parse_birthday(item["birthday"]):
                warnings += 1
                print(
                    f"WARNING: {characters_file} - {item.get('id', '?')}: "
                    f"birthday '{item['birthday']}' is not a valid MM-DD or YYYY-MM-DD date (the year is a fictional timeline year)"
                )

    if warnings:
        print(f"{warnings} birthday warning(s). These do not fail validation.")


def check_timelines():
    """Warn (never fail) about timeline events the page will skip or can't link."""
    warnings = 0

    for timeline_file in sorted(CAMPAIGNS_DIR.glob("*/data/timeline.json")):
        campaign_dir = timeline_file.parent.parent
        data_dir = timeline_file.parent

        try:
            with (campaign_dir / "campaign.json").open("r", encoding="utf-8") as handle:
                campaign = json.load(handle)
        except Exception:
            campaign = {}

        months = (campaign.get("timeline") or {}).get("months")
        if isinstance(months, list) and months and all(
            isinstance(item, dict) and isinstance(item.get("days"), int) and item["days"] > 0
            for item in months
        ):
            days_in_month = [item["days"] for item in months]
        else:
            days_in_month = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

        events = load_list(timeline_file)
        ids = {
            "characters": {str(i.get("id", "")).lower() for i in load_list(data_dir / "characters.json") if isinstance(i, dict)},
            "locations": {str(i.get("id", "")).lower() for i in load_list(data_dir / "locations.json") if isinstance(i, dict)},
            "quests": {str(i.get("id", "")).lower() for i in load_list(data_dir / "quests.json") if isinstance(i, dict)},
        }
        seen = set()

        def warn(event, message):
            nonlocal warnings
            warnings += 1
            print(f"WARNING: {timeline_file} - {event.get('id') or event.get('title') or '?'}: {message}")

        for event in events:
            if not isinstance(event, dict):
                warnings += 1
                print(f"WARNING: {timeline_file} - an entry is not an object")
                continue

            if not str(event.get("title", "")).strip():
                warn(event, "needs a title")
            if not isinstance(event.get("year"), int) or isinstance(event.get("year"), bool):
                warn(event, "year should be a whole number")

            event_id = str(event.get("id", "")).lower()
            if event_id:
                if event_id in seen:
                    warn(event, "duplicate id")
                seen.add(event_id)

            for prefix, month_key, day_key in (("", "month", "day"), ("end ", "endMonth", "endDay")):
                month, day = event.get(month_key), event.get(day_key)
                if month is not None:
                    if not isinstance(month, int) or not 1 <= month <= len(days_in_month):
                        warn(event, f"{prefix}month should be 1-{len(days_in_month)}")
                    elif day is not None and (not isinstance(day, int) or not 1 <= day <= days_in_month[month - 1]):
                        warn(event, f"{prefix}day {day} does not exist in month {month}")
                elif day is not None:
                    warn(event, f"{prefix}day needs a {prefix}month")

            end_year = event.get("endYear")
            if end_year is not None and isinstance(event.get("year"), int):
                if not isinstance(end_year, int) or end_year < event["year"]:
                    warn(event, "endYear should be a whole number that is not before year")

            for key, known in ids.items():
                for ref in event.get(key) or []:
                    if str(ref).lower() not in known:
                        warn(event, f"{key[:-1]} '{ref}' is not in {key}.json")

    if warnings:
        print(f"{warnings} timeline warning(s). These do not fail validation.")


def main():
    files = sorted(CAMPAIGNS_DIR.rglob("*.json"))
    failed = False

    for file in files:
        try:
            with file.open("r", encoding="utf-8") as handle:
                json.load(handle)
        except Exception as error:
            print(f"ERROR: {file} - {error}")
            failed = True

    if failed:
        sys.exit(1)

    print(f"Validated {len(files)} JSON files.")
    check_location_references()
    check_birthdays()
    check_timelines()


if __name__ == "__main__":
    main()
