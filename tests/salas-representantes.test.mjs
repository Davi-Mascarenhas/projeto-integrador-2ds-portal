import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente, comRelogio } from "./apoio/relogio.mjs";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import {
  criarRegistroMapa,
  atualizarRegistroMapa,
  excluirRegistroMapa,
  obterDadosMapa,
} from "../app/mapa/banco.ts";
import {
  criarRepresentante,
  atualizarRepresentante,
  listarRepresentantes,
  obterRepresentante,
} from "../app/eventos/banco.ts";
import * as modeloPublico from "../app/eventos/modelo-publico.ts";

// executa cada cenário com as migrações reais e transações iguais às do d1
async function comBanco(executar) {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const arquivo of (await readdir("drizzle")).filter((nome) => nome.endsWith(".sql")).sort())
      sqlite.exec(await readFile(`drizzle/${arquivo}`, "utf8"));
    const preparar = (sql, valores = []) => ({
      bind: (...recebidos) => preparar(sql, recebidos),
      async first() {
        return sqlite.prepare(sql).get(...valores) ?? null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...valores) };
      },
      async run() {
        return sqlite.prepare(sql).run(...valores);
      },
    });
    const d1 = {
      prepare: preparar,
      async batch(comandos) {
        sqlite.exec("BEGIN");
        try {
          const resultados = [];
          for (const comando of comandos) resultados.push(await comando.all());
          sqlite.exec("COMMIT");
          return resultados;
        } catch (erro) {
          sqlite.exec("ROLLBACK");
          throw erro;
        }
      },
    };
    await ambienteDaRequisicao.run({ DB: d1 }, async () => {
      await criarRegistroMapa("categorias", { grupo: "local", slug: "sala_aula", nome: "Sala" });
      await criarRegistroMapa("categorias", {
        grupo: "atividade",
        slug: "aula_regular",
        nome: "Regular",
      });
      const sala = await criarRegistroMapa("locais", {
        nome: "Sala teste",
        ala: "Par",
        tipo: "sala_aula",
        publicado: true,
      });
      await executar(sqlite, sala);
    });
  } finally {
    sqlite.close();
  }
}

// cria turmas publicadas sem depender dos cadastros do desenvolvimento
const turma = (nome, outros = {}) => ({
  nome,
  nivelEnsino: "medio",
  serie: "2ª série",
  turno: "manha",
  tipo: "aula_regular",
  publicado: true,
  ativo: true,
  ...outros,
});
const pessoa = (id, outros = {}) => ({
  turmaAtividadeId: id,
  nome: "Pessoa fictícia",
  turma: "Texto adulterado",
  turno: "noite",
  nivelEnsino: "outro",
  serie: "Inválida",
  funcao: "titular",
  publicado: true,
  ativo: true,
  ...outros,
});

// o cadastro da sala usa a turma já existente sem duplicá-la
test("criar sala pode vincular uma turma publicada no turno e na validade dela", () =>
  comBanco(async (sqlite, sala) => {
    const item = await criarRegistroMapa(
      "turmas",
      turma("2DS", { turno: "tarde", salaId: sala.id }),
    );
    const criada = await criarRegistroMapa("locais", {
      nome: "Sala nova",
      ala: "Par",
      tipo: "sala_aula",
      ativo: true,
      publicado: true,
      turmaId: item.id,
    });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM turmas_atividades").get().total, 1);
    const publico = await obterDadosMapa();
    assert.equal(publico.ensalamentos.length, 1);
    assert.equal(publico.ensalamentos[0].localId, criada.id);
    assert.equal(publico.ensalamentos[0].turno, "tarde");
    assert.equal(
      sqlite.prepare("SELECT ativo FROM ensalamentos WHERE local_id = ?").get(sala.id).ativo,
      0,
    );
    await atualizarRegistroMapa("locais", criada.id, {
      ...criada,
      descricao: "Só muda a descrição",
    });
    assert.equal((await obterDadosMapa()).ensalamentos.length, 1);
  }));

