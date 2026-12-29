// confere os leitores com as respostas verdadeiras das rotas, novas e antigas
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { abrirPortalMemoria, migrar } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";
import { comandosEstruturaEventos } from "../db/estrutura-eventos.ts";
import * as leitores from "../app/eventos/respostas-painel.ts";
import * as conjuntos from "../app/eventos/tipos.ts";
import * as formatos from "../app/lib/formatos-api.ts";
import { ErroRequisicao, requisitar } from "../app/lib/requisicao.ts";

const ano = anoVigente();
const semConclusao = "Não foi possível concluir a operação. Tente novamente.";
const semConfirmacao =
  "Não foi possível confirmar se a alteração foi salva. Confira antes de tentar novamente.";
const recusado = (ler, valor, motivo) =>
  assert.throws(
    () => ler(valor),
    (falha) =>
      falha instanceof ErroRequisicao &&
      falha.codigo === "resposta" &&
      falha.message === semConclusao,
    motivo,
  );

test("os leitores pequenos recusam o formato errado e completam só o que é opcional", () => {
  const { inteiroPositivo, lerItem, lerLista, numero, simOuNao, texto, umDe, vinculoOuNulo } =
    formatos;
  assert.equal(inteiroPositivo(7), 7);
  for (const valor of ["7", 0, -1, 1.5, NaN, null, undefined, true]) recusado(inteiroPositivo, valor);
  assert.equal(vinculoOuNulo(null), null);
  recusado(vinculoOuNulo, undefined);
  recusado(vinculoOuNulo, "3");
  assert.equal(numero(null, 0), 0);
  recusado(numero, undefined);
  recusado(numero, "2");
  assert.deepEqual([texto(null), texto(undefined), texto("  "), texto(" a ")], ["", "", "", " a "]);
  recusado(texto, {});
  assert.deepEqual([simOuNao(null), simOuNao(undefined, true), simOuNao(false, true)], [false, true, false]);
  recusado(simOuNao, "true");
  assert.equal(umDe("a", ["a", "b"]), "a");
  assert.equal(umDe(null, ["a", "b"], "b"), "b");
  recusado((valor) => umDe(valor, ["a", "b"], "b"), "c");
  recusado((valor) => umDe(valor, ["a", "b"]), undefined);

  assert.deepEqual(lerLista({ itens: [] }, inteiroPositivo), []);
  assert.deepEqual(lerLista({ itens: [1, 2] }, inteiroPositivo), [1, 2]);
  for (const resposta of [null, [], [1], {}, { registros: [1] }, { itens: {} }, { itens: [1, "2"] }])
    recusado((valor) => lerLista(valor, inteiroPositivo), resposta);
  assert.equal(lerItem(inteiroPositivo)({ item: 4 }), 4);
  recusado(lerItem(inteiroPositivo), {});
});

test("a consulta recusada pede para tentar e o envio recusado pede para conferir", async (t) => {
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  let resposta;
  let pedidos = 0;
  globalThis.fetch = async () => {
    pedidos += 1;
    return resposta();
  };
  const ler = formatos.lerItem((item) => formatos.inteiroPositivo(item));
  const falhaDe = (opcoes) => requisitar("/api/teste", opcoes).then(assert.fail, (falha) => falha);
  for (resposta of [() => Response.json({ item: "1" }), () => new Response("<html>")]) {
    pedidos = 0;
    const consulta = await falhaDe({ ler });
    assert.deepEqual([consulta.codigo, consulta.message], ["resposta", semConclusao]);
    for (const method of ["POST", "PUT", "DELETE"]) {
      const envio = await falhaDe({ method, ler });
      assert.deepEqual([envio.codigo, envio.message], ["resposta", semConfirmacao]);
    }
    // nenhum pedido é repetido sozinho
    assert.equal(pedidos, 4);
  }
  // a falha do servidor não gravou nada e segue com o aviso de antes
  resposta = () => new Response("<html>", { status: 500 });
  assert.equal((await falhaDe({ method: "POST", ler })).message, semConclusao);
  resposta = () => Response.json({ item: 1 });
  assert.equal(await requisitar("/api/teste", { method: "POST", ler }), 1);
});

