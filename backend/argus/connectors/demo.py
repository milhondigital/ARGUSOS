"""Dados simulados, gerados de forma determinística a partir do relógio.

Nada aqui descreve um fato real. Todo registro sai com provenance.mode = "simulated".
"""

import hashlib
import random
from datetime import UTC, datetime, timedelta

from ..core.provenance import simulated
from .base import DomainRecord, Event, SearchResult, Weather

SLOT = timedelta(minutes=6)

# (região, lat, lon, categorias plausíveis)
_REGIONS = [
    ("Costa do Chile", -30.5, -71.6, ["earthquake"]),
    ("Honshu, Japão", 37.9, 142.1, ["earthquake", "storm"]),
    ("Sumatra, Indonésia", -1.8, 100.2, ["earthquake", "volcano", "flood"]),
    ("Egeu, Grécia", 37.2, 26.4, ["earthquake", "wildfire"]),
    ("Alasca, EUA", 58.4, -154.0, ["earthquake", "volcano"]),
    ("Califórnia, EUA", 38.9, -121.3, ["wildfire", "earthquake"]),
    ("Pantanal, Brasil", -18.1, -56.9, ["wildfire", "flood"]),
    ("Amazônia, Brasil", -7.9, -62.8, ["wildfire"]),
    ("Rio Grande do Sul, Brasil", -29.8, -52.4, ["flood", "storm"]),
    ("Litoral de São Paulo, Brasil", -24.2, -46.1, ["storm", "flood"]),
    ("Golfo do México", 25.2, -90.4, ["storm"]),
    ("Filipinas", 13.9, 124.6, ["storm", "volcano"]),
    ("Islândia", 63.9, -21.4, ["volcano"]),
    ("Queensland, Austrália", -20.7, 146.9, ["wildfire", "storm"]),
    ("Angola", -11.6, 17.9, ["wildfire"]),
    ("Bengala, Bangladesh", 23.1, 90.2, ["flood", "storm"]),
    ("Portugal central", 40.1, -8.0, ["wildfire"]),
    ("Cáucaso, Turquia", 40.2, 41.6, ["earthquake"]),
]
_LABEL = {
    "earthquake": "Tremor", "wildfire": "Foco de incêndio", "storm": "Tempestade severa",
    "volcano": "Atividade vulcânica", "flood": "Alerta de inundação",
}


def _rng(*parts) -> random.Random:
    seed = hashlib.sha256("|".join(map(str, parts)).encode()).digest()
    return random.Random(seed)  # noqa: S311 - simulação, não criptografia