// uma turma fora do público não pode ocupar uma sala por esse atalho
test("sala só aceita turma existente ativa publicada e dentro da validade", () =>
  comBanco(async (sqlite) => {
    const antes = sqlite.prepare("SELECT COUNT(*) AS total FROM locais_colegio").get().total;
    for (const outros of [
      { ativo: false },
      { publicado: false },
      { fimValidade: "2000-01-01" },
      { inicioValidade: `${anoVigente() + 1}-01-01` },
    ]) {
      const item = await criarRegistroMapa("turmas", turma("Indisponível", outros));
      await assert.rejects(
        criarRegistroMapa("locais", {
          nome: "Não salvar",
          tipo: "sala_aula",
          ala: "Par",
          publicado: true,
          turmaId: item.id,
        }),
        /turma já publicada/,
      );
    }
    await assert.rejects(
      criarRegistroMapa("locais", {
        nome: "Não salvar",
        tipo: "sala_aula",
        ala: "Par",
        publicado: true,
        turmaId: 999999,
      }),
      /turma já publicada/,
    );
    const ativa = await criarRegistroMapa("turmas", turma("Ativa"));
    await assert.rejects(
      criarRegistroMapa("locais", { nome: "Rascunho", tipo: "sala_aula", turmaId: ativa.id }),
      /Ative e publique/,
    );
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM locais_colegio").get().total, antes);
  }));

// recusar um conflito também mantém os dados físicos da sala sem alterações
test("editar sala com turma conflitante exige confirmação e salva tudo junto", () =>
  comBanco(async (sqlite, sala) => {
    const primeira = await criarRegistroMapa("turmas", turma("2A", { salaId: sala.id }));
    const segunda = await criarRegistroMapa("turmas", turma("2B"));
    let conflitos;
    await assert.rejects(
      atualizarRegistroMapa("locais", sala.id, {
        ...sala,
        nome: "Sala renomeada",
        turmaId: segunda.id,
      }),
      (erro) => {
        conflitos = erro.conflitos;
        return erro.status === 409;
      },
    );
    assert.equal(
      sqlite.prepare("SELECT nome FROM locais_colegio WHERE id = ?").get(sala.id).nome,
      sala.nome,
    );
    await atualizarRegistroMapa("locais", sala.id, {
      ...sala,
      nome: "Sala renomeada",
      turmaId: segunda.id,
      substituirOcupacoes: conflitos.map((item) => item.id),
    });
    assert.equal((await obterDadosMapa()).ensalamentos[0].turmaAtividadeId, segunda.id);
    assert.equal(
      sqlite.prepare("SELECT ativo FROM ensalamentos WHERE turma_atividade_id = ?").get(primeira.id)
        .ativo,
      0,
    );
  }));

// simula a virada do ano com o mesmo filtro usado no banco publicado
test("em janeiro de 2027 só mostra mandatos válidos naquele período", () =>
  comBanco(async () => {
    await comRelogio("2027-01-01T12:00:00-03:00", async () => {
      const item = await criarRegistroMapa("turmas", turma("2DS"));
      const encerrado = await criarRepresentante(
        pessoa(item.id, { inicioMandato: "2026-01-01", fimMandato: "2026-12-31" }),
      );
      const atual = await criarRepresentante(
        pessoa(item.id, { inicioMandato: "2027-01-01", fimMandato: "2027-12-31" }),
      );
      const futuro = await criarRepresentante(
        pessoa(item.id, { inicioMandato: "2028-01-01", fimMandato: "2028-12-31" }),
      );
      assert.deepEqual(
        (await listarRepresentantes(new URLSearchParams())).itens.map((registro) => registro.id),
        [atual.id],
      );
      const painel = await listarRepresentantes(new URLSearchParams(), true);
      assert.ok(
        [encerrado.id, atual.id, futuro.id].every((id) =>
          painel.itens.some((registro) => registro.id === id),
        ),
      );
    });
  }));

