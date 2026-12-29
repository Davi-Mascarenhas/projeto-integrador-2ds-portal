import { abrir, comoGeral, expect, test, unico } from "./apoio/portal.mjs";

const identidade = /minha identidade seja preservada/;

test("o envio anônimo sai sem nome, turma ou contato e mostra o protocolo", async ({ page, api }) => {
  const titulo = unico("Sugestão anônima");
  await abrir(page, "/sugestoes");
  const formulario = page.getByRole("main");
  await formulario.getByLabel("Nome", { exact: true }).fill("Pessoa Fictícia");
  await formulario.getByLabel("Turma", { exact: true }).fill("2º DS");
  await formulario.getByLabel("Tipo de participação").selectOption("Sugestão");
  await formulario.getByLabel("Título da mensagem").fill(titulo);
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Conteúdo fictício do envio anônimo.");
  await formulario.getByLabel(/^Tipo de contato/).selectOption("email");
  await formulario.getByLabel(/^Meio de contato/).fill("pessoa@exemplo.com");

  // voltar não liga o anonimato
  const opcao = page.getByRole("checkbox", { name: identidade });
  const janela = page.getByRole("dialog", { name: "Enviar sem se identificar?" });
  await opcao.click();
  await janela.getByRole("button", { name: "Voltar e me identificar" }).click();
  await expect(janela).toBeHidden();
  await expect(opcao).not.toBeChecked();
  await expect(opcao).toBeFocused();
  await expect(formulario.getByLabel("Nome", { exact: true })).toHaveValue("Pessoa Fictícia");

  await opcao.click();
  await janela.getByRole("button", { name: "Sim, preservar minha identidade" }).click();
  await expect(opcao).toBeChecked();
  await expect(formulario.getByLabel("Nome", { exact: true })).toBeDisabled();
  await expect(formulario.getByLabel("Turma", { exact: true })).toBeDisabled();
  await expect(formulario.getByLabel(/^Meio de contato/)).toBeDisabled();

  const envio = page.waitForRequest((item) => item.method() === "POST" && item.url().endsWith("/api/mensagens"));
  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  expect((await envio).postDataJSON()).toMatchObject({
    anonimo: true,
    nome: "",
    turma: "",
    contato: "",
    tipoContato: "",
    titulo,
  });
  const confirmacao = page.getByRole("status").getByText(/GECEP-\d{4}-\d+/).first();
  await expect(confirmacao).toBeVisible();
  const protocolo = (await page.getByRole("status").allTextContents()).join(" ").match(/GECEP-\d{4}-\d+/)[0];
  await expect
    .poll(() => page.evaluate(() => document.activeElement.textContent))
    .toContain(protocolo);

  const { mensagens } = await api("GET", `/api/mensagens?busca=${protocolo}`);
  expect(mensagens.find((item) => item.protocolo === protocolo)).toMatchObject({
    titulo,
    anonimo: true,
    nome: "",
    turma: "",
    contato: "",
  });
});

