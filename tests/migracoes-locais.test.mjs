import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import "../scripts/registrar-typescript-testes.mjs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { getPlatformProxy } from "wrangler";
import { bancoDaPrevia } from "./apoio/banco-previa.mjs";
import { migrar } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";
import {
  conferirEstrutura,
  lerEstrutura,
  planejarCompatibilidade,
} from "../scripts/lib/compatibilidade-migracoes.mjs";

const { ambienteDaRequisicao } = await import("../worker/ambiente.ts");
const migracoes = await Promise.all(
  (await readdir("drizzle"))
    .filter((nome) => nome.endsWith(".sql"))
    .sort()
    .map(async (nome) => ({ nome, sql: await readFile(`drizzle/${nome}`, "utf8") })),
);

// um banco local antigo continua abrindo sem o comando de migração
test("a prévia atualiza um banco antigo e mantém os dados e os mandatos", async () => {
  const banco = new DatabaseSync(":memory:");
  try {
    await migrar(banco, "0018");
    banco.exec(`DROP TABLE d1_migrations;
      INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('Teste', '2DS', 'Teste', 'Preservar', 'Texto');
      INSERT INTO turmas_atividades (nome, nome_normalizado, turno, tipo, ano)
        VALUES ('Turma antiga', 'turmaantiga', 'manha', 'aula_regular', ${anoVigente()});
      INSERT INTO representantes (turma_atividade_id, nome, nome_normalizado, nivel_ensino, serie, turma, turma_normalizada, turno, funcao, ano)
        SELECT id, 'Mandato antigo', 'mandatoantigo', 'medio', '2', nome, nome_normalizado, turno, 'titular', ano FROM turmas_atividades`);
    await bancoDaPrevia(banco);
    const mandato = banco.prepare("SELECT publicado, ja_publicado FROM representantes WHERE nome = ?");
    assert.deepEqual({ ...mandato.get("Mandato antigo") }, { publicado: 1, ja_publicado: 1 });
    assert.equal(banco.prepare("SELECT titulo FROM mensagens").get().titulo, "Preservar");
    assert.deepEqual(
      planejarCompatibilidade(banco, migracoes).registrar,
      migracoes.map((item) => item.nome),
    );

    // só a atualização publica os mandatos antigos e uma nova abertura respeita os ocultos
    banco.exec("UPDATE representantes SET publicado = 0");
    await bancoDaPrevia(banco);
    assert.equal(mandato.get("Mandato antigo").publicado, 0);
  } finally {
    banco.close();
  }
});

// monta em um banco de antes da consulta por ano os casos que a virada antiga misturou
function registrosAntigos(banco) {
  banco.exec(`INSERT INTO entradas_painel (id, acesso_id, nome, cargo) VALUES (1, 1, 'Teste', 'geral');
    INSERT INTO locais_colegio (id, nome) VALUES (9001, 'Sala antiga');`);
  const turma = banco.prepare(`INSERT INTO turmas_atividades
    (id, nome, nome_normalizado, turno, tipo, ano, ativo, publicado, ja_publicado, atualizado_em)
    VALUES (?, ?, ?, 'manha', 'aula_regular', 2025, 0, 0, ?, ?)`);
  const sala = banco.prepare(`INSERT INTO ensalamentos
    (turma_atividade_id, local_id, turno, tipo, ativo, publicado, atualizado_em, observacoes)
    VALUES (?, 9001, 'manha', 'aula_regular', 0, 0, ?, ?)`);
  const mandato = banco.prepare(`INSERT INTO representantes
    (turma_atividade_id, nome, nome_normalizado, nivel_ensino, serie, turma, turma_normalizada, turno,
      funcao, ano, ativo, publicado, ja_publicado, arquivado_em, destituido_em, fim_mandato)
    VALUES (?, ?, ?, 'medio', '3', 'Antiga', 'antiga', 'manha', 'titular', 2025, 0, 0, ?, ?, ?, ?)`);
  const acao = banco.prepare(
    "INSERT INTO acoes_painel (entrada_id, resumo, recurso, criado_em) VALUES (1, ?, 'mapa', ?)",
  );
  const virada = "2026-01-01 03:00:05";
  // às 23:59 do paraná o relógio do banco já está no dia seguinte
  const antesDaVirada = "2026-01-01 02:59:59";
  for (const [id, nome, publicada, alterada] of [
    [9001, "Virada", 1, virada],
    [9002, "Arquivada em agosto", 1, "2025-08-10 12:00:00"],
    [9003, "Último minuto", 1, antesDaVirada],
    [9004, "Nunca publicada", 0, virada],
    [9005, "Editada depois", 1, "2026-03-10 12:00:00"],
    [9006, "Retirada do ar", 1, virada],
    [9007, "Voltou ao ar", 1, virada],
    [9008, "Importada", 1, "2026-04-10 12:00:00"],
  ])
    turma.run(id, nome, nome, publicada, alterada);
  acao.run("Turma “Editada depois” atualizada", "2026-03-10 12:00:01");
  acao.run("Turma “Retirada do ar” retirada do público", "2025-09-10 12:00:00");
  acao.run("Turma “Voltou ao ar” retirada do público", "2025-09-10 12:00:00");
  acao.run("Turma “Voltou ao ar” publicada", "2025-09-11 12:00:00");
  acao.run("Dados do mapa importados", "2026-04-10 12:00:02");
  sala.run(9001, "2026-01-01 03:00:05", "da virada");
  sala.run(9001, "2025-06-01 12:00:00", "trocada em junho");
  sala.run(9004, "2026-01-01 03:00:05", "de rascunho");
  for (const [nome, publicado, arquivado, destituido, fim] of [
    ["Da virada", 1, virada, null, ""],
    ["Do último minuto", 1, antesDaVirada, null, ""],
    ["Vencido em agosto", 1, "2025-08-21 12:00:00", null, "2025-08-20"],
    ["Destituído", 1, virada, "2025-10-10 12:00:00", "2025-10-10"],
    ["Nunca publicado", 0, virada, null, ""],
  ])
    mandato.run(9001, nome, nome, publicado, arquivado, destituido, fim);
}
const marcados = (banco) => ({
  turmas: banco
    .prepare("SELECT nome FROM turmas_atividades WHERE visivel_no_historico = 1 ORDER BY id")
    .all()
    .map(({ nome }) => nome),
  salas: banco
    .prepare("SELECT observacoes FROM ensalamentos WHERE visivel_no_historico = 1 ORDER BY id")
    .all()
    .map(({ observacoes }) => observacoes),
  mandatos: banco
    .prepare("SELECT nome FROM representantes WHERE visivel_no_historico = 1 ORDER BY id")
    .all()
    .map(({ nome }) => nome),
});
const contagens = (banco) =>
  Object.fromEntries(
    banco
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'd1_migrations'",
      )
      .all()
      .map(({ name }) => [name, banco.prepare(`SELECT COUNT(*) total FROM "${name}"`).get().total]),
  );

