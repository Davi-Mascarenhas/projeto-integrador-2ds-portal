import {
  abrir,
  abrirSecao,
  ano,
  botaoJogo,
  comoGeral,
  criarCampeonato,
  criarNoticia,
  criarTurma,
  expect,
  test,
  unico,
} from "./apoio/portal.mjs";

test.describe("no painel", () => {
  test.use(comoGeral);

  test("o arquivo anual devolve o foco a quem abriu ou ao título da seção", async ({ page, api }) => {
    await criarTurma(api, { ativo: false, publicado: false });
    await abrir(page, "/painel");
    await abrirSecao(page, "Turmas");
    const origem = page.getByRole("button", { name: "Ver turmas arquivadas" });
    const janela = page.getByRole("dialog", { name: "Turmas arquivadas" });
    for (const fechar of [
      () => janela.getByRole("button", { name: "Fechar arquivo" }).click(),
      () => page.keyboard.press("Escape"),
    ]) {
      await origem.click();
      await expect(janela.getByRole("heading", { level: 2 })).toBeFocused();
      await fechar();
      await expect(janela).toHaveCount(0);
      await expect(origem).toBeFocused();
    }
    // se o botão some da tela o foco não pode cair no começo da página
    const botao = await origem.elementHandle();
    await origem.click();
    await botao.evaluate((item) => (item.style.display = "none"));
    await janela.getByRole("button", { name: "Fechar arquivo" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Turmas" })).toBeFocused();
  });

  test("a preparação da próxima gestão devolve o foco ao cancelar", async ({ page }) => {
    await abrir(page, "/painel");
    await abrirSecao(page, "Equipe");
    await page.getByRole("button", { name: "+ Novo integrante" }).click();
    await page.getByText("Preparar próxima gestão").click();
    const origem = page.getByRole("button", { name: `Publicar para a gestão de ${ano + 1}` });
    const janela = page.getByRole("dialog", { name: `Preparar gestão de ${ano + 1}` });
    for (const fechar of [
      () => janela.getByRole("button", { name: "Cancelar" }).click(),
      () => page.keyboard.press("Escape"),
    ]) {
      await origem.click();
      await expect(janela.getByLabel("Senha da Administração geral")).toBeFocused();
      await fechar();
      await expect(janela).toHaveCount(0);
      await expect(origem).toBeFocused();
    }
    const botao = await origem.elementHandle();
    await origem.click();
    await botao.evaluate((item) => (item.style.display = "none"));
    await janela.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Equipe" })).toBeFocused();
  });

  test("a confirmação de publicar devolve o foco ao botão de salvar", async ({ page, api }) => {
    const titulo = unico("Rascunho para publicar");
    await criarNoticia(api, titulo, { publicado: false });
    await abrir(page, "/painel");
    await abrirSecao(page, "Notícias");
    await page.getByRole("button", { name: "Rascunhos" }).click();
    await page
      .getByRole("article")
      .filter({ hasText: titulo })
      .getByRole("button", { name: "Editar" })
      .click();
    const publicar = page.getByRole("button", { name: "Salvar e publicar" });
    await publicar.click();
    const janela = page.getByRole("dialog", { name: "Publicar no portal?" });
    await expect(janela.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(janela).toHaveCount(0);
    await expect(publicar).toBeFocused();
  });

  test("a explicação da caixa continua aberta com o ponteiro sobre ela", async ({ page }) => {
    await abrir(page, "/painel");
    await abrirSecao(page, "Projetos");
    await page.getByRole("button", { name: "+ Novo projeto" }).click();
    const caixa = page.getByRole("checkbox", { name: "Publicar este registro no portal" });
    const icone = page.getByRole("button", { name: "Explicar: Publicar este registro no portal" });
    const dica = page.getByRole("tooltip");
    await icone.hover();
    await expect(dica).toBeVisible();
    await dica.hover();
    // passa do prazo em que a dica some quando o ponteiro sai
    await page.evaluate(() => new Promise((resolver) => setTimeout(resolver, 400)));
    await expect(dica).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dica).toHaveCount(0);
    await expect(caixa).toBeChecked();
  });
});

test.describe("jogo do interclasse", () => {
  const placar = [2, 1];
  const janela = (page) => page.getByRole("dialog", { name: "Detalhes do jogo" });

  test("o nome do botão traz situação, placar, vencedor e data", async ({ page, api }) => {
    const campeonato = await criarCampeonato(api, unico("Interclasse lido"), { resultado: placar });
    const jogo = botaoJogo(page, campeonato, placar);
    await abrir(page, `/eventos/interclasses/${campeonato.slug}`);
    await expect(jogo).toHaveAccessibleName(
      /JOGO \d+ Encerrad[ao] .* 2 ?, vencedor .* 1 .*Data a definir.*Abrir detalhes/,
    );
  });

  test("fechar devolve o foco e o voltar do navegador fecha só a janela", async ({ page, api }) => {
    const campeonato = await criarCampeonato(api, unico("Interclasse aberto"), { resultado: placar });
    const jogo = botaoJogo(page, campeonato, placar);
    const endereco = `/eventos/interclasses/${campeonato.slug}`;
    await abrir(page, "/eventos/interclasses");
    await abrir(page, endereco);
    for (const fechar of [
      () => janela(page).getByRole("button", { name: "Fechar detalhes do jogo" }).click(),
      () => page.keyboard.press("Escape"),
      () => page.evaluate(() => window.history.back()),
    ]) {
      await jogo.click();
      await expect(janela(page)).toBeVisible();
      await fechar();
      await expect(janela(page)).toHaveCount(0);
      await expect(jogo).toBeFocused();
      await expect(page).toHaveURL(new RegExp(`${endereco}$`));
    }
    // nenhuma das aberturas deixou um passo a mais no histórico
    await page.goBack();
    await expect(page).toHaveURL(/\/eventos\/interclasses$/);
  });

  test("a página completa e o recarregar não deixam passo sobrando no histórico", async ({ page, api }) => {
    const campeonato = await criarCampeonato(api, unico("Interclasse completo"), { resultado: placar });
    const jogo = botaoJogo(page, campeonato, placar);
    const endereco = `/eventos/interclasses/${campeonato.slug}`;
    await abrir(page, "/eventos/interclasses");
    await abrir(page, endereco);
    await jogo.click();
    await janela(page).getByRole("link", { name: /Abrir página completa/ }).click();
    await expect(page).toHaveURL(/\/jogos\//);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${endereco}$`));

    await jogo.click();
    await expect(janela(page)).toBeVisible();
    await page.reload();
    await expect(jogo).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.modalJogoGecep))).toBe(false);
    await expect(janela(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/eventos\/interclasses$/);
  });
});