test("avisa antes de sair por link, busca do topo, voltar ou recarregar com texto e nunca salva o relato", async ({
  page,
}) => {
  const avisoSaida = page.getByRole("dialog", { name: "Sair sem enviar a participação?" });
  const continuar = avisoSaida.getByRole("button", { name: "Continuar no formulário" });
  const sair = avisoSaida.getByRole("button", { name: "Sair sem enviar" });
  const linkContato = page.getByRole("contentinfo").getByRole("link", { name: "Fale com o GECEP" });
  const buscaTopo = page.getByRole("banner").getByRole("searchbox", { name: "Buscar nas notícias" });

  // 1. formulário vazio: link interno, busca do topo e voltar saem sem aviso
  await abrir(page, "/contato");
  await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Participe", exact: true }).click();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/contato$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await linkContato.click();
  await expect(page).toHaveURL(/\/contato$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await buscaTopo.fill("esporte");
  await buscaTopo.press("Enter");
  await expect(page).toHaveURL(/\/noticias\?busca=esporte/);

  // 2. com texto digitado: nada do relato fica no navegador nem no endereço
  await abrir(page, "/contato");
  await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Participe", exact: true }).click();
  await expect(page).toHaveURL(/\/sugestoes$/);
  const formulario = page.getByRole("main");
  const titulo = unico("Relato com aviso");
  await formulario.getByLabel("Nome", { exact: true }).fill("Estudante Fictício");
  await formulario.getByLabel("Turma", { exact: true }).fill("2º DS");
  await formulario.getByLabel("Tipo de participação").selectOption("Sugestão");
  await formulario.getByLabel("Título da mensagem").fill(titulo);
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Texto confidencial para conferência.");
  await formulario.getByLabel(/^Tipo de contato/).selectOption("email");
  await formulario.getByLabel(/^Meio de contato/).fill("estudante@exemplo.com");

  const armazenado = await page.evaluate(() =>
    JSON.stringify({
      ls: Object.entries(localStorage),
      ss: Object.entries(sessionStorage),
      cookie: document.cookie,
      href: location.href,
    }),
  );
  expect(armazenado).not.toMatch(
    /Estudante Fictício|Texto confidencial|Relato com aviso|estudante@exemplo\.com/,
  );

  // 3. link interno abre o aviso; Escape cancela e devolve o foco; texto continua intacto
  await linkContato.click();
  await expect(avisoSaida).toBeVisible();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await page.keyboard.press("Escape");
  await expect(avisoSaida).toBeHidden();
  await expect(linkContato).toBeFocused();
  await expect(formulario.getByLabel("Mensagem", { exact: true })).toHaveValue(
    "Texto confidencial para conferência.",
  );

  // 4. busca do topo abre o mesmo aviso; continuar mantém tudo; confirmar segue para a busca
  await buscaTopo.fill("feira");
  await buscaTopo.press("Enter");
  await expect(avisoSaida).toBeVisible();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await continuar.click();
  await expect(avisoSaida).toBeHidden();
  await expect(formulario.getByLabel("Mensagem", { exact: true })).toHaveValue(
    "Texto confidencial para conferência.",
  );

  // 5. botão Voltar abre o mesmo aviso; continuar mantém o texto no formulário
  await page.evaluate(() => window.history.back());
  await expect(avisoSaida).toBeVisible();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await continuar.click();
  await expect(avisoSaida).toBeHidden();
  await expect(formulario.getByLabel("Mensagem", { exact: true })).toHaveValue(
    "Texto confidencial para conferência.",
  );

  // 6. recarregar dispara beforeunload; recusar mantém a página e o texto
  let avisouRecarga = false;
  const esperaDialogo = page.waitForEvent("dialog").then(async (dialogo) => {
    if (dialogo.type() === "beforeunload") avisouRecarga = true;
    await dialogo.dismiss();
  });
  await Promise.all([esperaDialogo, page.reload({ timeout: 2000 }).catch(() => {})]);
  expect(avisouRecarga).toBe(true);
  await expect(page).toHaveURL(/\/sugestoes$/);
  await expect(formulario.getByLabel("Mensagem", { exact: true })).toHaveValue(
    "Texto confidencial para conferência.",
  );

  // 7. confirmar saída pela busca do topo segue para a busca digitada sem passo sobrando no histórico
  await buscaTopo.fill("feira");
  await buscaTopo.press("Enter");
  await expect(avisoSaida).toBeVisible();
  await sair.click();
  await expect(page).toHaveURL(/\/noticias\?busca=feira/);
  await page.goBack();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/contato$/);

  // 8. confirmar saída pelo botão Voltar volta direto à página anterior sem passo sobrando
  await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Participe", exact: true }).click();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Rascunho temporário.");
  await page.evaluate(() => window.history.back());
  await expect(avisoSaida).toBeVisible();
  await sair.click();
  await expect(page).toHaveURL(/\/contato$/);

  // 9. apagar o texto remove a proteção sem deixar passo sobrando no histórico
  await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Participe", exact: true }).click();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Texto provisório");
  await formulario.getByLabel("Mensagem", { exact: true }).fill("");
  await page.goBack();
  await expect(page).toHaveURL(/\/contato$/);

  // 10. depois de enviar, sair por link interno ou voltar não avisa e não deixa passo sobrando
  await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Participe", exact: true }).click();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await formulario.getByLabel("Nome", { exact: true }).fill("Estudante Fictício");
  await formulario.getByLabel("Turma", { exact: true }).fill("2º DS");
  await formulario.getByLabel("Tipo de participação").selectOption("Sugestão");
  await formulario.getByLabel("Título da mensagem").fill(unico("Envio concluído"));
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Mensagem pronta para envio normal.");
  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  await expect(page.getByRole("status").getByText(/GECEP-\d{4}-\d+/).first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/contato$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/sugestoes$/);
  await linkContato.click();
  await expect(page).toHaveURL(/\/contato$/);
});

test.describe("na gestão", () => {
  test.use(comoGeral);

  test("a mensagem anônima aparece no painel sem dados pessoais", async ({ page, request }) => {
    const titulo = unico("Relato sem nome");
    const resposta = await request.post("/api/mensagens", {
      data: {
        anonimo: true,
        nome: "Pessoa Fictícia",
        assunto: "Sugestão",
        titulo,
        mensagem: "Conteúdo fictício do relato.",
      },
    });
    expect(resposta.status()).toBe(201);
    await abrir(page, "/painel");
    await page.getByRole("button", { name: "Mensagens recebidas", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Mensagens recebidas" })).toBeVisible();
    await expect(page.getByText(titulo).first()).toBeVisible();
    await expect(page.getByText("Pessoa Fictícia")).toHaveCount(0);
  });
});