test("sala ocupada exige confirmação e a substituição atualiza o mapa sem apagar o histórico", () =>
  comBanco(async (sqlite, sala) => {
    const primeira = await criarRegistroMapa("turmas", turma("2A", { salaId: sala.id }));
    const antes = sqlite.prepare("SELECT COUNT(*) AS total FROM turmas_atividades").get().total;
    let conflitos;
    await assert.rejects(criarRegistroMapa("turmas", turma("2B", { salaId: sala.id })), (erro) => {
      conflitos = erro.conflitos;
      return erro.status === 409;
    });
    assert.equal(
      sqlite.prepare("SELECT COUNT(*) AS total FROM turmas_atividades").get().total,
      antes,
    );
    const segunda = await criarRegistroMapa(
      "turmas",
      turma("2B", { salaId: sala.id, substituirOcupacoes: conflitos.map((item) => item.id) }),
    );
    const publico = await obterDadosMapa();
    assert.equal(publico.ensalamentos.length, 1);
    assert.equal(publico.ensalamentos[0].turmaAtividadeId, segunda.id);
    assert.equal(
      sqlite.prepare("SELECT ativo FROM ensalamentos WHERE turma_atividade_id = ?").get(primeira.id)
        .ativo,
      0,
    );
  }));

test("turnos e períodos diferentes podem usar a mesma sala e mudanças conflitantes são revertidas", () =>
  comBanco(async (sqlite, sala) => {
    const ano = anoVigente();
    const primeira = await criarRegistroMapa(
      "turmas",
      turma("2A", { salaId: sala.id, inicioValidade: `${ano}-01-01`, fimValidade: `${ano}-06-30` }),
    );
    await criarRegistroMapa(
      "turmas",
      turma("2B", { salaId: sala.id, inicioValidade: `${ano}-07-01`, fimValidade: `${ano}-12-31` }),
    );
    const tarde = await criarRegistroMapa(
      "turmas",
      turma("2C", {
        salaId: sala.id,
        turno: "tarde",
        inicioValidade: `${ano}-01-01`,
        fimValidade: `${ano}-06-30`,
      }),
    );
    await assert.rejects(
      atualizarRegistroMapa("turmas", tarde.id, { ...tarde, ano: undefined, turno: "manha" }),
      (erro) => erro.status === 409 && erro.conflitos.length === 1,
    );
    assert.equal(
      sqlite.prepare("SELECT turno FROM turmas_atividades WHERE id = ?").get(tarde.id).turno,
      "tarde",
    );
    await assert.rejects(
      criarRegistroMapa("ensalamentos", {
        turmaAtividadeId: primeira.id,
        localId: sala.id,
        turno: "manha",
        tipo: "aula_regular",
        publicado: true,
      }),
      /sala_ocupada/,
    );
  }));

// retirar do público conserva o cadastro mas uma nova publicação confere a sala de novo
test("turma oculta libera a sala e não pode voltar ao público sem revisar conflitos", () =>
  comBanco(async (sqlite, sala) => {
    const primeira = await criarRegistroMapa("turmas", turma("2A", { salaId: sala.id }));
    await criarRepresentante(pessoa(primeira.id));
    await atualizarRegistroMapa("turmas", primeira.id, { publicado: false });
    assert.equal((await obterDadosMapa()).turmas.length, 0);
    assert.equal((await listarRepresentantes(new URLSearchParams())).itens.length, 0);
    assert.deepEqual(
      {
        ...sqlite
          .prepare("SELECT ativo, publicado FROM ensalamentos WHERE turma_atividade_id = ?")
          .get(primeira.id),
      },
      { ativo: 1, publicado: 0 },
    );
    const segunda = await criarRegistroMapa("turmas", turma("2B", { salaId: sala.id }));
    let conflitos;
    await assert.rejects(
      atualizarRegistroMapa("turmas", primeira.id, { publicado: true }),
      (erro) => {
        conflitos = erro.conflitos;
        return erro.status === 409;
      },
    );
    assert.equal(
      sqlite.prepare("SELECT publicado FROM turmas_atividades WHERE id = ?").get(primeira.id)
        .publicado,
      0,
    );
    await atualizarRegistroMapa("turmas", primeira.id, {
      publicado: true,
      substituirOcupacoes: conflitos.map((item) => item.id),
    });
    assert.equal((await obterDadosMapa()).ensalamentos[0].turmaAtividadeId, primeira.id);
    assert.equal(
      sqlite.prepare("SELECT ativo FROM ensalamentos WHERE turma_atividade_id = ?").get(segunda.id)
        .ativo,
      0,
    );
  }));

