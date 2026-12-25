"""Yaadhum's whole server, in one Lambda function.

It keeps the YouTube and Cloudflare keys off the phone, remembers search results so the free YouTube
quota lasts, collects new videos from the chosen channels every night, and keeps a copy of what he
asked so the family page can show it. Only the Python standard library and boto3 are used.
"""
import base64
import datetime
import hashlib
import hmac
import html
import json
import os
import pathlib
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib

import boto3

HERE = pathlib.Path(__file__).parent
PREFIX = os.environ.get("PARAM_PREFIX", "/yaadhum/")
AI_PER_DAY = int(os.environ.get("AI_PER_DAY", "250"))
MODELS = {"@cf/google/gemma-4-26b-a4b-it", "@cf/aisingapore/gemma-sea-lion-v4-27b-it"}
YT_PATHS = {"search", "videos", "channels", "playlistItems"}
DAY = 86400

_table = _ssm = None
_secrets = {"at": 0}


def table():
    global _table
    if _table is None:
        _table = boto3.resource("dynamodb").Table(os.environ["TABLE"])
    return _table


def secret(name):
    """Keys live in SSM Parameter Store, encrypted. They are read once and kept for ten minutes."""
    global _ssm
    if time.time() - _secrets["at"] > 600:
        _ssm = _ssm or boto3.client("ssm")
        names = [PREFIX + n for n in ("youtube_key", "cloudflare_account", "cloudflare_token", "family_code")]
        got = _ssm.get_parameters(Names=names, WithDecryption=True)["Parameters"]
        _secrets.clear()
        _secrets.update({p["Name"][len(PREFIX):]: p["Value"].strip() for p in got}, at=time.time())
    return _secrets.get(name, "")


