import { entrarGeral } from "./apoio/contas.mjs";
import {
  abrir,
  abrirSecao,
  ano,
  assentar,
  botaoJogo,
  comoConsulta,
  comoGeral,
  conferirAxe,
  conferirLargura,
  criarCampeonato,
  criarMovimento,
  criarNoticia,
  criarReuniao,
  expect,
  lerCampeonato,
  test,
  unico,
} from "./apoio/portal.mjs";

const conteudo = (page) => page.locator(".conteudo-painel");
const registro = (page, titulo) =>
  conteudo(page)
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: titulo, exact: true }) });

// preenche uma notícia nova sem enviar
async function escreverNoticia(page, titulo) {
  await abrirSecao(page, "Notícias");
  await page.getByRole("button", { name: "+ Nova notícia" }).click();
  await page.getByRole("textbox", { name: "Título", exact: true }).fill(titulo);
  await page.getByLabel("Data de publicação").fill(`${ano}-02-03`);
  await page.getByLabel("Categoria").fill("Teste");
  await page.getByLabel("Resumo").fill("Texto que não pode se perder.");
}

async function confirmar(page, janela, botao) {
  await page.getByRole("dialog", { name: janela }).getByRole("button", { name: botao, exact: true }).click();
}

// aba usada pela pessoa que consulta as notícias
const abaNoticias = (page, nome) =>
  page.getByRole("group", { name: "Consultar notícias" }).getByRole("button", { name: nome });

test.describe("sessão encerrada", () => {
  test("o aviso abre no meio da edição e nada do que foi digitado se perde", async ({ outroContexto }) => {
    const conta = await entrarGeral();
    const contexto = await outroContexto({ storageState: await conta.storageState() });
    const page = await contexto.newPage();
    const titulo = unico("Notícia da sessão");
    await abrir(page, "/painel");
    await escreverNoticia(page, titulo);
    // a sessão termina em outra aba
    expect((await conta.post("/api/logout", { maxRedirects: 0 })).status()).toBe(303);
    await page.getByRole("button", { name: "Salvar em rascunho" }).click();

    const aviso = page.getByRole("dialog", { name: "Sua sessão terminou" });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole("link")).toHaveAttribute("target", "_blank");
    await aviso.getByRole("button", { name: "Fechar aviso" }).click();
    await expect(aviso).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Título", exact: true })).toHaveValue(titulo);
    await expect(page.getByLabel("Resumo")).toHaveValue("Texto que não pode se perder.");

    // depois de entrar de novo a mesma tela salva
    const nova = await entrarGeral();
    await contexto.addCookies((await nova.storageState()).cookies);
    await page.getByRole("button", { name: "Salvar em rascunho" }).click();
    await abaNoticias(page, "Rascunhos").click();
    await expect(registro(page, titulo)).toBeVisible();
    await Promise.all([conta.dispose(), nova.dispose()]);
  });
});

