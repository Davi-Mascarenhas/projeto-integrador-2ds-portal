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
  const procurar = page.getByRole("searchbox", { name: "Buscar nas notícias" });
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