// as mudanças da turma conservam o histórico sem manter uma sala ocupada por engano
test("desvincular e arquivar liberam a sala e restaurar não reativa vínculos antigos", () =>
  comBanco(async (sqlite, sala) => {
    const primeira = await criarRegistroMapa("turmas", turma("2A", { salaId: sala.id }));
    await atualizarRegistroMapa("turmas", primeira.id, { desvincularSala: true });
    assert.equal((await obterDadosMapa()).ensalamentos.length, 0);
    const segunda = await criarRegistroMapa("turmas", turma("2B", { salaId: sala.id }));
    const arquivada = await atualizarRegistroMapa("turmas", segunda.id, {
      ativo: false,
      publicado: true,
    });
    assert.equal(arquivada.publicado, false);
    assert.equal((await obterDadosMapa()).ensalamentos.length, 0);
    await criarRegistroMapa("turmas", turma("2C", { salaId: sala.id }));
    await atualizarRegistroMapa("turmas", segunda.id, { ativo: true, publicado: false });
    assert.equal(
      sqlite.prepare("SELECT ativo FROM ensalamentos WHERE turma_atividade_id = ?").get(segunda.id)
        .ativo,
      0,
    );
    assert.equal((await obterDadosMapa()).ensalamentos.length, 1);
  }));

// a exclusão exige arquivamento e conserva os nomes nos registros anteriores
test("só exclui turmas que nunca foram publicadas e mantém vínculos das arquivadas", () =>
  comBanco(async (sqlite, sala) => {
    const item = await criarRegistroMapa("turmas", turma("2DS", { salaId: sala.id }));
    const representante = await criarRepresentante(pessoa(item.id));
    sqlite
      .prepare(
        "INSERT INTO campeonatos (slug, nome, modalidade) VALUES ('campeonato-ficticio', 'Campeonato fictício', 'futsal')",
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO participantes_campeonato (campeonato_id, turma_atividade_id, nome, nome_normalizado) VALUES (1, ?, '2DS', '2ds')",
      )
      .run(item.id);
    await assert.rejects(excluirRegistroMapa("turmas", item.id), /já foi publicada/);
    await atualizarRegistroMapa("turmas", item.id, { publicado: false, ativo: false });
    await assert.rejects(excluirRegistroMapa("turmas", item.id), /já foi publicada/);
    assert.equal(
      sqlite.prepare("SELECT ja_publicado FROM turmas_atividades WHERE id = ?").get(item.id)
        .ja_publicado,
      1,
    );
    assert.equal(
      sqlite
        .prepare("SELECT turma_atividade_id FROM representantes WHERE id = ?")
        .get(representante.id).turma_atividade_id,
      item.id,
    );
    assert.equal(
      sqlite.prepare("SELECT turma_atividade_id FROM participantes_campeonato").get()
        .turma_atividade_id,
      item.id,
    );
    assert.ok(
      sqlite
        .prepare("SELECT COUNT(*) AS total FROM ensalamentos WHERE turma_atividade_id = ?")
        .get(item.id).total,
    );
    const rascunho = await criarRegistroMapa("turmas", turma("Rascunho 2DS", { publicado: false }));
    await excluirRegistroMapa("turmas", rascunho.id);
    assert.equal(
      sqlite.prepare("SELECT id FROM turmas_atividades WHERE id = ?").get(rascunho.id),
      undefined,
    );
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  }));