test("os registros antigos só entram na consulta por ano quando a virada os arquivou", async () => {
  const esperado = {
    turmas: ["Virada", "Voltou ao ar"],
    salas: ["da virada"],
    mandatos: ["Da virada"],
  };
  // a hospedagem usa a migração e a prévia atualiza o próprio banco
  for (const atualizar of [migrar, bancoDaPrevia]) {
    const banco = new DatabaseSync(":memory:");
    try {
      await migrar(banco, "0024");
      // a carga inicial fica pronta antes para a comparação ver só a atualização
      if (atualizar === bancoDaPrevia) {
        await migrar(banco);
        await bancoDaPrevia(banco);
        for (const tabela of ["turmas_atividades", "ensalamentos", "representantes"])
          banco.exec(`ALTER TABLE ${tabela} DROP COLUMN visivel_no_historico`);
      }
      registrosAntigos(banco);
      const antes = contagens(banco);
      await atualizar(banco);
      assert.deepEqual(marcados(banco), esperado, atualizar.name);
      assert.deepEqual(contagens(banco), antes, atualizar.name);
      // uma nova abertura não desfaz o que a gestão retirou
      banco.exec("UPDATE turmas_atividades SET visivel_no_historico = 0");
      await atualizar(banco);
      assert.deepEqual(marcados(banco).turmas, []);
    } finally {
      banco.close();
    }
  }
});

// o histórico do painel guarda só o nome da turma
function turmasDeMesmoNome(banco) {
  banco.exec("INSERT INTO entradas_painel (id, acesso_id, nome, cargo) VALUES (1, 1, 'Teste', 'geral')");
  const turma = banco.prepare(`INSERT INTO turmas_atividades
    (id, nome, nome_normalizado, turno, tipo, ano, ativo, publicado, ja_publicado, atualizado_em)
    VALUES (?, ?, ?, ?, 'aula_regular', ?, 0, 0, 1, ?)`);
  const acao = banco.prepare(
    "INSERT INTO acoes_painel (entrada_id, resumo, recurso, criado_em) VALUES (1, ?, 'mapa', ?)",
  );
  const virada = "2026-01-01 03:00:05";
  for (const [id, nome, turno, ano, alterada] of [
    [9101, "3A", "manha", 2025, virada],
    [9102, "3A", "tarde", 2025, virada],
    [9103, "3B", "manha", 2025, virada],
    [9104, "3B", "tarde", 2025, virada],
    [9105, "3C", "manha", 2025, virada],
    [9106, "3C", "tarde", 2025, virada],
    [9107, "3D", "manha", 2025, virada],
    [9108, "3D", "manha", 2024, "2025-01-01 03:00:05"],
    [9109, "Turma “E”", "manha", 2025, virada],
    [9110, "E", "manha", 2025, virada],
    [9111, `D'Ávila "F"`, "manha", 2025, virada],
    [9112, "3G", "manha", 2025, virada],
    [9113, "3G", "tarde", 2025, "2026-01-01 03:00:25"],
    [9114, "“H”", "manha", 2025, "2026-02-10 12:00:00"],
  ])
    turma.run(id, nome, nome, turno, ano, alterada);
  for (const [resumo, criado] of [
    ["Turma “3A” retirada do público", "2025-10-10 12:00:00"],
    ["Turma “3A” publicada", "2025-11-10 12:00:00"],
    ["Turma “3B” arquivada", "2025-05-10 12:00:00"],
    ["Turma “3B” restaurada", "2025-05-11 12:00:00"],
    ["Turma “3B” publicada", "2025-05-12 12:00:00"],
    ["Turma “3C” publicada", "2025-05-12 12:00:00"],
    ["Turma “3D” retirada do público", "2024-10-10 12:00:00"],
    ["Turma “Turma “E”” retirada do público", "2025-10-10 12:00:00"],
    [`Turma “D'Ávila "F"” arquivada`, "2025-05-10 12:00:00"],
    [`Turma “D'Ávila "F"” restaurada`, "2025-05-11 12:00:00"],
    ["Turma “3G” arquivada", "2026-01-01 03:00:26"],
    ["Turma ““H”” arquivada", "2026-02-10 12:00:01"],
  ])
    acao.run(resumo, criado);
}

test("na dúvida entre turmas de mesmo nome no ano a migração deixa todas fora", async () => {
  for (const atualizar of [migrar, bancoDaPrevia]) {
    const banco = new DatabaseSync(":memory:");
    try {
      await migrar(banco, "0024");
      if (atualizar === bancoDaPrevia) {
        await migrar(banco);
        await bancoDaPrevia(banco);
        for (const tabela of ["turmas_atividades", "ensalamentos", "representantes"])
          banco.exec(`ALTER TABLE ${tabela} DROP COLUMN visivel_no_historico`);
      }
      turmasDeMesmoNome(banco);
      await atualizar(banco);
      const turmas = banco
        .prepare(
          "SELECT id, nome FROM turmas_atividades WHERE visivel_no_historico = 1 AND id > 9100 ORDER BY id",
        )
        .all()
        .map(({ id, nome }) => `${id} ${nome}`);
      assert.deepEqual(turmas, ["9105 3C", "9106 3C", "9107 3D", "9110 E"], atualizar.name);
    } finally {
      banco.close();
    }
  }
});

