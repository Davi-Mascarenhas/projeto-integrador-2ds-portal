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
