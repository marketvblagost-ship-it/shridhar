"""Build the two public feeds. Run from the repository root, no private source needed."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPException
import json
from pathlib import Path
import sys
import time
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import calendar_server as calendar
import video_bridge as video

CALENDAR = Path('calendar-static.js')
NETWORK_ERRORS = (OSError, HTTPException, ValueError, ElementTree.ParseError)


def fetch(name):
    for attempt in range(2):
        try:
            rows = video.fetch_feed(*video.FEEDS[name])
            if rows:
                return rows
        except NETWORK_ERRORS:
            pass
        if not attempt:
            time.sleep(3)
    print(f'::warning::YouTube feed unavailable: {name}')
    return []


def refresh_videos(now):
    saved = json.loads(video.CACHE.read_text('utf-8'))
    with ThreadPoolExecutor(max_workers=3) as pool:
        feeds = dict(zip(video.FEEDS, pool.map(fetch, video.FEEDS)))
    for section in video.SECTIONS:
        previous = saved[section]
        age = now.timestamp() - previous['updated']
        try:
            items = video.select(section, feeds)
        except ValueError:
            if age > 86400:
                previous['stale'] = True
            print(f'::warning::Kept previous {section} selection')
            continue
        # Apply a changed ranking, new video or title immediately. Batch views-only
        # changes so that a single new view does not rebuild the whole site.
        def signature(rows):
            return [(r['id'], r['title'], r['published']) for r in rows]
        if (previous.get('stale') or signature(items) != signature(previous['items'])
                or age >= 86400):
            saved[section] = dict(items=items, updated=int(now.timestamp()), stale=False)
        print(f'{section}: {len(items)} verified videos')
    video.CACHE.write_text(json.dumps(saved, ensure_ascii=False, indent=2), encoding='utf-8')


def refresh_calendar(now):
    prefix, data = CALENDAR.read_text('utf-8').split('window.vcArchive = ', 1)
    archive = json.loads(data.strip().rstrip(';'))
    today = now.date().isoformat()
    if archive.get('lastBatch') == today:
        return
    # One seventh of the cities per day. Start collecting the third month
    # ahead of the rollover. Keep the previous month for western time zones.
    months = archive['months']
    checked = archive.setdefault('checked', {})
    targets = [calendar.month_key(i) for i in range(3 if now.day >= 16 else 2)]
    batch = list(calendar.PLACES)[now.weekday()::7]
    complete = 0
    for city in batch:
        updated = {}
        for month in targets:
            time.sleep(0.75)
            try:
                updated[month] = calendar.source_month(city, month)
            except NETWORK_ERRORS:
                print(f'::warning::Kept calendar for {city} {month}')
        for month, rows in updated.items():
            months.setdefault(month, {})[city] = rows
        if all(m in updated for m in targets[:2]):
            checked[city] = today
            complete += 1
    for month in list(months):
        if month < calendar.month_key(-1 if now.day == 1 else 0):
            del months[month]
    # lastBatch limits attempts even on a source outage; checked only reflects successes.
    archive['lastBatch'] = today
    payload = json.dumps(archive, ensure_ascii=False, separators=(',', ':'))
    CALENDAR.write_text(prefix + 'window.vcArchive = ' + payload + ';\n', encoding='utf-8')
    print(f'Calendar: {complete}/{len(batch)} cities refreshed, {len(calendar.PLACES)} in catalog')


if __name__ == '__main__':
    now = datetime.now(timezone.utc)
    refresh_videos(now)
    refresh_calendar(now)
