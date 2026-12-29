// a resposta em formato inesperado vira aviso e nunca uma lista vazia
import {
  abrir,
  abrirSecao,
  ano,
  assentar,
  comoGeral,
  criarCampeonato,
  criarReuniao,
  expect,
  test,
  unico,
} from "./apoio/portal.mjs";

const semConclusao = "Não foi possível concluir a operação. Tente novamente.";
const semConfirmacao =
  "Não foi possível confirmar se a alteração foi salva. Confira antes de tentar novamente.";
const conteudo = (page) => page.locator(".conteudo-painel");
const registro = (page, titulo) =>
  conteudo(page)
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: titulo, exact: true }) });
const aviso = (page, texto) => page.getByRole("alert").filter({ hasText: texto });

test.use(comoGeral);

for (const { secao, rota, vazia, criar } of [
  {
    secao: "Interclasses e campeonatos",
    rota: "/api/interclasses",
    vazia: /Nenhum campeonato/,
    criar: criarCampeonato,
  },
  {
    secao: "Reuniões, atas e presenças",
    rota: "/api/reunioes",
    vazia: /Nenhuma reunião/,
    criar: criarReuniao,
  },
])
  test(`${secao}: a resposta sem a lista mostra o erro e deixa tentar de novo`, async ({
    page,
    api,
  }) => {
    const titulo = unico("Registro da lista");
    await criar(api, titulo);
    let trocar = ({ paginacao }) => ({ registros: [], paginacao });
    await page.route(`**${rota}?todos=1&*`, async (pedido) => {
      const resposta = await pedido.fetch();
      await pedido.fulfill({ response: resposta, json: trocar(await resposta.json()) });
    });
    await abrir(page, "/painel");
    await abrirSecao(page, secao);
    const tentar = conteudo(page).getByRole("button", { name: "Tentar novamente" });
    await expect(aviso(page, semConclusao)).toBeVisible();
    await expect(conteudo(page).getByText(vazia)).toHaveCount(0);

    // um registro sem número também não abre a lista pela metade
    trocar = ({ itens, paginacao }) => ({
      itens: itens.map((item) => ({ ...item, id: String(item.id) })),
      paginacao,
    });
    await tentar.click();
    await assentar(page);
    await expect(aviso(page, semConclusao)).toBeVisible();
    await expect(registro(page, titulo)).toHaveCount(0);

    trocar = (dados) => dados;
    await tentar.click();
    await expect(registro(page, titulo)).toBeVisible();
    await expect(aviso(page, semConclusao)).toHaveCount(0);

    // a lista vazia de verdade continua sendo uma lista vazia
    trocar = () => ({ itens: [], paginacao: { pagina: 1, limite: 100, total: 0, totalPaginas: 0 } });
    await abrirSecao(page, "Projetos");
    await abrirSecao(page, secao);
    await expect(conteudo(page).getByText(vazia).first()).toBeVisible();
    await expect(aviso(page, semConclusao)).toHaveCount(0);
  });

test("o campeonato com jogo em formato inesperado não abre para edição", async ({ page, api }) => {
  const nome = unico("Interclasse trocado");
  const { id } = await criarCampeonato(api, nome);
  let trocar = (partida) => ({ ...partida, faseId: String(partida.faseId) });
  await page.route(`**/api/interclasses/${id}?todos=1`, async (pedido) => {
    const resposta = await pedido.fetch();
    const dados = await resposta.json();
    await pedido.fulfill({
      response: resposta,
      json: { ...dados, partidas: dados.partidas.map(trocar) },
    });
  });
  await abrir(page, "/painel");
  await abrirSecao(page, "Interclasses e campeonatos");
  const atualizar = registro(page, nome).getByRole("button", { name: "Atualizar interclasse" });
  await atualizar.click();
  await expect(aviso(page, semConclusao)).toBeVisible();
  await expect(atualizar).toBeVisible();
  trocar = (partida) => partida;
  await atualizar.click();
  await expect(page.getByRole("button", { name: /Abrir detalhes/ }).first()).toBeVisible();
});

test("a reunião gravada com resposta inesperada pede para conferir e não envia de novo", async ({
  page,
  api,
}) => {
  const titulo = unico("Reunião sem confirmação");
  let envios = 0;
  await page.route("**/api/reunioes", async (pedido) => {
    envios += 1;
    const resposta = await pedido.fetch();
    await pedido.fulfill({ response: resposta, json: { item: { titulo } } });
  });
  await abrir(page, "/painel");
  await abrirSecao(page, "Reuniões, atas e presenças");
  await page.getByRole("button", { name: "+ Nova reunião" }).click();
  const campo = page.getByRole("textbox", { name: "Título" }).first();
  await campo.fill(titulo);
  await page.getByLabel("Data", { exact: true }).fill(`${ano}-12-30`);
  await page.getByRole("button", { name: "Criar rascunho" }).click();
  await expect(aviso(page, semConfirmacao)).toBeVisible();
  await expect(campo).toHaveValue(titulo);
  await assentar(page);
  expect(envios).toBe(1);
  const { itens } = await api("GET", "/api/reunioes?todos=1");
  expect(itens.filter((item) => item.titulo === titulo)).toHaveLength(1);
});
