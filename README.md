# Portal do GECEP

Site do Grêmio Estudantil do Colégio Estadual do Paraná para informar, organizar atividades e receber a participação dos estudantes.

## Como rodar

1. Instale o Node.js indicado em `.nvmrc` (26.15.1; as linhas LTS 22.19+ e 24 também são aceitas em `package.json`) e execute `npm ci` na pasta do projeto
2. Se o arquivo `.dev.vars` ainda não existir, copie `.dev.vars.example` para esse nome e configure `ADMIN_LOGIN`, `ADMIN_PASSWORD` e `SESSION_SECRET`. Para gerar a chave de sessão, execute `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`
3. Execute `npm run dev` e abra o endereço informado no terminal, normalmente `http://127.0.0.1:5173`

O banco D1 e os arquivos R2 funcionam localmente em `.wrangler/state`. As tabelas e os dados iniciais são preparados pelo portal. Preserve essa pasta para manter os cadastros e arquivos locais.

Para executar a versão compilada, use `npm run build` e depois `npm run start`. O endereço padrão é `http://127.0.0.1:3000`.

## Antes de publicar

O projeto usa Cloudflare Workers, D1 e R2, com ambientes separados para `homologacao` e `producao`. Guarde o arquivo `.dev.vars` e a pasta `.wrangler` apenas no computador de desenvolvimento. Para o passo a passo completo (conta, homologação, domínio, `Always Use HTTPS`, medições, cópias e licenças), consulte [docs/publicacao.md](docs/publicacao.md), [docs/recuperacao.md](docs/recuperacao.md) e [docs/licencas.md](docs/licencas.md).

