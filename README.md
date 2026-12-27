# ARGUS OS

Central de inteligência digital que trabalha só com fontes públicas, dados fornecidos pelo usuário e dispositivos autorizados.

Este é o MVP. Ele roda sem nenhuma credencial, com dados simulados e identificados como tal. As fontes reais, o Supabase e o agente com Claude já estão programados e são ligados por configuração.

## Rodar no seu computador

Você precisa de Python 3.11 ou mais novo e Node.js 20.9 ou mais novo. Use dois terminais.

**1. Backend**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn argus.main:app --port 8000
```

**2. Interface**

```bash
cd web
npm install
npm run dev
```

Abra http://localhost:3000 e escolha um perfil. O Administrador pode ligar as fontes reais em **Integrações**.

## Módulos

| Módulo | O que faz neste MVP |
|---|---|
| Dashboard | Globo com camadas, feed, notícias, atividade por região e tendência |
| ARGUS Search | Pesquisa em notícias (GDELT) e Wikipédia, com finalidade registrada |
| ARGUS Map | Globo ou mapa plano, consulta por raio e tempo no local |
| ARGUS Vision | Lê EXIF, GPS e hashes; gera cópia sem metadados |
| ARGUS Intel | Cruza um tema entre fontes, relações e eventos |
| ARGUS Connect | Grafo de relações entre organizações, domínios e locais |
| ARGUS Monitor | Monitores de eventos, notícias e domínios |
| ARGUS Sentinel | Cadastro, aprovação, revogação e telemetria de dispositivos autorizados |
| ARGUS AI | Agente que consulta os módulos, somente leitura |
| ARGUS Reports | Relatórios com a origem de cada dado, em Markdown ou PDF |
| Histórico e auditoria | Registro encadeado de ações |

Terminal: `Ctrl+K` abre, `ajuda` lista os comandos.

## Documentação

- [Arquitetura](docs/ARQUITETURA.md)
- [Integrações: fontes, Supabase e Claude](docs/INTEGRACOES.md)
- [Segurança, privacidade e limites conhecidos](docs/SEGURANCA.md)

## Testes

```bash
cd backend && pip install -r requirements-dev.txt && pytest && ruff check .
cd web && npm test && npm run typecheck
```

As políticas do banco têm teste próprio, que roda num Postgres 15 ou mais novo **vazio e descartável**:

```bash
cd supabase
for f in tests/00_supabase_stub.sql migrations/*.sql tests/rls_test.sql; do
  psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"
done
```
