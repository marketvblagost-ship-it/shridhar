"""Serve the Gurudev site on loopback. Python 3.10+ without dependencies."""
from __future__ import annotations

import argparse
import calendar
import json
import os
import re
import time
import webbrowser
from datetime import datetime, timezone
from functools import partial
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
import audio_bridge
import video_bridge
from urllib.parse import parse_qs, quote, unquote, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
CATALOG = (ROOT / 'calendar-places.js').read_text(encoding='utf-8')
PLACES = {c['slug']: c for c in json.loads(CATALOG.split('window.vcPlaces = ', 1)[1].strip().rstrip(';'))}
MONTHS = 'Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь'.split()
LOCK = Lock()
CACHE = {}
TTL = 6 * 3600
CANONICAL = {
    '/': '/',
    '/syamarani.html': '/',
    '/happiness.html': '/happiness.html',
    '/articles/holy-name.html': '/articles/holy-name.html',
    '/articles/gurudev-story.html': '/articles/gurudev-story.html',
    '/articles/morning.html': '/articles/morning.html',
}
PUBLIC_HTML = frozenset(CANONICAL)
PREVIEW_ONLY = {'/index.html', '/ananda.html', '/sangam.html', '/audio-review.html'}


def clean(text):
    return ' '.join(text.split())


class Events(HTMLParser):
    """The source distinguishes tithi (6), holidays, fasts and breaking a fast (7)."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.days = {}
        self.heading = ''
        self.read_title = self.read_cell = False
        self.day = self.kind = None
        self.text = ''

    def handle_starttag(self, tag, attrs):
        classes = (dict(attrs).get('class') or '').split()
        if tag == 'h1':
            self.read_title = True
        if tag == 'td':
            self.read_cell = 'filled' in classes
            self.day = None
        if tag == 'div' and 'day-type' in classes and self.day:
            self.kind = next((int(c[9:]) for c in classes if re.fullmatch(r'day-type-\d+', c)), None)
            self.text = ''

    def handle_data(self, data):
        if self.read_title:
            self.heading += data
        if self.read_cell and self.day is None and data.strip().isdigit():
            self.day = int(data.strip())
            self.days[self.day] = []
        if self.kind is not None:
            self.text += data

    def handle_endtag(self, tag):
        if tag == 'h1':
            self.read_title = False
        if tag == 'div' and self.kind is not None:
            if self.kind != 6 and clean(self.text):
                self.days[self.day].append([self.kind, clean(self.text)])
            self.kind = None
        if tag == 'td':
            self.read_cell = False
            self.day = None


def source_month(slug, month):
    """Load only published month links from the fixed catalog. No visitor location or cookies."""
    place = PLACES[slug]
    year, number = map(int, month.split('-'))
    url = f'https://vcalendar.ru/{quote(slug, safe="")}/{year}/{number}/'
    request = Request(url, headers={'User-Agent': 'GurudevCalendar/1.0 (public monthly calendar)'})
    with urlopen(request, timeout=9) as f:
        if urlsplit(f.url).hostname != 'vcalendar.ru':
            raise ValueError('unexpected source')
        html = f.read(550000).decode('utf-8')
    reader = Events()
    reader.feed(html)
    reader.close()
    expected = f'{MONTHS[number-1]} {year} · {place["title"]}'
    if clean(reader.heading).casefold() != clean(expected).casefold():
        raise ValueError('source month or place mismatch: '+clean(reader.heading)[:100])
    if set(reader.days) != set(range(1,calendar.monthrange(year,number)[1]+1)):
        raise ValueError('incomplete calendar')
    items = [[f'{month}-{day:02d}',kind,text] for day,entries in reader.days.items() for kind,text in entries]
    if not items:
        raise ValueError('no dated events')
    return items


def month_key(offset):
    now = datetime.now(timezone.utc)
    year, index = divmod(now.year * 12 + now.month - 1 + offset, 12)
    return f'{year}-{index+1:02d}'


def get_month(slug, month):
    key = slug, month
    with LOCK:
        entry = CACHE.get(key)
        if entry and time.time() - entry[0] < TTL:
            return entry[1]
        rows = source_month(slug, month)
        CACHE[key] = (time.time(), rows)
        return rows


class Site(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    canonical = None

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        cache = 'public, max-age=3600' if self.path.startswith(('/assets/', '/fonts/')) else 'no-store'
        self.send_header('Cache-Control', cache)
        if self.canonical:
            self.send_header('Link', f'<{self.canonical}>; rel="canonical"')
        elif not self.server.public_origin:
            self.send_header('X-Robots-Tag', 'noindex')
        super().end_headers()

    def respond(self, content_type, payload):
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(payload)

    def do_GET(self):
        self.canonical = None
        q = urlsplit(self.path)
        path = unquote(q.path)
        origin = self.server.public_origin
        if origin and self.headers.get('Host', '').lower() != urlsplit(origin).netloc:
            self.send_error(421)
            return
        if audio_bridge.handle(self, path):
            return
        if path == '/robots.txt':
            rules = 'User-agent: *\n'
            rules += f'Allow: /\nSitemap: {origin}/sitemap.xml\n' if origin else 'Disallow: /\n'
            self.respond('text/plain; charset=utf-8', rules.encode('utf-8'))
            return
        if path == '/sitemap.xml' and origin:
            items = ''.join(f'  <url><loc>{origin}{page}</loc></url>\n' for page in dict.fromkeys(CANONICAL.values()))
            xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            self.respond('application/xml; charset=utf-8', (xml + items + '</urlset>\n').encode('utf-8'))
            return
        if path == '/api/videos':
            if self.command == 'HEAD':
                self.send_error(405)
            else:
                video_bridge.respond(self)
            return
        if path == '/api/vcalendar':
            params = parse_qs(q.query)
            slug = params.get('city',[''])[0]
            key = params.get('month',[''])[0]
            if slug not in PLACES or key not in {month_key(i) for i in (-1,0,1,2)}:
                self.send_error(400)
                return
            try:
                payload = json.dumps({'city':slug, 'month':key, 'items':get_month(slug,key)},
                                     ensure_ascii=False).encode()
            except (ValueError, OSError):
                self.send_error(503)
                return
            self.respond('application/json; charset=utf-8', payload)
            return
        p = path.removeprefix('/')
        if origin and (path in PREVIEW_ONLY or path.startswith('/preview/')
                       or (path.endswith('.html') and path not in PUBLIC_HTML)):
            self.send_error(404)
            return
        if path != '/' and not re.fullmatch(r'(?:articles/|assets/|fonts/|preview/)?[\w-]+\.(html|css|js|jpg|webp|svg|woff2)',p):
            self.send_error(404)
            return
        if origin and path in PUBLIC_HTML:
            self.canonical = origin + CANONICAL[path]
        if path == '/':
            self.path = '/syamarani.html'
        if self.command == 'HEAD':
            super().do_HEAD()
        else:
            super().do_GET()

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        self.canonical = None
        if self.server.public_origin:
            self.send_error(404)
        elif not audio_bridge.handle(self, unquote(urlsplit(self.path).path)):
            self.send_error(405)


class Preview(ThreadingHTTPServer):
    request_queue_size = 48
    public_origin = ''


def serve(port=8767, open_browser=False, public_origin=''):
    try:
        server = Preview(('127.0.0.1',port),partial(Site,directory=str(ROOT)))
    except OSError:
        if not open_browser:
            raise
        url = f'http://127.0.0.1:{port}/syamarani.html'
        with urlopen(url, timeout=3) as local:
            if b'id="vc-content"' in local.read(65000):
                webbrowser.open(url)
                return
        raise
    server.public_origin = public_origin
    url = f'http://127.0.0.1:{server.server_port}/'
    Thread(target=audio_bridge.synchronize, name='yadisk-catalog', daemon=True).start()
    Thread(target=video_bridge.synchronize, name='youtube-catalog', daemon=True).start()
    print(url,flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8767)
    parser.add_argument('--open', action='store_true', dest='open_browser')
    options = parser.parse_args()
    origin = os.environ.get('GURU_SITE_ORIGIN', '').strip().rstrip('/').lower()
    if origin and not re.fullmatch(r'https://(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?', origin):
        parser.error('GURU_SITE_ORIGIN must be an HTTPS origin with a DNS name')
    if origin and options.open_browser:
        parser.error('--open is for the local preview')
    serve(options.port, options.open_browser, origin)