// o painel só passou a separar as ações sem confirmação depois
test("as ações antigas continuam iguais e concluídas depois da atualização", async () => {
  for (const atualizar of [migrar, bancoDaPrevia]) {
    const banco = new DatabaseSync(":memory:");
    try {
      await migrar(banco, "0028");
      banco.exec(`INSERT INTO entradas_painel (id, acesso_id, nome, cargo) VALUES (1, 1, 'Teste', 'geral');
        INSERT INTO acoes_painel (id, entrada_id, resumo, recurso, criado_em) VALUES
          (4, 1, 'Notícia “Antiga” publicada', 'conteudo', '2025-03-04 12:00:00'),
          (9, 1, 'Turma “3A” arquivada', 'mapa', '2025-05-10 12:00:00')`);
      const antigas = banco.prepare("SELECT * FROM acoes_painel ORDER BY id").all();
      await atualizar(banco);
      const atuais = banco.prepare("SELECT * FROM acoes_painel ORDER BY id").all();
      assert.deepEqual(
        atuais.map((linha) => ({ ...linha })),
        antigas.map((linha) => ({ ...linha, situacao: "concluida" })),
        atualizar.name,
      );
      const gravar = (situacao) =>
        banco
          .prepare(
            "INSERT INTO acoes_painel (entrada_id, resumo, recurso, situacao) VALUES (1, 'Teste', 'mapa', ?)",
          )
          .run(situacao);
      gravar("pendente");
      assert.throws(() => gravar("outra"), /CHECK constraint failed/);
      // o servidor anterior ainda grava sem informar a situação
      banco.exec("INSERT INTO acoes_painel (entrada_id, resumo, recurso) VALUES (1, 'Sem situação', 'mapa')");
      assert.equal(
        banco.prepare("SELECT situacao FROM acoes_painel WHERE resumo = 'Sem situação'").get().situacao,
        "concluida",
      );
      const plano = planejarCompatibilidade(banco, migracoes);
      // a prévia já deixou as colunas prontas e o comando só registra as migrações posteriores à 0028
      assert.deepEqual(
        plano.registrar,
        atualizar === migrar
          ? []
          : migracoes.filter((item) => item.nome >= "0029_").map((item) => item.nome),
        atualizar.name,
      );
    } finally {
      banco.close();
    }
  }
});

test("só ação concluída decide sobre as turmas antigas", async () => {
  const banco = new DatabaseSync(":memory:");
  try {
    await migrar(banco);
    await bancoDaPrevia(banco);
    for (const tabela of ["turmas_atividades", "ensalamentos", "representantes"])
      banco.exec(`ALTER TABLE ${tabela} DROP COLUMN visivel_no_historico`);
    turmasDeMesmoNome(banco);
    // sem confirmação estas ações não podem tirar as turmas da consulta
    const pendente = banco.prepare(
      "INSERT INTO acoes_painel (entrada_id, resumo, recurso, criado_em, situacao) VALUES (1, ?, 'mapa', ?, 'pendente')",
    );
    pendente.run("Turma “3C” arquivada", "2025-06-10 12:00:00");
    pendente.run("Turma “3D”: tentativa de edição", "2026-01-01 03:00:10");
    pendente.run("Turma “E” retirada do público", "2025-06-10 12:00:00");
    await bancoDaPrevia(banco);
    assert.deepEqual(
      marcados(banco).turmas,
      ["3C", "3C", "3D", "E"],
    );
  } finally {
    banco.close();
  }
});

// usa o comando e o banco local oficiais em uma pasta descartável
test("o comando da hospedagem migra antes e depois da primeira visita", { timeout: 120000 }, async (t) => {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-migracoes-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  const configPath = path.join(pasta, "wrangler.json");
  await mkdir(path.join(pasta, "drizzle"));
  await writeFile(
    configPath,
    JSON.stringify({
      name: "teste",
      compatibility_date: "2026-05-20",
      d1_databases: [
        { binding: "DB", database_name: "teste", database_id: "teste", migrations_dir: "drizzle" },
      ],
    }),
  );
  const aplicar = () =>
    promisify(execFile)(
      process.execPath,
      [
        path.resolve("node_modules/wrangler/bin/wrangler.js"),
        ...["d1", "migrations", "apply", "DB", "--local", "--config", configPath],
        ...["--persist-to", path.join(pasta, "estado")],
      ],
      {
        cwd: pasta,
        env: { ...process.env, CI: "1", HOME: pasta, XDG_CONFIG_HOME: pasta, WRANGLER_SEND_METRICS: "false" },
      },
    );
  const visitar = async (conferir) => {
    const { env, dispose } = await getPlatformProxy({
      configPath,
      persist: { path: path.join(pasta, "estado/v3") },
      remoteBindings: false,
    });
    try {
      const { garantirBanco, BancoDesatualizado } = await import("../db/inicializar.ts");
      const abrir = () =>
        ambienteDaRequisicao.run({ DB: env.DB, AMBIENTE: "producao" }, () => garantirBanco());
      const total = async (tabela) =>
        (await env.DB.prepare(`SELECT COUNT(*) AS total FROM ${tabela}`).first()).total;
      await conferir({ abrir, total, BancoDesatualizado });
    } finally {
      await dispose();
    }
  };
  const esperar = ({ abrir, total, BancoDesatualizado }) => async (quantidade) => {
    await assert.rejects(abrir, BancoDesatualizado);
    assert.equal(await total("sqlite_master WHERE name = 'conteudos'"), quantidade);
  };

  await visitar((banco) => esperar(banco)(0));
  const copiar = (itens) =>
    Promise.all(itens.map(({ nome }) => cp(`drizzle/${nome}`, path.join(pasta, "drizzle", nome))));
  await copiar(migracoes.slice(0, 19));
  await aplicar();
  await visitar((banco) => esperar(banco)(1));
  await copiar(migracoes);
  await aplicar();
  const totais = [];
  for (let visita = 0; visita < 2; visita += 1) {
    await visitar(async ({ abrir, total }) => {
      await abrir();
      totais.push([
        await total("conteudos"),
        await total("locais_colegio"),
        await total("turmas_atividades"),
        await total("ensalamentos"),
        await total("d1_migrations"),
      ]);
    });
    if (!visita) await aplicar();
  }
  assert.ok(totais[0][0] > 0);
  assert.deepEqual(totais[0].slice(1), [67, 100, 112, migracoes.length]);
  assert.deepEqual(totais[1], totais[0]);
});

