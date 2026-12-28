"""Fontes públicas reais. Nenhuma exige chave. Detalhes em docs/INTEGRACOES.md."""

from datetime import UTC, datetime

from ..core.provenance import Provenance, safe_url
from .base import (
    DomainConnector,
    DomainRecord,
    Event,
    EventConnector,
    SearchConnector,
    SearchResult,
    Weather,
    WeatherConnector,
)


class USGS(EventConnector):
    id, name, host = "usgs", "USGS Earthquakes", "earthquake.usgs.gov"
    docs_url = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php"
    terms = "Domínio público (governo dos EUA)"
    ttl = 60

    async def events(self):
        data = await self.get_json(
            f"https://{self.host}/earthquakes/feed/v1.0/summary/2.5_day.geojson"
        )
        out = []
        for f in data.get("features", []):
            p, coords = f["properties"], f["geometry"]["coordinates"]
            mag = p.get("mag") or 0
            out.append(Event(
                id=f"usgs:{f['id']}", title=p.get("title") or "Terremoto", category="earthquake",
                severity=1 if mag < 4.5 else 2 if mag < 5.5 else 3 if mag < 6.5 else 4,
                severity_basis=f"Magnitude {mag:.1f}",
                lat=coords[1], lon=coords[0],
                occurred_at=datetime.fromtimestamp(p["time"] / 1000, UTC).isoformat(),
                provenance=Provenance(mode="live", source=self.name, url=safe_url(p.get("url"))),
            ))
        return out


_EONET_CATEGORIES = {
    "wildfires": ("wildfire", 2), "severeStorms": ("storm", 3),
    "volcanoes": ("volcano", 3), "floods": ("flood", 3),
}


class EONET(EventConnector):
    id, name, host = "eonet", "NASA EONET", "eonet.gsfc.nasa.gov"
    docs_url = "https://eonet.gsfc.nasa.gov/docs/v3"
    terms = "Dados abertos da NASA; posições e datas são aproximadas"
    ttl = 300

    async def events(self):
        data = await self.get_json(
            f"https://{self.host}/api/v3/events", {"status": "open", "days": 7, "limit": 200}
        )
        out = []
        for e in data.get("events", []):
            points = [g for g in e.get("geometry", []) if g.get("type") == "Point"]
            raw_category = (e.get("categories") or [{}])[0].get("id", "")
            if not points or raw_category == "earthquakes":  # terremotos vêm do USGS
                continue
            last = points[-1]
            category, severity = _EONET_CATEGORIES.get(raw_category, ("other", 1))
            sources = e.get("sources") or [{}]
            out.append(Event(
                id=f"eonet:{e['id']}", title=e["title"], category=category, severity=severity,
                severity_basis="Estimada pela categoria (o EONET não informa gravidade)",
                lat=last["coordinates"][1], lon=last["coordinates"][0],
                occurred_at=last["date"].replace("Z", "+00:00"),
                provenance=Provenance(
                    mode="live", source=self.name,
                    url=safe_url(sources[0].get("url")) or safe_url(e.get("link")),
                ),
            ))
        return out


class GDELT(SearchConnector):
    id, name, host = "gdelt", "GDELT (notícias)", "api.gdeltproject.org"
    docs_url = "https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/"
    terms = "Uso livre com citação do GDELT Project"
    ttl = 600
    is_news = True
    min_interval = 6  # o serviço pede no máximo uma consulta a cada 5 segundos
    timeout = 28  # costuma levar de 10 a 20 s; o proxy do Next.js corta em 30 s

    async def search(self, query, limit):
        data = await self.get_json(f"https://{self.host}/api/v2/doc/doc", {
            "query": query, "mode": "artlist", "format": "json",
            "maxrecords": limit, "timespan": "1w", "sort": "datedesc",
        })
        out = []
        for a in data.get("articles", []):
            url = safe_url(a.get("url"))
            if not url:
                continue
            try:
                seen = datetime.strptime(a["seendate"], "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
                published = seen.isoformat()
            except (KeyError, ValueError):
                published = None
            out.append(SearchResult(
                id=f"gdelt:{url}", title=a.get("title") or url,
                snippet=" · ".join(filter(None, [a.get("domain"), a.get("language")])),
                published_at=published,
                provenance=Provenance(mode="live", source=self.name, url=url),
            ))
        return out


class Wikipedia(SearchConnector):
    id, name, host = "wikipedia", "Wikipédia (PT)", "pt.wikipedia.org"
    docs_url = "https://www.mediawiki.org/wiki/API:Search"
    terms = "CC BY-SA 4.0, com atribuição"
    ttl = 600

    async def search(self, query, limit):
        data = await self.get_json(f"https://{self.host}/w/api.php", {
            "action": "query", "format": "json", "formatversion": 2,
            "generator": "search", "gsrsearch": query, "gsrlimit": min(limit, 20),
            "prop": "extracts|info", "exintro": 1, "explaintext": 1, "exchars": 280,
            "exlimit": "max", "inprop": "url",
        })
        pages = sorted((data.get("query") or {}).get("pages", []), key=lambda p: p.get("index", 0))
        return [
            SearchResult(
                id=f"wikipedia:{p['pageid']}", title=p["title"], snippet=p.get("extract", ""),
                provenance=Provenance(
                    mode="live", source=self.name, url=safe_url(p.get("fullurl"))
                ),
            )
            for p in pages
        ]


class RDAP(DomainConnector):
    """Registro público de domínios. O rdap.org redireciona para o registro responsável."""

    id, name, host = "rdap", "RDAP (domínios)", "rdap.org"
    docs_url = "https://about.rdap.org/"
    terms = "Dados públicos de registro; cada registro define seus limites"
    ttl = 3600
    follow_redirects = True

    async def lookup(self, domain):
        data = await self.get_json(f"https://{self.host}/domain/{domain}")
        dates = {e.get("eventAction"): e.get("eventDate") for e in data.get("events", [])}
        # Só o registrador é lido. Contatos do titular são dados pessoais e ficam de fora.
        registrar = None
        for entity in data.get("entities", []):
            if "registrar" in entity.get("roles", []):
                fields = (entity.get("vcardArray") or [None, []])[1]
                registrar = next((f[3] for f in fields if f[0] == "fn"), entity.get("handle"))
        return DomainRecord(
            domain=domain, registrar=registrar, registered_at=dates.get("registration"),
            expires_at=dates.get("expiration"), changed_at=dates.get("last changed"),
            status=data.get("status", []),
            nameservers=[n["ldhName"].lower() for n in data.get("nameservers", [])
                         if n.get("ldhName")],
            provenance=Provenance(
                mode="live", source=self.name, url=f"https://{self.host}/domain/{domain}"
            ),
        )


class OpenMeteo(WeatherConnector):
    id, name, host = "open-meteo", "Open-Meteo", "api.open-meteo.com"
    docs_url = "https://open-meteo.com/en/docs"
    terms = "CC BY 4.0; plano gratuito só para uso não comercial"
    ttl = 600

    async def weather(self, lat, lon):
        data = await self.get_json(f"https://{self.host}/v1/forecast", {
            "latitude": round(lat, 3), "longitude": round(lon, 3),
            "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation",
        })
        c = data.get("current", {})
        return Weather(
            lat=lat, lon=lon, temperature_c=c.get("temperature_2m"),
            humidity_pct=c.get("relative_humidity_2m"), wind_kmh=c.get("wind_speed_10m"),
            precipitation_mm=c.get("precipitation"),
            provenance=Provenance(mode="live", source=self.name, url="https://open-meteo.com/"),
        )
