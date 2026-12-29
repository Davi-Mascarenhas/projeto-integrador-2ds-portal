import {
  abrir,
  abrirSecao,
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
  test,
  unico,
} from "./apoio/portal.mjs";

// um endereço longo é o que mais empurra a página para o lado
const enderecoLongo = `https://exemplo.com/${"endereco-muito-longo-".repeat(8)}`;
const rotas = [
  "/",
  "/noticias",
  "/o-gecep",
  "/gestao",
  "/estatuto",
  "/crt",
  "/representantes",
  "/calendario",
  "/eventos",
  "/eventos/internos",
  "/eventos/interclasses",
  "/eventos/reunioes",
  "/projetos",
  "/transparencia",
  "/sugestoes",
  "/contato",
  "/documentos",
  "/mapa-do-colegio",
  "/cantina",
  "/privacidade",
  "/login",
];

// abre a mesma página nos dois tamanhos e confere tudo de uma vez
async function conferirPagina(page, rota) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrir(page, rota);
  await assentar(page);
  await conferirAxe(page, rota);
  await page.setViewportSize({ width: 320, height: 720 });
  await conferirLargura(page, rota);
  await conferirAxe(page, `${rota} em 320 px`);
  await page.getByRole("button", { name: "Aumentar o texto" }).click();
  await conferirLargura(page, `${rota} com texto maior`);
}

for (const rota of rotas)
  test(`${rota} abre sem barreiras e cabe em 320 px`, async ({ page }) => {
    await conferirPagina(page, rota);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });

test("os detalhes publicados abrem sem barreiras e cabem em 320 px", async ({ page, api }) => {
  test.slow();
  const noticia = await criarNoticia(api, unico("Notícia longa"), { texto: enderecoLongo });
  const reuniao = await criarReuniao(api, unico("Reunião longa"), { pauta: enderecoLongo });
  const campeonato = await criarCampeonato(api, unico("Interclasse longo"), { resultado: [2, 1] });
  const interclasse = `/eventos/interclasses/${campeonato.slug}`;
  for (const rota of [
    `/noticias/${noticia.id}`,
    `/eventos/reunioes/${reuniao.slug}`,
    interclasse,
    `${interclasse}?guia=jogos`,
    `${interclasse}/jogos/${campeonato.jogo.id}`,
  ])
    await conferirPagina(page, rota);

  // a janela do jogo também cabe
  await abrir(page, interclasse);
  await botaoJogo(page, campeonato, [2, 1]).click();
  await expect(page.getByRole("dialog", { name: "Detalhes do jogo" })).toBeVisible();
  await assentar(page);
  await conferirLargura(page, "janela do jogo");
  await conferirAxe(page, "janela do jogo");
});

test("a tabela da transparência recebe foco e nome só quando rola", async ({ page, api }) => {
  const { titulo } = await criarMovimento(api, { descricao: unico("Compra de material") });
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrir(page, "/transparencia");
  const area = page.getByRole("region", { name: /^Movimentações financeiras de/ });
  await expect(page.getByRole("cell", { name: titulo })).toBeVisible();
  await expect(area).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(area).toBeVisible();
  await area.focus();
  await expect(area).toBeFocused();
  await conferirAxe(page, "tabela em 320 px");
});

for (const [conta, sessao] of [
  ["geral", comoGeral],
  ["de consulta", comoConsulta],
])
  test.describe(`painel com a conta ${conta}`, () => {
    test.use(sessao);

    test("todas as seções abrem sem barreiras e cabem em 320 px", async ({ page, api }) => {
      test.setTimeout(120_000);
      await criarNoticia(api, unico(`Notícia com endereço ${enderecoLongo.slice(0, 60)}`));
      await criarMovimento(api);
      await criarCampeonato(api, unico("Interclasse do painel"));
      await criarReuniao(api, unico("Reunião do painel"));
      await abrir(page, "/painel");
      const secoes = await page
        .getByRole("navigation", { name: "Seções do painel" })
        .getByRole("button")
        .allTextContents();
      for (const secao of secoes) {
        await page.setViewportSize({ width: 1280, height: 800 });
        await abrirSecao(page, secao);
        await expect(page.locator(".conteudo-painel h1"), secao).toHaveCount(1);
        await conferirAxe(page, secao);
        await page.setViewportSize({ width: 320, height: 720 });
        await conferirLargura(page, secao);
      }
    });
  });

test.describe("formulários do painel", () => {
  test.use(comoGeral);

  test("os cadastros abertos não têm barreiras e cabem em 320 px", async ({ page }) => {
    test.setTimeout(120_000);
    await abrir(page, "/painel");
    for (const [secao, botao] of [
      ["Notícias", "+ Novo notícia"],
      ["Projetos", "+ Novo projeto"],
      ["Equipe", "+ Novo integrante"],
      ["Transparência", "+ Nova movimentação"],
      ["Eventos internos", /^\+ Novo evento/],
      ["Interclasses e campeonatos", "+ Novo campeonato"],
      ["Reuniões, atas e presenças", /^\+ Nova reunião/],
      ["Turmas", "+ Cadastrar turma"],
    ]) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await abrirSecao(page, secao);
      await page.getByRole("button", { name: botao }).click();
      await conferirAxe(page, `cadastro em ${secao}`);
      await page.setViewportSize({ width: 320, height: 720 });
      await conferirLargura(page, `cadastro em ${secao}`);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await abrirSecao(page, "Calendário");
    await page.getByRole("button", { name: "Calendário escolar e faltas" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Calendário escolar" })).toBeVisible();
    await conferirAxe(page, "calendário escolar");
  });
});
