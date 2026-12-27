"""ARGUS Intel: cruza um tema entre fontes abertas, o mapa de relações e os eventos.

O resultado mostra coincidências para um analista verificar; não afirma que elas sejam vínculos.
"""

import re
import unicodedata

from ..connectors.registry import get_events, run_search
from ..core.store import Store

_STOPWORDS = {
    "para", "como", "pela", "pelo", "sobre", "entre", "mais", "apos", "das", "dos", "com", "uma",
    "por", "que", "the", "and", "for", "from", "with", "norte", "sul",
}


def _fold(text: str) -> str:
    text = unicodedata.normalize("NFD", text)
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


def terms(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]{3,}", _fold(text)) if w not in _STOPWORDS}


def _mentions(label: str, text: str) -> bool:
    return re.search(rf"(?<!\w){re.escape(_fold(label))}(?!\w)", _fold(text)) is not None


async def cross(store: Store, topic: str) -> dict:
    wanted = terms(topic)
    results, errors = await run_search(store, topic, 20)
    events, event_errors = await get_events(store)
    entities = {e["id"]: e for e in await store.list("entities")}
    relations = await store.list("relations")

    links = []
    for entity in entities.values():
        found = [r for r in results if _mentions(entity["label"], f"{r.title} {r.snippet}")]
        if found or wanted & terms(entity["label"]):
            links.append({
                "entity": entity, "matches_topic": bool(wanted & terms(entity["label"])),
                "result_ids": [r.id for r in found],
                "sources": sorted({r.provenance.source for r in found}),
            })
    links.sort(key=lambda x: (-len(x["sources"]), -len(x["result_ids"]), x["entity"]["label"]))

    hit = {x["entity"]["id"] for x in links}
    return {
        "results": results, "links": links,
        "relations": [
            {**r, "source_label": entities[r["source_id"]]["label"],
             "target_label": entities[r["target_id"]]["label"]}
            for r in relations
            if (r["source_id"] in hit or r["target_id"] in hit)
            and r["source_id"] in entities and r["target_id"] in entities
        ],
        "events": [e for e in events if wanted & terms(e.title)][:20],
        "errors": errors + event_errors,
    }