test("representantes exigem turmas disponíveis e usam os dados oficiais da turma", () =>
  comBanco(async (_sqlite, sala) => {
    const item = await criarRegistroMapa("turmas", turma("2DS"));
    const representante = await criarRepresentante(pessoa(item.id));
    assert.equal(representante.turma, "2DS");
    assert.equal(representante.turno, "manha");
    assert.equal(representante.nivelEnsino, "medio");
    await atualizarRegistroMapa("turmas", item.id, { ...item, nome: "2DS Novo", turno: "tarde" });
    const renomeados = await listarRepresentantes(new URLSearchParams());
    assert.equal(renomeados.itens[0].turma, "2DS Novo");
    await atualizarRegistroMapa("turmas", item.id, { ...item, ativo: false });
    assert.equal((await listarRepresentantes(new URLSearchParams())).itens.length, 0);
    const arquivado = await atualizarRepresentante(representante.id, { publicado: true });
    assert.equal(arquivado.publicado, false);
    await assert.rejects(atualizarRepresentante(representante.id, { ativo: true }), /turma ativa/);
    for (const outros of [
      { publicado: false },
      { fimValidade: "2000-01-01" },
      { inicioValidade: "2099-01-01" },
    ]) {
      const indisponivel = await criarRegistroMapa("turmas", turma("Indisponível", outros));
      await assert.rejects(criarRepresentante(pessoa(indisponivel.id)), /turma ativa/);
    }
    await assert.rejects(criarRepresentante(pessoa(999999)), /turma ativa/);
    const salaRascunho = await criarRegistroMapa("locais", {
      nome: "Sala rascunho",
      tipo: "sala_aula",
    });
    await assert.rejects(
      criarRegistroMapa("turmas", turma("2X", { salaId: salaRascunho.id })),
      /sala ativa e publicada/,
    );
    assert.ok(sala.id);
  }));

// o público reconhece a pessoa sem receber o nome completo dela
test("o nome público usa o de exibição ou o primeiro nome com a inicial do sobrenome", () => {
  const { nomePublico } = modeloPublico;
  for (const [nome, nomeExibicao, esperado] of [
    ["Ana Clara Souza", undefined, "Ana S."],
    ["Ana Clara Souza", null, "Ana S."],
    ["Ana Clara Souza", "   ", "Ana S."],
    ["Ana Clara Souza", "Ana Clara", "Ana Clara"],
    ["Ana Clara Souza", "  Ana   Clara ", "Ana Clara"],
    // o painel repete o nome completo quando o de exibição fica em branco
    ["Ana Clara Souza", "Ana Clara Souza", "Ana S."],
    ["José da Conceição", " JOSE  da conceicao. ", "José C."],
    ["Ana", undefined, "Ana"],
    ["Ana", "Ana", "Ana"],
    ["  Ana \u00a0 Clara\tSouza  ", undefined, "Ana S."],
    ["Maria da Silva", undefined, "Maria S."],
    ["Maria de Souza dos Santos", undefined, "Maria S."],
    ["Maria dos", undefined, "Maria"],
    ["João Silva Júnior", undefined, "João S."],
    ["João da Silva Jr.", undefined, "João S."],
    ["João Pereira Neto", undefined, "João P."],
    ["João Neto", undefined, "João N."],
    ["Érica Ávila", undefined, "Érica Á."],
    ["E\u0301rica A\u0301vila", undefined, "Érica Á."],
    ["Ana-Clara Souza-Lima", undefined, "Ana-Clara S."],
    ["Ana - Souza", undefined, "Ana S."],
    ["Joana D'Ávila", undefined, "Joana D."],
    ["ana souza", undefined, "ana S."],
    ["🌸 Ana Souza 🌸", undefined, "Ana S."],
    ["Ana🌸 🌸Souza", undefined, "Ana S."],
    ["Ana Souza", "🌸", "Ana S."],
    ["Ana Souza", "Ana 🌸", "Ana 🌸"],
    ["Ana S.", undefined, "Ana S."],
    ["", undefined, ""],
    ["   ", "", ""],
    ["🌸", undefined, ""],
    ["", "Ana", "Ana"],
  ])
    assert.equal(nomePublico(nome, nomeExibicao), esperado, JSON.stringify([nome, nomeExibicao]));
});

