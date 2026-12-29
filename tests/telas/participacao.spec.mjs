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

test("chave de envio é mantida ao tentar de novo, troca ao editar ou reiniciar e não fica salva no navegador", async ({
  page,
}) => {
  const titulo = unico("Envio com chave");
  const chaves = [];
  let falhar = true;

  await page.route("**/api/mensagens", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const corpo = route.request().postDataJSON();
    chaves.push(corpo.chaveEnvio);
    if (falhar) {
      falhar = false;
      return route.abort("failed");
    }
    return route.continue();
  });

  await abrir(page, "/sugestoes");
  const formulario = page.getByRole("main");
  await formulario.getByLabel("Nome", { exact: true }).fill("Estudante do reenvio");
  await formulario.getByLabel("Turma", { exact: true }).fill("2º DS");
  await formulario.getByLabel("Tipo de participação").selectOption("Sugestão");
  await formulario.getByLabel("Título da mensagem").fill(titulo);
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Texto inicial para testar reenvio.");

  // primeira tentativa falha por queda de rede e mantém texto + mesma chave ao tentar de novo
  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  await expect(formulario.getByRole("alert")).toContainText(
    /Não foi possível confirmar se sua mensagem chegou/,
  );
  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  await expect(page.getByRole("status").getByText(/GECEP-\d{4}-\d+/).first()).toBeVisible();

  expect(chaves.length).toBe(2);
  expect(chaves[0]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(chaves[1]).toBe(chaves[0]);

  // depois do envio a chave não permanece guardada no navegador
  const armazenado = await page.evaluate(() =>
    JSON.stringify({
      ls: Object.entries(localStorage),
      ss: Object.entries(sessionStorage),
      cookie: document.cookie,
      href: location.href,
    }),
  );
  expect(armazenado).not.toContain(chaves[0]);

  // ao editar o texto depois de uma falha a tela gera uma nova chave
  falhar = true;
  await formulario.getByLabel("Nome", { exact: true }).fill("Estudante do reenvio");
  await formulario.getByLabel("Turma", { exact: true }).fill("2º DS");
  await formulario.getByLabel("Tipo de participação").selectOption("Sugestão");
  await formulario.getByLabel("Título da mensagem").fill(titulo);
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Texto inicial para testar reenvio.");
  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  await expect(formulario.getByRole("alert")).toContainText(
    /Não foi possível confirmar se sua mensagem chegou/,
  );

  // nova participação mesmo com texto igual já começou com chave nova
  expect(chaves[2]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(chaves[2]).not.toBe(chaves[0]);

  // mudar o texto antes de reenviar gera outra chave
  await formulario.getByLabel("Mensagem", { exact: true }).fill("Texto alterado antes de tentar novamente.");
  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  await expect(page.getByRole("status").getByText(/GECEP-\d{4}-\d+/).first()).toBeVisible();

  expect(chaves.length).toBe(4);
  expect(chaves[3]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  expect(chaves[3]).not.toBe(chaves[2]);
});

test("tela que perde a resposta tenta de novo, mostra o mesmo protocolo e a mensagem aparece uma vez no painel", async ({
  page,
  outroContexto,
}) => {
  const titulo = unico("Reenvio após queda");
  const chaves = [];
  let protocoloGravado = "";
  let simularPerda = true;

  await page.route("**/api/mensagens", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const corpo = route.request().postDataJSON();
    chaves.push(corpo.chaveEnvio);
    if (simularPerda) {
      simularPerda = false;
      // o servidor grava a mensagem de verdade, mas a resposta se perde antes de chegar à tela
      const respostaReal = await route.fetch();
      expect(respostaReal.status()).toBe(201);
      protocoloGravado = (await respostaReal.json()).protocolo;
      return route.abort("failed");
    }
    return route.continue();
  });

  await abrir(page, "/sugestoes");
  const formulario = page.getByRole("main");
  await formulario.getByLabel("Nome", { exact: true }).fill("Estudante Queda");
  await formulario.getByLabel("Turma", { exact: true }).fill("3º B");
  await formulario.getByLabel("Tipo de participação").selectOption("Sugestão");
  await formulario.getByLabel("Título da mensagem").fill(titulo);
  const textoMensagem = "Mensagem enviada antes de a resposta se perder no caminho.";
  await formulario.getByLabel("Mensagem", { exact: true }).fill(textoMensagem);

  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  await expect(formulario.getByRole("alert")).toContainText(
    /Não foi possível confirmar se sua mensagem chegou/,
  );
  expect(protocoloGravado).toMatch(/^GECEP-\d{4}-\d{5,}$/);

  // digitar uma letra e apagar de volta mantém a assinatura, a chave e o mesmo protocolo
  await formulario.getByLabel("Mensagem", { exact: true }).fill(`${textoMensagem}x`);
  await formulario.getByLabel("Mensagem", { exact: true }).fill(textoMensagem);

  // ao tentar de novo com o mesmo texto, devolve exatamente o mesmo protocolo já gravado
  await formulario.getByRole("button", { name: "Enviar participação" }).click();
  await expect(page.getByRole("status").getByText(protocoloGravado).first()).toBeVisible();
  expect(chaves).toHaveLength(2);
  expect(chaves[1]).toBe(chaves[0]);

  // no painel a mensagem repetida aparece uma única vez e sem a chave de envio
  const contextoPainel = await outroContexto(comoGeral);
  const paginaPainel = await contextoPainel.newPage();
  await abrir(paginaPainel, "/painel");
  await paginaPainel.getByRole("button", { name: "Mensagens recebidas", exact: true }).click();
  await expect(
    paginaPainel.getByRole("heading", { level: 1, name: "Mensagens recebidas" }),
  ).toBeVisible();
  await paginaPainel.getByLabel("Buscar por protocolo").fill(protocoloGravado);
  await paginaPainel.getByRole("button", { name: "Pesquisar" }).click();
  await expect(paginaPainel.locator(".lista-mensagens-painel article")).toHaveCount(1);
  await expect(paginaPainel.getByText(titulo)).toHaveCount(1);
  await expect(paginaPainel.locator("body")).not.toContainText(chaves[0]);
  await paginaPainel.close();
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
