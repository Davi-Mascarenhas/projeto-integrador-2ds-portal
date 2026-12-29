import { abrir, ano, comoGeral, criarNoticia, criarTurma, expect, test, unico } from "./apoio/portal.mjs";

async function escolherAno(page, valor) {
  await page.locator("summary").filter({ hasText: /^Ano:/ }).click();
  await page.getByLabel("Escolher ano").selectOption(valor);
}

test("o ano escolhido mostra só as notícias daquele ano", async ({ page, api }) => {
  const atual = unico("Notícia deste ano");
  const antiga = unico("Notícia do ano anterior");
  await criarNoticia(api, atual, { data: `${ano}-01-01` });
  await criarNoticia(api, antiga, { data: `${ano - 1}-12-31` });

  await abrir(page, "/noticias");
  const procurar = page.getByRole("main").getByRole("searchbox", { name: "Buscar nas notícias" });
  const cartao = (titulo) => page.getByRole("main").getByRole("heading", { name: titulo });
  await procurar.fill(atual);
  await expect(cartao(atual)).toBeVisible();

  await escolherAno(page, String(ano - 1));
  await expect(cartao(atual)).toHaveCount(0);
  await procurar.fill(antiga);
  await expect(cartao(antiga)).toBeVisible();

  await page.locator("summary").filter({ hasText: /^Ano:/ }).click();
  await page.getByRole("button", { name: "Próximo ano" }).click();
  await expect(page.locator("summary").filter({ hasText: `Ano: ${ano}` })).toBeFocused();
  await expect(cartao(antiga)).toHaveCount(0);
  await procurar.fill(atual);
  await expect(cartao(atual)).toBeVisible();
});

test("documento sem o campo de data não quebra a página e aparece em todos os anos", async ({ page, api }) => {
  const titulo = unico("Documento sem data");
  await api("POST", "/api/conteudo", {
    tipo: "documentos",
    publicado: true,
    dados: { titulo, categoria: "Atas", tipo: "PDF", texto: "Texto", link: "https://example.org/ata" },
  });
  await abrir(page, "/documentos");
  await escolherAno(page, "todos");
  await expect(page.getByRole("main").getByText(titulo)).toBeVisible();
});

test("ver mais notícias leva o foco à primeira notícia nova", async ({ page, api }) => {
  // um ano só deste teste mantém a quantidade conhecida
  const antigo = 1950;
  for (let indice = 0; indice < 13; indice += 1)
    await criarNoticia(api, unico("Notícia do acervo"), { data: `${antigo}-03-${10 + indice}` });
  await abrir(page, "/noticias");
  await escolherAno(page, String(antigo));
  const titulos = page.getByRole("main").getByRole("heading", { level: 2, name: /Notícia do acervo/ });
  await expect(titulos).toHaveCount(12);
  await page.getByRole("button", { name: "Ver mais notícias" }).click();
  await expect(titulos).toHaveCount(13);
  await expect(titulos.nth(12).getByRole("link")).toBeFocused();
});