const consultar = async (chamar, caminho) => (await chamar(caminho)).json();
const lerListaReal = async (chamar, area, ler) =>
  formatos.lerLista(await consultar(chamar, `/api/${area}?todos=1&limite=100`), ler);

// cadastra um registro completo de cada área pelas rotas do painel
async function cadastrar({ chamar }) {
  const enviar = async (caminho, corpo, method = "POST") =>
    (await chamar(caminho, { method, corpo, esperado: method === "POST" ? 201 : 200 })).json();
  const link = { titulo: "Anexo", tipo: "documento", linkExterno: "https://example.org/a.pdf" };

  const respostaCampeonato = await enviar("/api/interclasses", {
    dados: {
      nome: "Copa do teste",
      modalidade: "Futsal",
      ano,
      participantes: ["1A", "1B", "1C"].map((nome) => ({ nome })),
    },
  });
  const campeonatoId = respostaCampeonato.item.id;
  const chave = await enviar("/api/interclasses", { acao: "gerar_chave", id: campeonatoId }, "PUT");
  await enviar("/api/interclasses", { entidade: "documentos", campeonatoId, dados: link });
  await enviar("/api/interclasses", {
    entidade: "atualizacoes",
    campeonatoId,
    dados: { titulo: "Aviso", texto: "Texto do aviso" },
  });

  const respostaEvento = await enviar("/api/eventos", {
    dados: {
      titulo: "Evento do teste",
      dataInicial: `${ano}-11-06`,
      documentos: ["https://example.org/evento.pdf"],
    },
  });

  const respostaReuniao = await enviar("/api/reunioes", {
    dados: { titulo: "Reunião do teste", tipo: "interna_gecep", data: `${ano}-11-07` },
  });
  const reuniaoId = respostaReuniao.item.id;
  for (const [entidade, dados] of Object.entries({
    documentos: link,
    itens: { tipo: "pauta", titulo: "Item", conteudo: "Texto do item" },
    votacoes: { titulo: "Votação", opcoes: [{ texto: "Sim" }, { texto: "Não" }] },
    presencas: { nome: "Pessoa do teste" },
  }))
    await enviar("/api/reunioes", { entidade, reuniaoId, dados });

  const { item: turma } = await enviar("/api/mapa", {
    entidade: "turmas",
    dados: { nome: "2A", ano, serie: "2", turno: "manha", tipo: "aula_regular", ativo: true, publicado: true },
  });
  const respostaRepresentante = await enviar("/api/representantes", {
    dados: {
      ano,
      turmaAtividadeId: turma.id,
      nome: "Representante do teste",
      nivelEnsino: "medio",
      serie: "2",
      turma: "2A",
      turno: "manha",
      funcao: "titular",
      contatos: [{ tipo: "email", valor: "contato.ficticio@example.com" }],
    },
  });
  return {
    respostaCampeonato,
    chave,
    respostaEvento,
    respostaReuniao,
    respostaRepresentante,
    detalheCampeonato: await consultar(chamar, `/api/interclasses/${campeonatoId}?todos=1`),
    detalheReuniao: await consultar(chamar, `/api/reunioes/${reuniaoId}?todos=1`),
  };
}

