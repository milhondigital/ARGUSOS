"""Contrato dos conectores. Para adicionar uma fonte, implemente uma das classes e registre-a."""

import asyncio
import time
from abc import ABC, abstractmethod
from typing import ClassVar, Literal

import httpx
from pydantic import BaseModel

from ..core.config import get_settings
from ..core.provenance import Provenance

Category = Literal["earthquake", "wildfire", "storm", "volcano", "flood", "other"]


class Event(BaseModel):
    id: str
    title: str
    category: Category
    severity: int  # 1 informativo, 2 moderado, 3 alto, 4 crítico
    severity_basis: str
    lat: float
    lon: float
    occurred_at: str
    provenance: Provenance


class SearchResult(BaseModel):
    id: str
    title: str
    snippet: str = ""
    published_at: str | None = None
    provenance: Provenance


class Weather(BaseModel):
    lat: float
    lon: float
    temperature_c: float | None
    humidity_pct: float | None
    wind_kmh: float | None
    precipitation_mm: float | None
    provenance: Provenance


class DomainRecord(BaseModel):
    domain: str
    registrar: str | None
    registered_at: str | None
    expires_at: str | None
    changed_at: str | None
    status: list[str]
    nameservers: list[str]
    provenance: Provenance


class ConnectorError(Exception):
    pass


class Connector(ABC):
    id: ClassVar[str]
    name: ClassVar[str]
    kind: ClassVar[Literal["events", "search", "weather", "domain"]]
    host: ClassVar[str]
    docs_url: ClassVar[str]
    terms: ClassVar[str]
    ttl: ClassVar[int] = 120
    min_interval: ClassVar[float] = 0
    timeout: ClassVar[float] = 20
    follow_redirects: ClassVar[bool] = False

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None):
        self._transport = transport
        self._cache: dict[str, tuple[float, object]] = {}
        self._lock = asyncio.Lock()
        self._last_call = 0.0
        self.last_ok: float | None = None
        self.last_error: str | None = None
        self.latency_ms: int | None = None

    async def get_json(self, url: str, params: dict | None = None):
        key = f"{url}?{sorted((params or {}).items())}"
        async with self._lock:
            hit = self._cache.get(key)
            if hit and time.monotonic() - hit[0] < self.ttl:
                return hit[1]
            wait = self.min_interval - (time.monotonic() - self._last_call)
            if self._last_call and wait > 0:
                await asyncio.sleep(wait)
            started = time.monotonic()
            try:
                async with httpx.AsyncClient(
                    timeout=self.timeout, transport=self._transport,
                    follow_redirects=self.follow_redirects,
                    headers={"User-Agent": get_settings().user_agent},
                ) as client:
                    res = await client.get(url, params=params)
                    pause = res.headers.get("retry-after", "")
                    if res.status_code == 429 and pause.isdigit() and int(pause) <= 15:
                        await asyncio.sleep(int(pause))
                        res = await client.get(url, params=params)
                res.raise_for_status()
                data = res.json()
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code == 429:
                    raise self._fail(
                        f"{self.name} atingiu o limite de consultas. Tente de novo em instantes."
                    ) from exc
                raise self._fail(f"{self.name} respondeu {exc.response.status_code}.") from exc
            except httpx.TimeoutException as exc:
                raise self._fail(f"{self.name} demorou demais para responder.") from exc
            except httpx.HTTPError as exc:
                raise self._fail(f"Sem conexão com {self.host}.") from exc
            except ValueError as exc:
                raise self._fail(f"{self.name} devolveu uma resposta inesperada.") from exc
            finally:
                self._last_call = time.monotonic()
            self.latency_ms = round((time.monotonic() - started) * 1000)
            self.last_ok, self.last_error = time.time(), None
            if len(self._cache) > 200:
                self._cache.clear()
            self._cache[key] = (time.monotonic(), data)
            return data

    def _fail(self, message: str) -> ConnectorError:
        self.last_error = message
        return ConnectorError(message)


class EventConnector(Connector):
    kind = "events"

    @abstractmethod
    async def events(self) -> list[Event]: ...


class SearchConnector(Connector):
    kind = "search"
    is_news: ClassVar[bool] = False

    @abstractmethod
    async def search(self, query: str, limit: int) -> list[SearchResult]: ...


class DomainConnector(Connector):
    kind = "domain"

    @abstractmethod
    async def lookup(self, domain: str) -> DomainRecord: ...


class WeatherConnector(Connector):
    kind = "weather"

    @abstractmethod
    async def weather(self, lat: float, lon: float) -> Weather: ...