test("a busca do cabeçalho já em Notícias atualiza campo, lista e contagem", async ({ page, api }) => {
  const primeira = unico("Busca topo primeira");
  const segunda = unico("Busca topo segunda");
  await criarNoticia(api, primeira, { data: `${ano}-02-01` });
  await criarNoticia(api, segunda, { data: `${ano}-02-02` });

  await abrir(page, "/noticias");
  const topo = page.getByRole("banner").getByRole("searchbox", { name: "Buscar nas notícias" });
  const pagina = page.getByRole("main").getByRole("searchbox", { name: "Buscar nas notícias" });
  const cartao = (titulo) => page.getByRole("main").getByRole("heading", { name: titulo });

  await topo.fill(primeira);
  await topo.press("Enter");
  await expect(pagina).toHaveValue(primeira);
  await expect.poll(() => new URL(page.url()).searchParams.get("busca")).toBe(primeira);
  await expect(cartao(primeira)).toBeVisible();
  await expect(cartao(segunda)).toHaveCount(0);
  await expect(page.getByText(`1 resultado(s) para “${primeira}”`)).toBeVisible();

  // digitar na página não cria uma entrada no histórico por letra
  const entradasAntes = await page.evaluate(() => window.history.length);
  await pagina.fill("");
  await pagina.pressSequentially(segunda);
  await expect(cartao(segunda)).toBeVisible();
  expect(await page.evaluate(() => window.history.length)).toBe(entradasAntes);

  // repetir o mesmo termo no topo volta a sincronizar campo, lista e contagem
  await topo.press("Enter");
  await expect(pagina).toHaveValue(primeira);
  await expect(cartao(primeira)).toBeVisible();
  await expect(cartao(segunda)).toHaveCount(0);

  // enviar o campo vazio no topo limpa o filtro e a URL
  await topo.fill("");
  await topo.press("Enter");
  await expect(pagina).toHaveValue("");
  await expect(page).toHaveURL(/\/noticias$/);
  await expect(cartao(primeira)).toBeVisible();
  await expect(cartao(segunda)).toBeVisible();

  // clicar em uma notícia antes do fim da pausa ainda grava a busca para o botão Voltar
  await pagina.fill(primeira);
  await cartao(primeira).getByRole("link").click();
  await expect(page).toHaveURL(/\/noticias\/\d+$/);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).searchParams.get("busca")).toBe(primeira);
  await expect(pagina).toHaveValue(primeira);
});

test("ano, busca e notícias abertas ficam no endereço e são restaurados ao voltar", async ({
  page,
  api,
}) => {
  const antigo = 1951;
  for (let indice = 0; indice < 14; indice += 1)
    await criarNoticia(api, unico("Acervo histórico"), { data: `${antigo}-04-${10 + indice}` });

  await abrir(page, "/noticias");
  await escolherAno(page, String(antigo));
  await expect(page).toHaveURL(new RegExp(`ano=${antigo}`));
  const titulos = page.getByRole("main").getByRole("heading", { level: 2, name: /Acervo histórico/ });
  await expect(titulos).toHaveCount(12);

  await page.goBack();
  await expect(page).toHaveURL(/\/noticias$/);
  await expect(titulos).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`ano=${antigo}`));
  await expect(titulos).toHaveCount(12);

  await page.getByRole("button", { name: "Ver mais notícias" }).click();
  await expect(titulos).toHaveCount(14);
  await expect(page).toHaveURL(new RegExp(`ano=${antigo}&pagina=2`));

  await titulos.nth(13).getByRole("link").click();
  await expect(page).toHaveURL(/\/noticias\/\d+$/);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`ano=${antigo}&pagina=2`));
  await expect(titulos).toHaveCount(14);
});

test.describe("no painel", () => {
  test.use(comoGeral);

  test("o arquivo de turmas separa os registros por ano", async ({ page, api }) => {
    const antiga = await criarTurma(api, { ano: ano - 1, nome: unico("Turma antiga") });
    const recente = await criarTurma(api, { ativo: false, publicado: false, nome: unico("Turma recente") });
    await abrir(page, "/painel");
    await page.getByRole("button", { name: "Turmas", exact: true }).click();
    await page.getByRole("button", { name: "Ver turmas arquivadas" }).click();
    const janela = page.getByRole("dialog", { name: "Turmas arquivadas" });
    const filtro = janela.getByRole("combobox", { name: "Ano" });
    const item = (turma) => janela.getByRole("button", { name: turma.nome });
    await filtro.selectOption("todos");
    await janela.getByRole("searchbox").fill("Turma antiga");
    await expect(item(antiga)).toBeVisible();
    await filtro.selectOption(String(ano));
    await expect(item(antiga)).toHaveCount(0);
    await janela.getByRole("searchbox").fill("Turma recente");
    await expect(item(recente)).toBeVisible();
    await filtro.selectOption(String(ano - 1));
    await expect(item(recente)).toHaveCount(0);
  });
});
