import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import "../scripts/registrar-typescript-testes.mjs";
import { getPlatformProxy } from "wrangler";
import { migrar } from "./apoio/portal-memoria.mjs";
import {
  abrirNaMemoria,
  abrirRemoto,
  conferirContagens,
  lerCopia,
  ordenarCopia,
  selarCopia,
  separarComandos,
} from "../scripts/lib/ordenar-copia.mjs";
import { copiarBanco, salvarCopia } from "../scripts/copiar-banco.mjs";
import { restaurarBanco } from "../scripts/restaurar-banco.mjs";

const { ambienteDaRequisicao } = await import("../worker/ambiente.ts");
const executar = promisify(execFile);
const idFicticio = "12345678-1234-4123-8123-123456789abc";
const textoDificil = `Olá, ação; "aspas" e 'apóstrofos'\nlinha \\n literal\r\nBEGIN TRANSACTION; COMMIT; -- fim 🎓`;

const repetir = (texto, bytes) => {
  const inteiro = texto.repeat(Math.ceil(bytes / Buffer.byteLength(texto)));
  return inteiro.slice(0, texto.length * Math.floor(bytes / Buffer.byteLength(texto)));
};
const trechoGrande = "á'\"🎓;\\n ";
const maiorComando = (sql) => Math.max(...separarComandos(sql).map((comando) => Buffer.byteLength(comando)));

// cada teste usa um projeto próprio e nunca encosta no banco do portal
async function criarProjeto(t) {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep copia-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  for (const item of ["scripts", "drizzle", "package.json", "wrangler.jsonc"])
    await cp(item, path.join(pasta, item), { recursive: true });
  await symlink(path.resolve("node_modules"), path.join(pasta, "node_modules"), "junction");
  const npm = async (...argumentos) =>
    executar("npm", ["run", "--silent", ...argumentos], {
      cwd: pasta,
      env: { ...process.env, CI: "1", HOME: pasta, XDG_CONFIG_HOME: pasta, WRANGLER_SEND_METRICS: "false" },
    });
  const abrir = async (tarefa) => {
    const { env, dispose } = await getPlatformProxy({
      configPath: path.join(pasta, "wrangler.jsonc"),
      persist: { path: path.join(pasta, ".wrangler/state/v3") },
      remoteBindings: false,
    });
    try {
      return await tarefa(env.DB);
    } finally {
      await dispose();
    }
  };
  return { pasta, npm, abrir };
}

// abre como na hospedagem, que recusa um banco sem as migrações
async function visitar(DB) {
  const { garantirBanco } = await import(`../db/inicializar.ts?copia=${Math.random()}`);
  await ambienteDaRequisicao.run({ DB, AMBIENTE: "producao" }, () => garantirBanco());
}

const listar = async (DB, sql) => (await DB.prepare(sql).all()).results;
async function retratar(DB) {
  const objetos = await listar(
    DB,
    `SELECT type, name, tbl_name FROM sqlite_master
     WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY type, name`,
  );
  const linhas = {};
  for (const { name } of objetos.filter(({ type }) => type === "table"))
    linhas[name] = (await listar(DB, `SELECT * FROM "${name}"`)).map((linha) => JSON.stringify(linha)).sort();
  return { objetos, linhas, contadores: await listar(DB, "SELECT * FROM sqlite_sequence ORDER BY name") };
}

const falhar = async (tarefa, padrao) =>
  assert.rejects(tarefa, (erro) => {
    assert.match(erro.stderr, padrao);
    return true;
  });