test("a busca pública só encontra representantes pelo nome que aparece no portal", () =>
  comBanco(async () => {
    const primeira = await criarRegistroMapa("turmas", turma("2A"));
    const segunda = await criarRegistroMapa("turmas", turma("2B"));
    const terceira = await criarRegistroMapa("turmas", turma("2C"));
    const ana = await criarRepresentante(pessoa(primeira.id, { nome: "Ana Clara Souza" }));
    const outraAna = await criarRepresentante(
      pessoa(segunda.id, { nome: "Ana Beatriz Siqueira", nomeExibicao: "Ana Beatriz Siqueira" }),
    );
    const bia = await criarRepresentante(
      pessoa(terceira.id, { nome: "Beatriz Alves Moura", nomeExibicao: "Bia" }),
    );
    const buscar = async (filtros, todos = false) => {
      const lista = await listarRepresentantes(new URLSearchParams(filtros), todos);
      assert.equal(lista.paginacao.total >= lista.itens.length, true);
      return { ids: lista.itens.map((item) => item.id), total: lista.paginacao.total };
    };
    const nada = { ids: [], total: 0 };
    for (const busca of [
      "Souza",
      "souza",
      "Ana Clara Souza",
      "Clara",
      "Siqueira",
      "Beatriz",
      "Moura",
      "Alves",
      "Souza Souza",
    ])
      assert.deepEqual(await buscar({ busca }), nada, busca);
    const todasAsAnas = { ids: [ana.id, outraAna.id], total: 2 };
    for (const busca of ["ana", "Ana S.", "ana s"])
      assert.deepEqual(await buscar({ busca }), todasAsAnas, busca);
    assert.deepEqual(await buscar({ busca: "bia" }), { ids: [bia.id], total: 1 });
    assert.deepEqual(await buscar({ busca: "2ºB" }), { ids: [outraAna.id], total: 1 });
    assert.deepEqual(await buscar({ busca: "%" }), {
      ids: [ana.id, outraAna.id, bia.id],
      total: 3,
    });

    // a página e a ordem seguem o nome mostrado
    assert.deepEqual(await buscar({ busca: "ana", limite: "1", pagina: "2" }), {
      ids: [outraAna.id],
      total: 2,
    });
    assert.deepEqual((await buscar({ ordenar: "nome", direcao: "desc" })).ids[0], bia.id);
    assert.deepEqual((await buscar({ ordenar: "nome" })).ids, [ana.id, outraAna.id, bia.id]);

    // o painel continua procurando pelo nome completo
    assert.deepEqual((await buscar({ busca: "Souza" }, true)).ids, [ana.id]);
    assert.deepEqual((await buscar({ busca: "Moura" }, true)).ids, [bia.id]);
  }));

