import assert from "node:assert/strict";
import "../scripts/registrar-typescript-testes.mjs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const aviso = "A ocupação da sala mudou. Confira os dados antes de tentar novamente.";

const retrato = (sqlite) =>
  sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    // as reservas de foto e o histórico do painel têm conferência própria
    .filter(({ name }) => !["limites_navegador", "acoes_painel"].includes(name))
    .map(({ name }) => [name, sqlite.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]);

async function abrirMapa(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, sqlite, d1 } = portal;
  // começa sem as salas e turmas da carga inicial
  sqlite.exec(`DELETE FROM ensalamentos; UPDATE turmas_atividades SET publicado = 0, ja_publicado = 0;
    DELETE FROM turmas_atividades; DELETE FROM locais_colegio;
    DELETE FROM historico_salas_turma`);
  const ano = anoVigente();
  const local = (id, dados) => ({ id, nome: `Sala ${id}`, tipo: "sala_aula", ala: "Par", publicado: true, ...dados });
  const turma = (id, dados) => ({
    id,
    ano,
    nome: `Turma ${id}`,
    turno: "manha",
    tipo: "aula_regular",
    publicado: true,
    ...dados,
  });
  const vinculo = (id, turmaAtividadeId, localId, dados) => ({
    id,
    turmaAtividadeId,
    localId,
    turno: "manha",
    tipo: "aula_regular",
    publicado: true,
    ...dados,
  });
  const importar = async (dados, esperado = 200) =>
    (
      await chamar("/api/mapa", {
        method: "POST",
        corpo: { acao: "importar", confirmar: true, dados },
        esperado,
      })
    ).json();
  const vinculos = () =>
    sqlite
      .prepare("SELECT id, turma_atividade_id t, local_id l, turno, ativo FROM ensalamentos ORDER BY id")
      .all()
      .map((linha) => Object.values(linha).join(" "));
  // guarda cada lote que grava no mapa
  const lotes = [];
  const { batch } = d1;
  d1.batch = async (comandos) => {
    if (comandos.some(({ sql }) => /INTO (categorias_mapa|locais_colegio|turmas_atividades|ensalamentos)/.test(sql)))
      lotes.push(comandos);
    return batch(comandos);
  };
  return { ...portal, local, turma, vinculo, importar, vinculos, lotes };
}

test("a importação grava tudo em um lote ou não muda nada", async (t) => {
  const { sqlite, local, turma, vinculo, importar, lotes } = await abrirMapa(t);
  const copia = {
    categorias: [{ grupo: "local", slug: "estufa", nome: "Estufa" }],
    locais: Array.from({ length: 120 }, (_, i) => local(i + 1, { tipo: i ? "sala_aula" : "estufa" })),
    turmas: Array.from({ length: 120 }, (_, i) => turma(i + 1)),
    ensalamentos: Array.from({ length: 120 }, (_, i) => vinculo(i + 1, i + 1, i + 1)),
  };
  const antes = retrato(sqlite);
  // o banco recusa só o último registro
  sqlite.exec(`CREATE TRIGGER ultimo BEFORE INSERT ON ensalamentos WHEN NEW.id = 120
    BEGIN SELECT RAISE(ABORT, 'sala_ocupada'); END`);
  assert.equal((await importar(copia, 409)).erro, aviso);
  assert.deepEqual(retrato(sqlite), antes);
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) total FROM acoes_painel WHERE resumo LIKE 'Mapa%'").get().total,
    0,
  );
  sqlite.exec("DROP TRIGGER ultimo");
  lotes.length = 0;
  assert.deepEqual(await importar(copia), {
    importados: { categorias: 1, locais: 120, turmas: 120, ensalamentos: 120 },
  });
  assert.equal(lotes.length, 1);
  assert.ok(lotes[0].length < 15, `${lotes[0].length} comandos`);
  assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM ensalamentos").get().total, 120);
});