test("a cópia feita pelos comandos volta inteira em um banco vazio", { timeout: 240000 }, async (t) => {
  const origem = await criarProjeto(t);
  await origem.npm("db:migrate:local");
  const antes = await origem.abrir(async (DB) => {
    await visitar(DB);
    await DB.batch([
      DB.prepare("INSERT INTO entradas_painel (id, acesso_id, nome, cargo) VALUES (1, 1, 'Pessoa fictícia', 'geral')"),
      DB.prepare("INSERT INTO acoes_painel (entrada_id, resumo, recurso) VALUES (1, 'Notícia cadastrada', 'noticias')"),
      DB.prepare("INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('Zoé', '2DS', 'Teste', 'Texto', ?)").bind(textoDificil),
      DB.prepare("INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('Nulo', '2DS', 'Teste', 'Nulo', 'antes' || char(0) || 'depois')"),
      DB.prepare("INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem) VALUES (900, 'A', '2DS', 'Teste', 'Apagada', 'x')"),
      DB.prepare("DELETE FROM mensagens WHERE id = 900"),
      // tabelas do teste para valores que o portal ainda não grava
      DB.prepare(`CREATE TABLE valores (id INTEGER PRIMARY KEY, texto TEXT, inteiro INTEGER, fracao REAL, dados BLOB)`),
      DB.prepare(`INSERT INTO valores VALUES (1, NULL, NULL, NULL, NULL), (2, '', 9007199254740993, 0.1, X'00ff27'),
        (3, 'a' || char(0) || 'b', -9223372036854775808, 1e300, X'')`),
      DB.prepare("CREATE TABLE grandes (codigo TEXT, texto TEXT CHECK (json_valid(texto)), dados BLOB CHECK (length(dados) <> 40000))"),
      DB.prepare("INSERT INTO grandes VALUES ('a', ?, zeroblob(1))").bind(JSON.stringify(repetir(trechoGrande, 150000))),
      DB.prepare("INSERT INTO grandes VALUES ('b', ?, CAST(? AS BLOB))").bind(JSON.stringify(repetir(trechoGrande, 850000)), new Uint8Array(900000).map((_, i) => i * 7)),
      DB.prepare("INSERT INTO grandes VALUES ('c', ?, NULL)").bind(JSON.stringify("\r" + "x".repeat(1100000)) + "\r"),
      DB.prepare(`CREATE TABLE vazia (id INTEGER PRIMARY KEY)`),
      DB.prepare("INSERT INTO campeonatos (id, slug, nome, modalidade, ano) VALUES (1, 'copa', 'Copa fictícia', 'Futsal', 2026)"),
      DB.prepare("INSERT INTO fases_campeonato (id, campeonato_id, nome) VALUES (1, 1, 'Final')"),
      DB.prepare("INSERT INTO partidas (id, campeonato_id, fase_id) VALUES (2, 1, 1)"),
      DB.prepare("INSERT INTO partidas (id, campeonato_id, fase_id, ordem, proxima_partida_id) VALUES (1, 1, 1, 1, 2)"),
    ]);
    return retratar(DB);
  });
  assert.ok(antes.linhas.entradas_painel.length && antes.linhas.ensalamentos.length);

  await origem.npm("db:copiar");
  const [nome] = await readdir(path.join(origem.pasta, "copias"));
  const arquivo = path.join(origem.pasta, "copias", nome);
  assert.ok(maiorComando(lerCopia(await readFile(arquivo, "utf8"))) <= 100000);
  if (process.platform !== "win32") assert.equal((await stat(arquivo)).mode & 0o777, 0o600);

  const destino = await criarProjeto(t);
  await destino.npm("db:restaurar", "--", arquivo);
  await destino.abrir(async (DB) => {
    assert.deepEqual(await retratar(DB), antes);
    const exato = await listar(DB, "SELECT CAST(inteiro AS TEXT) AS inteiro, hex(texto) AS texto, typeof(dados) AS tipo FROM valores ORDER BY id");
    assert.deepEqual(exato.slice(1), [
      { inteiro: "9007199254740993", texto: "", tipo: "blob" },
      { inteiro: "-9223372036854775808", texto: "610062", tipo: "blob" },
    ]);
    assert.equal((await DB.prepare("SELECT mensagem FROM mensagens WHERE nome = 'Zoé'").first()).mensagem, textoDificil);
    // o portal reconhece o banco pronto e não repete a carga nem as migrações
    await visitar(DB);
    const depois = await retratar(DB);
    assert.deepEqual(depois.linhas.conteudos, antes.linhas.conteudos);
    assert.deepEqual(depois.linhas.d1_migrations, antes.linhas.d1_migrations);
    assert.deepEqual(depois.linhas.ensalamentos, antes.linhas.ensalamentos);
    const nova = await DB.prepare(
      "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('B', '2DS', 'Teste', 'Nova', 'x') RETURNING id",
    ).first();
    assert.equal(nova.id, 901);
  });

  // com dados no destino nada muda, mesmo com a cópia certa
  const cheio = await destino.abrir(retratar);
  await falhar(destino.npm("db:restaurar", "--", arquivo), /já tem dados/);
  assert.deepEqual(await destino.abrir(retratar), cheio);

  // as migrações reconhecem o banco restaurado como atualizado
  await destino.npm("db:migrate:local");
  assert.deepEqual((await destino.abrir(retratar)).linhas.d1_migrations, antes.linhas.d1_migrations);
});

