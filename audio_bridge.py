"""Read-only Yandex Disk source and private, local review of new recordings."""
from __future__ import annotations

import json
import os
import re
import threading
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "audio-source.json"
SHARE = os.environ.get("GURU_AUDIO_SHARE", "").strip()
if not SHARE and SOURCE.is_file():
    SHARE = json.loads(SOURCE.read_text("utf-8-sig"))["share"].strip()
APPROVED = ROOT / "audio-reviewed.json"
INITIAL = json.loads((ROOT / "recordings.js").read_text("utf-8").split(" = ", 1)[1].strip().rstrip(";"))
BASE = "https://cloud-api.yandex.net/v1/disk/public/resources"
TYPES = {".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".opus": "audio/ogg"}
LOCK = threading.RLock()
current = {}
checked = 0
failed = False
urls = {}


def api(suffix="", **args):
    address = BASE + suffix + "?" + urlencode({"public_key": SHARE, **args})
    with urlopen(Request(address, headers={"Accept":"application/json"}),timeout=14) as r:
        return json.load(r)


def retrieve():
    found = {}
    offset = 0
    while True:
        page = api(limit=100,offset=offset,fields="_embedded.total,_embedded.items.name,_embedded.items.path,"
                  "_embedded.items.sha256,_embedded.items.size,_embedded.items.type")["_embedded"]
        for item in page["items"]:
            ext = Path(item["name"]).suffix.lower()
            key = item.get("sha256","")
            if item["type"]=="file" and ext in TYPES and re.fullmatch(r"[a-f0-9]{64}",key) and item.get("size",0)>0:
                found[key]={"path":item["path"],"size":item["size"],"mime":TYPES[ext]}
        offset += len(page["items"])
        if offset >= page["total"]:
            return found
        if not page["items"]:
            raise ValueError("Incomplete listing")


def synchronize():
    global checked,failed,current
    if not SHARE:
        with LOCK:
            failed = True
        return
    while True:
        try:
            fresh = retrieve()
            with LOCK:
                current = fresh
                checked = int(time.time())
                failed = False
                urls.clear()
        except (OSError,ValueError,TypeError,KeyError):
            with LOCK:
                failed = True
        time.sleep(300 if failed else 3600)


def approved():
    reviewed = json.loads(APPROVED.read_text("utf-8")) if APPROVED.is_file() else []
    return {entry["id"]:entry for entry in INITIAL+reviewed}


def can_listen(key):
    with LOCK:
        return key in current and key in approved()


def reply(handler, obj, status=200):
    data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type","application/json; charset=utf-8")
    handler.send_header("Content-Length",str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)


def list_items(handler, review):
    with LOCK:
        records = approved()
        if review:
            rows = [{"id":k, "file":Path(v["path"]).name} for k,v in current.items() if k not in records]
        else:
            rows = [v for k,v in records.items() if k in current] if checked else list(records.values())
        response = {"items":rows,"checked":checked,"unavailable":failed}
    reply(handler,response)


def approve(handler):
    host = handler.headers.get("Host","")
    size = handler.headers.get("Content-Length","0")
    if (handler.headers.get("Origin") != "http://"+host or
        handler.headers.get("Content-Type") != "application/json" or
        not size.isdecimal() or not 1<=int(size)<=2048):
        handler.close_connection = True
        handler.send_error(403)
        return
    try:
        submitted=json.loads(handler.rfile.read(int(size)))
        key=submitted["id"]
        title=submitted["title"].strip()
        day=submitted["date"]
        if not isinstance(key,str) or not 1<=len(title)<=150 or not isinstance(day,str):
            raise ValueError()
        if day:
            if datetime.strptime(day,"%Y-%m-%d").strftime("%Y-%m-%d") != day:
                raise ValueError()
    except (AttributeError,TypeError,ValueError,KeyError):
        handler.send_error(400)
        return
    with LOCK:
        if key not in current or failed:
            handler.send_error(409)
            return
        if key not in approved():
            rows = json.loads(APPROVED.read_text("utf-8")) if APPROVED.is_file() else []
            rows.append({"id":key,"title":title,"date":day,"duration":None})
            tmp=APPROVED.with_suffix(".update")
            tmp.write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding="utf-8")
            tmp.replace(APPROVED)
    reply(handler,{"ok":True})


