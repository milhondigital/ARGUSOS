"""Carga inicial do modo demo. Todos os nomes são fictícios e marcados como simulados."""

from datetime import UTC, datetime, timedelta

from .core.store import SQLiteStore


async def seed(store: SQLiteStore) -> None:
    now = datetime.now(UTC)
    until = lambda days: (now + timedelta(days=days)).isoformat()  # noqa: E731
    common = {"mode": "simulated", "created_by": "seed"}

    entities = [
        ("aurora", "Consórcio Aurora", "organization"), ("helix", "Helix Logística", "organization"),
        ("nimbus", "Instituto Nimbus", "organization"), ("dom1", "aurora.example", "domain"),
        ("dom2", "helix.example", "domain"), ("porto", "Porto Meridiano", "infrastructure"),
        ("centro", "Centro Logístico Sul", "infrastructure"), ("cidade", "Baía Meridiano", "place"),
        ("obra", "Obra do cais norte", "event"), ("relatorio", "Relatório anual 2025", "document"),
        ("contrato", "Contrato de concessão 14", "document"),
    ]
    for i, (key, label, kind) in enumerate(entities):
        await store.insert("entities", {
            "id": f"e-{key}", "label": label, "kind": kind, "notes": "Entidade fictícia.",
            "source": f"Acervo fictício, item {i + 1}", **common,
        })
    relations = [
        ("aurora", "dom1", "opera", "high"), ("helix", "dom2", "opera", "high"),
        ("aurora", "contrato", "assinou", "high"), ("contrato", "porto", "concede", "high"),
        ("aurora", "obra", "executa", "medium"), ("obra", "porto", "ocorre em", "high"),
        ("porto", "cidade", "fica em", "high"), ("helix", "porto", "usa", "medium"),
        ("helix", "centro", "administra", "high"), ("centro", "cidade", "fica em", "medium"),
        ("nimbus", "relatorio", "auditou", "low"), ("aurora", "relatorio", "publicou", "high"),
    ]
    for i, (a, b, label, confidence) in enumerate(relations):
        await store.insert("relations", {
            "source_id": f"e-{a}", "target_id": f"e-{b}", "label": label,
            "confidence": confidence, "source": f"Acervo fictício, item {i + 1}", **common,
        })
    devices = [
        ("d-estacao", "Estação climática Alfa", "sensor", ["status", "sensors", "location"],
         "authorized", 180, -23.55, -46.63),
        ("d-camera", "Câmera do pátio (própria)", "camera", ["status"], "authorized", 90,
         -22.91, -43.2),
        ("d-veiculo", "Veículo da frota 07", "vehicle", ["status", "location"], "authorized", 30,
         -30.03, -51.22),
        ("d-sensor", "Sensor de nível do rio", "sensor", ["status", "sensors"], "pending", 60,
         -29.68, -53.8),
        ("d-antigo", "Notebook de campo", "computer", ["status"], "authorized", -5, None, None),
    ]
    for key, name, kind, scopes, status, days, lat, lon in devices:
        await store.insert("devices", {
            "id": key, "name": name, "kind": kind, "owner": "Equipe ARGUS (demo)",
            "legal_basis": "owner", "evidence": "Inventário fictício", "scopes": scopes,
            "authorization_expires_at": until(days), "lat": lat, "lon": lon, "status": status,
            **common,
        })
    monitors = [
        ("Brasil: eventos na região", None, 1, "", -14.2, -51.9, 2500),
        ("Alertas críticos globais", None, 4, "", None, None, None),
        ("Terremotos no Pacífico", "earthquake", 2, "", 0, 170, 9000),
    ]
    for name, category, severity, keyword, lat, lon, radius in monitors:
        await store.insert("monitors", {
            "name": name, "kind": "events", "category": category, "min_severity": severity,
            "keyword": keyword,
            "center_lat": lat, "center_lon": lon, "radius_km": radius, **common,
        })
    for name, kind, keyword in [
        ("Notícias sobre portos", "news", "portos"),
        ("Domínio aurora.example", "domain", "aurora.example"),
    ]:
        await store.insert("monitors", {
            "name": name, "kind": kind, "category": None, "min_severity": 1, "keyword": keyword,
            "center_lat": None, "center_lon": None, "radius_km": None, **common,
        })
