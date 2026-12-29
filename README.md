# Portal do GECEP

Site do Grêmio Estudantil do Colégio Estadual do Paraná (GECEP). O portal reúne em um só lugar o que os estudantes precisam consultar e dá à gestão do grêmio um painel para publicar tudo sem mexer no código.

![Página inicial do portal, com o menu principal, a apresentação do grêmio e os atalhos para eventos, transparência, sugestões, notícias e documentos](docs/imagens/portal-inicio.webp)

## O que o portal oferece

**Para os estudantes e a comunidade**

- Notícias, projetos, eventos e agenda do grêmio, com consulta aos anos anteriores
- Calendário escolar anual e semestral, com calculadora de faltas
- Interclasses com chaves, jogos e resultados
- Reuniões, atas, documentos, Estatuto e prestação de contas
- Equipe do grêmio, representantes de turma, mapa das salas e cantina
- Envio de sugestões com protocolo, com a opção de preservar a identidade
- Contato e texto maior pelo botão **A+**

**Para a gestão**

- Painel com rascunho, publicação e arquivo
- Acessos separados por cargo, conferidos também no servidor
- Biblioteca de arquivos, mensagens recebidas e histórico das alterações
- Troca da senha geral com a aprovação de três titulares

## Como ele é

As capturas usam cadastros inventados.

| Chave de um interclasse | Transparência |
|---|---|
| ![Chave de um campeonato de futsal, com quartas de final, semifinais e final ligadas por linhas](docs/imagens/interclasse-chave.webp) | ![Portal da transparência com saldo, total de entradas, total de saídas e data da última atualização](docs/imagens/transparencia.webp) |

| Painel da gestão | Calendário no celular |
|---|---|
| ![Painel de notícias, com o menu lateral, as abas de destaques, ativas, rascunhos e arquivadas e os botões de editar e arquivar](docs/imagens/painel-noticias.webp) | <img src="docs/imagens/celular-calendario.webp" width="260" alt="Calendário escolar de outubro de 2026 na tela de um celular, com dias de aula, feriado e recesso em cores diferentes"> |

## Tecnologias

- [React 19](https://react.dev/) e [Next.js 16](https://nextjs.org/), executados com [vinext](https://www.npmjs.com/package/vinext) e [Vite 8](https://vite.dev/)
- TypeScript e Tailwind CSS 4
- [Cloudflare Workers](https://developers.cloudflare.com/workers/) para o servidor, D1 para o banco e R2 para os arquivos
- Drizzle para a estrutura do banco e as migrações
- Testes com o executor do Node.js, Playwright e axe

## Como rodar

Você precisa do Git e do Node.js indicado em `.nvmrc` (26.15.1). As linhas 22, a partir da 22.19, e 24 também são aceitas. Não é preciso ter conta na Cloudflare.

1. Baixe o projeto e instale as dependências:

```bash
git clone https://github.com/Davi-Mascarenhas/projeto-integrador-2ds-portal.git
cd projeto-integrador-2ds-portal
npm ci
```

2. Copie `.dev.vars.example` para um arquivo chamado `.dev.vars`:

```bash
cp .dev.vars.example .dev.vars
```

3. Gere uma chave aleatória:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

4. Abra `.dev.vars` e preencha os três campos:
   - `ADMIN_LOGIN`: login do acesso geral, só com letras minúsculas
   - `ADMIN_PASSWORD`: primeira senha, de 12 a 200 caracteres, sem espaços nem underline
   - `SESSION_SECRET`: a chave gerada no passo anterior
5. Inicie o portal:

```bash
npm run dev
```

6. Abra o endereço mostrado no terminal, normalmente `http://127.0.0.1:5173`. O painel fica em `/painel`. Marque **Acesso geral** para entrar com o login e a senha que você definiu

Para testar também em outros aparelhos da mesma rede (como um celular), inicie o servidor aberto para a rede local:

```bash
npm run dev -- --host 0.0.0.0
```

Abra o endereço `Network` mostrado no terminal (por exemplo, `http://192.168.x.x:5173`). Use essa opção apenas em redes confiáveis; no modo padrão (`npm run dev`), o servidor responde só neste computador.

O portal cria as tabelas e os dados iniciais no primeiro acesso. O banco e os arquivos locais ficam em `.wrangler/state`; preserve essa pasta para não perder os cadastros. `ADMIN_PASSWORD` só cria a primeira senha: depois, as senhas são trocadas no painel.

> O repositório é público. Nunca envie `.dev.vars`, `.wrangler`, cópias do banco ou dados de estudantes.

## Comandos principais

| Comando | Para que serve |
|---|---|
| `npm run dev` | Abre o portal para desenvolvimento (somente neste computador) |
| `npm run dev -- --host 0.0.0.0` | Abre o portal para desenvolvimento acessível pela rede local |
| `npm run build` | Compila o portal |
| `npm run start` | Abre a versão compilada em `http://127.0.0.1:3000` |
| `npm run lint` | Confere o estilo e os erros comuns do código |
| `npm run typecheck` | Confere os tipos |
| `npm test` | Compila e roda os testes automáticos |
| `npm run verificar` | Roda todas as conferências |
| `npm run db:copiar` | Faz uma cópia do banco local |
| `npm run db:migrate:local` | Guarda uma cópia e aplica as migrações no banco local |
| `npm run deploy:verificar` | Simula a publicação sem enviar nada |

O passo a passo de restauração, criação de migrações e publicação fica guardado com quem mantém o portal.

## Estrutura de pastas

| Pasta | O que tem |
|---|---|
| `app/` | Páginas, componentes, estilos, regras e rotas da API |
| `db/` | Estrutura do banco, preparo inicial e virada do ano |
| `drizzle/` | Migrações do banco |
| `worker/` | Entrada do servidor e proteções de cada pedido |
| `scripts/` | Comandos de cópia, restauração, migração e testes |
| `tests/` | Testes automáticos e testes de tela |
| `public/` | Imagens e ícones do site |
| `docs/` | Guia da gestão, imagens e licenças |

## Testes

Os testes usam bancos descartáveis e não tocam nos seus cadastros.

| Comando | O que confere |
|---|---|
| `npm test` | Regras, banco, permissões e páginas compiladas |
| `npm run test:local` | Portal aberto no servidor de desenvolvimento |
| `npm run test:start` | Portal aberto na versão compilada |
| `npm run test:telas` | Páginas e painel em um navegador, com acessibilidade |

Antes do primeiro teste de tela, instale o navegador com `npx playwright install chromium`. O `npm run verificar` reúne tudo isso, mais o lint, os tipos e a busca por falhas conhecidas nas dependências. O GitHub repete as conferências nos envios para `main` e nos pedidos de alteração.

## Publicação

O portal foi preparado para a Cloudflare, com ambientes de homologação e produção. A publicação depende da conta do colégio, do plano pago, do domínio e das autorizações de imagem, e o passo a passo completo fica guardado com quem mantém o portal.

## Guias

- [Guia da gestão](docs/guia-da-gestao.md): como usar o painel e o que conferir em janeiro
- [Licenças e imagens](docs/licencas.md): dependências, mídias e autorizações pendentes

## Origem e licença

O portal nasceu como um projeto integrador, feito para o GECEP.

O código usa a [licença MIT](LICENSE). Ela não dá direito de uso do brasão do colégio, do logotipo do grêmio nem das fotografias. A situação de cada imagem está em [docs/licencas.md](docs/licencas.md#origem-das-mídias-e-autorizações-pendentes).