def demo_events(now: datetime | None = None, hours: int = 24) -> list[Event]:
    now = now or datetime.now(UTC)
    last = int(now.timestamp() // SLOT.total_seconds())
    out = []
    for slot in range(last, last - int(timedelta(hours=hours) / SLOT), -1):
        rng = _rng("event", slot)
        if rng.random() > 0.45:
            continue
        name, lat, lon, categories = rng.choice(_REGIONS)
        category = rng.choice(categories)
        severity = rng.choices([1, 2, 3, 4], [46, 32, 17, 5])[0]
        at = datetime.fromtimestamp(slot * SLOT.total_seconds(), UTC)
        out.append(Event(
            id=f"sim:{slot}", title=f"{_LABEL[category]}: {name}", category=category,
            severity=severity, severity_basis="Sorteada pelo gerador",
            lat=round(lat + rng.uniform(-2, 2), 3), lon=round(lon + rng.uniform(-2, 2), 3),
            occurred_at=at.isoformat(), provenance=simulated(),
        ))
    return out


_CORPUS = [
    ("Consórcio Aurora publica relatório anual de infraestrutura portuária",
     "Documento fictício sobre capacidade de terminais, investimentos e contratos.",
     "portos logística infraestrutura aurora"),
    ("Porto Meridiano amplia operação após obras no cais norte",
     "Notícia fictícia sobre logística e comércio exterior.", "porto logística meridiano comércio"),
    ("Helix Logística anuncia centro de distribuição",
     "Nota fictícia à imprensa com cronograma de implantação.", "helix logística empresa"),
    ("Boletim simulado: estiagem eleva risco de incêndios no Pantanal",
     "Resumo fictício de condições climáticas e focos ativos.", "clima incêndio pantanal queimadas brasil"),
    ("Defesa Civil simulada orienta moradores sobre inundações",
     "Comunicado fictício com rotas de saída e pontos de apoio.",
     "inundação chuva defesa civil enchente brasil"),
    ("Falha simulada em biblioteca de software exige atualização",
     "Aviso fictício de segurança com medidas de mitigação.",
     "segurança cibernética vulnerabilidade software"),
    ("Consulta pública simulada discute dados abertos",
     "Página fictícia de transparência com prazo e formulário.", "dados abertos governo transparência"),
    ("Mapa simulado reúne estações de monitoramento sísmico",
     "Catálogo fictício de estações e séries históricas.", "terremoto sísmico tremor geologia"),
]


def demo_search(query: str, limit: int) -> list[SearchResult]:
    terms = [t for t in query.lower().split() if len(t) > 2]
    now = datetime.now(UTC)
    scored = []
    for i, (title, snippet, tags) in enumerate(_CORPUS):
        text = f"{title} {snippet} {tags}".lower()
        score = sum(t in text for t in terms)
        if score:
            scored.append((score, SearchResult(
                id=f"sim:doc:{i}", title=title, snippet=snippet,
                published_at=(now - timedelta(days=i * 2 + 1)).isoformat(),
                provenance=simulated("Acervo fictício ARGUS"),
            )))
    scored.sort(key=lambda s: -s[0])
    return [r for _, r in scored[:limit]]


def demo_news(limit: int) -> list[SearchResult]:
    now = datetime.now(UTC)
    return [
        SearchResult(
            id=f"sim:doc:{i}", title=title, snippet=snippet,
            published_at=(now - timedelta(hours=i * 3 + 1)).isoformat(),
            provenance=simulated("Redação fictícia ARGUS"),
        )
        for i, (title, snippet, _) in enumerate(_CORPUS[:limit])
    ]


def demo_domain(domain: str) -> DomainRecord:
    rng = _rng("domain", domain)
    now = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    return DomainRecord(
        domain=domain, registrar="Registrador Fictício",
        registered_at=(now - timedelta(days=rng.randint(400, 5000))).isoformat(),
        expires_at=(now + timedelta(days=rng.randint(10, 400))).isoformat(),
        changed_at=(now - timedelta(days=rng.randint(1, 300))).isoformat(),
        status=["active"], nameservers=["ns1.dns.example", "ns2.dns.example"],
        provenance=simulated("Registro fictício"),
    )


def demo_weather(lat: float, lon: float) -> Weather:
    rng = _rng("weather", round(lat, 1), round(lon, 1), datetime.now(UTC).strftime("%Y%m%d%H"))
    return Weather(
        lat=lat, lon=lon, temperature_c=round(30 - abs(lat) * 0.55 + rng.uniform(-4, 4), 1),
        humidity_pct=rng.randint(35, 95), wind_kmh=round(rng.uniform(2, 45), 1),
        precipitation_mm=round(max(0, rng.uniform(-3, 5)), 1), provenance=simulated(),
    )


def demo_telemetry(device_id: str, scopes: list[str], lat: float | None, lon: float | None):
    """Série de 24 h para os dispositivos fictícios da carga inicial."""
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    base = _rng("device", device_id).uniform(55, 98)
    out = []
    for h in range(24):
        rng = _rng("device", device_id, h)
        point: dict = {}
        if "status" in scopes:
            point |= {"online": True, "battery": round(max(8, base - (23 - h) * 0.9), 1)}
        if "sensors" in scopes:
            point |= {"temperature": round(24 + rng.uniform(-2.5, 2.5), 1)}
        if "location" in scopes and lat is not None:
            point |= {"lat": lat, "lon": lon}
        out.append({"at": (now - timedelta(hours=h)).isoformat(), "payload": point})
    return out