const retrato = (banco) =>
  banco
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map(({ name }) => [name, banco.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]);

// a prévia pode criar o mesmo calendário com a tabela escrita em uma única linha
test("reconhece restrições completas em tabelas de uma linha", () => {
  const primeiro = new DatabaseSync(":memory:"),
    segundo = new DatabaseSync(":memory:");
  try {
    primeiro.exec(
      "CREATE TABLE exemplo (tipo TEXT CHECK (tipo IN ('anual', 'semestral')), total INTEGER CHECK (total >= 0))",
    );
    segundo.exec(
      "CREATE TABLE exemplo (tipo TEXT CHECK (tipo IN ('anual', 'semestral')),\n total INTEGER CHECK (total >= 0)\n)",
    );
    assert.deepEqual(conferirEstrutura(lerEstrutura(primeiro), lerEstrutura(segundo)), []);
  } finally {
    primeiro.close();
    segundo.close();
  }
});

test("reconhece a estrutura inicializada pelo site sem modificar os registros", async () => {
  const banco = await bancoDaPrevia();
  try {
    banco.exec(
      "INSERT INTO mensagens (nome,turma,assunto,titulo,mensagem) VALUES ('Teste','2DS','Teste','Preservar','Mensagem já existente')",
    );
    const antes = retrato(banco);
    const plano = planejarCompatibilidade(banco, migracoes);
    assert.deepEqual(
      plano.registrar,
      migracoes.map((item) => item.nome),
    );
    assert.deepEqual(retrato(banco), antes);
    assert.deepEqual(conferirEstrutura(plano.estruturaEsperada, lerEstrutura(banco)), []);
  } finally {
    banco.close();
  }
});

test("um banco novo recebe todas as migrações e a repetição não reconhece nada novo", () => {
  const banco = new DatabaseSync(":memory:");
  try {
    assert.deepEqual(planejarCompatibilidade(banco, migracoes).registrar, []);
    banco.exec("CREATE TABLE d1_migrations (name TEXT UNIQUE)");
    for (const item of migracoes) {
      banco.exec(item.sql);
      banco.prepare("INSERT INTO d1_migrations VALUES (?)").run(item.nome);
    }
    const antes = retrato(banco);
    assert.deepEqual(planejarCompatibilidade(banco, migracoes).registrar, []);
    assert.deepEqual(retrato(banco), antes);
  } finally {
    banco.close();
  }
});

// atualiza horários e mandatos já cadastrados sem perder os dados existentes
test("a migração dos dias mantém a ocupação antiga e publica apenas os mandatos ativos", () => {
  const banco = new DatabaseSync(":memory:");
  try {
    const indice = migracoes.findIndex((item) => item.nome === "0019_dias_de_aula.sql");
    for (const item of migracoes.slice(0, indice)) banco.exec(item.sql);
    const turma = banco
      .prepare(
        `INSERT INTO turmas_atividades (nome, nome_normalizado, turno, tipo, horario_inicial, horario_final)
      VALUES ('Idiomas do teste', 'idiomasdoteste', 'manha', 'idiomas', '08:00', '10:00') RETURNING id`,
      )
      .get();
    const representante =
      banco.prepare(`INSERT INTO representantes (turma_atividade_id, nome, nome_normalizado, nivel_ensino, serie, turma, turma_normalizada, turno, funcao, ativo, arquivado_em)
      VALUES (?, ?, ?, 'medio', '2', 'Idiomas do teste', 'idiomasdoteste', 'manha', 'titular', ?, ?) RETURNING id`);
    const atual = representante.get(turma.id, "Pessoa do mandato ativo", "pessoaativa", 1, null);
    const historico = representante.get(
      turma.id,
      "Pessoa do arquivo",
      "pessoaearquivo",
      0,
      "2026-02-01 12:00:00",
    );
    banco.exec(migracoes[indice].sql);
    const horario = banco
      .prepare(
        "SELECT horario_inicial, horario_final, dias_semana FROM turmas_atividades WHERE id = ?",
      )
      .get(turma.id);
    assert.deepEqual(
      { ...horario },
      { horario_inicial: "08:00", horario_final: "10:00", dias_semana: 127 },
    );
    const consultar = banco.prepare(
      "SELECT publicado, contatos_publicos, arquivado_em FROM representantes WHERE id = ?",
    );
    assert.deepEqual(
      { ...consultar.get(atual.id) },
      { publicado: 1, contatos_publicos: 0, arquivado_em: null },
    );
    assert.deepEqual(
      { ...consultar.get(historico.id) },
      { publicado: 0, contatos_publicos: 0, arquivado_em: "2026-02-01 12:00:00" },
    );
  } finally {
    banco.close();
  }
});

test("deixa colunas de versões posteriores para as migrações pendentes", () => {
  const banco = new DatabaseSync(":memory:");
  try {
    for (const item of migracoes.slice(0, 5)) banco.exec(item.sql);
    const antes = lerEstrutura(banco);
    const plano = planejarCompatibilidade(banco, migracoes);
    assert.deepEqual(
      plano.registrar,
      migracoes.slice(0, 5).map((item) => item.nome),
    );
    assert.deepEqual(lerEstrutura(banco), antes);
    const futuras = [
      ...migracoes,
      { nome: "0007_teste.sql", sql: "ALTER TABLE campeonatos ADD COLUMN teste TEXT" },
    ];
    assert.ok(!planejarCompatibilidade(banco, futuras).registrar.includes("0007_teste.sql"));
  } finally {
    banco.close();
  }
});