test("a pasta das cópias fica fora do git e do servidor local", async () => {
  assert.match(await readFile("vite.config.ts", "utf8"), /"\*\*\/copias\/\*\*"/);
  assert.match(await readFile(".gitignore", "utf8"), /^\/copias\/$/m);
});

test("recusa arquivo cortado, alterado ou de outro sistema sem tocar no banco", () => {
  const sql = ordenarCopia("CREATE TABLE a (id INTEGER);\nINSERT INTO a VALUES (1);\nINSERT INTO a VALUES (2);");
  const copia = selarCopia(sql);
  assert.equal(lerCopia(copia), sql);
  assert.throws(() => lerCopia(copia.slice(0, -10)), /cortado ou foi alterado/);
  assert.throws(() => lerCopia(copia.replace("(2)", "(3)")), /cortado ou foi alterado/);
  for (const outro of ["", "SQLite format 3\0", "-- MySQL dump\nCREATE TABLE a (id INT);", sql])
    assert.throws(() => lerCopia(outro), /não é uma cópia feita por este portal/);
});

test("separa os comandos sem se confundir com textos, comentários e gatilhos", () => {
  const comandos = [
    "CREATE TABLE a (id INTEGER, texto TEXT DEFAULT ';')",
    "INSERT INTO a VALUES (1, 'x; ''y''\nCREATE TABLE b;')",
    `CREATE TRIGGER g AFTER INSERT ON a WHEN CASE WHEN new.id THEN 1 ELSE 0 END BEGIN
      UPDATE a SET texto = CASE WHEN id THEN 'END;' ELSE ';' END; -- fim; END;
      DELETE FROM a WHERE id = 0;
    END`,
    'CREATE INDEX "i;1" ON a (id)',
  ];
  assert.deepEqual(separarComandos(comandos.join(";\n") + ";"), comandos);
  assert.throws(() => separarComandos("INSERT INTO a VALUES ('sem fim"), /incompleto/);
  assert.throws(() => separarComandos("CREATE TABLE a (id INTEGER"), /incompleto/);
});

test("coloca tabelas, dados, contadores, índices e gatilhos na ordem dos vínculos", () => {
  const ordenada = ordenarCopia(`PRAGMA defer_foreign_keys=TRUE;
    CREATE TABLE IF NOT EXISTS "filha" (id INTEGER PRIMARY KEY AUTOINCREMENT, mae INTEGER REFERENCES mae(id));
    INSERT INTO "filha" ("id","mae") VALUES(1,1);
    CREATE TABLE \`mae\` (id INTEGER PRIMARY KEY, proxima INTEGER REFERENCES mae(id));
    INSERT INTO "mae" ("id","proxima") VALUES(1,2);
    INSERT INTO "mae" ("id","proxima") VALUES(2,NULL);
    DELETE FROM sqlite_sequence;
    INSERT INTO "sqlite_sequence" ("name","seq") VALUES('filha',7);
    ANALYZE sqlite_schema;
    INSERT INTO "sqlite_stat1" ("tbl","idx","stat") VALUES('mae',NULL,'2');
    CREATE TRIGGER g AFTER INSERT ON filha BEGIN DELETE FROM mae; END;
    CREATE INDEX i ON filha (mae);`);
  assert.deepEqual(
    separarComandos(ordenada).map((comando) => comando.match(/^(?:PRAGMA|DELETE|CREATE \w+|INSERT INTO "\w+")/)[0]),
    ["PRAGMA", "CREATE TABLE", "CREATE TABLE", 'INSERT INTO "mae"', 'INSERT INTO "mae"', 'INSERT INTO "filha"',
      "DELETE", 'INSERT INTO "sqlite_sequence"', "CREATE INDEX", "CREATE TRIGGER"],
  );
  assert.throws(() => ordenarCopia("DROP TABLE a;"), /não reconhecido/);
});

