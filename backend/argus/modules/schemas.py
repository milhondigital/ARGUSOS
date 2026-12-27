from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from ..connectors.base import Category

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=20000)]
Lat = Annotated[float, Field(ge=-90, le=90)]
Lon = Annotated[float, Field(ge=-180, le=180)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DemoLogin(Input):
    role: Literal["viewer", "analyst", "admin"]


Purpose = Literal[
    "pesquisa", "jornalismo", "seguranca_propria", "resposta_a_incidentes", "conformidade"
]


class SearchIn(Input):
    query: Text
    purpose: Purpose
    limit: int = Field(20, ge=1, le=50)


class DeviceIn(Input):
    name: Text
    kind: Literal["sensor", "camera", "phone", "vehicle", "computer", "other"]
    owner: Text
    legal_basis: Literal["owner", "written_consent", "contract"]
    evidence: Text
    scopes: list[Literal["status", "location", "sensors"]] = Field(min_length=1)
    authorization_expires_at: datetime
    lat: Lat | None = None
    lon: Lon | None = None


class TelemetryIn(Input):
    online: bool = True
    battery: float | None = Field(None, ge=0, le=100)
    lat: Lat | None = None
    lon: Lon | None = None
    temperature: float | None = Field(None, ge=-90, le=150)
    humidity: float | None = Field(None, ge=0, le=100)


class EntityIn(Input):
    label: Text
    kind: Literal["organization", "domain", "place", "event", "document", "infrastructure"]
    notes: Annotated[str, StringConstraints(max_length=2000)] = ""
    source: Text


class RelationIn(Input):
    source_id: Text
    target_id: Text
    label: Text
    source: Text
    confidence: Literal["low", "medium", "high"]


class MonitorIn(Input):
    name: Text
    kind: Literal["events", "news", "domain"] = "events"
    category: Category | None = None
    min_severity: int = Field(1, ge=1, le=4)
    keyword: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""
    center_lat: Lat | None = None
    center_lon: Lon | None = None
    radius_km: float | None = Field(None, gt=0, le=20000)


class IntelIn(Input):
    topic: Text
    purpose: Purpose


class ReportIn(Input):
    title: Text
    notes: LongText = ""
    sections: list[Literal["events", "monitors", "relations", "devices"]] = Field(
        default_factory=lambda: ["events", "monitors", "relations", "devices"]
    )


class ConnectorPatch(Input):
    enabled: bool


class ChatTurn(Input):
    role: Literal["user", "assistant"]
    text: Annotated[str, StringConstraints(min_length=1, max_length=20000)]


class ChatIn(Input):
    messages: list[ChatTurn] = Field(min_length=1, max_length=40)