test("recusa índice ou coluna incompatível antes de registrar histórico", async () => {
  const banco = await bancoDaPrevia();
  try {
    banco.exec(
      "DROP INDEX conteudos_tipo_idx; CREATE INDEX conteudos_tipo_idx ON conteudos(titulo)",
    );
    const antes = retrato(banco);
    assert.throws(() => planejarCompatibilidade(banco, migracoes), /não é compatível/);
    assert.deepEqual(retrato(banco), antes);
    banco.exec(
      "DROP INDEX conteudos_tipo_idx; CREATE INDEX conteudos_tipo_idx ON conteudos(tipo); ALTER TABLE campeonatos DROP COLUMN regulamento",
    );
    assert.throws(() => planejarCompatibilidade(banco, migracoes), /não é compatível/);
  } finally {
    banco.close();
  }
});

test("não marca a migração de dados como aplicada se a reclassificação ainda falta", async () => {
  const banco = await bancoDaPrevia();
  try {
    banco.exec(
      "UPDATE turmas_atividades SET tipo='outro' WHERE chave_importacao LIKE 'pdf2026:turma:%' AND nome<>'Reforço'",
    );
    assert.throws(() => planejarCompatibilidade(banco, migracoes), /reclassificação 0003/);
  } finally {
    banco.close();
  }
});

test("uma migração futura que falha no ensaio não altera registros nem histórico", async () => {
  const banco = await bancoDaPrevia();
  try {
    const antes = retrato(banco);
    const futuras = [
      ...migracoes,
      {
        nome: "0007_falha.sql",
        sql: "UPDATE conteudos SET titulo='Alterado'; CREATE TABLE conteudos(id INTEGER)",
      },
    ];
    assert.throws(() => planejarCompatibilidade(banco, futuras), /não é compatível/);
    assert.deepEqual(retrato(banco), antes);
  } finally {
    banco.close();
  }
});

// compara a mesma regra criada pelo inicializador e pelo drizzle
test("reconhece a mesma restrição com ou sem o nome da tabela", () => {
  const a = new DatabaseSync(":memory:");
  const b = new DatabaseSync(":memory:");
  try {
    a.exec("CREATE TABLE acesso(vaga INTEGER CHECK(acesso.vaga >= 1 AND acesso.vaga <= 3))");
    b.exec("CREATE TABLE acesso(vaga INTEGER CHECK(vaga >= 1 AND vaga <= 3))");
    assert.deepEqual(conferirEstrutura(lerEstrutura(a), lerEstrutura(b)), []);
    b.exec("DROP TABLE acesso; CREATE TABLE acesso(vaga INTEGER CHECK(vaga >= 1 AND vaga <= 4))");
    assert.notDeepEqual(conferirEstrutura(lerEstrutura(a), lerEstrutura(b)), []);
  } finally {
    a.close();
    b.close();
  }
});

// preserva protocolos antigos (inclusive da virada 21h-00h) e cria índice único só para chave preenchida
test("a migração 0030 preserva protocolos antigos e encadeia sobre o snapshot da 0029", async () => {
  const arquivo30 = migracoes.find((item) => item.nome.startsWith("0030_"));
  assert.ok(arquivo30, "migração 0030 ausente");

  const snap29 = JSON.parse(await readFile("drizzle/meta/0029_snapshot.json", "utf8"));
  const snap30 = JSON.parse(await readFile("drizzle/meta/0030_snapshot.json", "utf8"));
  assert.equal(snap30.prevId, snap29.id);

  for (const atualizar of [migrar, bancoDaPrevia]) {
    const banco = new DatabaseSync(":memory:");
    try {
      await migrar(banco, "0029");
      if (atualizar === bancoDaPrevia) banco.exec("DROP TABLE d1_migrations");
      // duas mensagens antigas: uma comum e outra gravada às 22h15 de 31/12/2026 no Paraná (UTC já 2027)
      banco
        .prepare(
          "INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem, criado_em) VALUES (?, 'Antiga', '2A', 'Sugestão', ?, 'Texto antigo', ?)",
        )
        .run(1, "Comum", "2026-06-15 14:00:00");
      banco
        .prepare(
          "INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem, criado_em) VALUES (?, 'Virada', '2A', 'Sugestão', ?, 'Texto da virada', ?)",
        )
        .run(2, "Virada", "2027-01-01 01:15:00");

      await atualizar(banco);

      const linhas = banco
        .prepare("SELECT id, chave_envio, ano_protocolo, criado_em FROM mensagens ORDER BY id")
        .all();
      assert.deepEqual(
        linhas.map((item) => ({ ...item })),
        [
          { id: 1, chave_envio: null, ano_protocolo: 2026, criado_em: "2026-06-15 14:00:00" },
          { id: 2, chave_envio: null, ano_protocolo: 2027, criado_em: "2027-01-01 01:15:00" },
        ],
        atualizar.name,
      );

      // várias mensagens sem chave continuam aceitas; mesma chave preenchida é recusada pelo índice único
      banco.exec(
        "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem, chave_envio, ano_protocolo) VALUES ('A', '2A', 'S', 'T1', 'M1', NULL, 2026)",
      );
      banco.exec(
        "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem, chave_envio, ano_protocolo) VALUES ('B', '2A', 'S', 'T2', 'M2', NULL, 2026)",
      );
      banco.exec(
        "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem, chave_envio, ano_protocolo) VALUES ('C', '2A', 'S', 'T3', 'M3', 'chave-unica-teste-0001', 2026)",
      );
      assert.throws(() => {
        banco.exec(
          "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem, chave_envio, ano_protocolo) VALUES ('D', '2A', 'S', 'T4', 'M4', 'chave-unica-teste-0001', 2026)",
        );
      }, /UNIQUE constraint failed/);
    } finally {
      banco.close();
    }
  }
});