test("divide registros grandes sem quebrar textos, dados ou regras da tabela", () => {
  const texto = repetir(trechoGrande, 1000000) + "\0\r\n";
  const dados = Buffer.from(Uint8Array.from({ length: 700000 }, (_, i) => i * 31));
  // formato do programa oficial, com quebra de linha trocada por função
  const oficial = `CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, texto TEXT NOT NULL CHECK (length(texto) > 200000), dados BLOB);
    INSERT INTO "t" ("id","texto","dados") VALUES(9007199254740993,CAST(X'${Buffer.from(texto).toString("hex")}' AS TEXT),X'${dados.toString("hex")}');
    INSERT INTO "t" ("id","texto","dados") VALUES(5,replace('${repetir(trechoGrande, 300000).replaceAll("'", "''")}\n','\n',char(10)),NULL);
    CREATE TRIGGER g AFTER INSERT ON t BEGIN DELETE FROM t; END;`;
  const sql = ordenarCopia(oficial);
  assert.ok(maiorComando(sql) <= 100000);
  const banco = new DatabaseSync(":memory:");
  const direto = new DatabaseSync(":memory:");
  try {
    banco.exec(sql);
    direto.exec(oficial.replace(/CREATE TRIGGER.*/, ""));
    const linhas = "SELECT CAST(id AS TEXT) AS id, hex(texto) AS texto, hex(dados) AS dados, typeof(texto) AS tipo FROM t ORDER BY id";
    assert.ok(banco.prepare(linhas).all().length === 2);
    assert.ok(JSON.stringify(banco.prepare(linhas).all()) === JSON.stringify(direto.prepare(linhas).all()), "conteúdo diferente");
    assert.equal(banco.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get().total, 1);
  } finally {
    banco.close();
    direto.close();
  }
});

test("um registro que não cabe impede a cópia sem mostrar o conteúdo", () => {
  const segredo = "conteudo-reservado ";
  assert.throws(
    () => ordenarCopia(`CREATE TABLE t (id INTEGER PRIMARY KEY, texto TEXT); INSERT INTO t VALUES (77, '${segredo.repeat(120000)}');`),
    (erro) => /tabela t, id 77/.test(erro.message) && !erro.message.includes("reservado"),
  );
  for (const sql of [`${segredo} 1;`, `CREATE TABLE t (id); INSERT INTO t VALUES (${segredo});`])
    assert.throws(() => abrirNaMemoria(ordenarCopia(sql)), (erro) => !/reservado/.test(erro.message));
});

// limita o tamanho dos arquivos para imitar um disco cheio
test("sem espaço não sobra arquivo com nome de cópia pronta", { skip: process.platform === "win32" }, async (t) => {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-disco-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  const salvar = (limite) =>
    executar("sh", ["-c", `ulimit -f ${limite}; exec "$0" "$@"`, process.execPath, "--input-type=module", "-e",
      `import { salvarCopia } from ${JSON.stringify(new URL("../scripts/copiar-banco.mjs", import.meta.url).href)};
       await salvarCopia(${JSON.stringify(path.join(pasta, "portal.sql"))}, "x".repeat(300000)).catch((erro) => { console.error(erro.message); process.exitCode = 1; });`]);
  await falhar(salvar(8), /não há cópia/i);
  assert.deepEqual(await readdir(pasta), []);
  await salvar(100000);
  assert.deepEqual(await readdir(pasta), ["portal.sql"]);
  assert.equal((await stat(path.join(pasta, "portal.sql"))).mode & 0o777, 0o600);
});

