# Arquitetura

```
Navegador ── Next.js (web/) ── /api/* ── FastAPI (backend/) ──┬── SQLite (demo) ou Supabase
                                                              ├── Fontes públicas
Dispositivo autorizado ── POST /api/ingest/{id} ──────────────┤
                                                              └── Claude API (opcional)
```

O navegador conversa só com a própria origem; o Next repassa `/api` ao backend. As fontes externas são consultadas apenas pelo backend.

## Pastas

| Caminho | Conteúdo |
|---|---|
| `backend/argus/main.py` | Rotas, permissões de cada rota e auditoria |
| `backend/argus/core/` | Configuração, identidade, persistência, política de uso, proveniência |
| `backend/argus/connectors/` | Fontes públicas, gerador simulado e a regra que escolhe entre eles |
| `backend/argus/modules/` | Regras de cada módulo: imagens, cruzamento, relatórios, agente |
| `supabase/migrations/` | Tabelas, RLS e funções do banco |
| `web/src/modules/` | Uma tela por módulo |
| `web/src/components/` | Mapa, terminal, gráficos e peças comuns |
| `web/preview/` | Prévia estática com backend simulado no navegador. Não vai para produção |

## Decisões

**Proveniência obrigatória.** Eventos, resultados, domínios e tempo carregam `provenance.mode`: `simulated`, `live` ou `user`. A interface mostra o selo a partir desse campo.

**Simulado e real não se misturam.** Ligar uma fonte real desativa o simulado daquele tipo. Se a fonte falhar, o erro aparece; o sistema nunca completa com simulação.

**Persistência trocável.** `Store` tem duas implementações com os mesmos campos. A do Supabase envia o JWT do próprio usuário, então o RLS vale mesmo se o backend tiver um erro.

**Dispositivos empurram dados.** Não existe código que se conecte a um dispositivo. Cada um envia com credencial própria, e o que está fora do escopo autorizado é descartado.

**Agente no próprio backend.** O laço usa a Messages API com ferramentas locais, para que cada consulta passe pela permissão e pela auditoria. Nenhuma ferramenta grava dados.

**Atualização por consulta periódica.** A interface busca eventos a cada 20 segundos. O próximo passo para tempo real é o Supabase Realtime.

## Adicionar uma fonte

1. Crie a classe em `connectors/public.py`, herdando de `EventConnector`, `SearchConnector`, `DomainConnector` ou `WeatherConnector`.
2. Preencha `host`, `docs_url`, `terms`, `ttl` e, se a fonte tiver limite, `min_interval`.
3. Inclua a classe em `CONNECTORS`, em `connectors/registry.py`.
4. Adicione um teste com uma resposta de exemplo da documentação da fonte.

Ela aparece em Integrações sem mudança na interface.
