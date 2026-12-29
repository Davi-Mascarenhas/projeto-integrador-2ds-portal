# Cópia e recuperação do portal

Este guia mostra como guardar o portal e como colocá-lo de volta no ar depois de um problema. Os comandos são digitados no terminal, dentro da pasta do projeto, depois de instalar tudo com `npm ci`.

Os trechos marcados com **[conferir na hospedagem]** dependem da conta real da Cloudflare e ainda não foram testados nela. Faça um ensaio antes de precisar deles e apague a marca do que funcionar.

## O que precisa ser guardado

| Parte | Onde fica | Como guardar |
|---|---|---|
| Banco: publicações, contas, mensagens e históricos | D1 | `npm run db:copiar` |
| Arquivos enviados pelo painel: fotos e PDFs | R2 | cópia separada, explicada abaixo |
| Código do portal | GitHub | já está guardado |
| Senhas do servidor: `ADMIN_LOGIN`, `ADMIN_PASSWORD` e `SESSION_SECRET` | Cloudflare e `.dev.vars` | cofre de senhas da gestão |

O banco guarda só o endereço de cada foto e PDF. Copie o banco e os arquivos no mesmo dia, primeiro o banco e depois os arquivos. Assim, tudo que o banco cita estará na cópia dos arquivos.

## Quem faz o quê

Preencha os nomes no começo de cada gestão e guarde a lista fora deste repositório, que é público.

| Tarefa | Responsável | Quando |
|---|---|---|
| Copiar o banco e os arquivos | Pessoa da gestão que cuida do portal | Toda semana, antes de atualizar o portal e antes de passar a gestão |
| Guardar a segunda cópia | Outra pessoa da gestão ou servidor do colégio | No mesmo dia |
| Ensaiar a restauração | Quem faz as cópias | Uma vez por semestre e depois de cada migração do banco |
| Decidir restaurar o site publicado | Presidência, com o responsável no colégio | Só em caso de problema |
| Acompanhar alertas e registros do servidor | Pessoa da gestão que cuida do portal e responsável no colégio | Quando chegar um alerta e uma vez por semana |
| Manter o acesso à conta da Cloudflare | Colégio | Sempre, com duas pessoas |

## Copiar o banco

Para copiar o banco do seu computador, pare o portal com `Ctrl+C` e execute:

```bash
npm run db:copiar
```

Para copiar o banco do site publicado, entre na conta do colégio com `npx wrangler login` e execute: **[conferir na hospedagem]**

```bash
npm run db:copiar -- --remoto
```

O site publicado pode ficar sem responder durante a cópia. Escolha um horário de pouco movimento.

O arquivo aparece na pasta `copias`, com data e hora no nome. O comando só avisa que terminou depois de abrir e conferir a cópia. Um arquivo que termina em `.incompleto` não é uma cópia e pode ser apagado quando nenhuma cópia estiver em andamento.

**Este arquivo contém contas, mensagens e contatos de estudantes.**

- Guarde em um pen drive ou disco protegido por senha, em local fechado, e mantenha a segunda cópia em outro lugar
- Nunca envie por grupo de mensagens nem coloque no GitHub. A pasta `copias` já fica fora do Git
- No Windows, a pasta segue as permissões do seu usuário. Não faça a cópia em computador compartilhado
- Apague as cópias antigas conforme o prazo definido pelo colégio

Na cópia do site publicado, um texto que tenha uma quebra de linha e também os caracteres `\n` digitados pode voltar com uma quebra de linha a mais. A cópia do computador não tem essa limitação.

## Copiar os arquivos enviados

No computador, os arquivos ficam na pasta `.wrangler/state/v3/r2`. Com o portal parado, copie essa pasta inteira para o mesmo local protegido.

No site publicado, os arquivos ficam no espaço `portal-gecep-arquivos`. **[conferir na hospedagem]**

