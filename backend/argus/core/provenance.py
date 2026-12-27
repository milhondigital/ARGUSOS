"""Toda informação exibida diz de onde veio. `mode` é o que a interface usa para o selo."""

from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field

Mode = Literal["simulated", "live", "user"]


class Provenance(BaseModel):
    mode: Mode
    source: str
    url: str | None = None
    retrieved_at: str = Field(default_factory=lambda: datetime.now(UTC).isoformat())


def simulated(source: str = "Gerador ARGUS") -> Provenance:
    return Provenance(mode="simulated", source=source)


def safe_url(url: str | None) -> str | None:
    """Só http(s) vira link; evita javascript: e afins vindos de fontes externas."""
    return url if url and url.lower().startswith(("https://", "http://")) else None