test("uma cópia pronta nunca é substituída", async (t) => {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-nomes-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  const arquivo = path.join(pasta, "portal.sql");
  const primeira = await salvarCopia(arquivo, "primeira");
  const segunda = await salvarCopia(arquivo, "segunda");
  assert.equal(primeira, arquivo);
  assert.notEqual(segunda, arquivo);
  assert.equal(await readFile(primeira, "utf8"), "primeira");
  assert.equal(await readFile(segunda, "utf8"), "segunda");

  // comandos separados disputam o mesmo nome ao mesmo tempo
  const disputa = path.join(pasta, "disputa.sql");
  const programa = `import { salvarCopia } from ${JSON.stringify(new URL("../scripts/copiar-banco.mjs", import.meta.url).href)};
    const gravados = await Promise.all(Array.from({ length: 15 }, async (_, i) => {
      const texto = process.pid + "-" + i;
      return [await salvarCopia(${JSON.stringify(disputa)}, texto), texto];
    }));
    console.log(JSON.stringify(gravados));`;
  const saidas = await Promise.all(
    Array.from({ length: 4 }, () => executar(process.execPath, ["--input-type=module", "-e", programa])),
  );
  const gravados = saidas.flatMap(({ stdout }) => JSON.parse(stdout));
  assert.equal(new Set(gravados.map(([nome]) => nome)).size, 60);
  for (const [nome, texto] of gravados) assert.equal(await readFile(nome, "utf8"), texto);
  assert.ok(!(await readdir(pasta)).some((nome) => nome.endsWith(".incompleto")));
});

test("não apaga o arquivo que outro comando está gravando", async (t) => {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-nomes-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  const arquivo = path.join(pasta, "portal.sql");
  await writeFile(`${arquivo}.incompleto`, "de outro comando");
  const gravado = await salvarCopia(arquivo, "minha");
  assert.notEqual(gravado, arquivo);
  assert.equal(await readFile(gravado, "utf8"), "minha");
  // uma falha também só retira a parte criada por este comando
  await assert.rejects(salvarCopia(arquivo, { invalido: true }), /Não há cópia nova/);
  assert.equal(await readFile(`${arquivo}.incompleto`, "utf8"), "de outro comando");
  assert.deepEqual((await readdir(pasta)).sort(), [path.basename(gravado), "portal.sql.incompleto"].sort());
});

// banco em memória com as mesmas funções usadas pelos comandos
function bancoMemoria(sqlite, { falharEm = Infinity, atomico = false, remoto = false } = {}) {
  return {
    nome: "banco-ficticio",
    remoto,
    consultar: async (sql) => sqlite.prepare(sql).all(),
    importar: async (sql) => {
      const comandos = separarComandos(sql);
      sqlite.exec("PRAGMA foreign_keys = OFF");
      if (atomico) sqlite.exec("BEGIN");
      for (const [indice, comando] of comandos.entries()) {
        if (indice === falharEm) {
          if (atomico) sqlite.exec("ROLLBACK");
          throw new Error("queda simulada");
        }
        sqlite.exec(comando);
      }
      if (atomico) sqlite.exec("COMMIT");
    },
  };
}

