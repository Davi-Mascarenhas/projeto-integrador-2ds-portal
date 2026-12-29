// abre as páginas como a pessoa vê e prepara os dados de cada teste
import AxeBuilder from "@axe-core/playwright";
import { expect, request, test as base } from "@playwright/test";
import { anoVigente } from "../../apoio/relogio.mjs";
import { contaConsulta, contaGeral } from "./contas.mjs";

const diferenca = Number(process.env.GECEP_TELAS_DIFERENCA || 0);
export const ano = anoVigente(new Date(Date.now() + diferenca));
export { expect };

let numero = 0;
// um nome só deste teste, mesmo com dois navegadores ao mesmo tempo
export const unico = (nome) =>
  `${nome} ${process.pid.toString(36)}${Date.now().toString(36)}${(numero += 1)}`;

// acompanha a data pedida, fica só no endereço local e anota erro solto na página
async function prepararContexto(context, baseURL, erros) {
  if (diferenca)
    await context.addInitScript((salto) => {
      const DataReal = Date;
      globalThis.Date = new Proxy(DataReal, {
        construct: (alvo, valores, novo) =>
          Reflect.construct(alvo, valores.length ? valores : [DataReal.now() + salto], novo),
        get: (alvo, chave) =>
          chave === "now" ? () => DataReal.now() + salto : Reflect.get(alvo, chave),
      });
    }, diferenca);
  await context.route(
    (url) => /^https?:$/.test(url.protocol) && url.origin !== baseURL,
    (rota) => rota.abort(),
  );
  context.on("weberror", (evento) => erros.push(evento.error().message));
}

export const test = base.extend({
  erros: async ({}, usar) => {
    const erros = [];
    await usar(erros);
    expect(erros, "a página não pode deixar erro solto no navegador").toEqual([]);
  },
  context: async ({ context, baseURL, erros }, usar) => {
    await prepararContexto(context, baseURL, erros);
    await usar(context);
  },
  // abre outra pessoa no mesmo teste, com a mesma data
  outroContexto: async ({ browser, baseURL, erros }, usar) => {
    const abertos = [];
    await usar(async (opcoes) => {
      const context = await browser.newContext(opcoes);
      abertos.push(context);
      await prepararContexto(context, baseURL, erros);
      return context;
    });
    for (const context of abertos) await context.close();
  },
  // conta geral para cadastrar os dados pelo mesmo caminho que as telas usam
  api: async ({ baseURL }, usar) => {
    const conta = await request.newContext({ baseURL, storageState: contaGeral });
    await usar(async (metodo, caminho, dados) => {
      const resposta = await conta.fetch(caminho, { method: metodo, data: dados });
      const texto = await resposta.text();
      expect(resposta.ok(), `${metodo} ${caminho}: ${texto}`).toBe(true);
      return JSON.parse(texto);
    });
    await conta.dispose();
  },
});

export const comoGeral = { storageState: contaGeral };
export const comoConsulta = { storageState: contaConsulta };

// espera o react assumir todos os controles para nenhum clique se perder
export async function pronta(page) {
  await page.waitForFunction(() => {
    const controles = document.querySelectorAll("button, input, select, textarea");
    return (
      controles.length > 0 &&
      [...controles].every((item) => Object.keys(item).some((chave) => chave.startsWith("__reactProps")))
    );
  });
}

export async function abrir(page, caminho) {
  const resposta = await page.goto(caminho);
  expect(resposta.status(), caminho).toBe(200);
  await pronta(page);
}

export async function abrirSecao(page, nome) {
  await page
    .getByRole("navigation", { name: "Seções do painel" })
    .getByRole("button", { name: nome, exact: true })
    .click();
  await assentar(page);
}

// espera as consultas da tela terminarem
export async function assentar(page) {
  await expect(page.getByText(/^(Carregando|Atualizando|Aguarde)/).filter({ visible: true })).toHaveCount(0);
}

// a página e as janelas abertas não podem passar da largura da tela
export async function conferirLargura(page, lugar) {
  const sobra = await page.evaluate(() => {
    const raiz = document.documentElement;
    const largas = raiz.scrollWidth > raiz.clientWidth ? [raiz] : [];
    for (const item of document.querySelectorAll("dialog[open]"))
      if (item.scrollWidth > item.clientWidth) largas.push(item);
    return largas.map((item) => `${item.tagName} ${item.scrollWidth} > ${item.clientWidth}`);
  });
  expect(sobra, `${lugar}: rolagem lateral`).toEqual([]);
}

// números claros que só marcam a ordem dos cartões e ficam fora da leitura
const numerosDecorativos = [
  ".cartao-area > span",
  ".grade-cargos article > span",
  ".grade-topicos-estatuto article > span",
  ".topo-projeto > span",
];

const numeroDecorativo = (page, alvo) =>
  page
    .locator(alvo.join(" "))
    .evaluate(
      (item, seletores) =>
        item.getAttribute("aria-hidden") === "true" && seletores.some((seletor) => item.matches(seletor)),
      numerosDecorativos,
    );