test("turmas do mesmo arquivo trocam de sala em qualquer ordem", async (t) => {
  const { local, turma, vinculo, importar, vinculos, sqlite } = await abrirMapa(t);
  const locais = [local(1), local(2)];
  const turmas = [turma(1), turma(2), turma(3, { turno: "tarde" })];
  await importar({
    locais,
    turmas,
    ensalamentos: [vinculo(1, 1, 1), vinculo(2, 2, 2), vinculo(3, 3, 1, { turno: "tarde" })],
  });
  for (const inverter of [false, true]) {
    const [a, b] = inverter ? [1, 2] : [2, 1];
    const troca = [vinculo(1, 1, a), vinculo(2, 2, b)];
    await importar({ ensalamentos: inverter ? troca.reverse() : troca });
    assert.deepEqual(vinculos(), [`1 1 ${a} manha 1`, `2 2 ${b} manha 1`, "3 3 1 tarde 1"]);
  }
  // a troca de turno muda também o vínculo que ficou fora do arquivo
  await importar({ turmas: [turma(1, { turno: "tarde" }), turma(3, { turno: "manha" })] });
  assert.deepEqual(vinculos(), ["1 1 1 tarde 1", "2 2 2 manha 1", "3 3 1 manha 1"]);
  // o histórico guarda cada sala deixada uma única vez
  assert.deepEqual(
    sqlite
      .prepare("SELECT turma_atividade_id t, sala, turno FROM historico_salas_turma ORDER BY id")
      .all()
      .map((linha) => Object.values(linha).join(" ")),
    ["1 Sala 1 manha", "2 Sala 2 manha", "2 Sala 1 manha", "1 Sala 2 manha", "1 Sala 1 manha", "3 Sala 1 tarde"],
  );
});

test("a sala ocupada é percebida antes da gravação com o aviso de sempre", async (t) => {
  const { sqlite, local, turma, vinculo, importar, lotes } = await abrirMapa(t);
  const parcial = (dias, inicio, fim) => ({
    turnoParcial: true,
    horarioInicial: inicio,
    horarioFinal: fim,
    diasSemana: dias,
  });
  await importar({
    locais: [local(1), local(2)],
    turmas: [turma(1, parcial(["segunda"], "08:00", "09:00")), turma(2), turma(3)],
    ensalamentos: [vinculo(1, 1, 1), vinculo(2, 2, 2)],
  });
  const antes = retrato(sqlite);
  for (const [nome, dados] of Object.entries({
    "com o que já está salvo": { ensalamentos: [vinculo(9, 3, 2)] },
    "entre dois do arquivo": {
      locais: [local(3)],
      ensalamentos: [vinculo(9, 3, 3), vinculo(10, 2, 3)],
    },
    "pelo horário novo de uma turma": {
      turmas: [turma(1)],
      ensalamentos: [vinculo(9, 3, 1)],
    },
    "pela turma sem o vínculo no arquivo": {
      categorias: [{ grupo: "local", slug: "nova", nome: "Nova" }],
      ensalamentos: [vinculo(2, 2, 1)],
    },
  })) {
    lotes.length = 0;
    assert.equal((await importar(dados, 409)).erro, aviso, nome);
    assert.equal(lotes.length, 0, nome);
    assert.deepEqual(retrato(sqlite), antes, nome);
  }
  // dias, horários, turnos e situações que não se encontram continuam livres
  await importar({
    turmas: [
      turma(3, parcial(["terca"], "08:00", "09:00")),
      turma(4, parcial(["segunda"], "09:00", "10:00")),
      turma(5, { turno: "tarde" }),
      turma(6),
      turma(7),
    ],
    ensalamentos: [
      vinculo(9, 3, 1),
      vinculo(10, 4, 1),
      vinculo(11, 5, 1, { turno: "tarde" }),
      vinculo(12, 6, 1, { publicado: false }),
      vinculo(13, 7, 1, { ativo: false }),
    ],
  });
});

test("quem ocupa a sala no meio do pedido vence e a importação não muda nada", async (t) => {
  const { sqlite, d1, local, turma, vinculo, importar } = await abrirMapa(t);
  await importar({ locais: [local(1)], turmas: [turma(1), turma(2)], ensalamentos: [] });
  const { batch } = d1;
  let antes;
  d1.batch = async (comandos) => {
    if (comandos.some(({ sql }) => sql.includes("INTO locais_colegio"))) {
      d1.batch = batch;
      sqlite.exec(`INSERT INTO ensalamentos (id, turma_atividade_id, local_id, turno, tipo, ativo, publicado)
        VALUES (50, 2, 1, 'manha', 'aula_regular', 1, 1)`);
      antes = retrato(sqlite);
    }
    return batch(comandos);
  };
  const { erro } = await importar(
    { locais: [local(1, { nome: "Outro nome" })], turmas: [turma(1)], ensalamentos: [vinculo(1, 1, 1)] },
    409,
  );
  assert.equal(erro, aviso);
  assert.deepEqual(retrato(sqlite), antes);
});