async function copiaMigrada(alterar = "") {
  const sqlite = new DatabaseSync(":memory:");
  await migrar(sqlite);
  sqlite.exec(alterar);
  const comandos = sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all()
    .map(({ sql }) => sql);
  const linhas = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
    .flatMap(({ name }) => sqlite.prepare(`SELECT * FROM "${name}"`).all().map((linha) =>
      `INSERT INTO "${name}" VALUES(${Object.values(linha).map((valor) =>
        typeof valor === "string" ? `'${valor.replaceAll("'", "''")}'` : String(valor)).join(",")})`));
  sqlite.close();
  return selarCopia(ordenarCopia([...comandos, ...linhas].join(";\n") + ";"));
}

test("uma queda no meio avisa se o banco ficou incompleto e não apaga nada", async () => {
  const copia = await copiaMigrada();
  for (const [opcoes, padrao, sobra] of [
    [
      { falharEm: 60 },
      /FICOU INCOMPLETO[\s\S]*Não use[\s\S]*Renomeie[\s\S]*docs-dev\/recuperacao\.md[\s\S]*queda simulada/,
      true,
    ],
    [{ falharEm: 60, atomico: true }, /Nada foi gravado[\s\S]*queda simulada/, false],
  ]) {
    const sqlite = new DatabaseSync(":memory:");
    try {
      await assert.rejects(restaurarBanco(copia, bancoMemoria(sqlite, opcoes)), padrao);
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM sqlite_master").get().total > 0, sobra);
    } finally {
      sqlite.close();
    }
  }
  // sem resposta do banco não dá para afirmar que está tudo certo
  let consultas = 0;
  const mudo = {
    nome: "x",
    consultar: async () => {
      if (consultas++) throw new Error("sem rede");
      return [];
    },
    importar: async () => {
      throw new Error("queda simulada");
    },
  };
  await assert.rejects(restaurarBanco(copia, mudo), /PODE TER FICADO INCOMPLETO/);
});

test("a conferência final percebe linhas, contadores, índices e gatilhos que faltam", async () => {
  const copia = await copiaMigrada(`INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('A','B','C','D','E')`);
  for (const estrago of [
    "DELETE FROM mensagens",
    "DROP INDEX conteudos_tipo_idx",
    "DROP TRIGGER salas_por_horario_insert",
    "UPDATE sqlite_sequence SET seq = 0 WHERE name = 'mensagens'",
  ]) {
    const sqlite = new DatabaseSync(":memory:");
    try {
      const destino = bancoMemoria(sqlite);
      const importar = destino.importar;
      destino.importar = async (sql) => {
        await importar(sql);
        sqlite.exec(estrago);
      };
      await assert.rejects(restaurarBanco(copia, destino), /FICOU INCOMPLETO/, estrago);
    } finally {
      sqlite.close();
    }
  }
});

test("compara as contagens de cada tabela", async () => {
  const a = new DatabaseSync(":memory:"), b = new DatabaseSync(":memory:");
  try {
    a.exec("CREATE TABLE x (id); CREATE TABLE y (id); INSERT INTO x VALUES (1), (2)");
    b.exec("CREATE TABLE x (id); CREATE TABLE y (id); INSERT INTO x VALUES (1)");
    assert.deepEqual(await conferirContagens(bancoMemoria(a), bancoMemoria(b)), [
      { tabela: "x", origem: 2, destino: 1 },
      { tabela: "y", origem: 0, destino: 0 },
    ]);
  } finally {
    a.close();
    b.close();
  }
});

test("a hospedagem só recebe a cópia depois do nome do banco e com as migrações registradas", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    const destino = bancoMemoria(sqlite, { remoto: true });
    let consultas = 0;
    const consultar = destino.consultar;
    destino.consultar = (sql) => (consultas++, consultar(sql));
    const copia = await copiaMigrada();
    for (const resposta of ["", "sim", "outro-banco"])
      await assert.rejects(restaurarBanco(copia, destino, { perguntar: async () => resposta }), /cancelada/);
    const semRegistro = await copiaMigrada("DROP TABLE d1_migrations");
    await assert.rejects(
      restaurarBanco(semRegistro, destino, { perguntar: async () => "banco-ficticio" }),
      /db:migrate:local/,
    );
    assert.equal(consultas, 0);

    // conta no formato antigo não entraria na hospedagem
    const avisos = [];
    const antiga = await copiaMigrada(`INSERT INTO acessos_painel (cargo, vaga, nome, resumo, sal, busca)
      VALUES ('presidente', 1, 'Pessoa fictícia', 'pbkdf2-sha256$600000$00', 's', 'b')`);
    await assert.rejects(
      restaurarBanco(antiga, destino, { perguntar: async () => "nao", avisar: (texto) => avisos.push(texto) }),
      /cancelada/,
    );
    assert.match(avisos.join("\n"), /presidente[\s\S]*portal local/);
    await restaurarBanco(copia, destino, { perguntar: async () => "banco-ficticio" });
  } finally {
    sqlite.close();
  }
});