test("o migrador local cria backup e aplica a 0030 preservando mensagens antigas", { timeout: 120000 }, async (t) => {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-migrador-0030-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  const estado = path.join(pasta, "estado");
  const configPath = path.join(pasta, "wrangler.json");
  await mkdir(path.join(pasta, "drizzle"));
  await writeFile(
    configPath,
    JSON.stringify({
      name: "teste-local",
      compatibility_date: "2026-05-20",
      d1_databases: [
        {
          binding: "DB",
          database_name: "portal-gecep-local",
          database_id: "00000000-0000-4000-8000-000000000000",
          migrations_dir: "drizzle",
        },
      ],
    }),
  );
  // aplica até a 0029 e grava uma mensagem na virada antes de chamar o migrador local
  for (const item of migracoes.filter((m) => m.nome < "0030_"))
    await cp(`drizzle/${item.nome}`, path.join(pasta, "drizzle", item.nome));
  await promisify(execFile)(
    process.execPath,
    [
      path.resolve("node_modules/wrangler/bin/wrangler.js"),
      "d1",
      "migrations",
      "apply",
      "portal-gecep-local",
      "--local",
      "--config",
      configPath,
      "--persist-to",
      estado,
    ],
    {
      cwd: pasta,
      env: {
        ...process.env,
        CI: "1",
        HOME: pasta,
        XDG_CONFIG_HOME: pasta,
        WRANGLER_SEND_METRICS: "false",
      },
    },
  );
  const antes = await getPlatformProxy({
    configPath: path.resolve("wrangler.jsonc"),
    persist: { path: path.join(estado, "v3") },
    remoteBindings: false,
  });
  try {
    await antes.env.DB.prepare(
      "INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem, criado_em) VALUES (1, 'Virada', '2DS', 'Sugestão', 'Antiga virada', 'Texto', '2027-01-01 01:15:00')",
    ).run();
  } finally {
    await antes.dispose();
  }

  const { stdout } = await promisify(execFile)(
    process.execPath,
    ["scripts/migrar-banco-local.mjs", "--persist-to", estado],
    { env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } },
  );
  const pastaBackup = stdout.match(/Backup local: (.+)/)?.[1]?.trim();
  assert.ok(pastaBackup, "o migrador local deve informar a pasta de backup");
  t.after(() => rm(pastaBackup, { recursive: true, force: true }));
  const sqlBackup = await readFile(path.join(pastaBackup, "banco.sql"), "utf8");
  assert.match(sqlBackup, /Antiga virada/);

  const depois = await getPlatformProxy({
    configPath: path.resolve("wrangler.jsonc"),
    persist: { path: path.join(estado, "v3") },
    remoteBindings: false,
  });
  try {
    const linha = await depois.env.DB.prepare(
      "SELECT id, chave_envio, ano_protocolo FROM mensagens WHERE id = 1",
    ).first();
    assert.deepEqual(linha, { id: 1, chave_envio: null, ano_protocolo: 2027 });
  } finally {
    await depois.dispose();
  }
});

// a estrutura das tabelas sozinha não prova que a migração terminou
test("o migrador diz qual proteção falta e só reconhece depois que ela volta", async () => {
  for (const nome of [
    "guardar_sala_update",
    "salas_por_dia_insert",
    "conteudos_preserva_publicados",
    "reunioes_marca_publicacao_1",
    "partidas_mesmo_campeonato_update",
  ]) {
    const banco = await bancoDaPrevia();
    try {
      const { sql } = banco.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(nome);
      banco.exec(`DROP TRIGGER ${nome}`);
      const antes = retrato(banco);
      assert.throws(
        () => planejarCompatibilidade(banco, migracoes),
        (erro) =>
          erro.message.includes(`Gatilho ausente: ${nome}`) &&
          !/Gatilho.*\n.*Gatilho/.test(erro.message) &&
          /histórico não foi alterado/.test(erro.message) &&
          /Abra o portal local/.test(erro.message),
        nome,
      );
      assert.deepEqual(retrato(banco), antes);
      // com o mesmo nome e outra regra a proteção também não vale
      banco.exec(sql.replace(/RAISE\(ABORT, '\w+'\)|'reunioes'|SET ja_publicado = 1|INSERT INTO historico_salas_turma/, (trecho) =>
        trecho.startsWith("RAISE") ? "RAISE(IGNORE)" : trecho.replace("ja_publicado = 1", "ja_publicado = 0").replace("INSERT", "INSERT OR IGNORE"),
      ));
      assert.throws(
        () => planejarCompatibilidade(banco, migracoes),
        (erro) => erro.message.includes(`Gatilho diferente: ${nome}`),
        nome,
      );
      // abrir o portal recria o que faltava
      banco.exec(`DROP TRIGGER ${nome}`);
      await bancoDaPrevia(banco);
      assert.equal(planejarCompatibilidade(banco, migracoes).registrar.length, migracoes.length);
    } finally {
      banco.close();
    }
  }
});

test("o migrador acusa uma regra antiga que deveria ter saído", async () => {
  const banco = await bancoDaPrevia();
  try {
    banco.exec(
      "CREATE TRIGGER salas_por_horario_insert BEFORE INSERT ON ensalamentos BEGIN SELECT RAISE(ABORT, 'sala_ocupada'); END",
    );
    assert.throws(
      () => planejarCompatibilidade(banco, migracoes),
      /Gatilho antigo: salas_por_horario_insert/,
    );
    await bancoDaPrevia(banco);
    assert.equal(planejarCompatibilidade(banco, migracoes).registrar.length, migracoes.length);
  } finally {
    banco.close();
  }
});