export async function conferirAxe(page, lugar) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const resumo = [];
  for (const { id, nodes } of violations) {
    const falhas = [];
    for (const no of nodes)
      if (id !== "color-contrast" || !(await numeroDecorativo(page, no.target)))
        falhas.push(`${no.target.join(" ")} (${no.failureSummary.split("\n")[1].trim()})`);
    if (falhas.length) resumo.push(`${id}: ${falhas.join(" | ")}`);
  }
  expect.soft(resumo, `${lugar}: acessibilidade`).toEqual([]);
}

export async function criarNoticia(api, titulo, { data = `${ano}-01-02`, publicado = true, ...dados } = {}) {
  const { item } = await api("POST", "/api/conteudo", {
    tipo: "noticias",
    publicado,
    dados: {
      titulo,
      data,
      categoria: "Teste",
      resumo: `Resumo de ${titulo}`,
      texto: "Texto fictício para o teste.",
      ...dados,
    },
  });
  return item;
}

export async function criarMovimento(api, dados = {}) {
  const { item } = await api("POST", "/api/conteudo", {
    tipo: "movimentos",
    publicado: true,
    dados: {
      data: `${ano}-01-02`,
      tipo: "entrada",
      descricao: unico("Lançamento"),
      categoria: "Teste",
      valor: 10,
      comprovanteUrl: "",
      ...dados,
    },
  });
  return item;
}

export async function criarTurma(api, dados = {}) {
  const { item } = await api("POST", "/api/mapa", {
    entidade: "turmas",
    dados: {
      nome: unico("Turma"),
      ano,
      turno: "manha",
      tipo: "aula_regular",
      ativo: true,
      publicado: true,
      ...dados,
    },
  });
  return item;
}

export async function criarReuniao(api, titulo, dados = {}) {
  const { item } = await api("POST", "/api/reunioes", {
    dados: {
      titulo,
      tipo: "representantes",
      data: `${ano}-12-31`,
      horarioInicial: "13:30",
      horarioFinal: "15:00",
      local: "Sala do GECEP",
      descricaoCurta: "Reunião fictícia do teste.",
      pauta: "Pauta pública do teste.",
      situacao: "agendada",
      publicado: true,
      ativo: true,
      ...dados,
    },
  });
  return item;
}

// monta uma chave publicada com as equipes A, B, C…
export async function criarCampeonato(api, nome, { equipes = 4, resultado } = {}) {
  const participantes = Array.from({ length: equipes }, (_, indice) => {
    const letra = String.fromCharCode(65 + indice);
    return { nome: `1${letra}`, nomeExibicao: `Equipe ${letra}`, posicaoInicial: indice + 1, ativo: true };
  });
  const { item } = await api("POST", "/api/interclasses", {
    dados: {
      nome,
      edicao: "Teste",
      ano,
      modalidade: "Futsal",
      categoria: "Misto",
      turno: "tarde",
      formato: "mata_mata",
      situacao: "em_andamento",
      dataInicial: `${ano}-01-02`,
      dataFinal: `${ano}-12-31`,
      chavePublicada: false,
      publicado: false,
      ativo: true,
      participantes,
    },
  });
  const chave = await api("PUT", "/api/interclasses", { acao: "gerar_chave", id: item.id });
  await api("PUT", "/api/interclasses", {
    id: item.id,
    dados: { publicado: true, chavePublicada: true },
  });
  const jogo = chave.partidas.find((partida) => partida.participanteAId && partida.participanteBId);
  if (resultado) await registrarPlacar(api, item.id, jogo.id, resultado);
  // a posição das equipes é sorteada
  const nomeDe = (id) => {
    const equipe = chave.participantes.find((participante) => participante.id === id);
    return equipe.nomeExibicao || equipe.nome;
  };
  return {
    ...item,
    jogo,
    equipeA: nomeDe(jogo.participanteAId),
    equipeB: nomeDe(jogo.participanteBId),
  };
}

export async function lerCampeonato(api, id) {
  return api("GET", `/api/interclasses/${id}?todos=1`);
}

export async function registrarPlacar(api, id, partidaId, [placarA, placarB]) {
  const { partidas } = await lerCampeonato(api, id);
  const jogo = partidas.find((item) => item.id === partidaId);
  await api("PUT", "/api/interclasses", {
    acao: "registrar_resultado",
    id,
    partidaId,
    versao: jogo.versao,
    dados: {
      situacao: "encerrada",
      formaVitoria: "Placar",
      placarA,
      placarB,
      vencedorId: placarA > placarB ? jogo.participanteAId : jogo.participanteBId,
      placarPublicado: true,
    },
  });
}

// botão do jogo na chave, com o placar já registrado
export const botaoJogo = (page, { equipeA, equipeB }, [placarA, placarB]) => {
  const lado = (equipe, placar, venceu) => `${equipe} ${placar}${venceu ? " ?, vencedor" : ""}`;
  return page.getByRole("button", {
    name: new RegExp(
      `${lado(equipeA, placarA, placarA > placarB)}.*${lado(equipeB, placarB, placarB > placarA)}.*Abrir detalhes`,
    ),
  });
};
