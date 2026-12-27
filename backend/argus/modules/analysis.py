"""Funções compartilhadas entre os módulos, o agente e os relatórios."""

from math import asin, cos, radians, sin, sqrt

from ..connectors.base import Event
from ..core.store import is_active

CATEGORY_LABEL = {
    "earthquake": "Terremoto", "wildfire": "Incêndio", "storm": "Tempestade",
    "volcano": "Vulcão", "flood": "Inundação", "other": "Outro",
}
SEVERITY_LABEL = {1: "Informativo", 2: "Moderado", 3: "Alto", 4: "Crítico"}


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    a = (
        sin(radians(lat2 - lat1) / 2) ** 2
        + cos(radians(lat1)) * cos(radians(lat2)) * sin(radians(lon2 - lon1) / 2) ** 2
    )
    return 2 * 6371 * asin(min(1, sqrt(a)))


def matches(monitor: dict, event: Event) -> bool:
    if monitor["kind"] != "events":
        return False
    if monitor["category"] and monitor["category"] != event.category:
        return False
    if event.severity < monitor["min_severity"]:
        return False
    if monitor["keyword"] and monitor["keyword"].lower() not in event.title.lower():
        return False
    if monitor["radius_km"] is not None:
        return distance_km(
            monitor["center_lat"], monitor["center_lon"], event.lat, event.lon
        ) <= monitor["radius_km"]
    return True


def effective_status(device: dict) -> str:
    if device["status"] == "authorized" and not is_active(device):
        return "expired"
    return device["status"]
