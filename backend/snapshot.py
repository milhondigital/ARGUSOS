"""Gera o arquivo de dados simulados usado pela prévia estática do frontend.

Uso: python snapshot.py ../web/preview/snapshot.json
"""

import base64
import os
import sys
import tempfile
from datetime import UTC, datetime

os.environ["ARGUS_BACKEND"] = "demo"
os.environ["ARGUS_AGENT_MODE"] = "demo"
os.environ["ARGUS_SQLITE_PATH"] = os.path.join(tempfile.mkdtemp(), "snapshot.db")

import json  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from argus.connectors.demo import demo_domain  # noqa: E402
from argus.main import app  # noqa: E402
from argus.modules import imaging  # noqa: E402

with TestClient(app) as client:
    token = client.post("/api/auth/demo", json={"role": "admin"}).json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    def get(path):
        return client.get(f"/api/{path}", headers=headers).json()

    devices = get("devices")
    sample = imaging.sample()
    data = {
        "captured_at": datetime.now(UTC).isoformat(),
        "events": get("events")["events"], "news": get("news")["results"], "graph": get("graph"),
        "monitors": get("monitors")["monitors"], "devices": devices, "connectors": get("connectors"),
        "telemetry": {d["id"]: get(f"devices/{d['id']}/telemetry") for d in devices
                      if d["status"] == "authorized"},
        "domain": demo_domain("aurora.example").model_dump(),
        "image": base64.b64encode(sample).decode(), "analysis": imaging.analyze(sample),
        "report": client.post("/api/reports", headers=headers, json={"title": "TITULO"}).json()["body"],
    }
with open(sys.argv[1], "w") as out:
    json.dump(data, out, ensure_ascii=False)
