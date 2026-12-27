import asyncio
import hashlib
import re
import secrets
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import JSONResponse

from .connectors import registry
from .connectors.base import ConnectorError
from .connectors.demo import demo_telemetry
from .core.config import Settings, get_settings
from .core.policy import check_query, personal_data_kind
from .core.provenance import Provenance
from .core.security import (
    PERMISSIONS,
    User,
    client_ip,
    current_user,
    issue_demo_token,
    rate_limit,
    require,
)
from .core.store import Store, get_device_store, get_store, is_active, sqlite_store
from .modules import agent, imaging, intel, reports
from .modules import schemas as s
from .modules.analysis import distance_km, effective_status, matches
from .seed import seed


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    if settings.backend == "demo":
        store = sqlite_store(settings)
        if store.is_empty():
            await seed(store)
    yield


DOMAIN = re.compile(r"(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]")

app = FastAPI(title="ARGUS OS API", version="0.1.0", lifespan=lifespan)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(ConnectorError)
async def connector_error(_: Request, exc: ConnectorError):
    return JSONResponse({"detail": str(exc)}, status_code=502)


def found(row):
    if not row:
        raise HTTPException(404, "Registro não encontrado.")
    return row


# --- Sessão -------------------------------------------------------------------

@app.get("/api/config")
async def config(settings: Settings = Depends(get_settings)):
    return {"backend": settings.backend, "agent_mode": settings.agent_mode}


@app.post("/api/auth/demo")
async def demo_login(
    body: s.DemoLogin, request: Request, settings: Settings = Depends(get_settings)
):
    if settings.backend != "demo":
        raise HTTPException(404, "Os perfis de demonstração estão desativados.")
    rate_limit(f"login:{client_ip(request)}", 30)
    return {"token": issue_demo_token(body.role, settings)}


@app.get("/api/me")
async def me(user: User = Depends(current_user)):
    return {
        "id": user.id, "name": user.name, "role": user.role,
        "permissions": sorted(PERMISSIONS[user.role]),
    }


# --- Integrações --------------------------------------------------------------

@app.get("/api/connectors")
async def connectors(_: User = Depends(require("read")), store: Store = Depends(get_store)):
    return await registry.describe(store)


@app.patch("/api/connectors/{connector_id}")
async def set_connector(
    connector_id: str, body: s.ConnectorPatch,
    user: User = Depends(require("admin")), store: Store = Depends(get_store),
):
    if connector_id not in registry.CONNECTORS:
        raise HTTPException(404, "Integração desconhecida.")
    patch = {"enabled": body.enabled}
    if not await store.update("connector_settings", connector_id, patch):
        await store.insert("connector_settings", {"id": connector_id, **patch})
    await store.audit(user, "connector.update", connector_id, patch)
    return await registry.describe(store)


# --- Eventos, geografia e monitores -------------------------------------------

@app.get("/api/events")
async def events(_: User = Depends(require("read")), store: Store = Depends(get_store)):
    items, errors = await registry.get_events(store)
    return {"events": items, "errors": errors}


@app.get("/api/geo/near")
async def near(
    lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180),
    radius_km: float = Query(500, gt=0, le=20000),
    _: User = Depends(require("read")), store: Store = Depends(get_store),
):
    items, errors = await registry.get_events(store)
    hits = [{**e.model_dump(), "distance_km": round(d)} for e in items
            if (d := distance_km(lat, lon, e.lat, e.lon)) <= radius_km]
    try:
        weather = await registry.get_weather(store, lat, lon)
    except ConnectorError as exc:
        weather, errors = None, [*errors, str(exc)]
    return {
        "events": sorted(hits, key=lambda h: h["distance_km"]),
        "weather": weather, "errors": errors,
    }


@app.get("/api/monitors")
async def monitors(_: User = Depends(require("read")), store: Store = Depends(get_store)):
    items, errors = await registry.get_events(store)
    return {
        "monitors": [
            {**m, "matches": [e.id for e in items if matches(m, e)]}
            for m in await store.list("monitors")
        ],
        "errors": errors,
    }


