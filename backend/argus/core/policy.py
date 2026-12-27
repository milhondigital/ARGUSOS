"""Regras de uso aceitável aplicadas antes de qualquer consulta externa."""

import re

from fastapi import HTTPException

_PATTERNS = {
    "CPF": re.compile(r"(?<!\d)\d{3}\.\d{3}\.\d{3}-?\d{2}(?!\d)|(?<!\d)\d{9}-\d{2}(?!\d)"),
    "e-mail": re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"),
    "telefone": re.compile(r"(?<!\d)(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]\d{4}(?!\d)"),
    "cartão": re.compile(r"(?<!\d)(?:\d{4}[ -]){3}\d{4}(?!\d)"),
}


def _is_cpf(digits: str) -> bool:
    if len(digits) != 11 or len(set(digits)) == 1:
        return False
    for n in (9, 10):
        total = sum(int(d) * (n + 1 - i) for i, d in enumerate(digits[:n]))
        if int(digits[n]) != total * 10 % 11 % 10:
            return False
    return True


def personal_data_kind(text: str) -> str | None:
    for kind, pattern in _PATTERNS.items():
        if pattern.search(text):
            return kind
    if any(_is_cpf(m) for m in re.findall(r"(?<!\d)\d{11}(?!\d)", text)):
        return "CPF"
    return None


def check_query(text: str) -> None:
    kind = personal_data_kind(text)
    if kind:
        raise HTTPException(
            422,
            f"A consulta parece conter um dado pessoal ({kind}). O ARGUS pesquisa temas, "
            "organizações e eventos, e não envia identificadores de pessoas a terceiros.",
        )