// confere os comandos da hospedagem sem conta e sem rede
test("monta os comandos remotos e lê as respostas do programa oficial", { timeout: 240000 }, async (t) => {
  const { pasta } = await criarProjeto(t);
  assert.throws(() => abrirRemoto({ pasta, executar: async () => assert.fail("não pode chamar") }), /database_id/);
  const configuracao = path.join(pasta, "wrangler.jsonc");
  await writeFile(
    configuracao,
    (await readFile(configuracao, "utf8")).replace(
      '"database_name": "portal-gecep",',
      `"database_name": "portal-gecep", "database_id": "${idFicticio}",`,
    ),
  );
  const chamadas = [];
  // troca só o destino para usar o banco local descartável
  const executarLocal = async (argumentos) => {
    chamadas.push(argumentos);
    assert.equal(argumentos.filter((item) => item === "--remote").length, 1);
    const { stdout } = await executar(
      process.execPath,
      [path.resolve("node_modules/wrangler/bin/wrangler.js"), ...argumentos.map((item) => (item === "--remote" ? "--local" : item))],
      { cwd: pasta, env: { ...process.env, CI: "1", HOME: pasta, XDG_CONFIG_HOME: pasta, WRANGLER_SEND_METRICS: "false" }, maxBuffer: 1e9 },
    );
    return stdout;
  };
  await mkdir(path.join(pasta, "copias"));
  const remoto = abrirRemoto({ pasta, executar: executarLocal });
  assert.equal(remoto.nome, "portal-gecep");

  await executar(process.execPath, [path.resolve("node_modules/wrangler/bin/wrangler.js"),
    "d1", "migrations", "apply", "DB", "--env", "producao", "--local"],
    { cwd: pasta, env: { ...process.env, CI: "1", HOME: pasta, XDG_CONFIG_HOME: pasta } });
  await remoto.consultar(`INSERT INTO entradas_painel (id, acesso_id, nome, cargo) VALUES (1, 1, 'Pessoa fictícia', 'geral');
    INSERT INTO acoes_painel (entrada_id, resumo, recurso) VALUES (1, 'Notícia cadastrada', 'noticias');
    INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('A', 'B', 'C', 'Nulo', 'd''antes' || char(0) || 'depois');
    INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('A', 'B', 'C', 'Grande', replace(hex(zeroblob(40000)), '0', 'á"'))`);
  const medir = () => remoto.consultar("SELECT length(CAST(mensagem AS BLOB)) AS bytes, substr(hex(mensagem), 1, 32) AS inicio FROM mensagens ORDER BY id");
  const mensagens = await medir();
  assert.equal(mensagens[1].bytes, 240000);
  const texto = await copiarBanco(remoto);
  assert.deepEqual(await readdir(path.join(pasta, "copias")), [], "o arquivo de passagem precisa sair");
  await assert.rejects(restaurarBanco(texto, remoto, { perguntar: async () => remoto.nome }), /já tem dados/);
  assert.ok(!chamadas.some((itens) => itens.includes("--file")));
  await rename(path.join(pasta, ".wrangler/state"), path.join(pasta, ".wrangler/guardado"));
  await restaurarBanco(texto, remoto, { perguntar: async () => remoto.nome });
  assert.deepEqual(await medir(), mensagens);
  assert.ok(maiorComando(lerCopia(texto)) <= 100000);

  const comum = ["--config", configuracao, "--env", "producao", "--remote"];
  const exportar = chamadas.find((itens) => itens[1] === "export");
  assert.deepEqual(exportar.slice(0, 8), ["d1", "export", "DB", ...comum]);
  const importar = chamadas.find((itens) => itens.includes("--file"));
  assert.deepEqual(importar.slice(0, 8), ["d1", "execute", "DB", ...comum]);
});