test.describe("conta geral", () => {
  test.use(comoGeral);

  for (const { secao, rota, criar, campo, novo } of [
    {
      secao: "Reuniões, atas e presenças",
      rota: "/api/reunioes",
      criar: criarReuniao,
      campo: "Título",
      novo: "+ Nova reunião",
    },
    {
      secao: "Interclasses e campeonatos",
      rota: "/api/interclasses",
      criar: criarCampeonato,
      campo: "Nome do campeonato",
      novo: "+ Novo campeonato",
    },
  ])
    test(`${secao}: a resposta atrasada não troca o que foi aberto por último`, async ({ page, api }) => {
      const [antes, depois] = [unico("Aberto antes"), unico("Aberto depois")];
      const { id } = await criar(api, antes);
      await criar(api, depois);
      const abrirRegistro = async (titulo) => {
        const item = registro(page, titulo);
        const chave = item.getByRole("button", { name: "Chave e jogos" });
        await ((await chave.count()) ? chave : item.getByRole("button", { name: "Editar" })).click();
      };
      const texto = page.getByRole("textbox", { name: campo }).first();
      const primeira = page.getByRole("button", { name: /^1 ?Campeonato$/ });
      // segura a primeira consulta até a segunda tela estar em uso
      const atrasar = async () => {
        let soltar;
        const espera = new Promise((resolver) => (soltar = resolver));
        await page.route(`**${rota}/${id}?todos=1`, async (pedido) => {
          await espera;
          await pedido.continue();
        });
        return async () => {
          const chegou = page.waitForResponse(`**${rota}/${id}?todos=1`);
          soltar();
          await (await chegou).finished();
          // dá tempo para a tela tratar a resposta
          await page.evaluate(() => new Promise((resolver) => setTimeout(resolver, 300)));
          await page.unroute(`**${rota}/${id}?todos=1`);
        };
      };
      await abrir(page, "/painel");
      await abrirSecao(page, secao);

      let liberar = await atrasar();
      await abrirRegistro(antes);
      await abrirRegistro(depois);
      if (rota === "/api/interclasses") await primeira.click();
      await expect(texto).toHaveValue(depois);
      await texto.fill(`${depois} mudado`);
      await liberar();
      await expect(texto).toHaveValue(`${depois} mudado`);

      // um cadastro novo também vale como a última abertura
      await page.getByRole("button", { name: /^(Fechar|Cancelar)$/ }).first().click();
      await confirmar(page, "Alterações não salvas", "Descartar e continuar");
      liberar = await atrasar();
      await abrirRegistro(antes);
      await page.getByRole("button", { name: novo }).click();
      await texto.fill("Cadastro novo");
      await liberar();
      await expect(texto).toHaveValue("Cadastro novo");

      // depois de fechar, a resposta atrasada não reabre o formulário
      await page.getByRole("button", { name: /^(Fechar|Cancelar)$/ }).first().click();
      await confirmar(page, "Alterações não salvas", "Descartar e continuar");
      liberar = await atrasar();
      await abrirRegistro(antes);
      await page.getByRole("button", { name: novo }).click();
      await page.getByRole("button", { name: /^(Fechar|Cancelar)$/ }).first().click();
      await liberar();
      await expect(registro(page, antes)).toBeVisible();
      await expect(texto).toBeHidden();
    });

  test("o erro ao salvar recebe o foco e mantém o texto digitado", async ({ page }) => {
    const titulo = unico("Notícia com falha");
    await abrir(page, "/painel");
    await escreverNoticia(page, titulo);
    let falhar = true;
    await page.route("**/api/conteudo", (rota) =>
      falhar && rota.request().method() === "POST"
        ? rota.fulfill({ status: 503, json: { erro: "O portal está fora do ar neste momento." } })
        : rota.continue(),
    );
    await page.getByRole("button", { name: "Salvar em rascunho" }).click();
    const erro = page.getByRole("alert").filter({ hasText: "O portal está fora do ar neste momento." });
    await expect(erro).toBeVisible();
    await expect(erro).toBeFocused();
    await expect(erro).toBeInViewport();
    await expect(page.getByRole("textbox", { name: "Título", exact: true })).toHaveValue(titulo);
    await expect(page.getByLabel("Data de publicação")).toHaveValue(`${ano}-02-03`);
    await expect(page.getByLabel("Resumo")).toHaveValue("Texto que não pode se perder.");

    falhar = false;
    await page.getByRole("button", { name: "Salvar em rascunho" }).click();
    await abaNoticias(page, "Rascunhos").click();
    await expect(registro(page, titulo)).toBeVisible();
  });

  test("o registro com link do portal aceita mudar os outros campos", async ({ page, api }) => {
    const titulo = unico("Projeto com link");
    await api("POST", "/api/conteudo", {
      tipo: "projetos",
      publicado: false,
      dados: { ano, titulo, categoria: "Teste", estado: "Planejado", texto: "Texto", link: "/projetos" },
    });
    await abrir(page, "/painel");
    await abrirSecao(page, "Projetos");
    const editar = registro(page, titulo).getByRole("button", { name: "Editar", exact: true });
    await editar.click();
    const campo = page.getByRole("textbox", { name: "Título", exact: true });
    await expect(campo).toHaveAttribute("maxlength", "180");
    await page.getByLabel("Categoria").fill("Cultura");
    await page.locator("form").filter({ has: campo }).locator('button[type="submit"]').click();
    await editar.click();
    await expect(page.getByLabel("Categoria")).toHaveValue("Cultura");
    await expect(page.getByLabel("Link para mais informações")).toHaveValue("/projetos");
  });

  test("o endereço errado mostra o nome do campo e mantém o que foi digitado", async ({ page }) => {
    await abrir(page, "/painel");
    await escreverNoticia(page, unico("Notícia com endereço"));
    const link = page.getByLabel("Fonte ou publicação relacionada");
    await link.fill("www.exemplo.com");
    await page.getByRole("button", { name: "Salvar em rascunho" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Fonte ou publicação relacionada" }),
    ).toContainText("https://");
    await expect(link).toHaveValue("www.exemplo.com");
  });

  test("o erro antigo some ao trocar de seção", async ({ page }) => {
    await abrir(page, "/painel");
    await escreverNoticia(page, unico("Notícia abandonada"));
    await page.route("**/api/conteudo", (rota) =>
      rota.request().method() === "POST"
        ? rota.fulfill({ status: 503, json: { erro: "O portal está fora do ar neste momento." } })
        : rota.continue(),
    );
    await page.getByRole("button", { name: "Salvar em rascunho" }).click();
    const erro = page.getByText("O portal está fora do ar neste momento.");
    await expect(erro).toBeVisible();
    await page.getByRole("button", { name: "Projetos", exact: true }).click();
    await confirmar(page, "Alterações não salvas", "Descartar e continuar");
    await expect(page.getByRole("heading", { level: 1, name: "Projetos" })).toBeVisible();
    await expect(erro).toHaveCount(0);
  });

  test("abrir a área de senhas também pergunta antes de descartar a edição", async ({ page }) => {
    const titulo = unico("Notícia em edição");
    await abrir(page, "/painel");
    await escreverNoticia(page, titulo);
    const campo = page.getByRole("textbox", { name: "Título", exact: true });
    for (const secao of ["Senha do administrador", "Registro de senhas"]) {
      await page.getByRole("button", { name: secao, exact: true }).click();
      await confirmar(page, "Alterações não salvas", "Continuar editando");
      await expect(campo).toHaveValue(titulo);
    }
  });

  test("a notícia passa de rascunho a publicada e depois só pode ser arquivada", async ({
    page,
    outroContexto,
  }) => {
    const titulo = unico("Notícia do ciclo");
    const visitante = await (await outroContexto({ storageState: { cookies: [], origins: [] } })).newPage();
    const publica = async () => {
      await abrir(visitante, `/noticias?busca=${encodeURIComponent(titulo)}`);
      return visitante.getByRole("main").getByRole("heading", { name: titulo });
    };
    await abrir(page, "/painel");
    await escreverNoticia(page, titulo);
    await page.getByRole("button", { name: "Salvar em rascunho" }).click();
    await abaNoticias(page, "Rascunhos").click();
    const item = registro(page, titulo);
    await expect(item.getByText("Rascunho", { exact: true })).toBeVisible();
    await expect(item.getByRole("button", { name: "Excluir rascunho" })).toBeVisible();
    await expect(await publica()).toHaveCount(0);

    // cancelar a publicação deixa tudo como estava
    await item.getByRole("button", { name: "Editar" }).click();
    await page.getByRole("button", { name: "Salvar e publicar" }).click();
    await confirmar(page, "Publicar no portal?", "Cancelar");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(await publica()).toHaveCount(0);

    await page.getByRole("button", { name: "Salvar e publicar" }).click();
    await confirmar(page, "Publicar no portal?", "Publicar");
    await confirmar(page, "Publicação confirmada", "OK, continuar");
    await abaNoticias(page, "Ver notícias ativas").click();
    await expect(item.getByText("Publicada", { exact: true })).toBeVisible();
    await expect(item.getByRole("button", { name: /Excluir/ })).toHaveCount(0);
    await expect(await publica()).toBeVisible();

    await item.getByRole("button", { name: "Arquivar" }).click();
    await confirmar(page, "Arquivar notícia?", "Cancelar");
    await expect(item.getByText("Publicada", { exact: true })).toBeVisible();
    await item.getByRole("button", { name: "Arquivar" }).click();
    await confirmar(page, "Arquivar notícia?", "Arquivar");
    await expect(item).toHaveCount(0);
    await abaNoticias(page, "Arquivadas").click();
    await expect(item.getByText("Arquivada", { exact: true })).toBeVisible();
    await expect(item.getByRole("button", { name: /Excluir/ })).toHaveCount(0);
    await expect(await publica()).toHaveCount(0);
  });

  test("cancelar o descarte mantém a edição e confirmar volta para a lista", async ({ page }) => {
    const titulo = unico("Notícia sem salvar");
    await abrir(page, "/painel");
    await escreverNoticia(page, titulo);
    const campo = page.getByRole("textbox", { name: "Título", exact: true });
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
    await confirmar(page, "Descartar alterações?", "Continuar editando");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(campo).toHaveValue(titulo);
    await expect(page.getByRole("button", { name: "Cancelar", exact: true })).toBeFocused();

    // trocar de seção também pergunta antes
    await page.getByRole("button", { name: "Projetos", exact: true }).click();
    await confirmar(page, "Alterações não salvas", "Continuar editando");
    await expect(campo).toHaveValue(titulo);
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
    await confirmar(page, "Descartar alterações?", "Descartar alterações");
    await expect(campo).toHaveCount(0);
    await expect(page.getByRole("button", { name: "+ Nova notícia" })).toBeVisible();
  });

  test("a correção do placar pede o motivo, avisa sobre a final e chega ao público", async ({
    page,
    api,
  }) => {
    const nome = unico("Interclasse corrigido");
    const campeonato = await criarCampeonato(api, nome, { resultado: [2, 1] });
    const final = async () =>
      (await lerCampeonato(api, campeonato.id)).partidas.find(
        (item) => item.id === campeonato.jogo.proximaPartidaId,
      );
    const antes = await final();
    await abrir(page, "/painel");
    await abrirSecao(page, "Interclasses e campeonatos");
    await registro(page, nome).getByRole("button", { name: "Atualizar interclasse" }).click();
    await botaoJogo(page, campeonato, [2, 1]).click();

    const janela = page.getByRole("dialog", {
      name: `${campeonato.equipeA} × ${campeonato.equipeB}`,
    });
    const placares = janela.getByRole("spinbutton", { name: /^Placar de/ });
    await expect(placares.nth(0)).toHaveValue("2");
    await placares.nth(0).fill("1");
    await placares.nth(1).fill("3");
    const vencedor = janela.getByLabel("Vencedor");
    await expect(vencedor).toHaveValue(String(campeonato.jogo.participanteBId));

    // sem o motivo o envio não sai da tela
    await janela.getByRole("button", { name: "Enviar" }).click();
    const motivo = janela.getByRole("textbox", { name: "Motivo da correção" });
    await expect(motivo).toBeFocused();
    expect((await final()).participanteAId).toBe(antes.participanteAId);

    await motivo.fill("A súmula foi lida ao contrário.");
    await janela.getByRole("button", { name: "Enviar" }).click();
    await confirmar(page, "Publicar no portal?", "Publicar");
    await confirmar(page, "Revisar jogos seguintes?", "Confirmar correção");
    await confirmar(page, "Atualização publicada!", "OK, continuar");

    const lado = campeonato.jogo.proximaPosicao === "a" ? "participanteAId" : "participanteBId";
    expect((await final())[lado]).toBe(campeonato.jogo.participanteBId);
    await abrir(page, `/eventos/interclasses/${campeonato.slug}`);
    await expect(botaoJogo(page, campeonato, [1, 3])).toBeVisible();
  });

  test("a falha que chega depois da troca de seção cita o registro", async ({ page, api }) => {
    const { titulo } = await criarMovimento(api);
    let liberar;
    let recebido;
    const chegou = new Promise((resolver) => (recebido = resolver));
    await page.route("**/api/conteudo", async (rota) => {
      if (rota.request().method() !== "PUT") return rota.continue();
      recebido();
      await new Promise((resolver) => (liberar = resolver));
      await rota.fulfill({ status: 503, json: { erro: "Tente mais tarde." } });
    });
    await abrir(page, "/painel");
    await abrirSecao(page, "Transparência");
    await registro(page, titulo).getByRole("button", { name: "Arquivar" }).click();
    await confirmar(page, "Arquivar registro?", "Arquivar");
    await chegou;
    await abrirSecao(page, "Projetos");
    liberar();
    const aviso = page.getByRole("alert").filter({ hasText: `Não foi possível arquivar “${titulo}”` });
    await expect(aviso).toBeVisible();
    await abrirSecao(page, "Notícias");
    await expect(aviso).toHaveCount(0);
  });

  test("a exclusão que falha depois da troca de seção cita o registro", async ({ page, api }) => {
    const titulo = unico("Projeto em rascunho");
    await api("POST", "/api/conteudo", {
      tipo: "projetos",
      publicado: false,
      dados: { titulo, ano, categoria: "Teste", estado: "Planejado", texto: "Projeto fictício." },
    });
    let liberar;
    let recebido;
    const chegou = new Promise((resolver) => (recebido = resolver));
    await page.route("**/api/conteudo?id=*", async (rota) => {
      if (rota.request().method() !== "DELETE") return rota.continue();
      recebido();
      await new Promise((resolver) => (liberar = resolver));
      await rota.fulfill({ status: 503, json: { erro: "Tente mais tarde." } });
    });
    await abrir(page, "/painel");
    await abrirSecao(page, "Projetos");
    await registro(page, titulo).getByRole("button", { name: "Excluir rascunho" }).click();
    await confirmar(page, "Excluir registro?", "Excluir");
    await chegou;
    await abrirSecao(page, "Notícias");
    liberar();
    await expect(
      page.getByRole("alert").filter({ hasText: `Não foi possível excluir “${titulo}”` }),
    ).toBeVisible();
  });

  test("a falha da lista continua à vista ao trocar de aba em Documentos", async ({ page }) => {
    await page.route("**/api/conteudo?tipo=documentos&todos=1", (rota) =>
      rota.fulfill({ status: 503, json: { erro: "A lista não abriu." } }),
    );
    await abrir(page, "/painel");
    const abas = page.getByRole("group", { name: "Áreas de documentos" });
    const falha = conteudo(page).getByText("A lista não abriu.");
    await abrirSecao(page, "Documentos");
    await abas.getByRole("button", { name: "Publicações" }).click();
    await expect(falha).toBeVisible();
    await abas.getByRole("button", { name: "Arquivos" }).click();
    await expect(falha).toHaveCount(0);
    await abas.getByRole("button", { name: "Publicações" }).click();
    await expect(falha).toBeVisible();
    await abrirSecao(page, "Projetos");
    await expect(falha).toHaveCount(0);
  });

  for (const [tela, viewport] of [
    ["375 px", { width: 375, height: 720 }],
    ["tamanho comum", null],
  ])
    test(`a ação sem confirmação aparece em conferência em ${tela}`, async ({ page }) => {
      if (viewport) await page.setViewportSize(viewport);
      await page.route("**/api/historico-acessos?id=*", async (rota) => {
        const resposta = await rota.fetch();
        const dados = await resposta.json();
        const acao = { criadoEm: `${ano}-02-03 15:00:00`, situacao: "concluida" };
        await rota.fulfill({
          json: {
            ...dados,
            total: 4,
            totalPaginas: 1,
            acoes: [
              { ...acao, id: 1, resumo: "Projeto “Horta” criado" },
              { ...acao, id: 2, resumo: "Projeto “Horta”: tentativa de edição", situacao: "pendente" },
              { ...acao, id: 3, resumo: "Projeto: tentativa de cadastro", situacao: "andamento" },
            ],
          },
        });
      });
      await abrir(page, "/painel");
      await abrirSecao(page, "Histórico de acessos");
      await conteudo(page).locator(".entrada-historico").first().click();
      const acoes = conteudo(page).locator(".acoes-entrada li");
      await expect(acoes).toHaveCount(3);
      await expect(conteudo(page).locator(".entrada-historico").first()).toContainText(
        "4 ações registradas",
      );
      await expect(acoes.nth(0)).not.toContainText(/conferência|andamento/i);
      const pendente = acoes.nth(1);
      await expect(pendente.getByText("Em conferência", { exact: true })).toBeVisible();
      await expect(pendente).toContainText("Confira o registro antes de repetir");
      await expect(acoes.nth(2).getByText("Em andamento", { exact: true })).toBeVisible();
      await expect(acoes.nth(2)).not.toContainText("Confira o registro");
      await conferirLargura(page, "histórico");
      await conferirAxe(page, "histórico");
    });

  test("a reunião só abre para edição com o detalhe carregado", async ({ page, api }) => {
    const titulo = unico("Reunião com falha");
    const reuniao = await criarReuniao(api, titulo);
    let falhar = true;
    await page.route(`**/api/reunioes/${reuniao.id}?todos=1`, (rota) =>
      falhar ? rota.fulfill({ status: 503, json: { erro: "A reunião não abriu." } }) : rota.continue(),
    );
    await abrir(page, "/painel");
    await abrirSecao(page, "Reuniões, atas e presenças");
    const editar = registro(page, titulo).getByRole("button", { name: "Editar", exact: true });
    await editar.click();
    await expect(page.getByRole("alert").filter({ hasText: "A reunião não abriu." })).toBeVisible();
    await expect(editar).toBeVisible();
    falhar = false;
    await editar.click();
    await expect(page.getByRole("textbox", { name: "Título" }).first()).toHaveValue(titulo);
  });

  for (const [saida, acionar] of [
    ["o link", (page) => page.getByRole("link", { name: "Página inicial do GECEP", exact: true }).click()],
    ["o botão de sair", (page) => page.getByRole("button", { name: "Sair do painel" }).click()],
    // o endereço não muda ao voltar porque o painel segura a saída
    ["o voltar do navegador", (page) => page.evaluate(() => window.history.back())],
  ])
    test(`${saida} continua funcionando com um envio sem resposta`, async ({ page }) => {
      // a saída verdadeira encerraria a conta usada pelos outros testes
      await page.route("**/api/logout", (rota) =>
        rota.fulfill({ status: 303, headers: { location: "/" } }),
      );
      await abrir(page, "/");
      await abrir(page, "/painel");
      await escreverNoticia(page, unico("Notícia sem resposta"));
      const pedido = page.waitForRequest((item) => item.method() === "POST");
      await page.route("**/api/conteudo", () => {});
      await page.getByRole("button", { name: "Salvar em rascunho" }).click();
      await pedido;
      const janela = "O envio ainda não terminou";
      await acionar(page);
      await confirmar(page, janela, "Continuar aqui");
      await expect(page).toHaveURL(/\/painel$/);
      await acionar(page);
      await confirmar(page, janela, "Sair mesmo assim");
      await expect(page).toHaveURL(/\/$/);
    });
});

test.describe("cargo só de consulta", () => {
  test.use(comoConsulta);

  test("consulta todas as seções sem nenhum botão de alterar", async ({ page, api }) => {
    const titulo = unico("Notícia para consulta");
    await criarNoticia(api, titulo);
    await criarCampeonato(api, unico("Interclasse para consulta"));
    await criarReuniao(api, unico("Reunião para consulta"));
    await abrir(page, "/painel");
    const menu = page.getByRole("navigation", { name: "Seções do painel" });
    const secoes = await menu.getByRole("button").allTextContents();
    expect(secoes.length).toBeGreaterThan(12);
    for (const restrita of ["Gerenciamento de cargos", "Registro de senhas", "Histórico de acessos"])
      expect(secoes).not.toContain(restrita);
    const alterar =
      /^(\+|editar|excluir|arquivar|publicar|salvar|enviar|cadastrar|adicionar|restaurar|remover|atualizar interclasse|chave e jogos)/i;
    for (const secao of secoes) {
      await abrirSecao(page, secao);
      await expect(conteudo(page).getByRole("heading", { level: 1 }), secao).toBeVisible();
      await expect(conteudo(page).getByRole("button", { name: alterar }), secao).toHaveCount(0);
      await expect(conteudo(page).locator("input[type=file]"), secao).toHaveCount(0);
    }
    // a consulta continua abrindo o conteúdo
    await abrirSecao(page, "Notícias");
    await page.getByRole("searchbox", { name: "Buscar registro" }).fill(titulo);
    await page.getByRole("button", { name: "Buscar", exact: true }).last().click();
    await registro(page, titulo).getByRole("button", { name: "Consultar detalhes" }).click();
    await expect(conteudo(page).getByText(`Resumo de ${titulo}`).last()).toBeVisible();
    await assentar(page);
  });
});