def resolve_url(key, path, renew):
    with LOCK:
        if not renew and key in urls and time.monotonic()<urls[key][1]:
            return urls[key][0]
    href=api("/download",path=path)["href"]
    u=urlsplit(href)
    if u.scheme!="https" or not u.hostname or not u.hostname.endswith((".yandex.ru",".yandex.net",".yandex.com")):
        raise ValueError("Unknown source")
    with LOCK:
        urls[key]=(href,time.monotonic()+300)
    return href


def media(handler,key,head):
    if not can_listen(key):
        handler.send_error(404 if checked else 503)
        return
    with LOCK:
        item=current.get(key)
    if not item:
        handler.send_error(404)
        return
    size=item["size"]
    requested=handler.headers.get("Range")
    first,last=0,size-1
    if requested is not None:
        match=re.fullmatch(r"bytes=([0-9]{0,15})-([0-9]{0,15})",requested.strip())
        if match and any(match.groups()):
            left,right=match.groups()
            if left:
                first=int(left)
                if right:last=min(int(right),size-1)
            else:
                first=max(0,size-int(right))
        else:
            first=size
        if first>last:
            handler.send_response(416)
            handler.send_header("Content-Range",f"bytes */{size}")
            handler.send_header("Content-Length","0")
            handler.end_headers()
            return
    upstream=None
    started=False
    try:
        for attempt in range(2):
            url=resolve_url(key,item["path"],attempt==1)
            try:
                req=Request(url,headers={"Range":f"bytes={first}-{last}","Accept-Encoding":"identity"},
                            method="HEAD" if head else "GET")
                upstream=urlopen(req,timeout=22)
                break
            except HTTPError as exc:
                if attempt or exc.code not in (401,403,404,410):raise
        span=f"bytes {first}-{last}/{size}"
        if upstream.status==206:
            if upstream.headers.get("Content-Range")!=span:raise ValueError("Range mismatch")
        elif upstream.status!=200 or first or last!=size-1:
            raise ValueError("Source does not support requested segment")
        remaining=last-first+1
        if int(upstream.headers.get('Content-Length', remaining))!=remaining:
            raise ValueError("Changed source size")
        handler.send_response(206 if requested else 200)
        handler.send_header("Content-Type",item["mime"])
        handler.send_header("Content-Length",str(remaining))
        handler.send_header("Accept-Ranges","bytes")
        handler.send_header("Cross-Origin-Resource-Policy","same-origin")
        if requested:handler.send_header("Content-Range",span)
        handler.end_headers()
        started=True
        if not head:
            while remaining>0:
                data=upstream.read(min(65536,remaining))
                if not data:
                    handler.close_connection=True
                    break
                handler.wfile.write(data)
                remaining-=len(data)
    except (OSError,ValueError,KeyError,TypeError):
        if not started:
            handler.send_error(502)
        else:
            handler.close_connection=True
    finally:
        if upstream is not None:upstream.close()


def handle(handler, path):
    if not path.startswith("/api/audio") and path!="/audio-review.html":
        return False
    if handler.server.public_origin:
        if path in ("/audio-review.html", "/api/audio/review"):
            handler.send_error(404)
            return True
    elif (handler.headers.get("Host") not in (f"127.0.0.1:{handler.server.server_port}",
                                             f"localhost:{handler.server.server_port}")
          or handler.client_address[0]!="127.0.0.1"):
        handler.send_error(403)
        return True
    if path=="/audio-review.html":
        if handler.command in ("HEAD","GET"):
            return False
        handler.send_error(405)
        return True
    if handler.command=="POST":
        if path=="/api/audio/review":approve(handler)
        else:handler.send_error(404)
    elif path in ("/api/audio","/api/audio/review") and handler.command=="GET":
        list_items(handler, path.endswith("/review"))
    elif re.fullmatch(r"/api/audio/[0-9a-f]{64}",path):
        media(handler,path.rsplit("/",1)[1],handler.command=="HEAD")
    else:
        handler.send_error(404)
    return True