test("a lista e a ficha públicas de representantes não levam o nome completo", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const { chamar, sqlite } = portal;
    const publico = { jar: new Map() };
    const criar = async (rota, corpo) =>
      (await (await chamar(rota, { method: "POST", corpo, esperado: 201 })).json()).item;
    const pessoas = [];
    for (const [nome, sobrenome, sala] of [
      ["Ana Clara Souza", "Souza", "2A"],
      ["Ana Luiza Sampaio", "Sampaio", "2B"],
    ]) {
      const registro = await criar("/api/mapa", { entidade: "turmas", dados: turma(sala) });
      // o formulário do painel envia o nome completo nos dois campos
      const item = await criar("/api/representantes", {
        dados: pessoa(registro.id, { nome, nomeExibicao: nome }),
      });
      pessoas.push({ nome, sobrenome, sala, id: item.id });
    }
    const salvos = sqlite.prepare("SELECT * FROM representantes ORDER BY id").all();
    const semNome = (texto) => {
      for (const { nome, sobrenome } of pessoas) {
        assert.ok(!texto.includes(nome));
        assert.ok(!texto.includes(sobrenome));
      }
    };
    const lista = await (await chamar("/api/representantes", publico)).json();
    semNome(JSON.stringify(lista));
    assert.ok(lista.itens.every((item) => !("nome" in item)));
    assert.deepEqual(
      lista.itens.map((item) => [item.id, item.nomeExibicao, item.turma]),
      pessoas.map(({ id, sala }) => [id, "Ana S.", sala]),
    );
    assert.equal(new Set(lista.itens.map((item) => item.id)).size, 2);
    for (const { id, sala, nome, sobrenome } of pessoas) {
      const { item } = await (await chamar(`/api/representantes/${id}`, publico)).json();
      semNome(JSON.stringify(item));
      assert.equal("nome" in item, false);
      assert.deepEqual([item.nomeExibicao, item.turma], ["Ana S.", sala]);
      // o painel segue com o nome completo
      const interno = (await (await chamar(`/api/representantes/${id}?todos=1`)).json()).item;
      assert.deepEqual([interno.nome, interno.nomeExibicao], [nome, nome]);
      // procurar pelo sobrenome responde como se a pessoa não existisse
      const resposta = async (busca) =>
        (await chamar(`/api/representantes?busca=${busca}`, publico)).text();
      assert.equal(await resposta(sobrenome), await resposta("Inexistente"));
    }
    for (const pagina of [
      "/representantes",
      "/representantes?tabela=1",
      "/crt",
      "/mapa-do-colegio",
    ])
      semNome(await (await chamar(pagina, publico)).text());
    await chamar("/api/representantes?todos=1", { ...publico, esperado: 401 });
    assert.deepEqual(sqlite.prepare("SELECT * FROM representantes ORDER BY id").all(), salvos);
  } finally {
    await portal.fechar();
  }
});

test("o nome de exibição do mandato não abre um registro fora do ar", () =>
  comBanco(async () => {
    const item = await criarRegistroMapa("turmas", turma("2A"));
    const mandato = await criarRepresentante(pessoa(item.id, { nome: "Ana Clara Souza" }));
    assert.equal((await obterRepresentante(mandato.id)).nomeExibicao, "Ana S.");
    await atualizarRepresentante(mandato.id, { ativo: false });
    await assert.rejects(obterRepresentante(mandato.id), (erro) => {
      assert.equal(erro.status, 404);
      return !erro.message.includes("Ana");
    });
  }));

test("a ordem pública dos representantes não revela o sobrenome", () =>
  comBanco(async (sqlite) => {
    const item = await criarRegistroMapa("turmas", turma("2A"));
    const ids = [];
    // o cadastro segue a ordem contrária à dos sobrenomes
    for (const [nome, funcao] of [
      ["Ana Clara Sousa", "titular"],
      ["Ana Beatriz Silva", "vice"],
      ["Ana Alice Sá", "suplente"],
      ["Alice Zanin", "outra"],
    ])
      ids.push((await criarRepresentante(pessoa(item.id, { nome, funcao }))).id);
    sqlite.prepare("UPDATE representantes SET funcao = 'outra'").run();
    const listar = async (filtros, todos = false) =>
      (await listarRepresentantes(new URLSearchParams(filtros), todos)).itens.map(({ id }) => id);
    const [sousa, silva, sa, zanin] = ids;
    for (const ordenar of ["", "nome", "turma", "turno"])
      for (const busca of ["", "a"]) {
        const filtros = { ordenar, busca };
        const crescente = [zanin, sousa, silva, sa];
        assert.deepEqual(await listar(filtros), crescente, ordenar);
        assert.deepEqual(
          await listar({ ...filtros, direcao: "desc" }),
          [sousa, silva, sa, zanin],
          ordenar,
        );
        const paginas = [];
        for (const pagina of ["1", "2", "3", "4", "5"])
          paginas.push(...(await listar({ ...filtros, limite: "1", pagina })));
        assert.deepEqual(paginas, crescente, ordenar);
        // o painel mantém a ordem pelo nome completo
        assert.deepEqual(await listar(filtros, true), [zanin, sa, silva, sousa], ordenar);
      }
  }));

