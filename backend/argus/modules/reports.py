from datetime import UTC, datetime

from ..connectors.registry import get_events
from ..core.store import Store
from .analysis import CATEGORY_LABEL, SEVERITY_LABEL, effective_status, matches

MODE_LABEL = {"simulated": "SIMULADO", "live": "FONTE REAL", "user": "INFORMADO PELO USUÁRIO"}
STATUS_LABEL = {"pending": "Pendente", "authorized": "Autorizado", "revoked": "Revogado",
                "expired": "Expirado"}


def _cell(value) -> str:
    return str(value).replace("\\", "\\\\").replace("|", "\\|").replace("\n", " ")


def _table(headers: list[str], rows: list[list]) -> str:
    if not rows:
        return "_Nenhum registro._"
    lines = [headers, ["---"] * len(headers), *rows]
    return "\n".join("| " + " | ".join(_cell(c) for c in line) + " |" for line in lines)


async def build(store: Store, title: str, notes: str, sections: list[str]) -> dict:
    """Congela os dados do momento. O relatório não muda depois de criado."""
    events, errors = await get_events(store)
    parts, modes = [], set()

    if "events" in sections:
        top = sorted(events, key=lambda e: (-e.severity, e.occurred_at))[:20]
        modes |= {e.provenance.mode for e in top}
        parts.append("## Eventos de maior gravidade\n\n" + _table(
            ["Evento", "Tipo", "Gravidade", "Quando (UTC)", "Fonte", "Origem"],
            [[e.title, CATEGORY_LABEL[e.category], SEVERITY_LABEL[e.severity],
              e.occurred_at[:16].replace("T", " "), e.provenance.source,
              MODE_LABEL[e.provenance.mode]] for e in top],
        ))
    if "monitors" in sections:
        monitors = await store.list("monitors")
        if monitors:
            modes |= {e.provenance.mode for e in events}
        parts.append("## Monitores\n\n" + _table(
            ["Monitor", "Ocorrências", "Última"],
            [[m["name"], len(hit), hit[0].title if hit else "-"]
             for m in monitors if m["kind"] == "events" for hit in [[e for e in events if matches(m, e)]]],
        ))
    if "relations" in sections:
        labels = {e["id"]: e["label"] for e in await store.list("entities")}
        relations = await store.list("relations")
        modes |= {r["mode"] for r in relations}
        confidence = {"low": "Baixa", "medium": "Média", "high": "Alta"}
        parts.append("## Relações\n\n" + _table(
            ["De", "Relação", "Para", "Confiança", "Fonte", "Origem"],
            [[labels.get(r["source_id"], "?"), r["label"], labels.get(r["target_id"], "?"),
              confidence[r["confidence"]], r["source"], MODE_LABEL[r["mode"]]] for r in relations],
        ))
    if "devices" in sections:
        devices = await store.list("devices")
        modes |= {d["mode"] for d in devices}
        parts.append("## Dispositivos\n\n" + _table(
            ["Dispositivo", "Situação", "Autorização até", "Origem"],
            [[d["name"], STATUS_LABEL[effective_status(d)], d["authorization_expires_at"][:10],
              MODE_LABEL[d["mode"]]] for d in devices],
        ))

    head = [f"# {title}", f"Gerado em {datetime.now(UTC):%Y-%m-%d %H:%M} UTC pelo ARGUS OS."]
    if "simulated" in modes:
        head.append("**ATENÇÃO: este relatório contém DADOS SIMULADOS, sem valor factual.**")
    if errors:
        head.append("Fontes indisponíveis na geração: " + " ".join(errors))
    if notes:
        head.append("## Análise\n\n" + notes)
    return {
        "title": title, "sections": sections, "body": "\n\n".join(head + parts) + "\n",
        "contains_simulated": "simulated" in modes,
    }