test("as respostas das rotas passam pelos leitores e sem um campo obrigatório são recusadas", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const recebido = await cadastrar(portal);
  const {
    lerCampeonatoSalvo,
    lerDetalheCampeonato,
    lerDetalheReuniao,
    lerEventoSalvo,
    lerRepresentanteSalvo,
    lerReuniaoSalva,
  } = leitores;

  const campeonato = lerDetalheCampeonato(recebido.detalheCampeonato);
  assert.deepEqual(campeonato, lerDetalheCampeonato(recebido.detalheCampeonato));
  assert.equal(campeonato.participantes.length, 3);
  assert.ok(campeonato.fases.length && campeonato.partidas.length);
  assert.ok(campeonato.partidas.some((jogo) => jogo.proximaPartidaId));
  assert.deepEqual([campeonato.documentos.length, campeonato.atualizacoes.length], [1, 1]);
  assert.equal(lerDetalheCampeonato(recebido.chave).partidas.length, campeonato.partidas.length);
  const reuniao = lerDetalheReuniao(recebido.detalheReuniao);
  for (const complemento of ["documentos", "votacoes", "presencas", "itens"])
    assert.equal(reuniao[complemento].length, 1, complemento);
  assert.equal(reuniao.votacoes[0].opcoes.length, 2);
  assert.deepEqual(lerEventoSalvo(recebido.respostaEvento).documentos, [
    "https://example.org/evento.pdf",
  ]);
  assert.equal(lerRepresentanteSalvo(recebido.respostaRepresentante).contatos[0].tipo, "email");
  assert.equal(lerReuniaoSalva(recebido.respostaReuniao).id, reuniao.id);
  assert.equal(lerCampeonatoSalvo(recebido.respostaCampeonato).id, campeonato.item.id);

  // as listas do painel trazem os mesmos registros
  for (const [area, ler, titulo] of [
    ["interclasses", leitores.lerCampeonato, "nome"],
    ["eventos", leitores.lerEvento, "titulo"],
    ["reunioes", leitores.lerReuniao, "titulo"],
    ["representantes", leitores.lerRepresentante, "nome"],
  ])
    assert.ok((await lerListaReal(portal.chamar, area, ler)).some((item) => item[titulo]), area);

  // tirar, renomear ou trocar o tipo de um campo obrigatório recusa a resposta inteira
  const obrigatorios = [
    [
      lerDetalheCampeonato,
      recebido.detalheCampeonato,
      {
        "": "item participantes fases partidas documentos atualizacoes",
        item: "id situacao",
        "participantes.0": "id campeonatoId",
        "fases.0": "id campeonatoId tipo",
        "partidas.0":
          "id versao campeonatoId faseId participanteAId participanteBId vencedorId proximaPartidaId situacao",
        "documentos.0": "id",
        "atualizacoes.0": "id campeonatoId",
      },
    ],
    [
      lerDetalheReuniao,
      recebido.detalheReuniao,
      {
        "": "item itens votacoes documentos presencas",
        item: "id versao situacao niveisEnsino membrosGecepPresentes",
        "itens.0": "id reuniaoId",
        "votacoes.0": "id opcoes",
        "votacoes.0.opcoes.0": "id",
        "documentos.0": "id",
        "presencas.0": "id reuniaoId situacao",
      },
    ],
    [lerEventoSalvo, recebido.respostaEvento, { item: "id versao situacao documentos imagens" }],
    [lerRepresentanteSalvo, recebido.respostaRepresentante, { item: "id turmaAtividadeId turno" }],
  ];
  for (const [ler, resposta, partes] of obrigatorios)
    for (const [caminho, campos] of Object.entries(partes))
      for (const campo of campos.split(" ")) {
        const alterar = (mudar) => {
          const copia = structuredClone(resposta);
          const alvo = caminho.split(".").reduce((parte, chave) => (chave ? parte[chave] : parte), copia);
          assert.ok(Object.hasOwn(alvo, campo), `${caminho}.${campo} vem do servidor`);
          mudar(alvo);
          return copia;
        };
        const lugar = `${caminho}.${campo}`;
        recusado(ler, alterar((alvo) => delete alvo[campo]), `${lugar} ausente`);
        recusado(
          ler,
          alterar((alvo) => (alvo[campo] = typeof alvo[campo] === "number" ? String(alvo[campo]) : "outro")),
          `${lugar} em outro formato`,
        );
      }
});

test("os campos opcionais ausentes ou nulos seguem o padrão da tela", () => {
  const campeonato = leitores.lerCampeonato({ id: 1, situacao: "proximo", campeao: null });
  assert.deepEqual(
    [campeonato.nome, campeonato.formato, campeonato.ano, campeonato.ativo, campeonato.campeaoNome],
    ["", "mata_mata", null, true, ""],
  );
  const reuniao = leitores.lerReuniao({
    id: 1,
    versao: 1,
    situacao: "agendada",
    niveisEnsino: [],
    membrosGecepPresentes: [{ membroId: 3, cargoChave: "geral", vaga: "1", nome: "Pessoa" }],
    pauta: null,
  });
  assert.deepEqual(
    [reuniao.areaResponsavel, reuniao.pauta, reuniao.arquivado, reuniao.membrosGecepPresentes[0].turno],
    ["geral", "", false, ""],
  );
  const representante = leitores.lerRepresentante({
    id: 1,
    turmaAtividadeId: null,
    turno: "manha",
    contatos: null,
  });
  assert.deepEqual(
    [representante.ano, representante.funcao, representante.contatos],
    [ano, "titular", []],
  );
});

