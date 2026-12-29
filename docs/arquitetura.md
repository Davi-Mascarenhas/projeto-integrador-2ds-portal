# Arquitetura

Este guia é para quem vai mexer no código do Portal do GECEP. Para instalar e abrir o projeto, veja o [README](../README.md#como-rodar).

## Visão geral

O portal é um único programa. O mesmo servidor entrega as páginas públicas, o painel e a API.

```text
navegador
   |
worker/index.ts          proteções, sessão do painel e histórico
   |
app/ (páginas e api/)    regras de cada assunto
   |
db/                      preparo do banco e virada do ano
   |
D1 (banco)   R2 (arquivos)
```

- **Next.js** define as páginas e as rotas, e o **vinext** as executa com o Vite
- **Cloudflare Workers** roda o servidor. No computador, o mesmo ambiente é simulado
- **D1** é um banco SQLite. **R2** guarda fotos e PDFs
- **Drizzle** descreve as tabelas e gera as migrações. As consultas usam SQL direto, por `getD1()`

## Pastas

| Pasta | O que tem |
|---|---|
| `app/<página>/` | Páginas públicas, `login` e `painel` |
| `app/api/` | Rotas da API |
| `app/componentes/` | Partes da tela. `painel/`, `interclasses/` e `reunioes/` reúnem as telas maiores do painel |
| `app/conteudo/` | Tipos, campos dos formulários, períodos e consulta das publicações |
| `app/eventos/` | Regras de eventos, interclasses, reuniões e representantes. O acesso ao banco fica em `banco/`, um arquivo por assunto |
| `app/mapa/` | Salas, turmas e conflitos de horário |
| `app/servicos/` | Calendário escolar e módulos |
| `app/arquivos/` | Formatos aceitos, acesso e publicação de arquivos |
| `app/lib/` | Sessão, senhas, cargos, limites, histórico, erros e registros |
| `app/estilos/` | Estilos do site |
| `db/` | `schema.ts`, preparo do banco, gatilhos e virada do ano |
| `drizzle/` | Migrações em SQL |
| `worker/` | Entrada do servidor e cabeçalhos de segurança |
| `scripts/` | Comandos do `package.json` |
| `tests/` | Testes do Node.js. Os de navegador ficam em `tests/telas/` |

## Caminho de um pedido

1. O pedido chega a `worker/index.ts`. Em produção, `http` é redirecionado para `https`
2. Envios à API têm a origem e o tamanho conferidos: 16 KB no login, 64 KB nas mensagens e 11 MB no resto
3. Em produção, o servidor confere se a última migração foi aplicada. Se não foi, responde 503 com o aviso "O portal está em preparação"
4. Em `/painel`, a sessão é conferida antes de a página abrir
5. Uma alteração feita no painel é anotada no histórico como pendente antes de a rota rodar, e concluída depois
6. A página ou a rota roda. `garantirBanco()` prepara o banco e, no primeiro acesso do dia, faz a virada
7. A resposta recebe os cabeçalhos de segurança, com um código da política de conteúdo diferente por página

Os dados do ambiente chegam ao código por `worker/ambiente.ts`. Erros viram respostas em `app/lib/erros-api.ts` e registros curtos, sem dados pessoais, em `app/lib/registro.ts`. O significado de cada registro está em [Monitoramento, registros e alertas](recuperacao.md#monitoramento-registros-e-alertas).

## Mapa de rotas e tabelas

A definição completa das tabelas está em `db/schema.ts`.

| Rota da API | Tabelas principais | Onde é usada |
|---|---|---|
| `/api/conteudo` | `conteudos` | Início, notícias, projetos, gestão, documentos, transparência, contato, agenda e cantina |
| `/api/calendario` | `calendarios_escolares` | Calendário escolar e calculadora de faltas |
| `/api/modulos` | `modulos_portal` | Páginas que podem ser desligadas |
| `/api/paginas` | Várias, só leitura | Lista de destinos nos formulários |
| `/api/eventos` | `eventos_internos`, `documentos_eventos` | `/eventos/internos` |
| `/api/interclasses` | `campeonatos`, `participantes_campeonato`, `fases_campeonato`, `partidas`, `historico_resultados_partida`, `campeoes_campeonato`, `documentos_campeonato`, `atualizacoes_campeonato` | `/eventos/interclasses` |
| `/api/reunioes` | `reunioes`, `itens_reuniao`, `votacoes_reuniao`, `opcoes_votacao_reuniao`, `documentos_reuniao`, `presencas_reuniao` | `/eventos/reunioes` |
| `/api/representantes` | `representantes` | `/representantes` |
| `/api/equipe-presencas` | `conteudos`, só leitura | Lista de presença das reuniões |
| `/api/equipe/proximo-ano` | `acessos_painel`, só leitura | Autorização da próxima gestão |
| `/api/mapa` | `locais_colegio`, `turmas_atividades`, `ensalamentos`, `categorias_mapa`, `historico_salas_turma` | `/mapa-do-colegio`, menus Turmas e Mapa |
| `/api/mensagens` | `mensagens` | `/sugestoes` e mensagens recebidas |
| `/api/arquivos` | R2 e as tabelas que citam arquivos | Biblioteca, fotos e PDFs |
| `/api/documentos-oficiais` | `documentos_oficiais`, `versoes_documentos_oficiais` | `/estatuto` e documentos |
| `/api/login`, `/api/logout` | `acessos_painel`, `entradas_painel` | Entrada e saída |
| `/api/limites` | `limites_navegador` | Avisos de espera |
| `/api/acessos` | `acessos_painel` | Registro de senhas |
| `/api/senha-geral` | `pedidos_senha` | Aprovação dos titulares |
| `/api/cargos` | `permissoes_cargos` | Gerenciamento de cargos |
| `/api/historico-acessos` | `entradas_painel`, `acoes_painel` | Histórico de acessos |

`conteudos` guarda vários assuntos na mesma tabela. A coluna `tipo` separa cada um, e os campos próprios ficam em JSON. A tabela `cargas_iniciais` guarda marcas internas, como a versão preparada e o dia da última virada.

A palavra "evento" aparece em três lugares: `eventos_internos` é a área atual, o tipo `agenda` de `conteudos` são as datas do calendário, e o tipo `eventos` de `conteudos` é o [cadastro antigo](#o-que-é-antigo-e-continua).

## Permissões

- `app/lib/cargos.ts` lista os menus, os cargos e o que cada um pode editar ou consultar
- As mudanças feitas em **Gerenciamento de cargos** ficam em `permissoes_cargos` e são lidas a cada pedido
- As rotas chamam `exigirAdministradorApi(recurso, escrita)`. O menu escondido na tela é só uma ajuda: quem decide é o servidor
- As diretorias só alteram registros da própria área
- Administração geral, Presidente e Vice-Presidente têm acessos fixos. O recurso `geral` nunca é concedido a outro cargo

Uma rota nova do painel precisa dessa conferência e da conferência de origem nas alterações.

## Sessão, senhas e limites

- O cookie `gecep_sessao` é assinado com `SESSION_SECRET` e vale 8 horas. Ele depende da conta e da entrada registrada: trocar a senha, revogar a conta ou sair encerra a sessão
- O cookie `gecep_navegador` identifica o navegador para os limites
- O cookie `gecep_login_tentativa` guarda por 60 segundos o login de uma entrada recusada, para preencher o campo de novo. A senha não é guardada
- Um cookie novo precisa ser citado em `app/privacidade/page.tsx`
- As senhas são guardadas com um cálculo próprio para senhas, nunca em texto
- `ADMIN_LOGIN` e `ADMIN_PASSWORD` criam o primeiro acesso em um banco vazio
- Em produção, `LIMITE_LOGIN` soma um limite da Cloudflare aos limites guardados no banco

## Arquivos

O arquivo enviado vai para o R2 e começa privado. A rota `/api/arquivos/...` só o entrega sem login quando uma publicação visível o usa. Um arquivo em uso não pode ser apagado. O espaço do R2 nunca deve ter acesso público direto, porque isso contornaria a conferência.

## Publicação e virada do ano

O que já foi publicado não pode ser excluído. Além do código, gatilhos do banco impedem isso. As exceções estão no [guia da gestão](guia-da-gestao.md#rascunho-publicado-e-arquivado).

A virada fica em `db/ciclos-anuais.ts`. Não há tarefa agendada: ela roda no primeiro acesso do dia, no horário do Paraná. Arquiva turmas, vínculos de sala e representantes de outros anos e apaga só contadores de limite vencidos. Os outros assuntos mudam de período pela própria data.

## O que é antigo e continua

| Parte | Por que continua |
|---|---|
| Tipo `eventos` em `conteudos` | Foi copiado para `eventos_internos`. Os registros antigos ainda entram nas cópias e nas migrações, mas o painel não os edita |
| `/api/interclasses/[id]/partidas/[jogo]` | É outro nome para `jogos/[jogo]`, mantido para quem já usa esse endereço |
| Formatos antigos de senha | Permitem a entrada de contas antigas, que passam ao formato novo na primeira entrada. O formato de 600.000 repetições só funciona no computador |
| Limpeza de atalhos para `/estagios` | A página foi retirada, mas bancos antigos ainda podem ter o atalho |
| Cargos e datas antigos em `app/lib/equipe.ts` | Mantêm a leitura de cadastros feitos antes do formato atual |
| Preparo local em `db/inicializar.ts` e `db/estrutura-*.ts` | Atualiza bancos locais que nunca passaram pelas migrações. Em produção, só as migrações mudam a estrutura |
| `scripts/lib/typescript-testes-legado.mjs` | Permite rodar os testes nas versões mais antigas aceitas do Node.js |

Antes de retirar uma dessas partes, confira se ainda há bancos ou contas que dependem dela.

## Criar uma migração

Nunca altere uma migração que já existe. Crie outra.

1. Faça uma cópia com `npm run db:copiar`
2. Mude `db/schema.ts`
3. Execute `npm run db:generate` e leia o SQL criado em `drizzle/`. O gerador não conhece os gatilhos: escreva-os à mão e veja [Ao criar uma migração que recria uma tabela](recuperacao.md#ao-criar-uma-migração-que-recria-uma-tabela)
4. Em `db/inicializar.ts`, atualize `ultimaMigracao` com o nome do arquivo novo
5. Inclua o nome em `migracoesDaPrevia`, em `scripts/lib/compatibilidade-migracoes.mjs`, e faça a mesma mudança no preparo local de `db/`
6. Se um gatilho mudou de propósito, atualize `tests/apoio/gatilhos-esperados.mjs`
7. Execute `npm test` e `npm run test:local`

### `ultimaMigracao` e `versaoPreparada`

- `ultimaMigracao` é o nome da migração mais recente. Em produção, o portal só abre depois que ela estiver aplicada. Se o nome não for atualizado, o código novo pode abrir com o banco antigo
- `versaoPreparada` usa o número dessa migração e um final, como `v1`. Ela fica guardada em `cargas_iniciais` e evita repetir o preparo a cada acesso
- Se só a carga inicial mudar, sem migração nova, altere o final de `versaoPreparada`, de `v1` para `v2`

### Ensaiar a migração

Teste em um banco novo e em um banco que já tenha dados. Use uma cópia, nunca o banco de trabalho.

1. Pare o portal e copie a pasta `.wrangler/state` para fora do projeto
2. Aplique as migrações na cópia:

```bash
npm run db:migrate:local -- --persist-to "CAMINHO-DA-COPIA"
```

3. Espere a frase "Estrutura final e chaves estrangeiras conferidas."
4. Para o banco novo, repita com o caminho de uma pasta vazia
5. Depois do ensaio, execute `npm run db:migrate:local` no banco de trabalho, abra o portal e confira os cadastros

O comando guarda uma cópia em `.wrangler/backups-migracoes/` antes de mudar o banco. Se ele parar com um aviso, veja [Mensagens que podem aparecer](recuperacao.md#mensagens-que-podem-aparecer).

Na hospedagem, ensaie primeiro em homologação e faça uma cópia antes de aplicar em produção, na ordem de [Validar, migrar e publicar](publicacao.md#65-validar-migrar-e-publicar).
