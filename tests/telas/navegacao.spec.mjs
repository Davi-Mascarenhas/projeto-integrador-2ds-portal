import { abrir, abrirSecao, comoGeral, criarCampeonato, expect, test, unico } from "./apoio/portal.mjs";

const menu = (page) => page.getByRole("navigation", { name: "Navegação principal" });

test("os submenus abrem com ponteiro, foco e clique e fecham com Escape", async ({ page }) => {
  await abrir(page, "/");
  for (const [nome, itens] of [
    ["Eventos", ["Visão geral", "Eventos internos", "Interclasses", "Reuniões e atas", "Projetos"]],
    ["Representação", ["Representantes", "Assembleias"]],
    ["Mais", ["Mapa do Colégio"]],
  ]) {
    const botao = menu(page).getByRole("button", { name: new RegExp(`submenu ${nome}$`) });
    const link = menu(page).getByRole("link", { name: nome, exact: true });
    const subitem = (item) => menu(page).getByRole("link", { name: item, exact: true });
    await expect(botao).toHaveAttribute("aria-expanded", "false");

    // aberto só pelo ponteiro também fecha com escape
    await link.hover();
    await expect(botao).toHaveAttribute("aria-expanded", "true");
    for (const item of itens) await expect(subitem(item)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(botao).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("heading", { level: 1 }).first().hover();

    await link.focus();
    await expect(botao).toHaveAttribute("aria-expanded", "true");
    await subitem(itens[0]).focus();
    await page.keyboard.press("Escape");
    await expect(botao).toHaveAttribute("aria-expanded", "false");
    await expect(botao).toBeFocused();
    await botao.press("Enter");
    await expect(botao).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(`[id="${await botao.getAttribute("aria-controls")}"]`)).toBeVisible();
    await botao.press("Enter");
    await expect(botao).toHaveAttribute("aria-expanded", "false");
    await botao.blur();
  }
  await menu(page).getByRole("link", { name: "Mais", exact: true }).hover();
  await menu(page).getByRole("link", { name: "Mapa do Colégio", exact: true }).click();
  await expect(page).toHaveURL(/\/mapa-do-colegio$/);
  await expect(page).toHaveTitle("Mapa do Colégio | GECEP");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mapa do Colégio");
});

test.describe("no celular", () => {
  test.use({ viewport: { width: 375, height: 720 }, hasTouch: true });

  test("o menu abre pelo botão, fecha com Escape e devolve o foco", async ({ page }) => {
    await abrir(page, "/");
    const noticias = menu(page).getByRole("link", { name: "Notícias", exact: true });
    await expect(noticias).toBeHidden();
    await page.getByRole("button", { name: "Abrir menu" }).tap();
    await expect(noticias).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(noticias).toBeHidden();
    await expect(page.getByRole("button", { name: "Abrir menu" })).toBeFocused();
    await page.getByRole("button", { name: "Abrir menu" }).tap();
    await noticias.tap();
    await expect(page).toHaveURL(/\/noticias$/);
  });
});

test("o texto maior aumenta a página em 12,5%, continua ligado sem oscilar e volta ao normal", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__fonteAntesHidratacao = null;
    window.__textoMaiorVisto = false;
    window.__textoMaiorOscilou = false;
    const registrar = () => {
      const raiz = document.documentElement;
      if (!raiz) return;
      const ativo = raiz.classList.contains("texto-maior");
      if (ativo) window.__textoMaiorVisto = true;
      else if (window.__textoMaiorVisto) window.__textoMaiorOscilou = true;
    };
    const observador = new MutationObserver(registrar);
    observador.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    document.addEventListener("DOMContentLoaded", () => {
      registrar();
      window.__fonteAntesHidratacao = getComputedStyle(document.documentElement).fontSize;
    });
  });
  await abrir(page, "/");
  const tamanho = () => page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  expect(await tamanho()).toBe("16px");
  await page.getByRole("button", { name: "Aumentar o texto" }).click();
  expect(await tamanho()).toBe("18px");

  // recarrega e confirma que a classe já chega ligada e nunca sai durante a abertura
  await page.reload();
  await expect(page.getByRole("button", { name: "Aumentar o texto" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await page.evaluate(() => window.__fonteAntesHidratacao)).toBe("18px");
  expect(await tamanho()).toBe("18px");
  expect(await page.evaluate(() => ({
    visto: window.__textoMaiorVisto,
    oscilou: window.__textoMaiorOscilou,
  }))).toEqual({ visto: true, oscilou: false });

  await page.getByRole("button", { name: "Diminuir o texto para o tamanho normal" }).click();
  expect(await tamanho()).toBe("16px");
  await page.reload();
  expect(await tamanho()).toBe("16px");
});