@app.post("/api/monitors", status_code=201)
async def create_monitor(
    body: s.MonitorIn, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    if body.kind == "news":
        if not body.keyword:
            raise HTTPException(422, "Informe o tema das notícias.")
        check_query(body.keyword)
    if body.kind == "domain" and not DOMAIN.fullmatch(body.keyword.lower()):
        raise HTTPException(422, "Informe um domínio válido, como exemplo.com.br.")
    area = (body.center_lat, body.center_lon, body.radius_km)
    if any(v is not None for v in area) and None in area:
        raise HTTPException(422, "Informe latitude, longitude e raio juntos.")
    row = await store.insert(
        "monitors", {**body.model_dump(), "mode": "user", "created_by": user.id}
    )
    await store.audit(user, "monitor.create", row["id"], {"name": body.name})
    return row


@app.get("/api/monitors/{row_id}/check")
async def check_monitor(
    row_id: str, _: User = Depends(require("read")), store: Store = Depends(get_store)
):
    """Notícias e domínios são consultados sob demanda, para respeitar o limite das fontes."""
    monitor = found(await store.get("monitors", row_id))
    if monitor["kind"] == "domain":
        return {"domain": await registry.lookup_domain(store, monitor["keyword"].lower())}
    if monitor["kind"] == "news":
        results, errors = await registry.run_search(store, monitor["keyword"], 10)
        return {"news": results, "errors": errors}
    raise HTTPException(409, "Este monitor é avaliado continuamente.")


@app.delete("/api/monitors/{row_id}", status_code=204)
async def delete_monitor(
    row_id: str, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    found(await store.delete("monitors", row_id))
    await store.audit(user, "monitor.delete", row_id, {})


# --- Pesquisa -----------------------------------------------------------------

@app.post("/api/search")
async def search(
    body: s.SearchIn, user: User = Depends(require("search")), store: Store = Depends(get_store)
):
    kind = personal_data_kind(body.query)
    if kind:
        # Registra a recusa sem copiar o dado pessoal para a auditoria.
        await store.audit(user, "search.blocked", kind, {"purpose": body.purpose})
    check_query(body.query)
    await store.audit(user, "search.run", body.query, {"purpose": body.purpose})
    results, errors = await registry.run_search(store, body.query, body.limit)
    return {"results": results, "errors": errors}


@app.get("/api/news")
async def news(
    _: User = Depends(require("read")), store: Store = Depends(get_store),
    settings: Settings = Depends(get_settings),
):
    results, errors = await registry.get_news(store, settings.news_topic, 12)
    return {"results": results, "errors": errors}


@app.post("/api/intel")
async def cross_reference(
    body: s.IntelIn, user: User = Depends(require("search")), store: Store = Depends(get_store)
):
    check_query(body.topic)
    await store.audit(user, "intel.cross", body.topic, {"purpose": body.purpose})
    return await intel.cross(store, body.topic)


# --- Imagens ------------------------------------------------------------------

async def _read_image(file: UploadFile, settings: Settings) -> bytes:
    limit = settings.max_image_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"O limite é de {settings.max_image_mb} MB por imagem.")
    return data


@app.post("/api/images/analyze")
async def analyze_image(
    file: UploadFile, user: User = Depends(require("image")), store: Store = Depends(get_store),
    settings: Settings = Depends(get_settings),
):
    data = await _read_image(file, settings)
    try:
        result = await asyncio.to_thread(imaging.analyze, data)
    except imaging.ImageError as exc:
        raise HTTPException(422, str(exc)) from exc
    await store.audit(user, "image.analyze", result["sha256"], {"format": result["format"]})
    return result


@app.post("/api/images/sanitize")
async def sanitize_image(
    file: UploadFile, user: User = Depends(require("image")), store: Store = Depends(get_store),
    settings: Settings = Depends(get_settings),
):
    data = await _read_image(file, settings)
    try:
        clean, fmt = await asyncio.to_thread(imaging.sanitize, data)
    except imaging.ImageError as exc:
        raise HTTPException(422, str(exc)) from exc
    await store.audit(user, "image.sanitize", hashlib.sha256(data).hexdigest(), {"format": fmt})
    return Response(clean, media_type=f"image/{fmt}")


@app.get("/api/images/sample")
def sample_image(_: User = Depends(require("image"))):
    return Response(imaging.sample(), media_type="image/jpeg")


# --- Dispositivos autorizados -------------------------------------------------

def _device_view(device: dict) -> dict:
    return {**device, "status": effective_status(device)}


@app.get("/api/devices")
async def devices(_: User = Depends(require("read")), store: Store = Depends(get_store)):
    return [_device_view(d) for d in await store.list("devices")]


@app.post("/api/devices", status_code=201)
async def register_device(
    body: s.DeviceIn, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    expires = body.authorization_expires_at
    expires = expires if expires.tzinfo else expires.replace(tzinfo=UTC)
    if expires <= datetime.now(UTC):
        raise HTTPException(422, "A autorização precisa terminar no futuro.")
    data = {
        **body.model_dump(), "scopes": sorted(set(body.scopes)),
        "authorization_expires_at": expires.isoformat(),
        "status": "pending", "mode": "user", "created_by": user.id,
    }
    if "location" not in body.scopes:
        data["lat"] = data["lon"] = None
    row = await store.insert("devices", data)
    await store.audit(user, "device.register", row["id"], {
        "name": body.name, "legal_basis": body.legal_basis, "scopes": data["scopes"],
    })
    return _device_view(row)


@app.post("/api/devices/{device_id}/approve")
async def approve_device(
    device_id: str, user: User = Depends(require("admin")), store: Store = Depends(get_store)
):
    device = found(await store.get("devices", device_id))
    if datetime.fromisoformat(device["authorization_expires_at"]) <= datetime.now(UTC):
        raise HTTPException(409, "A autorização venceu. Cadastre uma nova.")
    if device["status"] == "revoked":
        raise HTTPException(409, "Autorização revogada. Cadastre o dispositivo de novo.")
    token = f"argus_dev_{secrets.token_urlsafe(32)}"
    row = found(await store.approve_device(device_id, _token_hash(token)))
    await store.audit(user, "device.approve", device_id, {"name": device["name"]})
    return {"device": _device_view(row), "ingest_token": token}


@app.post("/api/devices/{device_id}/revoke")
async def revoke_device(
    device_id: str, user: User = Depends(require("admin")), store: Store = Depends(get_store)
):
    row = found(await store.revoke_device(device_id))
    await store.audit(user, "device.revoke", device_id, {"name": row["name"]})
    return _device_view(row)


@app.get("/api/devices/{device_id}/telemetry")
async def device_telemetry(
    device_id: str, user: User = Depends(require("read")), store: Store = Depends(get_store)
):
    device = found(await store.get("devices", device_id))
    if not is_active(device):
        raise HTTPException(403, "Sem autorização vigente para ler este dispositivo.")
    await store.audit(user, "device.read", device_id, {"name": device["name"]})
    if device["mode"] == "simulated":
        points = demo_telemetry(device_id, device["scopes"], device["lat"], device["lon"])
        return {"points": points, "provenance": Provenance(mode="simulated", source="Gerador ARGUS")}
    return {
        "points": await store.telemetry(device_id),
        "provenance": Provenance(mode="user", source=device["name"]),
    }


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@app.post("/api/ingest/{device_id}", status_code=202)
async def ingest(
    device_id: str, body: s.TelemetryIn, request: Request,
    x_device_token: str = Header(max_length=200), store: Store = Depends(get_device_store),
):
    """O dispositivo envia os próprios dados. O ARGUS nunca se conecta a ele."""
    rate_limit(f"ingest:{client_ip(request)}", 120)
    if not await store.ingest(device_id, _token_hash(x_device_token), body.model_dump()):
        raise HTTPException(401, "Dispositivo sem autorização vigente ou credencial inválida.")
    return {"accepted": True}


# --- Relações -----------------------------------------------------------------

@app.get("/api/graph")
async def graph(_: User = Depends(require("read")), store: Store = Depends(get_store)):
    return {"entities": await store.list("entities"), "relations": await store.list("relations")}


@app.post("/api/entities", status_code=201)
async def create_entity(
    body: s.EntityIn, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    check_query(f"{body.label} {body.notes}")
    row = await store.insert(
        "entities", {**body.model_dump(), "mode": "user", "created_by": user.id}
    )
    await store.audit(user, "entity.create", row["id"], {"label": body.label})
    return row


@app.delete("/api/entities/{row_id}", status_code=204)
async def delete_entity(
    row_id: str, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    found(await store.delete("entities", row_id))
    await store.audit(user, "entity.delete", row_id, {})


@app.post("/api/relations", status_code=201)
async def create_relation(
    body: s.RelationIn, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    if body.source_id == body.target_id:
        raise HTTPException(422, "Escolha duas entidades diferentes.")
    for ref in (body.source_id, body.target_id):
        found(await store.get("entities", ref))
    row = await store.insert(
        "relations", {**body.model_dump(), "mode": "user", "created_by": user.id}
    )
    await store.audit(user, "relation.create", row["id"], {"label": body.label})
    return row


# --- Agente -------------------------------------------------------------------

@app.post("/api/agent")
async def agent_chat(
    body: s.ChatIn, user: User = Depends(require("agent")), store: Store = Depends(get_store),
    settings: Settings = Depends(get_settings),
):
    turns = [t.model_dump() for t in body.messages]
    if turns[0]["role"] != "user" or turns[-1]["role"] != "user":
        raise HTTPException(422, "A conversa deve começar e terminar com o usuário.")
    await store.audit(user, "agent.ask", settings.agent_mode, {"chars": len(turns[-1]["text"])})
    if settings.agent_mode == "claude":
        return await agent.chat_claude(turns, store, user, settings)
    return await agent.chat_demo(turns, store, user)


# --- Relatórios ---------------------------------------------------------------

@app.get("/api/reports")
async def list_reports(_: User = Depends(require("read")), store: Store = Depends(get_store)):
    return await store.list("reports")


@app.post("/api/reports", status_code=201)
async def create_report(
    body: s.ReportIn, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    content = await reports.build(store, body.title, body.notes, body.sections)
    row = await store.insert("reports", {**content, "created_by": user.id})
    await store.audit(user, "report.create", row["id"], {"title": body.title})
    return row


@app.delete("/api/reports/{row_id}", status_code=204)
async def delete_report(
    row_id: str, user: User = Depends(require("write")), store: Store = Depends(get_store)
):
    report = found(await store.get("reports", row_id))
    if report["created_by"] != user.id and not user.can("admin"):
        raise HTTPException(403, "Só quem criou o relatório ou um administrador pode excluí-lo.")
    found(await store.delete("reports", row_id))
    await store.audit(user, "report.delete", row_id, {"title": report["title"]})


# --- Auditoria ----------------------------------------------------------------

@app.get("/api/audit")
async def audit(
    limit: int = Query(200, ge=1, le=1000),
    user: User = Depends(require("read")), store: Store = Depends(get_store),
):
    return await store.list_audit(user, limit)


@app.get("/api/audit/verify")
async def verify_audit(_: User = Depends(require("admin")), store: Store = Depends(get_store)):
    return await store.verify_audit()