1. Execute `npm run verificar` para conferir o código, a compilação, os testes automáticos, o servidor local, a prévia compilada, as telas e as dependências. Os testes usam dados descartáveis. Na primeira vez, instale o navegador dos testes com `npx playwright install chromium`.
2. Execute `npm run deploy:verificar` para conferir o pacote e simular a publicação sem enviar arquivos. A simulação funciona antes da contratação. A publicação e a migração remota exigem o identificador do banco real. Para voltar à prévia local depois, rode `npm run build`.
3. Na conta do colégio, crie o banco D1 `portal-gecep` e o bucket privado R2 `portal-gecep-arquivos`. Informe o `database_id` do banco em `env.producao.d1_databases` no `wrangler.jsonc`. Confira se o identificador do limite de login está livre nessa conta.
4. Configure os [segredos do Worker](https://developers.cloudflare.com/workers/configuration/secrets/) em produção. Use `ADMIN_LOGIN` em minúsculas, `ADMIN_PASSWORD` com 12 a 200 caracteres e uma nova `SESSION_SECRET` aleatória. Trocar a chave encerra as sessões. A senha inicial só cria o primeiro acesso em um banco novo.
5. Com o Wrangler autenticado na conta correta, aplique `npm run db:migrate:remote` antes de `npm run deploy`. Se o banco já tiver dados, faça backup antes da migração. Confira o domínio HTTPS, os logins, as publicações e os PDFs antes de divulgar o endereço.

O banco e os arquivos locais ficam fora da publicação. Uma base nova de produção começa sem integrantes de exemplo e sem lançamentos financeiros de demonstração. Nunca copie as credenciais locais para a hospedagem.

### Conferência da gestão

- Transfira apenas os dados revisados. Confira os integrantes de 2027, as autorizações de uso das fotos, o Estatuto vigente, o Regimento e os dois calendários escolares antes da abertura
- Cadastre os três titulares da aprovação de senha no painel. Cada um deve ativar a própria conta
- Confira em uma janela sem login se arquivos privados, contatos internos e rascunhos continuam restritos
- Mantenha uma cópia protegida do banco e outra dos arquivos. Teste a restauração em ambiente separado, inclusive a abertura dos anexos
- Confira login, saída, sugestões, envio de imagens e leitura de documentos pelo endereço definitivo. Acompanhe erros e consumo no painel da hospedagem

A hospedagem guarda a versão já preparada em `cargas_iniciais`. Ao criar uma nova migração, atualize `ultimaMigracao` em `db/inicializar.ts` e execute os testes. Se só a carga inicial mudar, altere o final de `versaoPreparada`. Enquanto a última migração não for aplicada, o portal publicado mostra um aviso de preparação e não altera o banco.

## Funções do site

- **Início:** apresentação do grêmio, atalhos, notícias em destaque e próximos eventos
- **O GECEP e gestão:** história, objetivos, organização e integrantes do grêmio
- **CRT e representantes:** explicação da representação estudantil e consulta dos representantes de turma
- **Notícias:** publicações com foto, descrição da imagem, crédito, fonte e texto completo, com busca e arquivo por ano
- **Projetos:** apresentação das iniciativas estudantis e seus estados de andamento
- **Calendário:** agenda com links para notícias, projetos, eventos e jogos existentes, calendário escolar anual ou semestral e calculadora de faltas em aulas
- **Cantina:** merenda por semana, data e turno e cardápios da APMF, GECEP e robótica
- **Eventos:** consulta de atividades, datas e programações publicadas, com Projetos no submenu
- **Interclasses:** campeonatos, participantes, fases, chaves, partidas, placares e resultados
- **Reuniões e atas:** pautas, registros, presenças, votações e documentos publicados pela gestão
- **Turmas:** cadastro e busca de turmas, vínculo opcional com salas por turno, dias da semana e horário, com confirmação de conflitos, arquivo anual e exclusão de rascunhos
- **Mapa do colégio:** pesquisa de salas, espaços, turmas e atividades com filtros de turno e tipo
- **Transparência:** receitas, despesas, categorias e comprovantes, com totais separados por ano e consulta do histórico
- **Estatuto e documentos:** acesso à última versão das normas e aos arquivos publicados do grêmio
- **Sugestões:** envio de ideias, demandas, propostas e relatos com protocolo, apenas em `/sugestoes`
- **Contato:** atalhos para atendimento presencial, Instagram, canal do WhatsApp e sugestões; os três destinos externos são editáveis no painel
- **Gerenciamento de cargos:** no submenu Administração, o acesso geral escolhe quais menus cada cargo pode consultar ou editar, sempre revisando e confirmando a própria senha. A restauração mostra os acessos padrão antes de confirmar. Administração, presidente e vice-presidente têm acessos protegidos; a seção Administração nunca é concedida a outros cargos
- **Acessibilidade:** A+ amplia levemente os textos em um único nível; A restaura o tamanho normal
- **Painel da gestão:** cadastro, edição e publicação de conteúdos, administração de mensagens, eventos, interclasses, reuniões, representantes, mapa e envio de arquivos

## Uso básico

Acesse `/painel` e informe o login e a senha do seu cargo. Para o painel completo, marque **Acesso geral** e use uma senha geral. O login do acesso geral principal vem de `ADMIN_LOGIN` (inicialmente `admin`) e só muda na configuração do servidor. Na primeira entrada, `ADMIN_PASSWORD` cria a senha desse acesso; depois, os outros logins e todas as senhas são administrados no banco pelo menu **Registro de senhas**. Esse menu permite até duas senhas por cargo e três gerais, sempre com revisão e confirmação da senha de quem está conectado. Trocar ou revogar uma senha encerra suas sessões anteriores, e a última senha geral não pode ser revogada. A senha inicial não volta a funcionar depois de trocada no painel. Cadastre ou edite os itens nas áreas do painel e use a opção de publicação para disponibilizá-los aos estudantes. Logins aceitam apenas letras minúsculas, incluindo acentos. Senhas novas têm de 12 a 200 caracteres e aceitam números, pontos e símbolos, sem espaços nem underline. Rascunhos e informações internas ficam na área administrativa. Para cadastrar um representante, publique primeiro uma turma ativa no menu **Turmas**. O nível, a série e o turno do representante são preenchidos a partir dessa turma. Cadastre as salas em **Mapa e ensalamento** e escolha a sala no cadastro da turma. Também é possível vincular uma turma já publicada ao cadastrar uma sala; os dois vínculos são opcionais. Arquivar uma turma libera a sala e preserva o histórico. Só turmas que nunca foram publicadas podem ser excluídas.

Nos formulários, a opção de preservar identidade pede confirmação e desativa nome, turma e contato. Esses dados não acompanham o envio anônimo, e a gestão não poderá responder diretamente. Evite incluir dados pessoais no texto da mensagem.

Sugestões têm o limite de três envios por hora em cada navegador. No login, cinco erros exigem uma espera de 15 minutos. Mais cinco erros bloqueiam o navegador por 24 horas. Uma entrada correta reinicia esse contador. Em produção há também uma proteção de 12 tentativas por minuto para o mesmo login.

Para trocar a senha geral, cada titular de **Presidente**, **Vice-presidente** e **Primeiro-secretário** precisa ativar sua senha pessoal. Entregue a senha provisória em mãos e só ao próprio titular. Ela serve apenas para entrar e criar a senha pessoal; o restante do painel abre depois disso. Em **Senha do administrador**, o administrador solicita a troca e os três titulares aprovam separadamente. Quem fez o pedido pode definir a nova senha após os três votos, dentro de sete dias. Uma recusa encerra o pedido.

O ano inicial acompanha o calendário. Use o seletor de ano para consultar o histórico ou preparar 2027 e os próximos períodos. Eventos, reuniões e interclasses também aceitam datas e edições futuras. Informe as datas de início e fim dos mandatos; representantes encerrados ou futuros não aparecem como atuais. Na virada do ano, as turmas antigas vão para o histórico. Cadastre as novas no ano corrente.

Em **Calendário → Agenda do GECEP**, publique datas com título, descrição, modalidade e página relacionada. Há também um atalho em Notícias. Em **Calendário escolar e faltas**, abra o ano e a modalidade, selecione dias ou um intervalo, aplique a marcação e salve. Os calendários de 2026 já estão cadastrados; anos novos começam vazios. Conselhos podem ocorrer com ou sem aulas. A calculadora usa 6 aulas por dia e tem um botão discreto para alterar essa quantidade; seus resultados são estimativas e não substituem a frequência oficial.

Use **Cantina** para cadastrar pratos e produtos por setor, período e turno. Em **Páginas e módulos**, ligue ou desligue Calendário, Cantina e seus quatro setores. Desligar preserva os registros e bloqueia a consulta pública, inclusive pelo endereço direto. Os novos menus também participam do gerenciamento de permissões por cargo.

No painel, **Documentos → Arquivos** guarda PDFs, imagens, documentos, planilhas e apresentações privados até serem vinculados a uma publicação. Use **Escolher da biblioteca** nos editores ou continue enviando arquivos diretamente. Em **Estatuto e Regimento**, apenas PDFs são aceitos; **Salvar versão** atualiza os links e o leitor do Estatuto. A aba **Publicações** mantém o catálogo público.

Notícias podem ter um botão para uma página publicada do portal e outro para um site externo, com confirmação de saída. Os filtros anuais começam recolhidos em **Ano: ano atual**; clique para consultar outro período.

O painel de Notícias abre nos destaques em vigor. As abas Ativas, Rascunhos e Arquivadas têm busca, ano e paginação. Novos destaques pedem uma data final. Salvar registro pede confirmação para publicar. Salvar em rascunho guarda uma versão ainda não publicada. Só o rascunho pode ser excluído. Após a publicação, use Arquivar para retirar a notícia do portal e preservar o histórico.

As permissões seguem as atribuições do Estatuto de outubro de 2026 e são conferidas no servidor. Use **Área responsável** nas notícias, projetos, eventos, reuniões e documentos para direcionar a edição à diretoria certa. A opção **Colégio e comunidade escolar** identifica assuntos do CEP que afetam os estudantes, mesmo quando não são ações diretas do grêmio. Comunicação acompanha as publicações de todas as áreas. Tesouraria edita as contas; Conselho Fiscal consulta sem alterar os lançamentos. Apoios e representantes têm consulta às publicações. As duas vagas do Conselho Fiscal por turno podem identificar o efetivo e o suplente. Senhas são mostradas uma única vez ao criar ou trocar; não ficam disponíveis para consulta posterior.

No acesso geral, o grupo **Administração** reúne **Gerenciamento de cargos**, **Registro de senhas**, **Histórico de acessos** e **Senha do administrador**. O histórico registra cada login correto, com nome, cargo, data e horário do Paraná. Abra uma entrada para consultar as alterações concluídas naquela sessão, com frases como “Representante cadastrado”. As ações são registradas no servidor, sem guardar senhas ou os formulários completos. Consultas e tentativas recusadas não aparecem como alterações realizadas. Os registros começam com a ativação do recurso; é necessário entrar novamente para iniciar uma sessão com histórico.