def fetch(url, body=None, headers=None, timeout=25):
    """Returns (status, bytes). HTTP errors come back as a status, not an exception."""
    req = urllib.request.Request(url, data=body, headers=headers or {}, method="POST" if body else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except (urllib.error.URLError, TimeoutError):
        return 502, b'{"error":"upstream"}'


# ---------- storage ----------
# Text is squeezed before it is stored: Tamil shrinks about five times, which keeps the table inside its free allowance.
def load(key):
    item = table().get_item(Key={"pk": key}).get("Item")
    if not item or ("ttl" in item and int(item["ttl"]) < time.time()):
        return None
    return zlib.decompress(bytes(item["data"].value if hasattr(item["data"], "value") else item["data"])).decode()


def save(key, text, days=None):
    """False when it would not fit in one 400 KB item."""
    data = zlib.compress(text.encode(), 6)
    if len(data) > 390_000:
        return False
    item = {"pk": key, "data": data}
    if days:
        item["ttl"] = int(time.time() + days * DAY)
    table().put_item(Item=item)
    return True


# ---------- YouTube ----------
def youtube(path, params, remember=True):
    """One YouTube call, remembered for a week. Failures are never remembered."""
    params = {k: v for k, v in params.items() if k != "key"}
    tag = "yt#" + hashlib.sha256((path + json.dumps(params, sort_keys=True)).encode()).hexdigest()
    hit = load(tag) if remember else None
    if hit:
        return 200, hit
    query = urllib.parse.urlencode({**params, "key": secret("youtube_key")})
    status, raw = fetch(f"https://www.googleapis.com/youtube/v3/{path}?{query}")
    text = raw.decode("utf-8", "replace")
    if status == 200 and remember:
        save(tag, text, days=7 if path in ("search", "videos") else 28 if path == "channels" else 1)
    return status, text


def channels():
    """The channel list is read from the app's own data.js, so it is written in one place only."""
    block = (HERE / "data.js").read_text("utf-8").split("window.CHANNELS", 1)[1].split("];", 1)[0]
    return re.findall(r"\['([\w.-]+)','(ta|en)','(\w+)'\]", block)


def seconds(iso):
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    d, h, mi, s = (int(x or 0) for x in m.groups()) if m else (0, 0, 0, 0)
    return d * DAY + h * 3600 + mi * 60 + s


def refresh():
    """Nightly: the newest 20 videos of every channel, without Shorts. About 45 of the 10,000 daily units."""
    videos, missing = [], []
    for handle, lang, field in channels():
        try:
            c = json.loads(youtube("channels", {"part": "contentDetails", "forHandle": "@" + handle})[1])
            uploads = c["items"][0]["contentDetails"]["relatedPlaylists"]["uploads"]
            p = json.loads(youtube("playlistItems", {"part": "contentDetails", "playlistId": uploads, "maxResults": "20"}, remember=False)[1])
            ids = ",".join(i["contentDetails"]["videoId"] for i in p["items"])
            d = json.loads(youtube("videos", {"part": "snippet,contentDetails", "id": ids}, remember=False)[1])
            for i in d["items"]:
                secs = seconds(i["contentDetails"].get("duration"))
                if secs >= 120:
                    at = datetime.datetime.fromisoformat(i["snippet"]["publishedAt"].replace("Z", "+00:00"))
                    videos.append({"id": i["id"], "lang": lang, "field": field, "secs": secs, "at": int(at.timestamp() * 1000),
                                   "title": html.unescape(i["snippet"]["title"])[:140], "by": html.unescape(i["snippet"]["channelTitle"])[:60]})
        except (KeyError, IndexError, ValueError):
            missing.append(handle)
    if videos:
        save("library", json.dumps({"at": int(time.time() * 1000), "videos": videos, "missing": missing}, ensure_ascii=False))
    print(json.dumps({"job": "refresh", "videos": len(videos), "missing": missing}))
    return {"videos": len(videos), "missing": missing}


# ---------- AI ----------
def ask(body):
    try:
        b = json.loads(body)
        assert b["model"] in MODELS and isinstance(b["messages"], list)
    except (ValueError, KeyError, TypeError, AssertionError):
        return 400, '{"error":"bad request"}'
    b["max_completion_tokens"] = min(int(b.get("max_completion_tokens") or 1100), 1500)
    b.pop("stream", None)
    key = "ai#" + datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    used = table().update_item(Key={"pk": key}, UpdateExpression="ADD n :one SET #t = :t", ExpressionAttributeNames={"#t": "ttl"},
                               ExpressionAttributeValues={":one": 1, ":t": int(time.time() + 3 * DAY)}, ReturnValues="UPDATED_NEW")["Attributes"]["n"]
    if used > AI_PER_DAY:
        return 429, '{"error":"daily limit"}'
    status, raw = fetch(f"https://api.cloudflare.com/client/v4/accounts/{secret('cloudflare_account')}/ai/v1/chat/completions",
                        json.dumps(b).encode(), {"authorization": "Bearer " + secret("cloudflare_token"), "content-type": "application/json"}, timeout=55)
    return status, raw.decode("utf-8", "replace")


# ---------- web ----------
def answer(status, body="", kind="application/json", **extra):
    headers = {"content-type": kind, "cache-control": "no-store", "x-content-type-options": "nosniff", **extra}
    return {"statusCode": status, "headers": headers, "body": body}


def page(name):
    csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https://i.ytimg.com data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    return answer(200, (HERE / name).read_text("utf-8"), "text/html; charset=utf-8", **{"content-security-policy": csp, "referrer-policy": "no-referrer"})


def handler(event, _context=None):
    if event.get("job") == "refresh":
        return refresh()
    http = event.get("requestContext", {}).get("http", {})
    method, path = http.get("method", "GET"), event.get("rawPath", "/").rstrip("/") or "/"

    # Open to anyone with the address: the download page, the app file and the empty shell of the family page.
    if method == "GET" and path == "/":
        return page("download.html")
    if method == "GET" and path == "/family":
        return page("family.html")
    if method == "GET" and path == "/yaadhum.apk":
        out = answer(200, (HERE / "apk.txt").read_text("ascii"), "application/vnd.android.package-archive", **{"content-disposition": 'attachment; filename="Yaadhum.apk"'})
        return {**out, "isBase64Encoded": True}

    # Everything else needs the family code.
    code = secret("family_code")
    if not code or not hmac.compare_digest(code.encode(), event.get("headers", {}).get("x-yaadhum-code", "").encode()):
        return answer(403, '{"error":"code"}', **{"x-yaadhum": "code"})
    body = event.get("body") or ""
    if event.get("isBase64Encoded"):
        body = base64.b64decode(body).decode("utf-8", "replace")

    if method == "GET" and path.startswith("/v1/yt/") and path[7:] in YT_PATHS:
        return answer(*youtube(path[7:], dict(urllib.parse.parse_qsl(event.get("rawQueryString", "")))))
    if method == "POST" and path == "/v1/ai":
        return answer(*ask(body))
    if method == "GET" and path == "/v1/library":
        got = load("library")
        if not got:
            refresh()
            got = load("library")
        return answer(200, got or '{"at":0,"videos":[]}')
    if method == "GET" and path == "/v1/state":
        return answer(200, load("state") or "{}")
    if method == "PUT" and path == "/v1/state":
        try:
            json.loads(body)
        except ValueError:
            return answer(400, '{"error":"bad request"}')
        return answer(200, '{"ok":true}') if save("state", body) else answer(413, '{"error":"too big"}')
    return answer(404, '{"error":"not found"}')
