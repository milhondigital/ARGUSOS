import io
import json
import sqlite3
from datetime import UTC, datetime, timedelta

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from PIL import Image

from argus.connectors import public, registry
from argus.connectors.base import ConnectorError
from argus.connectors.demo import demo_events
from argus.core import security, store
from argus.core.config import Settings, get_settings
from argus.core.policy import personal_data_kind
from argus.main import app
from argus.modules import agent, imaging


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ARGUS_BACKEND", "demo")
    monkeypatch.setenv("ARGUS_AGENT_MODE", "demo")
    monkeypatch.setenv("ARGUS_SQLITE_PATH", str(tmp_path / "t.db"))
    get_settings.cache_clear()
    store._sqlite = None
    security._hits.clear()
    with TestClient(app) as c:
        yield c
    get_settings.cache_clear()
    store._sqlite = None


def auth(client, role):
    token = client.post("/api/auth/demo", json={"role": role}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def device(**extra):
    expires = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    return {"name": "Meu sensor", "kind": "sensor", "owner": "Eu", "legal_basis": "owner",
            "evidence": "Nota fiscal", "scopes": ["status"],
            "authorization_expires_at": expires, **extra}


def test_every_api_route_needs_a_session(client):
    public_paths = {"/api/config", "/api/auth/demo", "/api/ingest/{device_id}"}
    checked = 0
    for path, methods in app.openapi()["paths"].items():
        if path in public_paths:
            continue
        for method in methods:
            url = path.replace("{", "").replace("}", "")
            assert client.request(method.upper(), url).status_code == 401, (method, path)
            checked += 1
    assert checked > 20


def test_forged_tokens_are_rejected(client):
    claims = {"sub": "x", "name": "x", "argus_role": "admin", "iss": "argus-demo",
              "exp": datetime.now(UTC) + timedelta(hours=1)}
    for token in (jwt.encode(claims, "outro-segredo-qualquer-com-32-bytes!", "HS256"),
                  jwt.encode(claims, None, "none")):
        assert client.get("/api/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_roles(client):
    viewer, analyst = auth(client, "viewer"), auth(client, "analyst")
    query = {"query": "portos", "purpose": "pesquisa"}
    assert client.get("/api/events", headers=viewer).status_code == 200
    assert client.post("/api/search", headers=viewer, json=query).status_code == 403
    assert client.post("/api/search", headers=analyst, json=query).status_code == 200
    assert client.patch(
        "/api/connectors/usgs", headers=analyst, json={"enabled": True}).status_code == 403
    assert client.post("/api/devices/d-sensor/approve", headers=analyst).status_code == 403


def test_demo_data_is_always_labelled(client):
    h = auth(client, "analyst")
    events = client.get("/api/events", headers=h).json()["events"]
    assert events and {e["provenance"]["mode"] for e in events} == {"simulated"}
    results = client.post(
        "/api/search", headers=h, json={"query": "porto", "purpose": "pesquisa"}).json()["results"]
    assert results and {r["provenance"]["mode"] for r in results} == {"simulated"}
    report = client.post("/api/reports", headers=h, json={"title": "T"}).json()
    assert report["contains_simulated"] and "DADOS SIMULADOS" in report["body"]


def test_demo_events_are_stable_between_calls():
    now = datetime(2026, 5, 1, tzinfo=UTC)
    assert [e.id for e in demo_events(now)] == [e.id for e in demo_events(now)]


@pytest.mark.parametrize("text,kind", [
    ("529.982.247-25", "CPF"), ("52998224725", "CPF"), ("fulano@example.com", "e-mail"),
    ("(11) 98765-4321", "telefone"), ("4111 1111 1111 1111", "cartão"),
    ("porto de Santos 2026", None), ("12345678901", None), ("eleições 2024-2026", None),
])
def test_personal_data_detection(text, kind):
    assert personal_data_kind(text) == kind


def test_blocked_search_does_not_leak_into_audit(client):
    h = auth(client, "admin")
    r = client.post("/api/search", headers=h,
                    json={"query": "fulano@example.com", "purpose": "pesquisa"})
    assert r.status_code == 422
    log = client.get("/api/audit", headers=h).text
    assert "search.blocked" in log and "fulano" not in log


def test_device_lifecycle(client):
    analyst, admin = auth(client, "analyst"), auth(client, "admin")
    dev = client.post("/api/devices", headers=analyst, json=device(lat=1, lon=2)).json()
    assert dev["status"] == "pending" and dev["lat"] is None  # sem escopo de localização
    url = f"/api/devices/{dev['id']}"
    assert client.get(f"{url}/telemetry", headers=admin).status_code == 403

    approved = client.post(f"{url}/approve", headers=admin).json()
    token = {"X-Device-Token": approved["ingest_token"]}
    payload = {"battery": 80, "lat": 10, "lon": 20, "temperature": 30}
    ingest = f"/api/ingest/{dev['id']}"
    assert client.post(ingest, headers={"X-Device-Token": "errado"}, json=payload).status_code == 401
    assert client.post("/api/ingest/d-estacao", headers=token, json=payload).status_code == 401
    assert client.post(ingest, headers=token, json=payload).status_code == 202
    points = client.get(f"{url}/telemetry", headers=analyst).json()["points"]
    assert points[0]["payload"] == {"online": True, "battery": 80}

    client.post(f"{url}/revoke", headers=admin)
    assert client.post(ingest, headers=token, json=payload).status_code == 401
    assert client.get(f"{url}/telemetry", headers=admin).status_code == 403
    assert client.post(f"{url}/approve", headers=admin).status_code == 409
    assert "ingest_token" not in client.get("/api/audit", headers=admin).text


def test_expired_authorization_blocks_reading(client):
    h = auth(client, "admin")
    row = next(d for d in client.get("/api/devices", headers=h).json() if d["id"] == "d-antigo")
    assert row["status"] == "expired"
    assert client.get("/api/devices/d-antigo/telemetry", headers=h).status_code == 403
    past = device(authorization_expires_at="2020-01-01T00:00:00Z")
    assert client.post("/api/devices", headers=h, json=past).status_code == 422


def test_audit_chain_detects_tampering(client, tmp_path):
    h = auth(client, "admin")
    for q in ("porto", "clima", "dados"):
        client.post("/api/search", headers=h, json={"query": q, "purpose": "pesquisa"})
    assert client.get("/api/audit/verify", headers=h).json() == {
        "valid": True, "checked": 3, "broken_at": None}
    db = sqlite3.connect(tmp_path / "t.db")
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("update audit_events set target='x' where seq=2")
    db.execute("drop trigger audit_no_update")
    db.execute("update audit_events set target='x' where seq=2")
    db.commit()
    assert client.get("/api/audit/verify", headers=h).json()["broken_at"] == 2


def test_users_only_see_their_own_audit(client):
    analyst, admin = auth(client, "analyst"), auth(client, "admin")
    client.post("/api/reports", headers=admin, json={"title": "Só do admin"})
    assert "Só do admin" not in client.get("/api/audit", headers=analyst).text


def test_report_deletion_needs_ownership(client):
    analyst, admin = auth(client, "analyst"), auth(client, "admin")
    rid = client.post("/api/reports", headers=admin, json={"title": "A | B"}).json()["id"]
    assert client.delete(f"/api/reports/{rid}", headers=analyst).status_code == 403
    assert client.delete(f"/api/reports/{rid}", headers=admin).status_code == 204


def test_graph_and_monitors(client):
    h = auth(client, "analyst")
    ids = [client.post("/api/entities", headers=h, json={
        "label": n, "kind": "organization", "source": "teste"}).json()["id"] for n in "AB"]
    rel = {"source_id": ids[0], "target_id": ids[1], "label": "liga", "source": "t",
           "confidence": "low"}
    assert client.post("/api/relations", headers=h, json=rel).status_code == 201
    assert client.delete(f"/api/entities/{ids[0]}", headers=h).status_code == 204
    graph = client.get("/api/graph", headers=h).json()
    assert ids[0] not in json.dumps(graph["relations"])
    assert client.post("/api/monitors", headers=h,
                       json={"name": "x", "center_lat": 1}).status_code == 422
    row = client.post("/api/monitors", headers=h, json={"name": "tudo"}).json()
    listed = client.get("/api/monitors", headers=h).json()["monitors"]
    assert next(m for m in listed if m["id"] == row["id"])["matches"]


def test_image_analysis_and_sanitizing(client):
    h = auth(client, "analyst")
    sample = client.get("/api/images/sample", headers=h).content
    result = client.post("/api/images/analyze", headers=h, files={"file": sample}).json()
    assert result["gps"] == {"lat": -22.951667, "lon": -43.210556}
    assert result["metadata"]["Capturada em"] == "2026:01:14 09:12:33"
    clean = client.post("/api/images/sanitize", headers=h, files={"file": sample}).content
    again = imaging.analyze(clean)
    assert again["gps"] is None and again["metadata"] == {}
    bad = client.post("/api/images/analyze", headers=h, files={"file": b"nada"})
    assert bad.status_code == 422


def test_sanitizing_keeps_orientation_and_transparency():
    img = Image.new("RGB", (40, 20))
    exif = Image.Exif()
    exif[274] = 6
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif)
    clean, _ = imaging.sanitize(out.getvalue())
    assert Image.open(io.BytesIO(clean)).size == (20, 40)
    out = io.BytesIO()
    Image.new("RGBA", (4, 4), (255, 0, 0, 0)).save(out, "PNG")
    clean, _ = imaging.sanitize(out.getvalue())
    assert Image.open(io.BytesIO(clean)).getpixel((0, 0))[3] == 0


# --- Conectores, com respostas no formato documentado por cada fonte ---------

def respond(payload, status=200):
    return httpx.MockTransport(lambda _: httpx.Response(status, json=payload))


@pytest.mark.anyio
async def test_connectors_parse_documented_formats():
    usgs = public.USGS(respond({"features": [{
        "id": "us1", "properties": {"mag": 6.7, "title": "M 6.7 - X", "time": 1767225600000,
                                    "url": "https://earthquake.usgs.gov/x"},
        "geometry": {"coordinates": [-70.1, -20.2, 30]}}]}))
    event = (await usgs.events())[0]
    assert (event.severity, event.lat, event.lon) == (4, -20.2, -70.1)
    assert event.provenance.mode == "live"

    eonet = public.EONET(respond({"events": [
        {"id": "E1", "title": "Fire", "closed": None, "categories": [{"id": "wildfires"}],
         "sources": [{"id": "X", "url": "javascript:alert(1)"}],
         "geometry": [{"type": "Point", "date": "2026-01-01T00:00:00Z", "coordinates": [1, 2]}]},
        {"id": "E2", "title": "Área", "categories": [{"id": "floods"}], "sources": [],
         "geometry": [{"type": "Polygon", "date": "x", "coordinates": []}]}]}))
    events = await eonet.events()
    assert len(events) == 1 and events[0].provenance.url is None

    gdelt = public.GDELT(respond({"articles": [{
        "url": "https://n.example/a", "title": "T", "seendate": "20260102T030000Z",
        "domain": "n.example", "language": "Portuguese"}]}))
    assert (await gdelt.search("x", 5))[0].published_at.startswith("2026-01-02T03:00")

    wiki = public.Wikipedia(respond({"query": {"pages": [{
        "pageid": 1, "index": 1, "title": "T", "extract": "E",
        "fullurl": "https://pt.wikipedia.org/wiki/T"}]}}))
    assert (await wiki.search("x", 5))[0].snippet == "E"
    assert await public.Wikipedia(respond({"batchcomplete": True})).search("x", 5) == []

    meteo = public.OpenMeteo(respond({"current": {"temperature_2m": 21.5}}))
    assert (await meteo.weather(1, 2)).temperature_c == 21.5


@pytest.mark.anyio
async def test_connector_errors_say_what_happened():
    def slow(_):
        raise httpx.ReadTimeout("lento")

    for transport, text in (
        (respond({}, 429), "limite de consultas"),
        (respond({}, 500), "respondeu 500"),
        (httpx.MockTransport(slow), "demorou demais"),
    ):
        with pytest.raises(ConnectorError, match=text):
            await public.GDELT(transport).search("x", 5)


@pytest.mark.anyio
async def test_connector_waits_when_the_source_asks():
    replies = [httpx.Response(429, headers={"retry-after": "0"}),
               httpx.Response(200, json={"current": {"temperature_2m": 20}})]
    meteo = public.OpenMeteo(httpx.MockTransport(lambda _: replies.pop(0)))
    assert (await meteo.weather(1, 2)).temperature_c == 20


def test_intel_crosses_sources_and_graph(client):
    h = auth(client, "analyst")
    r = client.post("/api/intel", headers=h, json={"topic": "porto", "purpose": "pesquisa"}).json()
    link = next(x for x in r["links"] if x["entity"]["label"] == "Porto Meridiano")
    assert link["matches_topic"] and link["result_ids"] == ["sim:doc:1"]
    assert any(x["target_label"] == "Porto Meridiano" for x in r["relations"])


def test_news_and_domain_monitors(client):
    h = auth(client, "analyst")

    def create(**body):
        return client.post("/api/monitors", headers=h, json={"name": "m", **body})

    for bad in ("localhost", "a b.com", "http://x.com", "../x.com", "x.com/etc"):
        assert create(kind="domain", keyword=bad).status_code == 422, bad
    assert create(kind="news", keyword="fulano@example.com").status_code == 422
    dom = create(kind="domain", keyword="Exemplo.com.br").json()["id"]
    record = client.get(f"/api/monitors/{dom}/check", headers=h).json()["domain"]
    assert record["domain"] == "exemplo.com.br" and record["provenance"]["mode"] == "simulated"
    news = create(kind="news", keyword="portos").json()["id"]
    assert client.get(f"/api/monitors/{news}/check", headers=h).json()["news"]
    assert client.get("/api/news", headers=auth(client, "viewer")).json()["results"]


@pytest.mark.anyio
async def test_rdap_reads_registrar_but_not_the_holder():
    record = await public.RDAP(respond({
        "status": ["active"], "nameservers": [{"ldhName": "NS1.EXAMPLE.NET"}],
        "events": [{"eventAction": "expiration", "eventDate": "2027-01-01T00:00:00Z"}],
        "entities": [
            {"roles": ["registrant"], "vcardArray": ["vcard", [["fn", {}, "text", "Fulano"]]]},
            {"roles": ["registrar"], "vcardArray": ["vcard", [["fn", {}, "text", "Reg SA"]]]},
        ]})).lookup("example.com")
    assert record.registrar == "Reg SA" and record.nameservers == ["ns1.example.net"]
    assert "Fulano" not in record.model_dump_json()


def test_live_failure_is_reported_and_never_covered_by_demo(client, monkeypatch):
    monkeypatch.setitem(registry.CONNECTORS, "usgs", public.USGS(respond({}, 503)))
    h = auth(client, "admin")
    client.patch("/api/connectors/usgs", headers=h, json={"enabled": True})
    body = client.get("/api/events", headers=h).json()
    assert body["events"] == [] and "503" in body["errors"][0]


# --- Supabase -----------------------------------------------------------------

def supabase_settings():
    return Settings(backend="supabase", supabase_url="https://p.supabase.co",
                    supabase_key="sb_publishable_x")


def test_supabase_token_verification(monkeypatch):
    key = ec.generate_private_key(ec.SECP256R1())

    class Jwks:
        def get_signing_key_from_jwt(self, _):
            return type("K", (), {"key": key.public_key()})

    monkeypatch.setattr(security, "_jwks", lambda _: Jwks())
    base = {"sub": "u1", "email": "a@b.c", "aud": "authenticated",
            "iss": "https://p.supabase.co/auth/v1", "exp": datetime.now(UTC) + timedelta(hours=1)}

    def decode(**extra):
        return security._decode_supabase(
            jwt.encode({**base, **extra}, key, "ES256"), supabase_settings())

    assert decode(app_metadata={"argus_role": "admin"}).role == "admin"
    assert decode(user_metadata={"argus_role": "admin"}).role == "viewer"
    assert decode(app_metadata={"argus_role": "root"}).role == "viewer"
    with pytest.raises(jwt.InvalidIssuerError):
        decode(iss="https://outro.supabase.co/auth/v1")


def test_secret_key_is_refused():
    with pytest.raises(ValueError, match="publicável"):
        Settings(backend="supabase", supabase_url="https://p", supabase_key="sb_secret_x")


@pytest.mark.anyio
async def test_supabase_store_acts_as_the_user():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=[{"id": "1"}])

    db = store.SupabaseStore(supabase_settings(), "jwt-do-usuario",
                             httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    assert await db.get("devices", "1") == {"id": "1"}
    assert seen[0].headers["authorization"] == "Bearer jwt-do-usuario"
    assert seen[0].url.params["id"] == "eq.1"


# --- Agente -------------------------------------------------------------------

def test_demo_agent_uses_tools_and_audits(client):
    h = auth(client, "analyst")
    r = client.post("/api/agent", headers=h, json={
        "messages": [{"role": "user", "text": "eventos críticos"}]}).json()
    assert r["mode"] == "demo" and r["tools"] == ["list_events"]
    assert "agent.tool" in client.get("/api/audit", headers=h).text


@pytest.mark.anyio
async def test_claude_agent_loop(tmp_path):
    import anthropic
    import httpx2

    calls = []

    def handler(request):
        body = json.loads(request.content)
        calls.append(body)
        first = len(calls) == 1
        content = (
            [{"type": "tool_use", "id": "t1", "name": "list_devices", "input": {}},
             {"type": "tool_use", "id": "t2", "name": "search_sources",
              "input": {"query": "a@b.com"}}]
            if first else [{"type": "text", "text": "Pronto."}])
        return httpx2.Response(200, json={
            "id": "m", "type": "message", "role": "assistant", "model": "claude-opus-5-6",
            "content": content, "stop_reason": "tool_use" if first else "end_turn",
            "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}})

    client = anthropic.AsyncAnthropic(
        api_key="teste", http_client=anthropic.DefaultAsyncHttpxClient(
            transport=httpx2.MockTransport(handler)))
    user = security.User("u", "U", "analyst", "")
    db = store.SQLiteStore(str(tmp_path / "a.db"))
    out = await agent.chat_claude(
        [{"role": "user", "text": "oi"}], db, user, Settings(), client)
    assert out["text"] == "Pronto."
    results = calls[1]["messages"][-1]["content"]
    assert [r["is_error"] for r in results] == [False, True]  # e-mail barrado pela política
    assert calls[0]["fallbacks"] == "default"


@pytest.fixture
def anyio_backend():
    return "asyncio"
