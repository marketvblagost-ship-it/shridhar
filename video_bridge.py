"""Refresh the two video selections on the local site from YouTube Atom feeds."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.client import HTTPException
import json
from pathlib import Path
import re
from threading import Lock
import time
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET


GURU = 'UCdDOKfzMpHNtQamiOEHMZBA'  # @bv_sridhar
LIBRARY = 'UCcZnxKcf6MlXQ8v6SH7EbbA'  # @bvsridharmaharaj
# Popular videos and recent videos are separate feeds. The general channel
# feed also contains Shorts and streams, unlike the channel's Videos tab.
FEEDS = {
    'ranked': (GURU, 'UULPdDOKfzMpHNtQamiOEHMZBA'),
    'new': (GURU, 'UULFdDOKfzMpHNtQamiOEHMZBA'),
    'library': (LIBRARY, 'UULFcZnxKcf6MlXQ8v6SH7EbbA'),
}
SECTIONS = {'popular': ('ranked', 'new'), 'latest': ('library',)}
REFRESH = 30 * 60
RETRY = 5 * 60
CACHE = Path(__file__).with_name('video-picks.json')
LOCK = Lock()
VIDEO_ID = re.compile(r'[A-Za-z0-9_-]{11}')
STATE = {}
STARTING = True


def parse_feed(content, channel):
    feed = ET.fromstring(content)
    if feed.findtext('{*}channelId') != channel:
        raise ValueError('Wrong channel')
    rows = []
    for entry in feed.findall('{*}entry'):
        key = entry.findtext('{*}videoId', '')
        if entry.findtext('{*}channelId') != channel or not VIDEO_ID.fullmatch(key):
            continue
        title = ' '.join(entry.findtext('{*}title', '').split())[:240]
        if not title or title.lower() in ('private video', 'deleted video'):
            continue
        try:
            published = datetime.fromisoformat(entry.findtext('{*}published', '').replace('Z', '+00:00'))
            if not published.tzinfo or published.timestamp() > time.time():
                continue
        except ValueError:
            continue
        stats = entry.find('.//{*}statistics')
        views = stats.get('views', '') if stats is not None else ''
        rows.append({'id': key, 'title': title,
                     'published': published.astimezone(timezone.utc).isoformat(),
                     'views': int(views) if views.isdecimal() else None})
    return rows


def fetch_feed(channel, playlist):
    req = Request('https://www.youtube.com/feeds/videos.xml?playlist_id=' + playlist,
                  headers={'Accept': 'application/atom+xml, application/xml'})
    with urlopen(req, timeout=12) as res:
        data = res.read(2_000_001)
    if len(data) > 2_000_000:
        raise ValueError('Unexpected feed size')
    return parse_feed(data, channel)


def select(section, feeds):
    # A new upload can reach the top before it appears in the popular feed.
    unique = {}
    for source in SECTIONS[section]:
        if not feeds.get(source):
            raise ValueError('Feed unavailable')
        for row in feeds[source]:
            key = row['id']
            if section == 'popular' and row['views'] is None:
                continue
            if key not in unique or section == 'popular' and row['views'] > unique[key]['views']:
                unique[key] = row
    if len(unique) < 3:
        raise ValueError('Incomplete selection')
    def rank(row):
        return (row['views'] if section == 'popular' else 0, row['published'], row['id'])
    return sorted(unique.values(), key=rank, reverse=True)[:3]


def restore():
    try:
        stored = json.loads(CACHE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return
    if not isinstance(stored, dict):
        return
    with LOCK:
        for name in SECTIONS:
            entry = stored.get(name)
            if not isinstance(entry, dict) or not isinstance(entry.get('updated'), int):
                continue
            rows = entry.get('items')
            if isinstance(rows, list) and len(rows) == 3 and all(
                    isinstance(row, dict) and VIDEO_ID.fullmatch(str(row.get('id', '')))
                    and isinstance(row.get('title'), str) and isinstance(row.get('published'), str)
                    for row in rows):
                STATE[name] = dict(entry, stale=True)


def refresh():
    global STARTING
    feeds = {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {key: pool.submit(fetch_feed, *source) for key, source in FEEDS.items()}
        for key, future in futures.items():
            try:
                feeds[key] = future.result()
            except (OSError, HTTPException, ET.ParseError, ValueError):
                feeds[key] = []
    now = int(time.time())
    with LOCK:
        for name in SECTIONS:
            try:
                rows = select(name, feeds)
            except ValueError:
                STATE[name] = dict(STATE.get(name, {'updated': 0, 'items': []}), stale=True)
            else:
                STATE[name] = {'items': rows, 'updated': now, 'stale': False}
        STARTING = False
        serialized = json.dumps(STATE, ensure_ascii=False, indent=2)
        failed = any(s['stale'] for s in STATE.values())
    try:
        tmp = CACHE.with_suffix('.tmp')
        tmp.write_text(serialized, encoding='utf-8')
        tmp.replace(CACHE)
    except OSError:
        pass  # The live selections remain available in memory.
    return RETRY if failed else REFRESH


def synchronize():
    restore()
    while True:
        time.sleep(refresh())


def respond(handler):
    with LOCK:
        result = json.dumps({'starting': STARTING, **STATE}, ensure_ascii=False).encode('utf-8')
    handler.send_response(200)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Content-Length', str(len(result)))
    handler.end_headers()
    handler.wfile.write(result)