test("a turma que muda de turno ou categoria durante o pedido desfaz a importação", async (t) => {
  for (const mudanca of ["turno = 'tarde'", "tipo = 'curso_tecnico'"])
    for (const momento of ["leitura", "gravação"]) {
      const { sqlite, d1, local, turma, vinculo, importar } = await abrirMapa(t);
      await importar({ locais: [local(1), local(2)], turmas: [turma(1), turma(2)] });
      const { batch } = d1;
      let antes;
      const mudar = () => {
        d1.batch = batch;
        sqlite.exec(`UPDATE turmas_atividades SET ${mudanca} WHERE id = 1`);
        antes = retrato(sqlite);
      };
      d1.batch = async (comandos) => {
        const gravacao = comandos.some(({ sql }) => sql.includes("INTO locais_colegio"));
        const leitura = comandos.some(({ sql }) => sql.startsWith("SELECT * FROM turmas_atividades"));
        if (momento === "gravação" && gravacao) mudar();
        const resultado = await batch(comandos);
        if (momento === "leitura" && leitura) mudar();
        return resultado;
      };
      const { erro } = await importar(
        { locais: [local(1, { nome: "Outro nome" })], ensalamentos: [vinculo(1, 1, 1), vinculo(2, 2, 2)] },
        409,
      );
      assert.equal(erro, aviso, `${mudanca} depois da ${momento}`);
      assert.ok(antes);
      assert.deepEqual(retrato(sqlite), antes);
    }
});

test("um vínculo antigo com situação desconhecida fica como estava", async (t) => {
  const { sqlite, local, turma, vinculo, importar, vinculos } = await abrirMapa(t);
  await importar({
    locais: [local(1), local(2), local(3)],
    turmas: [turma(1), turma(2), turma(3)],
    ensalamentos: [vinculo(1, 1, 1), vinculo(2, 2, 2), vinculo(3, 3, 3)],
  });
  sqlite.exec("UPDATE ensalamentos SET ativo = 2 WHERE id = 1; UPDATE ensalamentos SET ativo = -1 WHERE id = 2");
  const guardados = () => sqlite.prepare("SELECT * FROM ensalamentos WHERE id < 3").all();
  const antes = guardados();
  // nem a turma de outro vínculo nem a própria turma mudam a situação dele
  await importar({ turmas: [turma(3)] });
  await importar({ turmas: [turma(1), turma(2), turma(3)] });
  assert.deepEqual(guardados(), antes);
  // como no banco, ele não ocupa a sala
  await importar({ ensalamentos: [vinculo(9, 3, 1)] });
  assert.deepEqual(guardados(), antes);
  assert.deepEqual(vinculos(), ["1 1 1 manha 2", "2 2 2 manha -1", "3 3 3 manha 1", "9 3 1 manha 1"]);
});

test("muitas ocupações na mesma sala e turno são recusadas antes da gravação", async (t) => {
  const { sqlite, local, turma, vinculo, importar, lotes } = await abrirMapa(t);
  const dia = (i) => new Date(Date.UTC(2000, 0, i)).toISOString().slice(0, 10);
  const densos = (total, dados) =>
    Array.from({ length: total }, (_, i) =>
      vinculo(i + 1, 1, 1, { inicioValidade: dia(i), fimValidade: dia(i), ...dados }),
    );
  await importar({ locais: [local(1)], turmas: [turma(1)] });
  const antes = retrato(sqlite);
  lotes.length = 0;
  const inicio = performance.now();
  const { erro } = await importar({ ensalamentos: densos(10000) }, 400);
  // comparar todos os pares levava perto de meio minuto
  assert.ok(performance.now() - inicio < 10000);
  assert.match(erro, /mais de 500 .*mesma sala.*mesmo turno/);
  // um conflito de verdade continua com o aviso de sempre
  const repetido = densos(10000);
  repetido[9999] = { ...repetido[0], id: 10000 };
  assert.equal((await importar({ ensalamentos: repetido }, 409)).erro, aviso);
  assert.equal((await importar({ ensalamentos: densos(501) }, 400)).erro, erro);
  assert.equal(lotes.length, 0);
  assert.deepEqual(retrato(sqlite), antes);
  // o limite conta só as ocupações em uso
  await importar({ ensalamentos: densos(600, { publicado: false }) });
  await importar({ ensalamentos: densos(500) });
  // e soma o que já está salvo na sala
  assert.equal(
    (await importar({ ensalamentos: [vinculo(900, 1, 1, { inicioValidade: dia(900), fimValidade: dia(900) })] }, 400)).erro,
    erro,
  );
});

