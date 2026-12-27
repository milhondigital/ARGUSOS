"""Decide, por tipo de dado, entre fontes reais ligadas e o gerador simulado.

Regra: quando há ao menos uma fonte real ligada para um tipo, o simulado daquele tipo é
desativado. Se a fonte real falhar, o erro aparece na interface; nunca é coberto com simulação.
"""

import asyncio
from datetime import UTC, datetime

from ..core.store import Store
from .base import Connector, ConnectorError, DomainRecord, Event, SearchResult, Weather
from .demo import demo_domain, demo_events, demo_news, demo_search, demo_weather
from .public import EONET, GDELT, RDAP, USGS, OpenMeteo, Wikipedia

CONNECTORS: dict[str, Connector] = {
    c.id: c for c in (USGS(), EONET(), GDELT(), Wikipedia(), RDAP(), OpenMeteo())
}


async def enabled(store: Store, kind: str) -> list[Connector]:
    on = {r["id"] for r in await store.list("connector_settings") if r["enabled"]}
    return [c for c in CONNECTORS.values() if c.kind == kind and c.id in on]


async def _gather(calls) -> tuple[list, list[str]]:
    items, errors = [], []
    for result in await asyncio.gather(*calls, return_exceptions=True):
        if isinstance(result, ConnectorError):
            errors.append(str(result))
        elif isinstance(result, BaseException):
            errors.append("Uma fonte devolveu dados em formato inesperado.")
        else:
            items.extend(result)
    return items, errors


async def get_events(store: Store) -> tuple[list[Event], list[str]]:
    active = await enabled(store, "events")
    if not active:
        return demo_events(), []
    items, errors = await _gather([c.events() for c in active])
    return sorted(items, key=lambda e: e.occurred_at, reverse=True), errors


async def run_search(store: Store, query: str, limit: int) -> tuple[list[SearchResult], list[str]]:
    active = await enabled(store, "search")
    if not active:
        return demo_search(query, limit), []
    return await _gather([c.search(query, limit) for c in active])


async def get_news(store: Store, topic: str, limit: int) -> tuple[list[SearchResult], list[str]]:
    active = [c for c in await enabled(store, "search") if c.is_news]
    if not active:
        return demo_news(limit), []
    return await _gather([c.search(topic, limit) for c in active])


async def lookup_domain(store: Store, domain: str) -> DomainRecord:
    active = await enabled(store, "domain")
    return await active[0].lookup(domain) if active else demo_domain(domain)


async def get_weather(store: Store, lat: float, lon: float) -> Weather:
    active = await enabled(store, "weather")
    return await active[0].weather(lat, lon) if active else demo_weather(lat, lon)


async def describe(store: Store) -> list[dict]:
    on = {r["id"]: r["enabled"] for r in await store.list("connector_settings")}
    return [
        {
            "id": c.id, "name": c.name, "kind": c.kind, "host": c.host, "docs_url": c.docs_url,
            "terms": c.terms, "requires_key": False, "enabled": on.get(c.id, False),
            "last_ok": datetime.fromtimestamp(c.last_ok, UTC).isoformat() if c.last_ok else None,
            "last_error": c.last_error, "latency_ms": c.latency_ms,
        }
        for c in CONNECTORS.values()
    ]