test("uma base que parou em qualquer versão recebe só o que falta", async () => {
  for (const item of migracoes) {
    const banco = new DatabaseSync(":memory:");
    try {
      await migrar(banco, item.nome.slice(0, 4));
      // a 0003 só corrige dados e é reconhecida quando não há nada para corrigir
      assert.deepEqual(
        planejarCompatibilidade(banco, migracoes).registrar,
        item.nome.startsWith("0002") ? ["0003_reclassificar_mapa_2026.sql"] : [],
        item.nome,
      );
    } finally {
      banco.close();
    }
  }
  // sem histórico, uma base criada até a 0030 recebe só o índice e os gatilhos novos
  const banco = await bancoDaPrevia();
  try {
    banco.exec("DROP INDEX ensalamentos_ocupacao_idx");
    for (const { name } of banco
      .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'")
      .all())
      if (migracoes.at(-1).sql.includes(`CREATE TRIGGER ${name} `)) banco.exec(`DROP TRIGGER ${name}`);
    assert.deepEqual(
      planejarCompatibilidade(banco, migracoes).registrar,
      migracoes.slice(0, 31).map((item) => item.nome),
    );
  } finally {
    banco.close();
  }
});

// tira as proteções por um momento para imitar uma atualização que parou antes dos dados
function semGatilhos(banco, comandos) {
  const gatilhos = banco.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").all();
  for (const { name } of gatilhos) banco.exec(`DROP TRIGGER ${name}`);
  banco.exec(comandos);
  for (const { sql } of gatilhos) banco.exec(sql);
}

test("o migrador explica os dados que uma migração deveria ter mudado", async () => {
  for (const [comandos, aviso] of [
    [
      `INSERT INTO conteudos (tipo, titulo, dados_json, publicado) VALUES ('eventos', 'Feira', '{"titulo":"Feira"}', 1)`,
      /0004.*evento/i,
    ],
    [
      `INSERT INTO conteudos (tipo, titulo, dados_json, publicado) VALUES ('documentos', 'Interno', '{"link":"/documentacao/a.pdf"}', 0)`,
      /0007.*documento/i,
    ],
    [
      `UPDATE turmas_atividades SET nivel_ensino = 'medio' WHERE id = (SELECT id FROM turmas_atividades WHERE nivel_ensino <> 'medio' AND chave_importacao LIKE 'pdf2026:%' LIMIT 1)`,
      /0008.*nível/i,
    ],
    [
      `UPDATE turmas_atividades SET inicio_validade = '2025-02-01' WHERE id = (SELECT min(id) FROM turmas_atividades)`,
      /0017.*ano/i,
    ],
  ]) {
    const banco = await bancoDaPrevia();
    try {
      semGatilhos(banco, comandos);
      const antes = retrato(banco);
      assert.throws(
        () => planejarCompatibilidade(banco, migracoes),
        (erro) => aviso.test(erro.message) && /histórico não foi alterado/.test(erro.message),
        String(aviso),
      );
      assert.deepEqual(retrato(banco), antes);
    } finally {
      banco.close();
    }
  }
});

test("o migrador completa só os dados que podem ser refeitos com segurança", async () => {
  const banco = await bancoDaPrevia();
  try {
    assert.deepEqual(planejarCompatibilidade(banco, migracoes).refazer, []);
    semGatilhos(
      banco,
      `INSERT INTO campeonatos (id, slug, nome, modalidade, data_inicial, ano, publicado, ja_publicado) VALUES
        (1, 'a', 'A', 'Futsal', '2025-05-01', NULL, 1, 0), (2, 'b', 'B', 'Futsal', '2026-05-01', 2026, 0, 0);
      INSERT INTO documentos_campeonato (id, campeonato_id, titulo, arquivo_url, tipo, publicado, ativo, ja_publicado) VALUES
        (1, 1, 'Público', '/a.pdf', 'regulamento', 1, 1, 0), (2, 2, 'De rascunho', '/b.pdf', 'regulamento', 1, 1, 0);
      INSERT INTO reunioes (id, slug, titulo, tipo, publicado) VALUES (1, 'r', 'R', 'representantes', 1);
      INSERT INTO votacoes_reuniao (id, reuniao_id, titulo, publicado, ativo, interno) VALUES (1, 1, 'Interna', 1, 1, 1), (2, 1, 'Aberta', 1, 1, 0);
      INSERT INTO conteudos (id, tipo, titulo, dados_json, publicado) VALUES (900, 'noticias', 'Quebrada', '{', 1), (901, 'noticias', 'Rascunho', '{}', 0);
      INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem, criado_em) VALUES (1, 'A', 'B', 'C', 'D', 'E', '2025-03-01 12:00:00')`,
    );
    const antes = retrato(banco);
    const plano = planejarCompatibilidade(banco, migracoes);
    assert.equal(plano.registrar.length, migracoes.length);
    // o plano só ensaia e quem grava é o comando, junto com o histórico
    assert.deepEqual(retrato(banco), antes);
    for (const sql of plano.refazer) banco.exec(sql);
    const valores = (sql) => banco.prepare(sql).all().map((linha) => Object.values(linha));
    assert.deepEqual(valores("SELECT id, ano, ja_publicado FROM campeonatos"), [[1, 2025, 1], [2, 2026, 0]]);
    assert.deepEqual(valores("SELECT id, ja_publicado FROM documentos_campeonato"), [[1, 1], [2, 0]]);
    assert.deepEqual(valores("SELECT id, ja_publicado FROM votacoes_reuniao"), [[1, 0], [2, 1]]);
    assert.deepEqual(valores("SELECT id, ja_publicado, dados_json FROM conteudos WHERE id >= 900"), [[900, 1, "{"], [901, 0, "{}"]]);
    assert.deepEqual(valores("SELECT ano_protocolo FROM mensagens"), [[2025]]);
    // a repetição não encontra mais nada
    assert.deepEqual(planejarCompatibilidade(banco, migracoes).refazer, []);
  } finally {
    banco.close();
  }
});

