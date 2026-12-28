# Integrações

## Fontes públicas

Nenhuma exige chave. Todas começam desligadas; um administrador liga em **Integrações**.

| Fonte | Usada em | Cache | Condições |
|---|---|---|---|
| [USGS Earthquakes](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) | Eventos: terremotos de magnitude 2,5 ou mais em 24 h | 1 min | Domínio público |
| [NASA EONET v3](https://eonet.gsfc.nasa.gov/docs/v3) | Eventos: incêndios, tempestades, vulcões, inundações dos últimos 7 dias | 5 min | Dados abertos; posições aproximadas |
| [GDELT DOC 2.0](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) | Notícias e pesquisa | 10 min | Citar o GDELT Project |
| [Wikipédia](https://www.mediawiki.org/wiki/API:Search) | Pesquisa | 10 min | CC BY-SA 4.0, com atribuição |
| [RDAP](https://about.rdap.org/) | Monitores de domínio | 1 h | Limites de cada registro |
| [Open-Meteo](https://open-meteo.com/en/docs) | Tempo no ARGUS Map | 10 min | CC BY 4.0. **Plano gratuito só para uso não comercial** |

**Situação dos testes:** em 28/12/2026, USGS, EONET, Open-Meteo e Wikipédia responderam e foram lidos corretamente pelos conectores. O GDELT devolveu notícias em consultas diretas, no formato que o conector lê, mas recusou ou derrubou todas as consultas feitas pelo próprio conector; falta confirmar em outra rede, inclusive o tema padrão do painel. O RDAP só foi testado com respostas de exemplo. Confira os termos vigentes de cada fonte antes de usar em produção.

Observações:

- O EONET não informa gravidade. O ARGUS estima pela categoria e mostra isso no campo “Gravidade”.
- O GDELT pede no máximo uma consulta a cada 5 segundos, e o ARGUS espera ao menos 6. Nos testes ele levou de 10 a 25 segundos por consulta e recusou ou derrubou a maioria delas. Quando isso acontece, o erro aparece na tela e basta tentar de novo. A busca cobre os últimos 7 dias.
- A Wikimedia pede que clientes se identifiquem. Ajuste `ARGUS_USER_AGENT` com o nome do seu projeto e, se quiser, um contato.
- O GDELT compara a busca com a tradução das notícias para o inglês. Use termos em inglês, como `flood`; acrescente `sourcelang:portuguese` para receber só notícias publicadas em português. Nomes próprios funcionam sem tradução.
- `ARGUS_NEWS_TOPIC` define o tema do painel de notícias, com a mesma regra.

## Supabase

1. Crie um projeto em https://supabase.com/dashboard.
2. No SQL Editor, execute `supabase/migrations/20260101000000_argus_core.sql`.
3. Em **Authentication**, desative o cadastro público e crie os usuários.
4. Confirme que o projeto usa chaves de assinatura assimétricas (ES256 ou RS256). O backend recusa HS256. Veja [JWT Signing Keys](https://supabase.com/docs/guides/auth/signing-keys).
5. Dê o papel a cada usuário no SQL Editor. Sem papel, a pessoa entra como observadora:

   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"argus_role": "admin"}'
   where email = 'voce@exemplo.com';
   ```

   Os papéis são `viewer`, `analyst` e `admin`. A mudança vale no próximo login ou renovação do token.
6. Configure `backend/.env`:

   ```
   ARGUS_BACKEND=supabase
   SUPABASE_URL=https://SEU-PROJETO.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

7. Configure `web/.env.local` com `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` e gere a interface de novo.

O ARGUS não usa a chave secreta (`sb_secret_...`) e o backend se recusa a iniciar com ela. O banco começa vazio: os dados fictícios existem só no modo demo.

**Situação dos testes:** a migração e as políticas passam num Postgres 16 com um substituto do esquema `auth`. Falta validar num projeto Supabase real.

## Agente com Claude

Em `backend/.env`:

```
ARGUS_AGENT_MODE=claude
ANTHROPIC_API_KEY=...
```

Se `ANTHROPIC_API_KEY` ficar vazia, o SDK usa a credencial de `ant auth login`, quando houver. O modelo padrão é o Claude Opus 5.6, e pode ser trocado em `ARGUS_AGENT_MODEL`.

- As perguntas e os dados que o agente consulta são enviados à Anthropic. Da lista de dispositivos vão só nome e situação.
- O Claude Opus 5.6 exige retenção de dados por 30 dias.
- Se o modelo recusar um pedido, a API pode responder com outro modelo Claude (`fallbacks`).
- O uso é cobrado por token.

**Situação dos testes:** o laço de ferramentas passa com respostas simuladas da API. Falta testar com uma credencial real.

## Dispositivos

Depois da aprovação, o administrador recebe uma credencial exibida uma única vez. O dispositivo envia:

```bash
curl -X POST https://SEU-ARGUS/api/ingest/ID_DO_DISPOSITIVO \
  -H "X-Device-Token: argus_dev_..." -H "Content-Type: application/json" \
  -d '{"online": true, "battery": 82, "temperature": 24.5}'
```

| Autorização | Campos aceitos |
|---|---|
| Estado e bateria | `online`, `battery` |
| Localização | `lat`, `lon` |
| Sensores ambientais | `temperature`, `humidity` |

O que não foi autorizado é descartado antes de gravar.