test("a sala que já passou do limite aceita o que não aumenta as ocupações", async (t) => {
  const { sqlite, local, turma, vinculo, importar } = await abrirMapa(t);
  const dia = (i) => new Date(Date.UTC(2000, 0, i)).toISOString().slice(0, 10);
  const denso = (i, dados) => vinculo(i, 1, 1, { inicioValidade: dia(i), fimValidade: dia(i), ...dados });
  await importar({
    locais: [local(1), local(2)],
    turmas: [turma(1), turma(2)],
    ensalamentos: Array.from({ length: 500 }, (_, i) => denso(i + 1)),
  });
  sqlite.exec(`INSERT INTO ensalamentos (id, turma_atividade_id, local_id, turno, tipo, inicio_validade, fim_validade)
    VALUES (501, 1, 1, 'manha', 'aula_regular', '${dia(501)}', '${dia(501)}')`);
  // só a turma, um vínculo que já estava na sala e a troca de um por outro
  await importar({ turmas: [turma(1, { observacoes: "Texto novo" })] });
  await importar({ ensalamentos: [denso(7, { observacoes: "Texto novo" })] });
  await importar({ ensalamentos: [denso(7, { ativo: false }), denso(502)] });
  // mais uma ocupação continua recusada, venha ela do arquivo ou de outra sala
  const limite = /mais de 500 .*mesma sala.*mesmo turno/;
  assert.match((await importar({ ensalamentos: [denso(503)] }, 400)).erro, limite);
  await importar({ ensalamentos: [denso(503, { localId: 2 })] });
  assert.match((await importar({ ensalamentos: [denso(503)] }, 400)).erro, limite);
  await importar({ ensalamentos: [denso(8, { ativo: false })] });
});

test("a marca do lote é menor que qualquer situação guardada", async (t) => {
  const { sqlite, local, turma, vinculo, importar, vinculos } = await abrirMapa(t);
  await importar({
    locais: [local(1), local(2), local(3)],
    turmas: [turma(1), turma(2), turma(3)],
    ensalamentos: [vinculo(1, 1, 1), vinculo(2, 2, 2), vinculo(3, 3, 3)],
  });
  sqlite.exec("UPDATE ensalamentos SET ativo = -2 WHERE id = 1; UPDATE ensalamentos SET ativo = -9 WHERE id = 2");
  // um sorteio que cai na situação antiga não pode mais acontecer
  const { getRandomValues } = crypto;
  t.after(() => delete crypto.getRandomValues);
  crypto.getRandomValues = (lista) =>
    lista instanceof Uint32Array && lista.length === 1 ? lista.fill(0) : getRandomValues.call(crypto, lista);
  await importar({ turmas: [turma(3)] });
  assert.deepEqual(vinculos(), ["1 1 1 manha -2", "2 2 2 manha -9", "3 3 3 manha 1"]);
});

test("a conferência por período dá a mesma resposta que comparar todos os pares", async () => {
  const { periodoDaSala, salasEmConflito, temConflitoNaSala } = await import("../db/estrutura-salas.ts");
  let semente = 5;
  const sortear = (limite) => {
    semente = (semente * 1103515245 + 12345) % 2147483648;
    return Math.floor((semente / 2147483648) * limite);
  };
  const data = () =>
    sortear(8) ? new Date(Date.UTC(2026, 11, 1 + sortear(60))).toISOString().slice(0, 10) : "";
  const horarios = ["07:00", "08:00", "09:30", "10:00", "11:20"];
  const totais = { true: 0, false: 0 };
  for (let vez = 0; vez < 4000; vez += 1) {
    const lista = Array.from({ length: 2 + sortear(7) }, () => {
      const inicio = sortear(4);
      const inicioValidade = data();
      return {
        inicioValidade,
        fimValidade: sortear(3) ? inicioValidade : data(),
        horarioInicial: sortear(5) ? horarios[inicio] : "",
        horarioFinal: horarios[inicio + 1],
        dias: 1 << sortear(7) | 1 << sortear(7),
        mudou: sortear(3) > 0,
      };
    }).map(periodoDaSala);
    const pares = lista.some((a, i) =>
      lista.some((b, j) => i < j && (a.mudou || b.mudou) && salasEmConflito(a, b)),
    );
    assert.equal(temConflitoNaSala(lista), pares, JSON.stringify(lista));
    totais[pares] += 1;
  }
  assert.ok(totais.true > 500 && totais.false > 500, JSON.stringify(totais));
});