const conjuntosDoBanco = {
  eventos_internos: { situacao: "situacoesEvento" },
  campeonatos: { situacao: "situacoesEvento", formato: "formatosCampeonato" },
  fases_campeonato: { tipo: "tiposFase" },
  partidas: { situacao: "situacoesPartida" },
  representantes: { turno: "turnosEventos", funcao: "funcoesRepresentante" },
  reunioes: { situacao: "situacoesReuniao", tipo: "tiposReuniao" },
  presencas_reuniao: { situacao: "situacoesPresenca" },
};

test("o banco só guarda os valores que os leitores aceitam, desde a primeira estrutura", async () => {
  const antigo = new DatabaseSync(":memory:");
  const atual = new DatabaseSync(":memory:");
  const previa = new DatabaseSync(":memory:");
  try {
    await migrar(antigo, "0004");
    await migrar(atual);
    for (const comando of comandosEstruturaEventos)
      if (/^CREATE TABLE/.test(comando)) previa.exec(comando);
    for (const [tabela, colunas] of Object.entries(conjuntosDoBanco))
      for (const [coluna, conjunto] of Object.entries(colunas))
        for (const banco of [antigo, atual, previa]) {
          const { sql } = banco.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(tabela);
          const [, valores] = sql.match(new RegExp(`CHECK\\s*\\([^(]*\\b${coluna}\\W+IN \\(([^)]*)\\)`));
          assert.deepEqual(
            valores.split(",").map((valor) => valor.trim().slice(1, -1)).sort(),
            [...conjuntos[conjunto]].sort(),
            `${tabela}.${coluna}`,
          );
        }
  } finally {
    for (const banco of [antigo, atual, previa]) banco.close();
  }
});

// grava direto no banco de antes, com todos os valores que ele aceitava
function registrosAntigos(sqlite) {
  const inserir = (tabela, dados) =>
    Number(
      sqlite
        .prepare(
          `INSERT INTO ${tabela} (${Object.keys(dados).join(", ")}) VALUES (${Object.keys(dados).map(() => "?")})`,
        )
        .run(...Object.values(dados)).lastInsertRowid,
    );
  const passado = ano - 2;
  conjuntos.situacoesEvento.forEach((situacao, i) => {
    inserir("eventos_internos", { slug: `evento-${i}`, titulo: `Evento ${i}`, situacao });
    inserir("campeonatos", {
      slug: `copa-${i}`,
      nome: `Copa ${i}`,
      modalidade: "Futsal",
      situacao,
      formato: conjuntos.formatosCampeonato[i],
    });
  });
  const campeonato_id = 1;
  const turma = inserir("participantes_campeonato", {
    campeonato_id,
    nome: "Turma antiga",
    nome_normalizado: "turmaantiga",
  });
  const fases = conjuntos.tiposFase.map((tipo, ordem) =>
    inserir("fases_campeonato", { campeonato_id, nome: `Fase ${ordem}`, ordem, tipo }),
  );
  conjuntos.situacoesPartida.forEach((situacao, ordem) =>
    inserir("partidas", {
      campeonato_id,
      fase_id: fases[0],
      ordem,
      situacao,
      participante_a_id: ordem ? null : turma,
    }),
  );
  inserir("campeoes_campeonato", { campeonato_id, nome: "Turma que saiu" });
  inserir("documentos_campeonato", { campeonato_id, titulo: "Regulamento antigo" });
  inserir("atualizacoes_campeonato", { campeonato_id, titulo: "Aviso antigo" });
  conjuntos.situacoesReuniao.forEach((situacao, i) =>
    inserir("reunioes", {
      slug: `reuniao-${i}`,
      titulo: `Reunião ${i}`,
      tipo: conjuntos.tiposReuniao[i % 2],
      data: i ? `${passado}-05-0${i}` : "",
      situacao,
    }),
  );
  const reuniao_id = 1;
  for (const situacao of conjuntos.situacoesPresenca)
    inserir("presencas_reuniao", { reuniao_id, nome_snapshot: `Pessoa ${situacao}`, situacao });
  inserir("itens_reuniao", { reuniao_id, tipo: "assunto_antigo" });
  inserir("documentos_reuniao", { reuniao_id, titulo: "Ata antiga", tipo: "ata" });
  const votacao_id = inserir("votacoes_reuniao", { reuniao_id, titulo: "Votação antiga" });
  inserir("opcoes_votacao_reuniao", { votacao_id, texto: "Sim" });
  conjuntos.funcoesRepresentante.forEach((funcao, i) =>
    inserir("representantes", {
      nome: `Mandato ${i}`,
      nome_normalizado: `mandato${i}`,
      nivel_ensino: "medio",
      serie: "",
      turma: "2A",
      turma_normalizada: "2a",
      turno: conjuntos.turnosEventos[i % 3],
      funcao,
    }),
  );
}

