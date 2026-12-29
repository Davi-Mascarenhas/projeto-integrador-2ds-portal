# Guia de publicação do portal

Este guia foi escrito para quem nunca publicou o Portal do GECEP na Cloudflare. Ele cobre a preparação da conta, a validação em homologação, a publicação em produção, as conferências depois de colocar no ar e onde consultar a volta de versão e a recuperação.

> **Importante:** execute os comandos na pasta raiz do projeto, sempre depois de conferir que está autenticado na conta do colégio. Nunca copie `.dev.vars` nem a pasta `.wrangler` para a hospedagem.

## Roteiro completo

Siga nesta ordem. Cada passo leva à parte que o explica.

1. Reúna as decisões e as autorizações do colégio ([parte 1](#1-o-que-o-colégio-precisa-definir-antes-de-abrir-ao-público))
2. Prepare o computador e rode as conferências ([parte 2](#2-preparar-o-computador-e-conferir-o-código))
3. Prepare a conta do colégio e ative o plano pago ([parte 3](#3-conta-na-cloudflare-e-plano-pago))
4. Publique em homologação e faça as medições ([partes 4](#4-publicar-primeiro-em-homologação-homologacao) e [5](#5-roteiro-de-medição-em-homologação))
5. Crie o banco, o espaço de arquivos e os segredos de produção ([6.1](#61-criar-banco-e-armazenamento-de-produção) e [6.2](#62-configurar-os-segredos-de-produção))
6. Escolha entre começar com um banco novo ou levar o do computador ([6.4](#64-escolher-o-banco-e-fazer-cópia-antes-de-migrar))
7. Aplique as migrações e publique ([6.5](#65-validar-migrar-e-publicar))
8. Ligue o domínio, informe `ENDERECO_PORTAL` e publique de novo ([6.6](#66-ligar-o-domínio-e-publicar-de-novo))
9. Faça todas as conferências, com os alertas e a primeira cópia ([parte 7](#7-conferir-depois-de-publicar))
10. Só então divulgue o endereço

> **O que ainda não foi testado:** o portal foi conferido no computador e na simulação de publicação. Os alertas, os registros, o limite de login (`LIMITE_LOGIN`) e os limites de CPU e memória **ainda não foram testados na hospedagem**. O mesmo vale para o domínio, a cópia do banco publicado e a restauração. Trate os passos 4 e 9 como obrigatórios.

## 1. O que o colégio precisa definir antes de abrir ao público

Antes de divulgar o portal, a gestão e a direção do colégio precisam decidir quatro pontos:

1. **Responsável pelos dados e canal de contato (página de privacidade):** preencher `responsavel` e `contato` no arquivo `app/conteudo/privacidade.ts`. Enquanto esses dois campos ficarem vazios, a página `/privacidade` orienta o visitante a procurar a gestão presencialmente.
2. **Domínio oficial do portal:** definir qual endereço será usado pelo colégio (por exemplo, um subdomínio institucional) e apontá-lo para a conta da Cloudflare. Depois de configurado o domínio na conta, adicione o domínio personalizado (**Custom Domain**) ou as rotas em `env.producao` no `wrangler.jsonc` (ou pelo painel da Cloudflare em **Workers & Pages → portal-gecep → Settings → Domains & Routes**).
3. **Autorização de uso de imagens e marcas:** conferir a tabela de pendências em [docs/licencas.md](./licencas.md) (brasão do CEP, logo do GECEP e fotos das notícias iniciais) e aprovar ou substituir os arquivos antes da abertura.
4. **Aprovação do conteúdo inicial:** revisar e aprovar as notícias, os projetos, os documentos e os canais carregados na primeira instalação usando o guia [docs/conteudo-inicial.md](./conteudo-inicial.md), arquivando ou ajustando pelo painel o que a gestão não quiser manter no ar.

## 2. Preparar o computador e conferir o código

1. Instale a versão do Node.js indicada em `.nvmrc` (**26.15.1**). O `package.json` também aceita as linhas LTS `22.19+` e `24`, recusando patches antigos da linha `26`.
2. Instale as dependências travadas:

```bash
npm ci
```

3. Rode a verificação completa e a simulação local de publicação (nada é enviado à Cloudflare). Na primeira vez, instale antes o navegador dos testes com `npx playwright install chromium`:

```bash
npm run verificar
npm run deploy:verificar
```

O `npm run deploy:verificar` compila o pacote de produção, confirma que nenhum arquivo privado entrou na pasta `dist`, valida `env.producao` e garante que `env.homologacao` não aponta para o banco, os arquivos ou o limite de login de produção.

Depois de rodar `npm run deploy:verificar`, se quiser voltar a abrir a prévia local com `npm run start`, rode `npm run build`.

## 3. Conta na Cloudflare e plano pago

1. Crie ou acesse a conta institucional da Cloudflare. Siga a recomendação de [docs/recuperacao.md](./recuperacao.md) e mantenha acesso com pelo menos duas pessoas responsáveis pelo colégio.
2. Ative o plano **Workers Paid** (valor base de US$ 5/mês).
   - **Por que o plano pago é necessário:** o plano gratuito limita cada requisição a **10 ms de CPU** (erro `1102` ao passar disso). O cálculo seguro de senha no login e as páginas dinâmicas podem passar de 10 ms em uso real. O plano pago aumenta o teto de CPU por requisição para **30 s por padrão** (até 5 min configuráveis), amplia as cotas do D1 e oferece **30 dias de Time Travel** (em vez de 7 dias no gratuito).
   - Atenção: o plano pago **não** aumenta o limite de **128 MB de memória por isolate** nem o limite de **100 parâmetros por consulta SQL no D1**.
3. Autentique o Wrangler no terminal e confira se entrou na conta certa:

```bash
npx wrangler login
npx wrangler whoami
```

### Resumo de limites e preços oficiais da Cloudflare

Valores conferidos na documentação oficial da Cloudflare (podem mudar; consulte sempre os links da última seção antes de contratar):

| Recurso | Plano gratuito (Free) | Plano pago (Workers Paid) | Documentação |
|---|---|---|---|
| Workers — requisições e CPU | 100 mil requisições/dia; **10 ms** de CPU por requisição | US$ 5/mês base; 10 milhões de requisições e 30 milhões de ms de CPU/mês; **30 s** de CPU padrão por requisição | [Limites](https://developers.cloudflare.com/workers/platform/limits/) · [Preços](https://developers.cloudflare.com/workers/platform/pricing/) |
| Workers — memória e pacote | 128 MB por isolate; pacote até 64 MiB descomprimido; arquivo estático individual até 25 MiB | Mesmos limites de memória e tamanho de arquivo | [Limites do Workers](https://developers.cloudflare.com/workers/platform/limits/) |
| D1 — banco SQLite | 500 MB/banco, 5 milhões de linhas lidas/dia, 100 mil escritas/dia, 7 dias de Time Travel | 10 GB/banco, 5 GB incluídos, 25 bilhões de linhas lidas/mês, 50 milhões de escritas/mês, 30 dias de Time Travel | [Limites](https://developers.cloudflare.com/d1/platform/limits/) · [Preços](https://developers.cloudflare.com/d1/platform/pricing/) |
| R2 — armazenamento de arquivos | 10 GB-mês, 1 milhão de operações classe A, 10 milhões classe B, transferência de saída (egress) gratuita | Mesmo piso gratuito mensal no R2 Standard; excedente cobrado por uso, com saída (egress) gratuita | [Limites](https://developers.cloudflare.com/r2/platform/limits/) · [Preços](https://developers.cloudflare.com/r2/pricing/) |

## 4. Publicar primeiro em homologação (`homologacao`)

O `wrangler.jsonc` define um ambiente `homologacao` separado de `producao`, com Worker (`portal-gecep-homologacao`), banco D1 (`portal-gecep-homologacao`), espaço R2 (`portal-gecep-homologacao-arquivos`) e namespace de limite de login (`20261219`) próprios.

**Por que `env.homologacao.vars.AMBIENTE` usa `"producao"`:** o código do portal só reconhece dois modos (`"local"` e `"producao"`). Usar `"producao"` em homologação faz o ambiente de testes se comportar exatamente como o site oficial: impõe redirecionamento HTTPS (`308`) e cookies `Secure`, exige migrações aplicadas no banco (sem criar tabelas na hora), pede senha inicial de pelo menos 12 caracteres, não carrega dados fictícios e mantém desligada a conferência antiga de senha com 600.000 iterações (que só existe para `AMBIENTE="local"`).

Passo a passo para preparar homologação:

1. Crie o banco D1 e o bucket R2 de homologação:

```bash
npx wrangler d1 create portal-gecep-homologacao
npx wrangler r2 bucket create portal-gecep-homologacao-arquivos
```

2. Copie o `database_id` devolvido pelo comando anterior para `env.homologacao.d1_databases` no `wrangler.jsonc`.
3. No painel da Cloudflare, abra **R2 → portal-gecep-homologacao-arquivos → Settings** e confirme que o acesso público (`r2.dev` e domínio público do bucket) está **desligado**.
4. Cadastre os três segredos de homologação (use valores exclusivos de teste, diferentes de `.dev.vars` e dos segredos futuros de produção):

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put ADMIN_LOGIN --env homologacao
npx wrangler secret put ADMIN_PASSWORD --env homologacao
npx wrangler secret put SESSION_SECRET --env homologacao
```

   - `ADMIN_LOGIN`: apenas letras minúsculas, sem espaços nem números.
   - `ADMIN_PASSWORD`: de 12 a 200 caracteres, sem espaços nem underline (`_`).
   - `SESSION_SECRET`: a sequência aleatória gerada pelo comando `node -e`.

5. Aplique as migrações no banco de homologação:

```bash
npx wrangler d1 migrations apply DB --config wrangler.jsonc --env homologacao --remote
```

6. Compile para homologação e publique em um único comando encadeado (assim a publicação não roda se a compilação falhar e o Wrangler recusa pacotes compilados para outro ambiente). Confira na saída que o nome mostrado é `portal-gecep-homologacao`:

```bash
CLOUDFLARE_ENV=homologacao npm run build && npx wrangler deploy --env homologacao
```

O ambiente `homologacao` tem `"workers_dev": true` e `"preview_urls": false`, então ficará acessível em `https://portal-gecep-homologacao.<subdominio>.workers.dev`. Ao terminar, rode `npm run build` para voltar a compilação da pasta `dist` ao ambiente local.

## 5. Roteiro de medição em homologação

Antes de publicar em produção, use o ambiente `homologacao` para medir o comportamento real na borda da Cloudflare. Não estime CPU pela máquina local.

### Como observar CPU e registros

- No painel da Cloudflare, abra **Workers & Pages → portal-gecep-homologacao → Metrics** (para p50, p95 e p99 de CPU, duração e taxa de erros) e **Logs** (que guarda os eventos estruturados do portal e eventuais exceções por 7 dias; `invocation_logs` fica desligado no `wrangler.jsonc` para não salvar URLs completas, cabeçalhos nem IP de cada visita, conforme [docs/recuperacao.md](./recuperacao.md)).
- Para acompanhar execuções individuais ao vivo no terminal durante o ensaio (sem persistir esses dados de requisição):

```bash
npx wrangler tail portal-gecep-homologacao --format json
```

### O que medir e anotar

1. **Login e senhas:**
   - Faça o primeiro acesso com `ADMIN_LOGIN` e `ADMIN_PASSWORD`, entre novamente com a senha correta, teste uma senha errada e faça uma troca de senha no painel.
   - Confirme em **Metrics** e no `wrangler tail` que nenhum pedido de login falha com erro `1102` (limite de CPU) e anote o `cpuTime` de cada etapa; confirme em **Logs** que a senha errada gera `login_recusado` sem o login digitado.
   - Teste o bloqueio após tentativas repetidas no mesmo login para confirmar que o binding `LIMITE_LOGIN` está ativo e gera `limite_atingido`.

2. **CPU e estabilidade nas rotas principais:**
   - Faça entre 20 e 50 acessos em cada rota principal: `/`, `/noticias`, `/gestao`, `/eventos`, `/transparencia`, `/mapa-do-colegio`, `/api/conteudo?tipo=noticias` e `/painel` (com sessão).
   - Registre a mediana (p50) e o p99 de CPU no painel **Metrics** do Worker (e acompanhe no `wrangler tail` quando precisar conferir um pedido específico).

3. **Latência percebida na rede do colégio:**
   - Meça o tempo total de resposta a partir de um computador na rede do colégio (ou conexão comum), substituindo `ENDERECO` pela URL de homologação:

```bash
for rota in "/" "/noticias" "/gestao" "/eventos" "/transparencia" "/mapa-do-colegio" "/api/conteudo?tipo=noticias"; do
  printf "%-30s " "$rota"
  curl -sS -o /dev/null -w "status=%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s\n" "https://ENDERECO$rota"
done
```

   - Se a latência do banco estiver alta, avalie a localização escolhida na criação do D1 (`--location`) antes de criar o banco definitivo de produção.

4. **Envio de arquivos e memória:**
   - Envie uma imagem grande (próxima do limite de 10 MiB) e um PDF pelo painel e abra os dois em seguida.
   - Confirme nos logs que não houve erro de limite de memória (128 MB por isolate) nem falha de gravação no R2.

## 6. Publicar em produção (`producao`)

### 6.1 Criar banco e armazenamento de produção

1. Crie o banco D1 e o bucket R2 oficiais:

```bash
npx wrangler d1 create portal-gecep
npx wrangler r2 bucket create portal-gecep-arquivos
```

2. Coloque o `database_id` do banco `portal-gecep` em `env.producao.d1_databases` no `wrangler.jsonc`.
3. No painel da Cloudflare, abra **R2 → portal-gecep-arquivos → Settings** e confirme que o acesso público (`r2.dev` e domínio público do bucket) está **desligado**. O portal entrega os arquivos publicados pelo próprio Worker e bloqueia os privados.
4. Confira se o `namespace_id` de `LIMITE_LOGIN` (`20261218`) não está sendo usado por outro Worker da mesma conta.

### 6.2 Configurar os segredos de produção

Gere uma nova `SESSION_SECRET` exclusiva para produção e cadastre os três segredos:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put ADMIN_LOGIN --env producao
npx wrangler secret put ADMIN_PASSWORD --env producao
npx wrangler secret put SESSION_SECRET --env producao
```

- Na primeira vez, se o Wrangler avisar que o Worker ainda não existe e perguntar se deve criá-lo, confirme.
- Nunca reutilize os valores de `.dev.vars` nem os de `homologacao`.
- `ADMIN_PASSWORD` só é usada para criar o primeiro acesso em um banco vazio; depois de trocada no painel, a senha inicial não volta a valer.
- Trocar `SESSION_SECRET` encerra todas as sessões abertas, mas mantém válidas todas as senhas salvas no banco.

### 6.3 Domínio, `workers_dev`, `preview_urls` e `Always Use HTTPS`

No `wrangler.jsonc`, `env.producao` vem com `"workers_dev": false` e `"preview_urls": false`. Isso impede que o site oficial responda em endereços alternativos (`*.workers.dev` ou URLs de prévia por versão), evitando cópias duplicadas e impedindo que alguém contorne regras aplicadas só ao domínio oficial.

- **Como publicar antes de ter o domínio oficial:** enquanto o domínio do colégio não estiver pronto, faça testes e validações em `homologacao` (que já usa `"workers_dev": true`). Se a gestão precisar colocar `producao` no ar temporariamente antes de configurar o domínio oficial, altere `"workers_dev": true` em `env.producao` no `wrangler.jsonc` para publicar e volte para `"workers_dev": false` assim que o domínio oficial (Custom Domain ou `routes`) estiver funcionando.
- **Endereço oficial para buscadores (`ENDERECO_PORTAL`):** depois de configurar o domínio oficial, descomente e preencha `ENDERECO_PORTAL` em `env.producao` (`vars`) no `wrangler.jsonc` com o endereço `https://` completo sem caminho; mantenha `homologacao` sem essa variável para que o ambiente de testes fique fora do Google. Depois de publicar, confira `https://SEU-DOMINIO/robots.txt` (apontando para o sitemap e liberando `/api/arquivos/`) e `https://SEU-DOMINIO/sitemap.xml` (respondendo `200` com as páginas públicas no domínio oficial).
- **Ligar `Always Use HTTPS` no domínio (obrigatório):**
  1. No painel da Cloudflare, abra o domínio oficial do portal.
  2. Acesse **SSL/TLS → Edge Certificates**.
  3. Confirme que o certificado de borda está ativo e que o modo de criptografia em **SSL/TLS → Overview** não está em **Off**.
  4. Ative a opção **Always Use HTTPS**.

  **Por que isso é obrigatório:** os arquivos estáticos da pasta `public/` (como imagens, logos e ícones) são entregues pela borda da Cloudflare antes de o código do Worker executar o redirecionamento `308` de HTTP para HTTPS. Sem **Always Use HTTPS** ligado no domínio, páginas dinâmicas redirecionam para HTTPS, mas uma imagem pedida por `http://` continuaria respondendo sem criptografia.

### 6.4 Escolher o banco e fazer cópia antes de migrar

Na primeira publicação, escolha um dos caminhos:

- **Começar com um banco novo:** siga direto para a parte 6.5. O portal carrega só o [conteúdo inicial](./conteudo-inicial.md). A Equipe e a Transparência começam vazias, sem integrantes de exemplo nem lançamentos de demonstração.
- **Levar o banco do computador:** leve apenas dados revisados.
  1. Peça que cada pessoa com conta antiga entre uma vez no portal local. A entrada atualiza a senha; sem isso, ela não consegue entrar no site publicado.
  2. Siga [Antes de levar o banco do computador para a hospedagem](./recuperacao.md#antes-de-levar-o-banco-do-computador-para-a-hospedagem).
  3. Com o banco de produção ainda vazio, **antes de aplicar as migrações**, execute `npm run db:restaurar -- "copias/NOME-DO-ARQUIVO.sql" --remoto`.
  4. As fotos e os PDFs enviados no computador não vão junto com o banco. A cópia local deles (`.wrangler/state/v3/r2`) tem outro formato e este guia não tem um comando para enviá-la ao R2. Depois de publicar, envie os arquivos de novo pelo painel e escolha-os em cada publicação.

Se o banco de produção já tiver dados de uma publicação anterior, faça uma cópia do banco e dos arquivos **antes** de aplicar qualquer migração. O passo a passo completo está em [docs/recuperacao.md](./recuperacao.md) (`npm run db:copiar -- --remoto` e cópia do R2 com `rclone`).

### 6.5 Validar, migrar e publicar

Execute sempre nesta ordem. Com um banco novo, `npm run db:migrate:remote` aplica todas as migrações da pasta `drizzle/`, da `0000` até a mais recente:

```bash
npm run verificar
npm run deploy:verificar
npm run db:migrate:remote
npm run deploy
```

- Aplique `npm run db:migrate:remote` **antes** de `npm run deploy`. Em produção, o código nunca cria nem altera tabelas sozinho: enquanto faltar alguma migração no D1, o site responde `503` com o aviso "O portal está em preparação".
- Depois de publicar, rode `npm run build` se quiser voltar a testar localmente na mesma pasta.

### 6.6 Ligar o domínio e publicar de novo

1. Com o Worker `portal-gecep` já criado, ligue o domínio oficial como mostra o item 2 da [parte 1](#1-o-que-o-colégio-precisa-definir-antes-de-abrir-ao-público).
2. Ative **Always Use HTTPS** e preencha `ENDERECO_PORTAL`, conforme a [parte 6.3](#63-domínio-workers_dev-preview_urls-e-always-use-https).
3. Execute `npm run deploy:verificar` e `npm run deploy`. A mudança em `ENDERECO_PORTAL` só vale depois dessa nova publicação.
4. Abra o domínio e confirme que ele continua ligado ao portal.

## 7. Conferir depois de publicar

Substitua `SEU-DOMINIO` pelo domínio oficial configurado e confira todos os itens abaixo:

1. **Redirecionamento HTTPS em páginas e em imagem estática (`http://`):**

```bash
curl -sS -I "http://SEU-DOMINIO/" | grep -iE "^(HTTP/|location:)"
curl -sS -I "http://SEU-DOMINIO/logo-gecep-cabecalho-v1.webp" | grep -iE "^(HTTP/|location:)"
curl -sS -I "http://SEU-DOMINIO/brasao-cep-v1.png" | grep -iE "^(HTTP/|location:)"
```

   - Os três comandos devem responder redirecionamento (`301` da Cloudflare com **Always Use HTTPS** ou `308` do Worker) apontando para `https://SEU-DOMINIO/...`, nunca `200 OK` em `http://`.

2. **Endereços alternativos desligados:** se o domínio oficial já estiver ativo e `workers_dev` estiver `false`, confirme que `https://portal-gecep.<subdominio>.workers.dev` não atende o portal.
3. **Páginas públicas e cabeçalhos:** abra `/`, `/noticias`, `/gestao`, `/eventos`, `/transparencia`, `/mapa-do-colegio`, `/sugestoes` e `/privacidade` em uma janela anônima.
4. **Painel, login e saída:** entre em `/painel` com o acesso geral, crie e exclua um rascunho de teste, teste o envio de uma imagem e de um PDF, confirme que um arquivo privado responde `401` sem login e use o botão **Sair do painel**.
5. **Contas da gestão e troca de senha geral:** cadastre os três titulares exigidos para aprovação de senha (**Presidente**, **Vice-presidente** e **Primeiro-secretário**), entregue as senhas provisórias em mãos e peça que cada pessoa ative a própria conta.
6. **Envio de sugestões:** envie uma mensagem de teste em `/sugestoes`, confira o protocolo e marque a mensagem como arquivada no painel.
7. **Alertas e registros:** crie na conta da Cloudflare os alertas de erros `5xx`, limites, falhas de login e consumo descritos em [docs/recuperacao.md](./recuperacao.md) e confira nos **Logs** que os eventos chegam sem dados pessoais. Erre uma senha de propósito e procure o registro `login_recusado`. Para testar um alerta, reduza por um momento o volume que o dispara e confirme que o aviso chega às duas pessoas responsáveis.
8. **Primeira cópia e ensaio de restauração:** faça uma cópia do banco publicado e outra dos arquivos. Depois restaure o banco em um banco vazio de teste, em outra pasta, como explica [Ensaiar a restauração](./recuperacao.md#ensaiar-a-restauração). Confira também a abertura de uma foto e de um PDF da cópia dos arquivos. Não considere o portal pronto antes desse ensaio.
9. **Conteúdo e acesso restrito:** em uma janela sem login, confirme que rascunhos, arquivos privados e contatos internos não aparecem. Confira a equipe do ano, os dois calendários escolares, o Regimento e se o Estatuto publicado é o que está em vigor. Se não for, envie o PDF certo em **Documentos → Estatuto e Regimento**.
10. **Primeiros dias:** acompanhe os erros e o consumo no painel da Cloudflare e entregue à equipe o [guia da gestão](./guia-da-gestao.md).

## 8. Voltar atrás (rollback e recuperação)

Se surgir um problema depois da publicação ou de uma migração, não improvise no painel: siga o procedimento completo em [docs/recuperacao.md](./recuperacao.md) nas seções **Voltar a uma versão anterior do site** (`npx wrangler deployments list --env producao` e `npx wrangler rollback`) e **Restaurar no site publicado** (D1 Time Travel ou restauração em banco novo).

Atenção especial: faça uma cópia do banco antes de voltar a versão e só use `wrangler rollback` se o banco de produção não tiver sido trocado depois da versão escolhida (os detalhes e a alternativa segura estão em [docs/recuperacao.md](./recuperacao.md)).

## 9. Documentação oficial da Cloudflare

- [Workers — limites da plataforma](https://developers.cloudflare.com/workers/platform/limits/)
- [Workers — preços e planos](https://developers.cloudflare.com/workers/platform/pricing/)
- [Workers — `workers.dev`](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Workers — Previews e Preview URLs](https://developers.cloudflare.com/workers/configuration/previews/)
- [Workers — segredos (`wrangler secret`)](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Workers — Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- [Workers — logs em tempo real (`wrangler tail`)](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/)
- [Wrangler — referência de comandos](https://developers.cloudflare.com/workers/wrangler/commands/)
- [D1 — limites da plataforma](https://developers.cloudflare.com/d1/platform/limits/)
- [D1 — preços](https://developers.cloudflare.com/d1/platform/pricing/)
- [D1 — migrações](https://developers.cloudflare.com/d1/reference/migrations/)
- [R2 — limites da plataforma](https://developers.cloudflare.com/r2/platform/limits/)
- [R2 — preços](https://developers.cloudflare.com/r2/pricing/)
- [SSL/TLS — Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/)