test("os representantes de anos anteriores aparecem só com o nome público", async () => {
  const dezembro = "2026-12-27T12:00:00-03:00";
  const portal = await comRelogio(dezembro, () => abrirPortalMemoria());
  try {
    const { chamar } = portal;
    const visitar = async (caminho) => (await chamar(caminho, { jar: new Map() })).text();
    const criar = async (rota, corpo) =>
      (await (await chamar(rota, { method: "POST", corpo, esperado: 201 })).json()).item;
    let primeiro;
    await comRelogio(dezembro, async () => {
      for (const [nome, nomeExibicao, sala, funcao] of [
        ["Ana Clara Zanetti", "", "2A", "titular"],
        ["Ana Luiza Abreu", "Ana Luiza Abreu", "2A", "vice"],
        ["Bruno Moraes", "Bru", "2B", "titular"],
      ]) {
        const { turmas } = JSON.parse(await visitar("/api/mapa"));
        const registro =
          turmas.find((item) => item.nome === sala) ||
          (await criar("/api/mapa", { entidade: "turmas", dados: turma(sala) }));
        const item = await criar("/api/representantes", {
          dados: pessoa(registro.id, {
            nome,
            nomeExibicao,
            funcao,
            inicioMandato: "2026-02-01",
            contatos: [{ tipo: "email", valor: "contato.ficticio@example.com" }],
            contatosPublicos: true,
            observacaoPublica: "Observação do mandato",
            observacaoInterna: "Anotação reservada",
          }),
        });
        primeiro ??= item;
      }
    });
    await comRelogio("2027-01-02T12:00:00-03:00", async () => {
      const lista = async (filtros = "") =>
        JSON.parse(await visitar(`/api/representantes?ano=2026${filtros}`));
      const { itens, paginacao } = await lista();
      assert.equal(paginacao.total, 3);
      assert.deepEqual(itens[0], {
        ano: 2026,
        nomeExibicao: "Ana Z.",
        nivelEnsino: "medio",
        serie: "2",
        turma: "2A",
        turno: "manha",
        funcao: "titular",
        inicioMandato: "2026-02-01",
        fimMandato: "",
      });
      const campos = Object.keys(itens[0]);
      for (const item of itens) assert.deepEqual(Object.keys(item), campos);
      // nenhum filtro ou ordem devolve ou confirma o nome completo
      const secreto = /Clara|Zanetti|Luiza|Abreu|Moraes|Bruno|example|reservada|Observação/i;
      for (const filtros of [
        "",
        "&busca=ana",
        "&ordenar=nome",
        "&ordenar=nome&direcao=desc",
        "&ordenar=turno",
        "&turma=2A",
        "&funcao=titular",
        "&limite=1&pagina=2",
        "&arquivado=1",
      ])
        assert.doesNotMatch(JSON.stringify(await lista(filtros)), secreto, filtros);
      const inexistente = await lista("&busca=Inexistente");
      for (const busca of ["Zanetti", "Ana Clara", "Moraes", "Bruno", "reservada", "example"])
        assert.deepEqual(await lista(`&busca=${encodeURIComponent(busca)}`), inexistente, busca);
      assert.equal((await lista("&busca=bru")).itens.length, 1);
      // o empate segue o cadastro e não o sobrenome
      const nomes = async (filtros) =>
        (await lista(filtros)).itens.map((item) => item.nomeExibicao);
      assert.deepEqual(await nomes("&ordenar=nome"), ["Ana A.", "Ana Z.", "Bru"]);
      assert.deepEqual(await nomes(""), ["Ana Z.", "Ana A.", "Bru"]);
      const recusa = await chamar(`/api/representantes/${primeiro.id}`, {
        jar: new Map(),
        esperado: 404,
      });
      assert.doesNotMatch(await recusa.text(), secreto);
      const falha = await chamar("/api/representantes?ano=2026&turmaId=abc", {
        jar: new Map(),
        esperado: 400,
      });
      assert.doesNotMatch(await falha.text(), secreto);
      for (const pagina of ["/representantes", "/representantes?tabela=1&ano=2026"])
        assert.doesNotMatch(await visitar(pagina), secreto);
      await chamar("/api/representantes?todos=1&ano=2026", { jar: new Map(), esperado: 401 });
    });
  } finally {
    await portal.fechar();
  }
});