1. No painel da Cloudflare, abra **R2** e crie uma chave de acesso só de leitura para esse espaço
2. Instale o programa [rclone](https://developers.cloudflare.com/r2/examples/rclone/) e cadastre a chave com o nome `gecep`
3. Execute `rclone copy --metadata gecep:portal-gecep-arquivos "PASTA-PROTEGIDA/arquivos"`

Confira se a quantidade de arquivos é igual nos dois lados. Os endereços não mudam, e os arquivos privados continuam privados.

Nessa cópia, o nome original e a área que enviou o arquivo podem se perder, principalmente em pen drive. Depois de uma volta, a biblioteca pode mostrar um código no lugar do nome, e um arquivo ainda não publicado pode ficar visível só para os cargos que veem todas as áreas. Fotos e PDFs já publicados continuam abrindo.

## Restaurar no computador

A restauração só aceita um banco vazio. Ela nunca apaga nem mistura dados.

1. Pare o portal com `Ctrl+C`
2. Se já existir a pasta `.wrangler/state/v3/d1`, mude o nome dela para `d1-guardado`. Não apague
3. Não abra o portal ainda, porque ele criaria um banco novo
4. Execute o comando com o caminho da cópia:

```bash
npm run db:restaurar -- "copias/NOME-DO-ARQUIVO.sql"
```

5. Para trazer as fotos e os PDFs, mude o nome da pasta `.wrangler/state/v3/r2` para `r2-guardado`, se ela existir, e coloque no lugar a pasta `r2` da cópia
6. Execute `npm run dev`, entre no painel e confira notícias, mensagens, contas e anexos

O login e as senhas são os do dia da cópia. A senha de `.dev.vars` não substitui a que já está no banco.

## Ensaiar a restauração

Baixe o projeto em outra pasta, execute `npm ci`, crie o `.dev.vars` como explica o README e siga os passos de **Restaurar no computador**. O banco de trabalho não é tocado. No fim, apague a pasta do ensaio, porque ela contém dados pessoais.

## Restaurar no site publicado

### Se o problema aconteceu há poucos dias

A Cloudflare guarda o histórico do banco por 30 dias no plano pago. Esse caminho é o mais rápido, mas desfaz tudo que foi gravado depois do horário escolhido. Faça uma cópia do estado atual antes. **[conferir na hospedagem]**

```bash
npx wrangler d1 time-travel info portal-gecep --env producao --timestamp "2027-03-10T08:00:00-03:00"
npx wrangler d1 time-travel restore portal-gecep --env producao --timestamp "2027-03-10T08:00:00-03:00"
```

O primeiro comando só consulta. O segundo muda o banco e mostra um código para desfazer. Anote esse código.

### Se o banco foi perdido ou não dá para voltar no tempo

O banco com problema continua guardado, e a cópia entra em um banco novo. **[conferir na hospedagem]**

1. Execute `npx wrangler d1 create portal-gecep-2`
2. No `wrangler.jsonc`, dentro de `env.producao.d1_databases`, troque `database_name` e `database_id` pelos dados do banco novo
3. Não aplique as migrações nesse banco, porque ele precisa estar vazio
4. Execute o comando abaixo e digite o nome do banco quando ele pedir:

```bash
npm run db:restaurar -- "copias/NOME-DO-ARQUIVO.sql" --remoto
```

5. Se a cópia for de uma versão antiga do portal, execute `npm run db:migrate:remote`
6. Se os arquivos também foram perdidos, siga **Devolver os arquivos ao site** logo abaixo
7. Execute `npm run deploy` para o site usar o banco novo
8. Anote a data e a hora dessa troca. Ela é necessária para voltar a uma versão anterior sem religar o banco antigo

### Devolver os arquivos ao site

O cadastro `gecep` do rclone só lê os arquivos e não consegue gravar. Use outro, só para esta tarefa. **[conferir na hospedagem]**

1. No painel da Cloudflare, abra **R2** e crie uma segunda chave, com leitura e escrita, só para o espaço `portal-gecep-arquivos`
2. Cadastre essa chave no rclone com o nome `gecep-escrita`
3. Execute `rclone copy --metadata "PASTA-PROTEGIDA/arquivos" gecep-escrita:portal-gecep-arquivos`
4. Confira uma foto e um PDF no site
5. Apague a chave no painel da Cloudflare e execute `rclone config delete gecep-escrita`. Quem tiver essa chave pode trocar ou apagar os arquivos do portal

### Antes de levar o banco do computador para a hospedagem

- Execute `npm run db:migrate:local` e só depois `npm run db:copiar`. Sem isso, o site publicado não reconhece o banco
- Contas com senha no formato antigo precisam entrar uma vez no portal local antes da cópia. A entrada atualiza a senha sozinha. Sem isso, essas pessoas não conseguem entrar no site publicado. O comando de restauração mostra os cargos que faltam
- Retire do painel os cadastros de teste

## Depois de restaurar

- Abra **Registro de senhas** e revogue de novo as contas que foram retiradas depois do dia da cópia
- Troque a `SESSION_SECRET` com `npx wrangler secret put SESSION_SECRET --env producao` para encerrar as sessões antigas **[conferir na hospedagem]**
- Confira login, notícias, mensagens, uma foto, um PDF público e um arquivo privado
- Anote o que foi cadastrado depois da cópia e precisa ser refeito

## Voltar a uma versão anterior do site

Voltar a versão não desfaz mudanças nos dados. O que está no banco e nos arquivos fica como está. Mas a Cloudflare [guarda em cada versão](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/) também a ligação com o banco. **Uma versão publicada antes da troca do banco pode religar o banco antigo**, e o site passaria a mostrar e gravar dados no lugar errado.

Veja a data de cada versão: **[conferir na hospedagem]**

```bash
npx wrangler deployments list --env producao
```

### Se o banco nunca foi trocado, ou se a versão é posterior à troca

**[conferir na hospedagem]**

```bash
npx wrangler rollback CODIGO-DA-VERSAO --env producao
```

### Se a versão é anterior à troca do banco

Não use `rollback`. Publique o código antigo de novo, já ligado ao banco atual: **[conferir na hospedagem]**

1. Baixe o projeto em outra pasta e execute `git checkout CODIGO-DO-COMMIT` com o commit desejado, que aparece no histórico do GitHub
2. No `wrangler.jsonc` dessa pasta, em `env.producao.d1_databases`, coloque o `database_name` e o `database_id` do banco atual
3. Execute `npm ci` e `npm run deploy:verificar`
4. Confira de novo o `database_id` e execute `npm run deploy`

Se alguém já tiver usado `rollback` por engano, volte logo para a versão mais recente com o mesmo comando. O que foi gravado nesse intervalo ficou no banco antigo e precisa ser refeito.

### Cuidados nos dois casos

- Antes de atualizar o portal ou voltar a versão, faça uma cópia do banco
- Se a atualização trouxe uma migração, a versão anterior pode não combinar com o banco atual. Confira o login e as publicações logo depois. Se houver erro, restaure em um banco novo a cópia feita antes da atualização
- Se a `SESSION_SECRET` foi trocada depois da versão escolhida, troque de novo após voltar

## Ao criar uma migração que recria uma tabela

O SQLite apaga os gatilhos junto com a tabela antiga e não avisa. São eles que impedem apagar o que já foi publicado, ocupar a mesma sala duas vezes e gravar dados fora da regra.

- Crie de novo, na mesma migração, todos os gatilhos da tabela e os de outras tabelas que gravam nela
- Atualize a lista em `tests/apoio/gatilhos-esperados.mjs` só quando a mudança for de propósito. O teste `tests/estrutura-banco.test.mjs` mostra o nome de cada gatilho que faltar

## Mensagens que podem aparecer

| Mensagem | O que fazer |
|---|---|
| Faltou espaço no disco | Não há cópia nova. Libere espaço e copie de novo |
| Há um registro grande demais para a hospedagem | Não há cópia nova. A mensagem mostra a tabela e o número do registro. Reduza o texto dele no painel e copie de novo |
| O arquivo foi cortado ou foi alterado | Copie de novo o arquivo do local protegido ou use outra cópia. Não edite o arquivo |
| Este arquivo não é uma cópia feita por este portal | Use um arquivo criado por `npm run db:copiar` |
| O banco de destino já tem dados ou tabelas | Siga os passos acima para guardar o banco atual e usar um vazio |
| Nada foi gravado | O banco continua vazio. Resolva o motivo mostrado e tente de novo |
| FICOU INCOMPLETO ou PODE TER FICADO INCOMPLETO | Não abra o portal com esse banco. No computador, mude o nome da pasta `d1` e restaure de novo. Na hospedagem, crie outro banco vazio e repita os passos |
| Esta cópia não tem o registro das migrações | Execute `npm run db:migrate:local` no computador de origem e copie de novo |
| Gatilho ausente ou Gatilho antigo | O histórico não mudou. Abra o portal local uma vez com `npm run dev`, pare e execute `npm run db:migrate:local` de novo |
| Gatilho diferente | O histórico não mudou, e abrir o portal não resolve. Siga **Se um gatilho estiver diferente** logo abaixo |
| Há rascunho de evento antigo que não está na área de eventos | O histórico não mudou. Siga **Se faltar um rascunho de evento antigo** logo abaixo |
| A reclassificação 0003 ainda não está refletida nos dados | Salve no painel do mapa as turmas em “Outro” e os vínculos delas. A categoria salva é mantida, mesmo que seja “Outro” |
| Informe o database_id | O `wrangler.jsonc` ainda não tem o banco da hospedagem |

### Se um gatilho estiver diferente

O gatilho tem o nome certo e outra regra. O portal não troca sozinho, porque alguém pode ter mudado de propósito. Troque `NOME` pelo nome que aparece na mensagem.

1. Pare o portal e execute `npm run db:copiar`. Guarde a cópia
2. Veja a regra que está no banco e a do projeto. Vale a do arquivo de número mais alto:

```bash
npx wrangler d1 execute portal-gecep-local --local --command "SELECT sql FROM sqlite_master WHERE name = 'NOME'"
grep -n -A 20 "NOME" drizzle/*.sql
```

3. Se a diferença foi feita de propósito, pare aqui e fale com quem mantém o código
4. Se a regra certa é a do projeto, retire a que está no banco:

```bash
npx wrangler d1 execute portal-gecep-local --local --command "DROP TRIGGER NOME"
```

5. Execute `npm run dev` e abra o portal uma vez para criar a regra do projeto. Pare e execute `npm run db:migrate:local`

### Se faltar um rascunho de evento antigo

O banco não mostra se a gestão excluiu o rascunho ou se a atualização antiga parou antes de copiá-lo. O comando sempre espera a sua decisão. Pergunte a quem cuida dos eventos.

- **Foi excluído:** não abra o portal local antes, porque a abertura copia o rascunho de novo. Execute `npm run db:migrate:local -- --manter-exclusoes`. Nenhum evento é criado. Se o portal local for aberto depois e o rascunho voltar, exclua de novo no painel
- **Ninguém excluiu:** execute `npm run dev`, abra o portal uma vez para copiar o rascunho, pare e execute `npm run db:migrate:local`

Um evento que já foi publicado nunca é aceito dessa forma, mesmo que esteja fora do ar.

## Monitoramento, registros e alertas

O portal liga a opção `observability` no `wrangler.jsonc` com `invocation_logs: false` e `redact_query_string: true`. Assim a Cloudflare guarda apenas os eventos emitidos pelo código do portal e eventuais exceções não tratadas, sem gerar um log automático para cada visita comum.

### Amostragem e prazo de guarda

- **Amostragem escolhida (`head_sampling_rate: 1`, ou seja, 100%):** como `invocation_logs` está desligado, só entram nos registros os eventos relevantes de segurança e falha e eventuais exceções — volume muito abaixo da cota incluída no plano Workers Paid (50 GB de ingestão por ciclo e 10 GB-mês de armazenamento). Manter 100% evita perder sinais raros de tentativa de invasão ou queda do banco. Para impedir que um ataque encha o log, o servidor grava no máximo uma linha por pedido e agrupa bloqueios repetidos de limite na mesma rota em janelas de um minuto.
- **Por quanto tempo o registro fica guardado:** a Cloudflare mantém os registros pesquisáveis no painel (**Workers & Pages → portal-gecep → Logs**) por **7 dias**. Se precisar guardar evidência de um incidente por mais tempo, exporte o trecho relevante antes desse prazo.
- **O que o portal grava:** cada linha gravada pelo portal é um JSON curto contendo apenas `evento`, `rota` (normalizada, sem IDs nem parâmetros), `status`, `id` (código da ocorrência) e, quando ajuda no diagnóstico técnico, `tipoErro`, `ponto` e `suprimidos`. O portal não escreve nome, login, senha, cookie, texto de sugestões, endereço IP nem mensagem crua de erro do banco nessas linhas.
- **O que a Cloudflare acrescenta:** desligar `invocation_logs` evita o log automático por requisição que incluiria URL completa, nome do arquivo em `/api/arquivos/...` e cabeçalhos do pedido (como `cf-connecting-ip`). Ainda assim, junto das linhas de `console.*` do portal e de exceções não tratadas, a Cloudflare anexa metadados técnicos do Worker e da execução (campos `$workers` — como nome e versão do script, modelo de execução e tipo de evento — e `$metadata` — como `requestId`, `traceId`, `rayId` e horário), além de remover parâmetros de query (`redact_query_string: true`) e ocultar cabeçalhos sensíveis como `Cookie` e `Authorization`. Quando uma página (não uma API) falha por erro do banco durante a renderização no servidor, o framework (`vinext`) ainda registra no log a mensagem técnica do erro e o rastreamento interno (`[vinext] Server render error`), sem dados pessoais nem valores dos parâmetros da consulta.

### O que cada evento significa

| Evento | Quando aparece | O que fazer |
|---|---|---|
| `login_recusado` | Alguém errou login, senha, modo de acesso ou confirmação de senha no painel | Poucas ocorrências isoladas são normais (erro de digitação). Se houver muitas seguidas em poucos minutos, confira com a gestão se alguém está tentando entrar sem autorização e revise **Histórico de acessos** no painel |
| `limite_atingido` | Um navegador, conta ou rede bateu no limite de login, envio de sugestões ou 500 MB/dia de arquivos | O campo `suprimidos` indica quantas repetições foram agrupadas na janela anterior. Se acontecer em `/api/mensagens` em dia de campanha escolar, confirme se é uso legítimo; se acontecer em `/api/login`, acompanhe possível tentativa de adivinhar senhas |
| `servico_indisponivel` | O banco D1, o armazenamento R2, as migrações pendentes ou o limitador não responderam (`503`) | Confira a página de status da Cloudflare ([cloudflarestatus.com](https://www.cloudflarestatus.com/)). Se o problema começou logo após uma atualização, confira se faltou rodar `npm run db:migrate:remote`. Se persistir, siga a restauração ou volta de versão neste guia |
| `falha_interna` | Um defeito inesperado no código ou uma recusa imprevista do banco (`500`) | Peça à pessoa que viu o erro o código da ocorrência (se houver) ou procure o `id` nos logs pelo horário. Anote `rota`, `tipoErro` e `ponto` e abra uma correção com quem mantém o código |

### Alertas para criar na conta da Cloudflare

Configure as notificações na conta do colégio (**Notifications → Add** no painel da Cloudflare) para avisar por e-mail as duas pessoas responsáveis pelo portal: **[conferir na hospedagem]**

1. **Erros 5xx e indisponibilidade (`servico_indisponivel` e `falha_interna`):** crie um alerta para respostas `5xx` (ou aumento súbito de erros em **Workers & Pages → portal-gecep → Observability / Issues**). Avisa na hora se o banco, os arquivos ou alguma rota parar de responder.
2. **Muitos bloqueios de limite (`limite_atingido` / `429`) e falhas de login (`login_recusado`):** crie uma consulta salva ou alerta nos logs filtrando por `evento = "limite_atingido"` ou `evento = "login_recusado"` acima do volume normal da gestão (por exemplo, mais de 10 em 15 minutos).
3. **Falhas de execução do Worker (CPU ou memória):** ative o alerta de erros de execução/exceções do Worker `portal-gecep` para detectar rapidamente limites de CPU ou memória.
4. **Uso e cobrança (Workers, D1 e R2):** ative o alerta de consumo/faturamento (**Billing → Usage-based billing / Notifications**) para evitar surpresas se houver pico inesperado de acessos ou envio de arquivos.
5. **Verificação externa de disponibilidade:** opcionalmente, configure um monitor externo simples em `https://SEU-DOMINIO/` (apenas leitura pública `GET`, sem login e sem enviar dados pessoais) para avisar se o site sair do ar fora do horário de aula.

### Como investigar uma ocorrência

1. No painel da Cloudflare, abra **Workers & Pages → portal-gecep → Logs** (ou execute `npx wrangler tail portal-gecep --format json` no terminal).
2. Filtre pelo código da ocorrência (`id`) ou pelo nome do evento (`servico_indisponivel`, `falha_interna`, `login_recusado`, `limite_atingido`) no horário aproximado (lembre que o painel pode mostrar UTC; o horário do Paraná é UTC-3).
3. Leia `rota`, `status`, `tipoErro` e `ponto` para saber qual parte do portal falhou e siga a ação da tabela acima.
4. Se o problema afetou o histórico do painel (`ponto: "historico_concluir"`), o registro pode ficar marcado como pendente em **Histórico de acessos**; confira na tela do painel se a alteração desejada foi salva antes de repetir.