test("o erro de login mantém o login digitado e Acesso geral sem expor o login na URL nem a senha", async ({
  page,
}) => {
  await abrir(page, "/login");
  const cartao = page.getByRole("main");
  const campoLogin = cartao.getByLabel("Login");
  const campoSenha = cartao.getByLabel("Senha de acesso");
  const acessoGeral = cartao.getByRole("checkbox", { name: "Acesso geral" });
  await expect(campoLogin).toBeEnabled();
  await campoLogin.fill("usuarioteste");
  await campoSenha.fill("SenhaErradaTela99!");
  await acessoGeral.check();
  await cartao.getByRole("button", { name: "Entrar" }).click();

  await expect(page).toHaveURL(/\/login\?erro=1/);
  expect(page.url()).not.toContain("usuarioteste");
  expect(page.url()).not.toContain("SenhaErradaTela99");
  await expect(campoLogin).toHaveValue("usuarioteste");
  await expect(campoSenha).toHaveValue("");
  await expect(acessoGeral).toBeChecked();
  await expect(cartao.locator(".erro-login")).toBeFocused();
});

for (const [rota, secoes, botao, nome] of [
  [
    "/eventos/internos",
    ["Acontecendo agora", "Próximos eventos", "Eventos recentes"],
    "Procurar outro evento",
    "eventos",
  ],
  [
    "/eventos/interclasses",
    [
      "Interclasses acontecendo agora",
      "Próximos interclasses",
      "Últimos resultados",
      "Campeonatos encerrados",
    ],
    "Procurar campeonato",
    "interclasses",
  ],
  [
    "/eventos/reunioes",
    ["Últimas reuniões", "Próximas reuniões", "Reuniões internas do GECEP"],
    "Procurar reunião ou ata",
    "reunioes",
  ],
])
  test(`${rota} mostra as publicações antes da busca, que só abre no botão`, async ({ page }) => {
    const limites = new Set();
    page.on("request", (pedido) => {
      const url = new URL(pedido.url());
      if (url.pathname === `/api/${nome}` && url.searchParams.has("limite"))
        limites.add(url.searchParams.get("limite"));
    });
    await abrir(page, rota);
    const titulos = page.getByRole("main").getByRole("heading", { level: 2 });
    const procurar = page.getByRole("button", { name: botao });
    const alturas = [];
    for (const secao of secoes) {
      const titulo = titulos.filter({ hasText: secao }).first();
      await expect(titulo).toBeVisible();
      alturas.push((await titulo.boundingBox()).y);
    }
    expect(alturas).toEqual([...alturas].sort((a, b) => a - b));
    expect((await procurar.boundingBox()).y).toBeGreaterThan(alturas.at(-1));
    const filtros = page.getByRole("form", { name: /^Filtros de/ });
    await expect(procurar).toHaveAttribute("aria-expanded", "false");
    await expect(filtros).toHaveCount(0);
    await procurar.click();
    await expect(filtros).toBeVisible();
    await expect(page.getByRole("button", { name: "Ocultar filtros" })).toHaveAttribute("aria-expanded", "true");
    // as seções da abertura pedem poucos registros
    expect(limites).toContain("3");
  });

test.describe("no painel", () => {
  test.use(comoGeral);

  test("no celular a seção escolhida sobe até o título sem mudar o foco", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 720 });
    await abrir(page, "/painel");
    const secoes = page.getByRole("navigation", { name: "Seções do painel" }).getByRole("button");
    for (const nome of await secoes.allTextContents()) {
      await abrirSecao(page, nome);
      const botao = secoes.filter({ hasText: new RegExp(`^${nome}$`) });
      const titulo = page.locator(".conteudo-painel").getByRole("heading", { level: 1 }).first();
      await expect(titulo, nome).toBeInViewport();
      await expect(botao, nome).toBeFocused();
      // escolher de novo a mesma seção também leva ao título
      await page.evaluate(() => window.scrollTo(0, 0));
      await botao.click();
      await expect(titulo, nome).toBeInViewport();
    }
  });

  test("no computador só a área de senhas leva a página até o conteúdo", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await abrir(page, "/painel");
    // deixa o botão à vista antes para só contar a rolagem feita pela página
    await page.getByRole("button", { name: "Turmas", exact: true }).scrollIntoViewIfNeeded();
    const antes = await page.evaluate(() => window.scrollY);
    await abrirSecao(page, "Turmas");
    expect(await page.evaluate(() => window.scrollY)).toBe(antes);
    await abrirSecao(page, "Senha do administrador");
    await expect
      .poll(() =>
        page.locator(".conteudo-painel").evaluate((item) => Math.abs(item.getBoundingClientRect().top)),
      )
      .toBeLessThan(2);
  });

  test("as posições da chave continuam grandes o bastante para o toque", async ({ page, api }) => {
    const nome = unico("Interclasse grande");
    await criarCampeonato(api, nome, { equipes: 16 });
    await page.setViewportSize({ width: 375, height: 720 });
    await abrir(page, "/painel");
    await abrirSecao(page, "Interclasses e campeonatos");
    await page
      .getByRole("article")
      .filter({ hasText: nome })
      .getByRole("button", { name: "Chave e jogos" })
      .click();
    const posicoes = page.getByRole("button", { name: /^Selecionar .*, posição [AB], jogo/ });
    await expect(posicoes).toHaveCount(16);
    for (const posicao of await posicoes.all())
      expect((await posicao.boundingBox()).height).toBeGreaterThanOrEqual(24);
  });
});