test("só a decisão da pessoa aceita o rascunho de evento que falta", async () => {
  const antigo = (id, titulo, publicado) =>
    `INSERT INTO conteudos (id, tipo, titulo, dados_json, publicado) VALUES (${id}, 'eventos', '${titulo}', '{"titulo":"${titulo}"}', ${publicado});`;
  const conferir = async (comandos, testar) => {
    const banco = await bancoDaPrevia();
    try {
      banco.exec("INSERT INTO entradas_painel (id, acesso_id, nome, cargo) VALUES (1, 1, 'A', 'presidente')");
      banco.exec(comandos);
      const antes = retrato(banco);
      await testar(banco);
      assert.deepEqual(retrato(banco), antes);
    } finally {
      banco.close();
    }
  };
  const faltaPublicado = (banco) => {
    for (const manterExclusoes of [false, true])
      assert.throws(
        () => planejarCompatibilidade(banco, migracoes, { manterExclusoes }),
        /0004 ainda não copiou/,
      );
  };

  // o título e o endereço de outro evento não provam o que houve com o rascunho
  for (const indicio of [
    "",
    "INSERT INTO acoes_painel (entrada_id, resumo, recurso) VALUES (1, 'Evento “Feira” excluído', 'eventos')",
    "INSERT INTO eventos_internos (slug, titulo) VALUES ('evento-legado-901', 'Gincana')",
    "INSERT INTO eventos_internos (slug, titulo) VALUES ('evento-legado-901-escola', 'Gincana')",
  ])
    await conferir(antigo(900, "Feira", 0) + indicio, (banco) => {
      assert.throws(
        () => planejarCompatibilidade(banco, migracoes),
        (erro) =>
          /rascunho/i.test(erro.message) &&
          /--manter-exclusoes/.test(erro.message) &&
          /histórico não foi alterado/.test(erro.message) &&
          !/Abra o portal local/.test(erro.message),
        indicio,
      );
      assert.equal(
        planejarCompatibilidade(banco, migracoes, { manterExclusoes: true }).registrar.length,
        migracoes.length,
      );
    });
  // o que já foi publicado não é rascunho, mesmo fora do ar
  await conferir(antigo(900, "Feira", 1), faltaPublicado);
  await conferir(
    `${antigo(900, "Feira", 1)} UPDATE conteudos SET publicado = 0 WHERE id = 900`,
    faltaPublicado,
  );

  // uma base anterior à marca de publicação também recebe a resposta certa
  for (const publicado of [0, 1]) {
    const banco = new DatabaseSync(":memory:");
    try {
      await migrar(banco, "0018");
      banco.exec(`DROP TABLE d1_migrations; ${antigo(900, "Feira", publicado)}`);
      if (publicado) faltaPublicado(banco);
      else {
        assert.throws(() => planejarCompatibilidade(banco, migracoes), /--manter-exclusoes/);
        assert.ok(planejarCompatibilidade(banco, migracoes, { manterExclusoes: true }).registrar.length);
      }
    } finally {
      banco.close();
    }
  }
});

test("a categoria Outro escolhida pela gestão não impede o reconhecimento", async () => {
  const banco = await bancoDaPrevia();
  try {
    const { id } = banco
      .prepare("SELECT id FROM turmas_atividades WHERE chave_importacao LIKE 'pdf2026:turma:%' AND tipo = 'aula_regular' LIMIT 1")
      .get();
    // sem edição no painel a categoria ainda é a da carga antiga
    banco.exec(`UPDATE turmas_atividades SET tipo = 'outro' WHERE id = ${id};
      UPDATE ensalamentos SET tipo = 'outro' WHERE turma_atividade_id = ${id}`);
    assert.throws(
      () => planejarCompatibilidade(banco, migracoes),
      /reclassificação 0003[^\n]*categoria[^\n]*salve/,
    );
    // salvar no painel confirma a escolha
    banco.exec(`UPDATE turmas_atividades SET atualizado_em = datetime(criado_em, '+1 day') WHERE id = ${id};
      UPDATE ensalamentos SET atualizado_em = datetime(criado_em, '+1 day') WHERE turma_atividade_id = ${id}`);
    const plano = planejarCompatibilidade(banco, migracoes);
    assert.equal(plano.registrar.length, migracoes.length);
    assert.deepEqual(plano.refazer, []);
    assert.equal(banco.prepare("SELECT tipo FROM turmas_atividades WHERE id = ?").get(id).tipo, "outro");
  } finally {
    banco.close();
  }
});

test("o migrador orienta de um jeito o gatilho que falta e de outro o que está diferente", async () => {
  const banco = await bancoDaPrevia();
  const recusa = () => {
    try {
      planejarCompatibilidade(banco, migracoes);
    } catch (erro) {
      return erro.message;
    }
    return "";
  };
  const alterar = (nome) => {
    const { sql } = banco.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(nome);
    banco.exec(`DROP TRIGGER ${nome}; ${sql.replace("json_quebrado", "outra_regra")}`);
  };
  try {
    alterar("conteudos_json_update");
    const diferente = recusa();
    assert.match(diferente, /Gatilho diferente: conteudos_json_update/);
    assert.match(diferente, /cópia[^]*compare[^]*retire[^]*DROP TRIGGER[^]*docs-dev\/recuperacao\.md/i);
    assert.match(diferente, /não troca/);
    // a prévia não troca uma regra desconhecida em silêncio
    await bancoDaPrevia(banco);
    assert.equal(recusa(), diferente);
    banco.exec("DROP TRIGGER reunioes_json_insert");
    const ambos = recusa();
    assert.match(ambos, /Gatilho ausente: reunioes_json_insert/);
    assert.match(ambos, /Abra o portal local/);
    assert.match(ambos, /retire/);
    // o caminho do guia termina com as duas proteções no lugar
    banco.exec("DROP TRIGGER conteudos_json_update");
    assert.doesNotMatch(recusa(), /retire/);
    await bancoDaPrevia(banco);
    assert.equal(recusa(), "");
  } finally {
    banco.close();
  }
});

test("docs-dev/recuperacao.md orienta sobre gatilho diferente e rascunho de evento", async (t) => {
  if (!existsSync("docs-dev/recuperacao.md")) {
    t.skip("docs-dev/ não está presente nesta cópia (pasta local fora do GitHub)");
    return;
  }
  const guia = await readFile("docs-dev/recuperacao.md", "utf8");
  assert.match(guia, /DROP TRIGGER/);
  assert.match(guia, /--manter-exclusoes/);
});
