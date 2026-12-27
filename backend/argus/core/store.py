"""Persistência. SQLite para o modo demo e Supabase (PostgREST + RLS) para produção.

As duas implementações usam os mesmos nomes de tabela e campos da migração em
supabase/migrations, de modo que os módulos não sabem qual delas está ativa.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
import uuid
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import Depends, HTTPException

from .config import Settings, get_settings
from .security import User, current_user

TABLES = {"devices", "entities", "relations", "monitors", "reports", "connector_settings"}
Row = dict[str, Any]


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


def is_active(device: Row) -> bool:
    return (
        device["status"] == "authorized"
        and datetime.fromisoformat(device["authorization_expires_at"]) > datetime.now(UTC)
    )


def filter_by_scope(payload: Row, scopes: list[str]) -> Row:
    """Descarta tudo o que o titular do dispositivo não autorizou."""
    allowed = set()
    if "status" in scopes:
        allowed |= {"online", "battery"}
    if "location" in scopes:
        allowed |= {"lat", "lon"}
    if "sensors" in scopes:
        allowed |= {"temperature", "humidity"}
    return {k: v for k, v in payload.items() if k in allowed and v is not None}


class Store(ABC):
    @abstractmethod
    async def list(self, table: str, limit: int = 500) -> list[Row]: ...
    @abstractmethod
    async def get(self, table: str, row_id: str) -> Row | None: ...
    @abstractmethod
    async def insert(self, table: str, row: Row) -> Row: ...
    @abstractmethod
    async def update(self, table: str, row_id: str, patch: Row) -> Row | None: ...
    @abstractmethod
    async def delete(self, table: str, row_id: str) -> bool: ...
    @abstractmethod
    async def approve_device(self, device_id: str, token_hash: str) -> Row | None: ...
    @abstractmethod
    async def revoke_device(self, device_id: str) -> Row | None: ...
    @abstractmethod
    async def ingest(self, device_id: str, token_hash: str, payload: Row) -> bool: ...
    @abstractmethod
    async def telemetry(self, device_id: str, limit: int = 48) -> list[Row]: ...
    @abstractmethod
    async def audit(self, user: User, action: str, target: str, detail: Row) -> None: ...
    @abstractmethod
    async def list_audit(self, user: User, limit: int) -> list[Row]: ...
    @abstractmethod
    async def verify_audit(self) -> Row: ...


def _audit_hash(row: Row) -> str:
    fields = [row[k] for k in ("seq", "at", "actor_id", "action", "target", "detail", "prev_hash")]
    raw = json.dumps(fields, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


class SQLiteStore(Store):
    def __init__(self, path: str):
        self._lock = threading.RLock()
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._db.executescript(
            """
            create table if not exists docs(
              tbl text, id text, data text not null, primary key(tbl, id));
            create table if not exists device_credentials(
              device_id text primary key, token_hash text not null);
            create table if not exists device_telemetry(
              n integer primary key, device_id text, at text, payload text);
            create table if not exists audit_events(
              seq integer primary key, at text, actor_id text, actor_name text, action text,
              target text, detail text, prev_hash text, hash text);
            create trigger if not exists audit_no_update before update on audit_events
              begin select raise(abort, 'auditoria é somente inclusão'); end;
            create trigger if not exists audit_no_delete before delete on audit_events
              begin select raise(abort, 'auditoria é somente inclusão'); end;
            """
        )

    def is_empty(self) -> bool:
        return self._db.execute("select count(*) from docs").fetchone()[0] == 0

    @staticmethod
    def _check(table: str) -> None:
        if table not in TABLES:
            raise ValueError(f"Tabela desconhecida: {table}")

    async def list(self, table, limit=500):
        self._check(table)
        with self._lock:
            rows = self._db.execute(
                "select data from docs where tbl=? order by rowid desc limit ?", (table, limit)
            ).fetchall()
        return [json.loads(r[0]) for r in rows]

    async def get(self, table, row_id):
        self._check(table)
        with self._lock:
            row = self._db.execute(
                "select data from docs where tbl=? and id=?", (table, row_id)
            ).fetchone()
        return json.loads(row[0]) if row else None

    async def insert(self, table, row):
        self._check(table)
        row = {"id": str(uuid.uuid4()), "created_at": now_iso(), **row}
        with self._lock, self._db:
            self._db.execute(
                "insert into docs values(?,?,?)", (table, row["id"], json.dumps(row))
            )
        return row

    async def update(self, table, row_id, patch):
        with self._lock:
            row = await self.get(table, row_id)
            if row is None:
                return None
            row.update(patch)
            with self._db:
                self._db.execute(
                    "update docs set data=? where tbl=? and id=?", (json.dumps(row), table, row_id)
                )
        return row

    async def delete(self, table, row_id):
        self._check(table)
        with self._lock, self._db:
            if table == "entities":
                self._db.execute(
                    "delete from docs where tbl='relations' and "
                    "? in (json_extract(data,'$.source_id'), json_extract(data,'$.target_id'))",
                    (row_id,),
                )
            cur = self._db.execute("delete from docs where tbl=? and id=?", (table, row_id))
        return cur.rowcount > 0

    async def approve_device(self, device_id, token_hash):
        row = await self.update("devices", device_id, {"status": "authorized"})
        if row:
            with self._lock, self._db:
                self._db.execute(
                    "insert or replace into device_credentials values(?,?)", (device_id, token_hash)
                )
        return row

    async def revoke_device(self, device_id):
        row = await self.update("devices", device_id, {"status": "revoked"})
        if row:
            with self._lock, self._db:
                self._db.execute("delete from device_credentials where device_id=?", (device_id,))
                self._db.execute("delete from device_telemetry where device_id=?", (device_id,))
        return row

    async def ingest(self, device_id, token_hash, payload):
        device = await self.get("devices", device_id)
        with self._lock, self._db:
            cred = self._db.execute(
                "select 1 from device_credentials where device_id=? and token_hash=?",
                (device_id, token_hash),
            ).fetchone()
            if not (device and cred and is_active(device)):
                return False
            clean = filter_by_scope(payload, device["scopes"])
            self._db.execute(
                "insert into device_telemetry(device_id, at, payload) values(?,?,?)",
                (device_id, now_iso(), json.dumps(clean)),
            )
        return True

    async def telemetry(self, device_id, limit=48):
        with self._lock:
            rows = self._db.execute(
                "select at, payload from device_telemetry where device_id=? "
                "order by n desc limit ?", (device_id, limit),
            ).fetchall()
        return [{"at": at, "payload": json.loads(p)} for at, p in rows]

    async def audit(self, user, action, target, detail):
        with self._lock, self._db:
            last = self._db.execute(
                "select seq, hash from audit_events order by seq desc limit 1"
            ).fetchone()
            row = {
                "seq": (last[0] if last else 0) + 1, "at": now_iso(), "actor_id": user.id,
                "action": action, "target": target, "detail": detail,
                "prev_hash": last[1] if last else "",
            }
            self._db.execute(
                "insert into audit_events values(?,?,?,?,?,?,?,?,?)",
                (row["seq"], row["at"], user.id, user.name, action, target,
                 json.dumps(detail, ensure_ascii=False), row["prev_hash"], _audit_hash(row)),
            )

    def _audit_rows(self, where: str = "", params: tuple = ()) -> list[Row]:
        cols = ["seq", "at", "actor_id", "actor_name", "action", "target", "detail",
                "prev_hash", "hash"]
        with self._lock:
            rows = self._db.execute(f"select * from audit_events {where}", params).fetchall()  # noqa: S608
        out = [dict(zip(cols, r, strict=True)) for r in rows]
        for row in out:
            row["detail"] = json.loads(row["detail"])
        return out

    async def list_audit(self, user, limit):
        if user.can("admin"):
            return self._audit_rows("order by seq desc limit ?", (limit,))
        return self._audit_rows("where actor_id=? order by seq desc limit ?", (user.id, limit))

    async def verify_audit(self):
        prev = ""
        rows = self._audit_rows("order by seq")
        for i, row in enumerate(rows, start=1):
            if row["seq"] != i or row["prev_hash"] != prev or _audit_hash(row) != row["hash"]:
                return {"valid": False, "checked": i, "broken_at": row["seq"]}
            prev = row["hash"]
        return {"valid": True, "checked": len(rows), "broken_at": None}


class SupabaseStore(Store):
    """Cada chamada leva o JWT do próprio usuário: quem decide o acesso é o RLS do banco."""

    def __init__(self, settings: Settings, token: str | None, client: httpx.AsyncClient):
        self._base = f"{settings.supabase_url}/rest/v1"
        self._client = client
        self._headers = {"apikey": settings.supabase_key}
        if token:
            self._headers["Authorization"] = f"Bearer {token}"

    async def _call(self, method: str, path: str, *, prefer: str = "", **kw) -> Any:
        headers = {**self._headers, **({"Prefer": prefer} if prefer else {})}
        try:
            res = await self._client.request(method, f"{self._base}/{path}", headers=headers, **kw)
        except httpx.HTTPError as exc:
            raise HTTPException(503, "Supabase indisponível.") from exc
        if res.status_code in (401, 403):
            raise HTTPException(403, "Acesso negado pelas políticas do banco.")
        if res.status_code == 409:
            raise HTTPException(409, "Registro em conflito.")
        if res.status_code == 400:
            raise HTTPException(422, "O banco recusou o formato dos dados.")
        if res.is_error:
            raise HTTPException(502, f"O Supabase respondeu com erro {res.status_code}.")
        return res.json() if res.content else None

    async def _one(self, *args, **kw) -> Row | None:
        rows = await self._call(*args, **kw)
        return rows[0] if rows else None

    @staticmethod
    def _check(table: str) -> str:
        if table not in TABLES:
            raise ValueError(f"Tabela desconhecida: {table}")
        return table

    async def list(self, table, limit=500):
        params = {"select": "*", "order": "created_at.desc", "limit": limit}
        return await self._call("GET", self._check(table), params=params)

    async def get(self, table, row_id):
        return await self._one("GET", self._check(table), params={"id": f"eq.{row_id}"})

    async def insert(self, table, row):
        row = await self._one(
            "POST", self._check(table), json=row, prefer="return=representation"
        )
        return row or {}

    async def update(self, table, row_id, patch):
        return await self._one(
            "PATCH", self._check(table), params={"id": f"eq.{row_id}"}, json=patch,
            prefer="return=representation",
        )

    async def delete(self, table, row_id):
        return bool(await self._one(
            "DELETE", self._check(table), params={"id": f"eq.{row_id}"},
            prefer="return=representation",
        ))

    async def approve_device(self, device_id, token_hash):
        body = {"p_device_id": device_id, "p_token_hash": token_hash}
        return await self._one("POST", "rpc/approve_device", json=body)

    async def revoke_device(self, device_id):
        return await self._one("POST", "rpc/revoke_device", json={"p_device_id": device_id})

    async def ingest(self, device_id, token_hash, payload):
        body = {"p_device_id": device_id, "p_token_hash": token_hash, "p_payload": payload}
        return bool(await self._call("POST", "rpc/ingest_telemetry", json=body))

    async def telemetry(self, device_id, limit=48):
        params = {
            "select": "at,payload", "device_id": f"eq.{device_id}",
            "order": "at.desc", "limit": limit,
        }
        return await self._call("GET", "device_telemetry", params=params)

    async def audit(self, user, action, target, detail):
        # actor_id, sequência e hash são definidos por gatilho no banco.
        body = {"actor_name": user.name, "action": action, "target": target, "detail": detail}
        await self._call("POST", "audit_events", json=body, prefer="return=minimal")

    async def list_audit(self, user, limit):
        params = {"select": "*", "order": "seq.desc", "limit": limit}
        return await self._call("GET", "audit_events", params=params)

    async def verify_audit(self):
        return await self._call("POST", "rpc/verify_audit_chain", json={})


_sqlite: SQLiteStore | None = None
_http: httpx.AsyncClient | None = None


def sqlite_store(settings: Settings) -> SQLiteStore:
    global _sqlite
    if _sqlite is None:
        _sqlite = SQLiteStore(settings.sqlite_path)
    return _sqlite


def _supabase_http() -> httpx.AsyncClient:
    global _http
    if _http is None:
        _http = httpx.AsyncClient(timeout=15)
    return _http


def get_store(
    user: User = Depends(current_user), settings: Settings = Depends(get_settings)
) -> Store:
    if settings.backend == "supabase":
        return SupabaseStore(settings, user.token, _supabase_http())
    return sqlite_store(settings)


def get_device_store(settings: Settings = Depends(get_settings)) -> Store:
    """Usado só pela ingestão: o dispositivo se identifica com a própria credencial."""
    if settings.backend == "supabase":
        return SupabaseStore(settings, None, _supabase_http())
    return sqlite_store(settings)
