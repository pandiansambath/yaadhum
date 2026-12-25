"""Run with:  pip install pytest boto3 "moto[dynamodb,ssm]"  then  pytest tests"""
import base64, importlib, json, os, pathlib, sys
import boto3, pytest
from moto import mock_aws

ROOT = pathlib.Path(__file__).parent.parent
CODE = "abcdefgh23456789wxyz"


@pytest.fixture
def srv(monkeypatch, tmp_path):
    for k, v in dict(AWS_ACCESS_KEY_ID="x", AWS_SECRET_ACCESS_KEY="x", AWS_DEFAULT_REGION="ap-south-1", TABLE="yaadhum", AI_PER_DAY="3").items():
        monkeypatch.setenv(k, v)
    for f in ("handler.py", "download.html", "family.html"):
        (tmp_path / f).write_bytes((ROOT / "server" / f).read_bytes())
    (tmp_path / "data.js").write_bytes((ROOT / "app/src/main/assets/data.js").read_bytes())
    (tmp_path / "apk.txt").write_text(base64.b64encode(b"PK-apk").decode())
    monkeypatch.syspath_prepend(str(tmp_path)); sys.modules.pop("handler", None)
    with mock_aws():
        boto3.client("dynamodb").create_table(TableName="yaadhum", BillingMode="PAY_PER_REQUEST", KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}], AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}])
        for n, v in dict(youtube_key="YTKEY", cloudflare_account="ACC", cloudflare_token="TOK", family_code=CODE).items():
            boto3.client("ssm").put_parameter(Name="/yaadhum/" + n, Value=v, Type="SecureString")
        h = importlib.import_module("handler"); h.calls = []

        def fake(url, body=None, headers=None, timeout=0):
            h.calls.append((url, body, headers))
            if "cloudflare" in url: return 200, json.dumps({"choices": [{"message": {"content": "சரி"}}]}).encode()
            if "/channels?" in url:
                return 200, json.dumps({"items": [] if "NASA" in url else [{"contentDetails": {"relatedPlaylists": {"uploads": "UU1"}}}]}).encode()
            if "/playlistItems?" in url: return 200, json.dumps({"items": [{"contentDetails": {"videoId": "v1"}}, {"contentDetails": {"videoId": "v2"}}]}).encode()
            if "/videos?" in url: return 200, json.dumps({"items": [{"id": i, "contentDetails": {"duration": d}, "snippet": {"title": "A &amp; B", "channelTitle": "C", "publishedAt": "2026-12-01T00:00:00Z"}} for i, d in (("v1", "PT12M4S"), ("v2", "PT40S"))]}).encode()
            if "q=fail" in url: return 403, b'{"error":{"errors":[{"reason":"quotaExceeded"}]}}'
            return 200, b'{"items":[]}'
        h.fetch = fake
        yield h


def call(h, method, path, body=None, code=CODE, query=""):
    r = h.handler({"requestContext": {"http": {"method": method}}, "rawPath": path, "rawQueryString": query, "headers": {"x-yaadhum-code": code} if code else {}, "body": body})
    return r


def test_open_pages_need_no_code(srv):
    assert "யாதும்" in call(srv, "GET", "/", code=None)["body"]
    assert call(srv, "GET", "/family", code=None)["statusCode"] == 200
    r = call(srv, "GET", "/yaadhum.apk", code=None)
    assert r["isBase64Encoded"] and base64.b64decode(r["body"]) == b"PK-apk"


@pytest.mark.parametrize("path", ["/v1/state", "/v1/library", "/v1/yt/search", "/v1/ai", "/anything"])
@pytest.mark.parametrize("code", [None, "", "wrong", "தமிழ்"])
def test_everything_else_needs_the_code(srv, path, code):
    r = call(srv, "GET", path, code=code)
    assert r["statusCode"] == 403 and r["headers"]["x-yaadhum"] == "code" and not srv.calls


def test_search_is_remembered_and_the_key_never_leaks(srv):
    for _ in range(2):
        r = call(srv, "GET", "/v1/yt/search", query="q=octopus&key=stolen")
        assert r["statusCode"] == 200 and "YTKEY" not in json.dumps(r)
    assert len(srv.calls) == 1 and "key=YTKEY" in srv.calls[0][0] and "stolen" not in srv.calls[0][0]


def test_failures_are_not_remembered(srv):
    for _ in range(2):
        assert call(srv, "GET", "/v1/yt/search", query="q=fail")["statusCode"] == 403
    assert len(srv.calls) == 2


def test_only_the_four_youtube_reads_are_allowed(srv):
    assert call(srv, "GET", "/v1/yt/comments")["statusCode"] == 404 and not srv.calls


def test_ai_has_a_daily_ceiling_and_a_model_list(srv):
    ok = json.dumps({"model": "@cf/google/gemma-4-26b-a4b-it", "messages": [{"role": "user", "content": "x"}], "max_completion_tokens": 9999, "stream": True})
    assert [call(srv, "POST", "/v1/ai", ok)["statusCode"] for _ in range(4)] == [200, 200, 200, 429]
    sent = json.loads(srv.calls[0][1]); assert sent["max_completion_tokens"] == 1500 and "stream" not in sent
    assert srv.calls[0][2]["authorization"] == "Bearer TOK"
    for bad in ("", "{}", "[]", json.dumps({"model": "@cf/other", "messages": []})):
        assert call(srv, "POST", "/v1/ai", bad)["statusCode"] == 400


def test_nightly_job_skips_shorts_and_reports_missing_channels(srv):
    out = srv.handler({"job": "refresh"})
    assert out["missing"] == ["NASA"] and out["videos"] == len(srv.channels()) - 1
    lib = json.loads(call(srv, "GET", "/v1/library")["body"])
    assert lib["videos"][0] == {"id": "v1", "lang": "ta", "field": "science", "secs": 724, "at": 1796083200000, "title": "A & B", "by": "C"}


def test_channels_come_from_the_app(srv):
    c = srv.channels(); assert ("UnsignedMC", "ta", "science") in c and len(c) >= 20


def test_state_round_trip_in_tamil(srv):
    assert call(srv, "GET", "/v1/state")["body"] == "{}"
    s = json.dumps({"asked": [{"q": "இது என்ன?", "a": "பதில் " * 400}] * 200}, ensure_ascii=False)
    assert call(srv, "PUT", "/v1/state", s)["statusCode"] == 200 and call(srv, "GET", "/v1/state")["body"] == s
    assert call(srv, "PUT", "/v1/state", "not json")["statusCode"] == 400
    noise = json.dumps({"x": base64.b64encode(os.urandom(600_000)).decode()})
    assert call(srv, "PUT", "/v1/state", noise)["statusCode"] == 413 and call(srv, "GET", "/v1/state")["body"] == s