for (const migracao of ["0004", "0018"])
  test(`os registros gravados na migração ${migracao} abrem as quatro listas do painel`, async (t) => {
    const portal = await abrirPortalMemoria({ entrar: false });
    t.after(() => portal.fechar());
    const { chamar, sqlite, senhaAdmin } = portal;
    await migrar(sqlite, migracao);
    registrosAntigos(sqlite);
    await migrar(sqlite);
    await chamar("/api/login", {
      method: "POST",
      formulario: { login: "admin", senha: senhaAdmin, geral: "1", returnTo: "/painel" },
      esperado: 303,
    });
    const valores = (itens, campo) => [...new Set(itens.map((item) => item[campo]))].sort();
    const ordenado = (conjunto) => [...conjunto].sort();

    const campeonatos = await lerListaReal(chamar, "interclasses", leitores.lerCampeonato);
    assert.deepEqual(valores(campeonatos, "situacao"), ordenado(conjuntos.situacoesEvento));
    assert.deepEqual(valores(campeonatos, "formato"), ordenado(conjuntos.formatosCampeonato));
    const eventos = await lerListaReal(chamar, "eventos", leitores.lerEvento);
    assert.deepEqual(valores(eventos, "situacao"), ordenado(conjuntos.situacoesEvento));
    const reunioes = await lerListaReal(chamar, "reunioes", leitores.lerReuniao);
    assert.deepEqual(valores(reunioes, "situacao"), ordenado(conjuntos.situacoesReuniao));
    const mandatos = await lerListaReal(chamar, "representantes", leitores.lerRepresentante);
    assert.deepEqual(valores(mandatos, "funcao"), ordenado(conjuntos.funcoesRepresentante));

    const copa = leitores.lerDetalheCampeonato(await consultar(chamar, "/api/interclasses/1?todos=1"));
    assert.deepEqual(valores(copa.fases, "tipo"), ordenado(conjuntos.tiposFase));
    assert.deepEqual(valores(copa.partidas, "situacao"), ordenado(conjuntos.situacoesPartida));
    assert.equal(copa.item.campeaoNome, "Turma que saiu");
    const ata = leitores.lerDetalheReuniao(await consultar(chamar, "/api/reunioes/1?todos=1"));
    assert.deepEqual(valores(ata.presencas, "situacao"), ordenado(conjuntos.situacoesPresenca));
    assert.equal(ata.itens[0].tipo, "assunto_antigo");
    assert.equal(ata.votacoes[0].opcoes[0].ordem, 1);
  });

test("os itens arquivados e a equipe da reunião também são conferidos", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { detalheReuniao } = await cadastrar(portal);
  const { id } = detalheReuniao.item;
  portal.sqlite.exec("UPDATE presencas_reuniao SET ativo = 0");
  const arquivados = formatos.lerLista(
    await consultar(portal.chamar, `/api/reunioes/${id}?todos=1&arquivo=1`),
    leitores.lerRegistroArquivado,
  );
  assert.deepEqual(
    arquivados.map(({ tipo, titulo }) => [tipo, titulo]),
    [["Presença", "Pessoa do teste"]],
  );
  const equipe = await consultar(portal.chamar, "/api/equipe-presencas");
  assert.ok(Array.isArray(formatos.lerLista(equipe, leitores.lerMembroEquipe)));
  recusado(leitores.lerMembroEquipe, { id: "1", nome: "Pessoa" });
});