test("os vínculos do arquivo são conferidos sem uma consulta por registro", async (t) => {
  const { d1, local, turma, vinculo, importar } = await abrirMapa(t);
  const total = 300;
  const lista = (criar) => Array.from({ length: total }, (_, i) => criar(i + 1));
  await importar({ locais: lista((i) => local(i)), turmas: lista((i) => turma(i)) });
  for (const [ensalamento, mensagem] of [
    [vinculo(1, 999, 1), /sem turma correspondente/],
    [vinculo(1, 1, 999), /sem local correspondente/],
    [vinculo(1, 1, 1, { turno: "noite" }), /turno ou tipo diferente da turma/],
  ])
    assert.match((await importar({ ensalamentos: [ensalamento] }, 400)).erro, mensagem);
  let consultas = 0;
  const { prepare } = d1;
  d1.prepare = (sql) => {
    consultas += 1;
    return prepare(sql);
  };
  await importar({ ensalamentos: lista((i) => vinculo(i, i, i)) });
  assert.ok(consultas < 60, `${consultas} consultas`);
});

test("os textos passam inteiros pelo lote da importação", async (t) => {
  const { sqlite, local, importar, lotes } = await abrirMapa(t);
  const texto = `Aspas " e ' \\ barra\nlinha\ttab 😀 ção ${"é".repeat(1500)}`;
  // o arquivo passa do limite de um valor e segue em partes no mesmo lote
  const locais = Array.from({ length: 700 }, (_, i) => local(i + 1, { descricao: `${i} ${texto}` }));
  await importar({ locais });
  assert.equal(lotes.length, 1);
  assert.ok(lotes[0].filter(({ sql }) => sql.includes("INTO locais_colegio")).length > 1);
  const salvos = sqlite.prepare("SELECT id, descricao FROM locais_colegio ORDER BY id").all();
  assert.equal(salvos.length, 700);
  for (const { id, descricao } of salvos) assert.equal(descricao, `${id - 1} ${texto}`);
});

test("a conferência da ocupação dá a mesma resposta que o banco", async () => {
  const { condicaoConflitoSala, periodoDaSala, salasEmConflito } = await import("../db/estrutura-salas.ts");
  const banco = new DatabaseSync(":memory:");
  const consulta = banco.prepare(`WITH
    a(inicio_validade, fim_validade, horario_inicial, horario_final, dias_semana) AS (VALUES (?, ?, ?, ?, ?)),
    b(inicio_validade, fim_validade, horario_inicial, horario_final, dias_semana) AS (VALUES (?, ?, ?, ?, ?))
    SELECT ${condicaoConflitoSala("a", "b", "a", "b")} AS conflito FROM a, b`);
  // a sequência fixa permite repetir uma falha
  let semente = 68;
  const sortear = (limite) => {
    semente = (semente * 1103515245 + 12345) % 2147483648;
    return Math.floor((semente / 2147483648) * limite);
  };
  const data = () =>
    sortear(4) ? new Date(Date.UTC(2026, 11, 20 + sortear(24))).toISOString().slice(0, 10) : "";
  const horarios = ["07:00", "08:00", "09:30", "10:00", "11:20"];
  const ocupacao = () => {
    const inicio = sortear(4);
    const parcial = sortear(3) > 0;
    return {
      inicioValidade: data(),
      fimValidade: data(),
      horarioInicial: parcial ? horarios[inicio] : "",
      horarioFinal: parcial ? horarios[inicio + 1 + sortear(4 - inicio)] : "",
      dias: 1 + sortear(127),
    };
  };
  const totais = { 0: 0, 1: 0 };
  for (let vez = 0; vez < 20000; vez += 1) {
    const a = ocupacao();
    const b = ocupacao();
    const { conflito } = consulta.get(...Object.values(a), ...Object.values(b));
    assert.equal(salasEmConflito(periodoDaSala(a), periodoDaSala(b)), Boolean(conflito), JSON.stringify([a, b]));
    totais[conflito] += 1;
  }
  banco.close();
  assert.ok(totais[0] > 2000 && totais[1] > 2000, JSON.stringify(totais));
});
