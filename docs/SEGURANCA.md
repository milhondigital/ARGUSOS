# Segurança e privacidade

## Permissões

| Ação | Observador | Analista | Administrador |
|---|:-:|:-:|:-:|
| Ver mapa, eventos, relações, relatórios | sim | sim | sim |
| Pesquisar, cruzar, analisar imagens, usar o agente | | sim | sim |
| Cadastrar entidades, monitores, relatórios, dispositivos | | sim | sim |
| Aprovar e revogar dispositivos, ligar fontes | | | sim |
| Ver a auditoria de todos | | | sim |

O papel vem de um token assinado. No Supabase, as mesmas regras existem também no banco, por RLS.

Todos os usuários enxergam os mesmos dados de trabalho: o MVP atende uma única equipe, sem separação entre organizações.

## O que o sistema não faz

- Não acessa câmeras, contas ou dispositivos. Não há código para isso.
- Não faz reconhecimento facial.
- Não monta perfis de pessoas: o ARGUS Connect não tem o tipo “pessoa” e a pesquisa recusa CPF, e-mail, telefone e cartão. A detecção é por formato e não reconhece nomes próprios.
- Não coleta dados do titular de domínios, mesmo quando o registro os publica.

## Dispositivos

O cadastro exige proprietário, base da autorização, comprovante, dados permitidos e prazo. Um administrador aprova. Com o prazo vencido, envio e leitura param sozinhos. Revogar apaga a credencial e a telemetria. O ARGUS registra o comprovante informado, mas não consegue conferir se ele é verdadeiro: essa verificação é do administrador.

## Auditoria

Cada registro guarda o hash do anterior e o banco bloqueia alteração e exclusão. A verificação detecta registros alterados ou removidos do meio. Ela **não** detecta a remoção dos últimos registros, nem uma cadeia inteira recalculada por quem administra o banco. Para isso, copie o último hash periodicamente para um lugar externo.

## Antes de publicar na internet

O modo demo não tem senha: qualquer pessoa entra como administradora. Use-o só no seu computador. Para produção:

- [ ] `ARGUS_BACKEND=supabase`, com cadastro público desativado
- [ ] HTTPS, com o backend acessível só pelo servidor do Next e pelos dispositivos
- [ ] Limite de requisições no proxy. O interno fica na memória de um processo e, atrás do Next, vê um só endereço para todos
- [ ] CSP com nonce no lugar de `'unsafe-inline'` em `script-src`
- [ ] Prazo de retenção para telemetria, auditoria e relatórios. O MVP não apaga dados antigos
- [ ] Revisão jurídica da LGPD: base legal, registro de operações e atendimento a titulares
