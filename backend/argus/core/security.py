"""Identidade e permissões. O papel sempre vem de um token assinado, nunca do cliente."""

import asyncio
import secrets
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from functools import lru_cache

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import Settings, get_settings

PERMISSIONS: dict[str, set[str]] = {
    "viewer": {"read"},
    "analyst": {"read", "search", "image", "agent", "write"},
    "admin": {"read", "search", "image", "agent", "write", "admin"},
}
DEMO_USERS = {
    "viewer": ("00000000-0000-4000-8000-000000000001", "Observador (demo)"),
    "analyst": ("00000000-0000-4000-8000-000000000002", "Analista (demo)"),
    "admin": ("00000000-0000-4000-8000-000000000003", "Administrador (demo)"),
}
SESSION_SECONDS = 8 * 3600

_bearer = HTTPBearer(auto_error=False)
_ephemeral_secret = secrets.token_urlsafe(48)
_hits: dict[str, deque[float]] = defaultdict(deque)


@dataclass(frozen=True)
class User:
    id: str
    name: str
    role: str
    token: str

    def can(self, permission: str) -> bool:
        return permission in PERMISSIONS[self.role]


def _demo_secret(settings: Settings) -> str:
    return settings.demo_secret or _ephemeral_secret


def issue_demo_token(role: str, settings: Settings) -> str:
    uid, name = DEMO_USERS[role]
    now = int(time.time())
    claims = {
        "sub": uid, "name": name, "argus_role": role,
        "iss": "argus-demo", "iat": now, "exp": now + SESSION_SECONDS,
    }
    return jwt.encode(claims, _demo_secret(settings), algorithm="HS256")


@lru_cache
def _jwks(url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(url, cache_keys=False, lifespan=600)


def _decode_supabase(token: str, settings: Settings) -> User:
    issuer = f"{settings.supabase_url}/auth/v1"
    key = _jwks(f"{issuer}/.well-known/jwks.json").get_signing_key_from_jwt(token).key
    claims = jwt.decode(
        token, key, algorithms=["ES256", "RS256"], audience="authenticated", issuer=issuer,
        options={"require": ["exp", "sub"]},
    )
    # app_metadata só é alterável pelo servidor; user_metadata é editável pelo usuário.
    role = (claims.get("app_metadata") or {}).get("argus_role", "viewer")
    if role not in PERMISSIONS:
        role = "viewer"
    return User(claims["sub"], claims.get("email") or claims["sub"], role, token)


def _decode_demo(token: str, settings: Settings) -> User:
    claims = jwt.decode(
        token, _demo_secret(settings), algorithms=["HS256"], issuer="argus-demo",
        options={"require": ["exp", "sub"]},
    )
    return User(claims["sub"], claims["name"], claims["argus_role"], token)


async def current_user(
    cred: HTTPAuthorizationCredentials | None = Depends(_bearer),
    settings: Settings = Depends(get_settings),
) -> User:
    if cred is None:
        raise HTTPException(401, "Sessão necessária.")
    try:
        if settings.backend == "supabase":
            user = await asyncio.to_thread(_decode_supabase, cred.credentials, settings)
        else:
            user = _decode_demo(cred.credentials, settings)
    except jwt.PyJWKClientConnectionError as exc:
        raise HTTPException(503, "Não foi possível obter as chaves do Supabase.") from exc
    except (jwt.PyJWTError, KeyError) as exc:
        raise HTTPException(401, "Sessão inválida ou expirada.") from exc
    rate_limit(user.id, settings.rate_limit_per_minute)
    return user


def rate_limit(key: str, per_minute: int) -> None:
    now = time.monotonic()
    hits = _hits[key]
    while hits and now - hits[0] > 60:
        hits.popleft()
    if len(hits) >= per_minute:
        raise HTTPException(429, "Muitas requisições. Aguarde um minuto.")
    hits.append(now)


def require(permission: str):
    async def dependency(user: User = Depends(current_user)) -> User:
        if not user.can(permission):
            raise HTTPException(403, f"Seu perfil não tem a permissão “{permission}”.")
        return user

    return dependency


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "desconhecido"
