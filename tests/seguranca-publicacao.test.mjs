// usa só o servidor compilado e bancos criados em memória
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { abrirPortalMemoria, migrar } from "./apoio/portal-memoria.mjs";
import { entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { comRelogio } from "./apoio/relogio.mjs";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import { segredoSessao } from "../app/lib/senhas-painel.ts";
import { BancoDesatualizado, garantirBanco, ultimaMigracao } from "../db/inicializar.ts";
import { conferirPacote, conferirProducao } from "../scripts/lib/validar-publicacao.mjs";

async function iniciar(t, variaveis = {}) {
  const portal = await abrirPortalMemoria({ variaveis });
  t.after(() => portal.fechar());
  return portal;
}

test("a compilação não inclui arquivos de credenciais e separa o banco público", async () => {
  for (const arquivo of await readdir("dist", { recursive: true })) {
    assert.doesNotMatch(arquivo, /(^|[/\\])\.(dev\.vars|env|wrangler|aws|git)(\.|[/\\]|$)/);
  }
  const config = JSON.parse(await readFile("dist/server/wrangler.json", "utf8"));
  assert.deepEqual(Object.keys(config.vars), ["AMBIENTE"]);
  assert.equal(
    config.d1_databases[0].database_name,
    config.vars.AMBIENTE === "producao" ? "portal-gecep" : "portal-gecep-local",
  );
});

test("o painel recusa chaves de sessão curtas, de exemplo ou iguais à senha", () => {
  const senha = "senha.apenas.para.conferir.a.configuracao";
  for (const chave of ["", "curta", "troque-por-uma-frase-longa-e-unica", senha]) {
    ambienteDaRequisicao.run({ ADMIN_PASSWORD: senha, SESSION_SECRET: chave }, () => {
      assert.throws(segredoSessao, /SESSION_SECRET/);
    });
  }
});

test("as páginas recebem um código por resposta e as sessões usam conexões seguras", async (t) => {
  const { responder, senhaAdmin } = await iniciar(t);
  const codigos = new Set();
  for (let i = 0; i < 2; i++) {
    const pagina = await responder(new Request("https://localhost/login"));
    assert.equal(pagina.status, 200);
    const h = pagina.headers;
    assert.equal(h.get("x-content-type-options"), "nosniff");
    assert.equal(h.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(h.get("cache-control"), "private, no-store");
    assert.match(h.get("strict-transport-security"), /max-age=/);
    const politica = h.get("content-security-policy");
    assert.match(politica, /form-action 'self'/);
    const codigo = politica.match(/'nonce-([^']+)'/)[1];
    codigos.add(codigo);
    assert.ok((await pagina.text()).includes(`nonce="${codigo}"`));
  }
  assert.equal(codigos.size, 2);
  const entrada = await responder(
    new Request("https://localhost/api/login", {
      method: "POST",
      headers: { origin: "https://localhost" },
      body: new URLSearchParams({
        login: "admin",
        senha: senhaAdmin,
        geral: "1",
        returnTo: "/pasta/..//outro.test",
      }),
    }),
  );
  assert.equal(entrada.status, 303);
  assert.equal(entrada.headers.get("location"), "https://localhost/painel");
  const cookies = entrada.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  for (const cookie of cookies) {
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /; Secure/i);
  }
});

test("sair revoga o acesso no servidor sem desconectar outra entrada nem apagar o histórico", async (t) => {
  const { chamar, cookies, senhaAdmin, sqlite } = await iniciar(t);
  const antigo = new Map(cookies);
  const outra = await entrarNoTeste(chamar, "admin", senhaAdmin, true);
  const saida = await chamar("/api/logout", { esperado: 303 });
  assert.match(saida.headers.get("set-cookie"), /max-age=0/i);
  await chamar("/api/acessos", { jar: antigo, esperado: 401 });
  await chamar("/api/acessos", { jar: outra });
  const linhas = sqlite.prepare("SELECT encerrada_em FROM entradas_painel ORDER BY id").all();
  assert.equal(linhas.length, 2);
  assert.ok(linhas[0].encerrada_em);
  assert.equal(linhas[1].encerrada_em, null);
});

test("pedidos de fora não alteram dados nem encerram a sessão", async (t) => {
  const { responder, chamar, cookies } = await iniciar(t);
  const cookie = "gecep_sessao=" + cookies.get("gecep_sessao");
  for (const headers of [
    { origin: "https://outro.test" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
  ]) {
    for (const [caminho, method] of [
      ["logout", "GET"],
      ["mensagens", "POST"],
      ["acessos", "PUT"],
    ]) {
      const r = await responder(
        new Request("http://localhost/api/" + caminho, { method, headers: { cookie, ...headers } }),
      );
      assert.equal(r.status, 403);
    }
  }
  await chamar("/api/acessos");
});

test("o servidor limita os formulários com ou sem tamanho declarado", async (t) => {
  const { responder, chamar } = await iniciar(t);
  for (const tamanho of [true, false]) {
    const corpo = "x".repeat(65537);
    const r = await responder(
      new Request("http://localhost/api/mensagens", {
        method: "POST",
        headers: tamanho ? { "content-length": String(corpo.length) } : {},
        body: corpo,
      }),
    );
    assert.equal(r.status, 413);
  }
  await chamar("/api/login", { method: "POST", corpo: {}, esperado: 400 });
  await chamar("/api/arquivos", { method: "POST", corpo: {}, esperado: 400 });
});

test("a proteção por login complementa a espera por navegador sem receber a senha", async (t) => {
  const chaves = [];
  const { chamar, senhaAdmin } = await iniciar(t, {
    LIMITE_LOGIN: { limit: async ({ key }) => ({ success: chaves.push(key) === 1 }) },
  });
  const jar = new Map();
  const resposta = await chamar("/api/login", {
    jar,
    method: "POST",
    esperado: 303,
    formulario: { login: "admin", senha: senhaAdmin, geral: "1" },
  });
  assert.deepEqual(chaves, ["admin", "admin"]);
  assert.equal(resposta.headers.get("retry-after"), "60");
  assert.match(resposta.headers.get("location"), /erro=aguarde/);
  assert.equal(jar.has("gecep_sessao"), false);
});

test("o banco novo de produção começa sem valores de exemplo e preserva os demais conteúdos", async (t) => {
  const local = await iniciar(t, { AMBIENTE: "local" });
  const producao = await iniciar(t, { AMBIENTE: "producao" });
  const listar = (portal, tipo) =>
    portal.sqlite.prepare("SELECT COUNT(*) AS total FROM conteudos WHERE tipo = ?").get(tipo).total;
  assert.ok(listar(local, "movimentos") > 0);
  assert.equal(listar(producao, "movimentos"), 0);
  assert.equal(listar(producao, "membros"), 0);
  assert.ok(listar(producao, "noticias") > 0);
  assert.equal(listar(producao, "noticias"), listar(local, "noticias"));
  for (const chave of ["estatuto", "regimento"]) {
    const res = await producao.chamar("/api/documentos-oficiais/" + chave, { esperado: 302 });
    assert.match(
      res.headers.get("location"),
      /^https:\/\/www\.cep\.pr\.gov\.br\/sites\/cep\/files\/documento\//,
    );
  }
});

const tabelas = (sqlite) =>
  sqlite
    .prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map(({ name }) => name);

// abre o banco como outra instância e devolve os comandos enviados
async function abrirInstancia(t, portal, instante = new Date().toISOString()) {
  const banco = { ...portal.d1 };
  const consultas = t.mock.method(banco, "prepare");
  await comRelogio(instante, () =>
    ambienteDaRequisicao.run({ DB: banco, AMBIENTE: "producao" }, () =>
      Promise.all([garantirBanco(), garantirBanco()]),
    ),
  );
  return consultas.mock.calls.map((chamada) => chamada.arguments[0]);
}

test("o portal conhece a última migração da pasta", async () => {
  const ultima = (await readdir("drizzle")).filter((nome) => nome.endsWith(".sql")).sort().at(-1);
  assert.equal(ultimaMigracao, ultima);
});

// troca só o código que muda a cada resposta
const politicaSemCodigo = (resposta) =>
  resposta.headers.get("content-security-policy")?.replace(/'nonce-[^']+'/, "'nonce'");

test("a hospedagem espera a última migração sem criar tabelas e abre na visita seguinte", async (t) => {
  const portal = await abrirPortalMemoria({
    variaveis: { AMBIENTE: "producao" },
    assets: true,
    entrar: false,
  });
  t.after(() => portal.fechar());
  const { chamar, responder, sqlite, senhaAdmin } = portal;
  const formulario = { login: "admin", senha: senhaAdmin, geral: "1" };

  const politicas = [];
  // confere o banco vazio e o banco que parou em uma versão anterior
  for (const versao of ["", "0018", ultimaMigracao.slice(0, 4) - 1 + ""]) {
    if (versao) await migrar(sqlite, versao.padStart(4, "0"));
    const antes = tabelas(sqlite);
    for (const caminho of ["/", "/noticias/1", "/login", "/painel"]) {
      const resposta = await chamar(caminho, { esperado: 503 });
      assert.match(resposta.headers.get("content-type"), /^text\/html/);
      assert.match(resposta.headers.get("cache-control"), /no-store/);
      assert.match(await resposta.text(), /O portal está em preparação/);
      politicas.push(politicaSemCodigo(resposta));
    }
    const semJavascript = await responder(
      new Request("http://localhost/api/login", {
        method: "POST",
        headers: { origin: "http://localhost", accept: "text/html,application/xhtml+xml" },
        body: new URLSearchParams(formulario),
      }),
    );
    assert.equal(semJavascript.status, 503);
    assert.match(semJavascript.headers.get("content-type"), /^text\/html/);
    politicas.push(politicaSemCodigo(semJavascript));
    const api = await chamar("/api/conteudo?tipo=noticias", { esperado: 503 });
    assert.match(api.headers.get("cache-control"), /no-store/);
    assert.match((await api.json()).erro, /O portal está em preparação/);
    await chamar("/api/login", { method: "POST", formulario, esperado: 503 });
    const cabecalho = await responder(new Request("http://localhost/", { method: "HEAD" }));
    assert.equal(cabecalho.status, 503);
    assert.match(cabecalho.headers.get("cache-control"), /no-store/);
    assert.equal(await cabecalho.text(), "");
    politicas.push(politicaSemCodigo(cabecalho));
    await chamar("/favicon.svg");
    assert.deepEqual(tabelas(sqlite), antes);
  }

  // a mesma instância abre logo depois da migração
  await migrar(sqlite);
  const estrutura = tabelas(sqlite);
  // todo aviso em html leva a mesma política das páginas
  const pagina = politicaSemCodigo(await chamar("/"));
  assert.match(pagina, /script-src 'self' 'nonce'/);
  assert.deepEqual(politicas, Array(politicas.length).fill(pagina));
  const { itens } = await (await chamar("/api/conteudo?tipo=noticias")).json();
  assert.ok(itens.length > 0);
  await chamar("/api/login", { method: "POST", formulario, esperado: 303 });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM acessos_painel").get().total, 1);
  assert.deepEqual(tabelas(sqlite), estrutura);

  // repetir a migração não muda nada
  const total = () => sqlite.prepare("SELECT total_changes() AS total").get().total;
  const mudancas = total();
  await migrar(sqlite);
  assert.equal(total(), mudancas);
});

test("uma falha passageira na conferência não é tratada como falta de migração", async (t) => {
  const { d1 } = await iniciar(t, { AMBIENTE: "producao" });
  const banco = { ...d1 };
  const abrir = () =>
    ambienteDaRequisicao.run({ DB: banco, AMBIENTE: "producao" }, () => garantirBanco());
  banco.prepare = () => {
    throw new Error("D1_ERROR: indisponível");
  };
  await assert.rejects(abrir, (erro) => !(erro instanceof BancoDesatualizado));
  banco.prepare = d1.prepare;
  await abrir();
});

// uma nova instância usa o banco pronto e a virada já feita no dia
test("a hospedagem reutiliza a estrutura e a virada do dia", async (t) => {
  const portal = await iniciar(t, { AMBIENTE: "producao" });
  const versao = "portal-" + ultimaMigracao.slice(0, 4) + "-%";
  assert.ok(portal.sqlite.prepare("SELECT 1 FROM cargas_iniciais WHERE chave LIKE ?").get(versao));
  const consultas = await abrirInstancia(t, portal);
  assert.ok(consultas.every((sql) => sql.startsWith("SELECT")), consultas.join("\n"));
  assert.equal(consultas.length, 3);

  // o dia seguinte faz uma única virada
  const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const virada = (sql) => /UPDATE representantes SET ativo = 0/.test(sql);
  assert.equal((await abrirInstancia(t, portal, amanha)).filter(virada).length, 1);
  assert.equal((await abrirInstancia(t, portal, amanha)).filter(virada).length, 0);
  assert.equal(
    portal.sqlite.prepare("SELECT COUNT(*) AS total FROM cargas_iniciais WHERE chave LIKE 'virada%'").get()
      .total,
    1,
  );
});

const antesDaVirada = "2026-12-31T23:59:00-03:00";
const depoisDaVirada = "2027-01-01T00:01:00-03:00";

// prepara o banco no dia 30 com uma turma e um mandato do ano que termina
async function prepararVirada(t) {
  const portal = await comRelogio("2026-12-30T12:00:00-03:00", () =>
    iniciar(t, { AMBIENTE: "producao" }),
  );
  const { sqlite, d1 } = portal;
  const cadastrar = (nome, ano) => {
    const { id } = sqlite
      .prepare(
        `INSERT INTO turmas_atividades (nome, nome_normalizado, turno, tipo, ano)
        VALUES (?, ?, 'manha', 'aula_regular', ?) RETURNING id`,
      )
      .get(nome, nome, ano);
    sqlite
      .prepare(
        `INSERT INTO representantes (turma_atividade_id, nome, nome_normalizado, nivel_ensino, serie, turma,
          turma_normalizada, turno, funcao, ano, publicado)
        VALUES (?, ?, ?, 'medio', '2', 'T', 't', 'manha', 'titular', ?, 1)`,
      )
      .run(id, nome, nome, ano);
  };
  cadastrar("antiga", 2026);
  return {
    sqlite,
    cadastrar,
    // cada visita usa outra instância e devolve quantas linhas o lote alterou
    async visitar(instante, { antesDoLote = () => {}, falha = false } = {}) {
      let alteradas = 0;
      const banco = {
        // a falha acontece depois de as turmas já terem sido arquivadas no lote
        prepare: (sql) =>
          d1.prepare(falha && sql.startsWith("UPDATE representantes") ? "SELECT falha" : sql),
        async batch(comandos) {
          await antesDoLote();
          const total = () => sqlite.prepare("SELECT total_changes() AS total").get().total;
          const antes = total();
          const resultados = await d1.batch(comandos);
          alteradas += total() - antes;
          return resultados;
        },
      };
      await comRelogio(instante, () =>
        ambienteDaRequisicao.run({ DB: banco, AMBIENTE: "producao" }, () => garantirBanco()),
      );
      return alteradas;
    },
    dia: () =>
      sqlite.prepare("SELECT aplicado_em FROM cargas_iniciais WHERE chave = 'virada-diaria'").get()
        .aplicado_em,
    situacao: (nome) => {
      const turma = sqlite.prepare("SELECT ativo FROM turmas_atividades WHERE nome = ?").get(nome);
      const mandato = sqlite.prepare("SELECT ativo FROM representantes WHERE nome = ?").get(nome);
      return [turma.ativo, mandato.ativo];
    },
  };
}

test("uma instância com o relógio atrasado não desfaz a virada do ano", async (t) => {
  const { visitar, cadastrar, dia, situacao } = await prepararVirada(t);
  await visitar(antesDaVirada);
  assert.deepEqual(situacao("antiga"), [1, 1]);
  assert.ok((await visitar(depoisDaVirada)) > 0);
  assert.deepEqual(situacao("antiga"), [0, 0]);
  cadastrar("nova", 2027);
  assert.equal(await visitar(antesDaVirada), 0);
  assert.deepEqual(situacao("nova"), [1, 1]);
  assert.equal(dia(), "2027-01-01");
});

test("uma instância que já passou da primeira conferência não arquiva nada", async (t) => {
  for (const instante of [antesDaVirada, depoisDaVirada]) {
    const { visitar, cadastrar, dia, situacao } = await prepararVirada(t);
    const alteradas = await visitar(instante, {
      antesDoLote: async () => {
        // outra instância termina a virada enquanto esta aguarda o banco
        assert.ok((await visitar(depoisDaVirada)) > 0);
        cadastrar("nova", 2027);
        cadastrar("de outro ano", 2026);
      },
    });
    assert.equal(alteradas, 0);
    assert.deepEqual(situacao("antiga"), [0, 0]);
    assert.deepEqual(situacao("nova"), [1, 1]);
    assert.deepEqual(situacao("de outro ano"), [1, 1]);
    assert.equal(dia(), "2027-01-01");
  }
});

test("vários dias sem visita terminam em uma única virada", async (t) => {
  const { visitar, dia, situacao } = await prepararVirada(t);
  assert.ok((await visitar("2027-02-10T08:00:00-03:00")) > 0);
  assert.deepEqual(situacao("antiga"), [0, 0]);
  assert.equal(dia(), "2027-02-10");
  assert.equal(await visitar("2027-02-10T09:00:00-03:00"), 0);
});

test("uma falha no meio da virada não marca o dia", async (t) => {
  const { visitar, dia, situacao, sqlite } = await prepararVirada(t);
  const inteiro = sqlite.prepare("SELECT * FROM turmas_atividades ORDER BY id");
  const antes = inteiro.all();
  await assert.rejects(visitar(depoisDaVirada, { falha: true }));
  assert.deepEqual(inteiro.all(), antes);
  assert.equal(dia(), "2026-12-30");
  assert.ok((await visitar(depoisDaVirada)) > 0);
  assert.deepEqual(situacao("antiga"), [0, 0]);
  assert.equal(dia(), "2027-01-01");
});

test("uma nova versão não muda a estrutura nem publica um representante oculto", async (t) => {
  const portal = await iniciar(t, { AMBIENTE: "producao" });
  const { sqlite, chamar } = portal;
  const turma = sqlite
    .prepare("SELECT id, ano FROM turmas_atividades WHERE ativo = 1 AND publicado = 1 LIMIT 1")
    .get() ??
    sqlite
      .prepare(
        `INSERT INTO turmas_atividades (nome, nome_normalizado, turno, tipo, ano)
        VALUES ('Turma do teste', 'turmadoteste', 'manha', 'aula_regular', ?) RETURNING id, ano`,
      )
      .get(new Date().getFullYear());
  sqlite
    .prepare(
      `INSERT INTO representantes (turma_atividade_id, nome, nome_normalizado, nivel_ensino, serie, turma,
        turma_normalizada, turno, funcao, ano, ativo, publicado)
      VALUES (?, 'Pessoa oculta', 'pessoaoculta', 'medio', '2', 'T', 't', 'manha', 'titular', ?, 1, 0)`,
    )
    .run(turma.id, turma.ano);
  const conteudos = sqlite.prepare("SELECT COUNT(*) AS total FROM conteudos").get().total;
  sqlite.exec("DELETE FROM cargas_iniciais WHERE chave LIKE 'portal-%'");
  const consultas = await abrirInstancia(t, portal);
  assert.ok(consultas.some((sql) => sql.includes("documentos_oficiais")));
  assert.ok(!consultas.some((sql) => /^\s*(CREATE|DROP|ALTER)\b/.test(sql)));
  assert.deepEqual(
    { ...sqlite.prepare("SELECT ativo, publicado, ja_publicado FROM representantes").get() },
    { ativo: 1, publicado: 0, ja_publicado: 0 },
  );
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM conteudos").get().total, conteudos);
  const lista = await (await chamar("/api/representantes", { jar: new Map() })).text();
  assert.doesNotMatch(lista, /Pessoa oculta/);
});

test("a lista pública procura pelo tipo e pela publicação ao mesmo tempo", async (t) => {
  const { d1, sqlite, chamar } = await iniciar(t);
  const consultas = t.mock.method(d1, "prepare");
  await chamar("/api/conteudo?tipo=projetos", { jar: new Map() });
  const lista = consultas.mock.calls
    .map((chamada) => chamada.arguments[0])
    .find((sql) => sql.startsWith("SELECT * FROM conteudos WHERE tipo = ? AND publicado = 1"));
  assert.ok(lista);
  const valores = Array(lista.split("?").length - 1).fill("projetos");
  const plano = sqlite.prepare("EXPLAIN QUERY PLAN " + lista).all(...valores);
  assert.match(plano[0].detail, /conteudos_tipo_publicado_idx \(tipo=\? AND publicado=\?\)/);
});

// as conferências da publicação não usam a conta real
test("só a simulação pode ficar sem o identificador do banco remoto", () => {
  const config = {
    vars: { AMBIENTE: "producao" },
    d1_databases: [{ binding: "DB", database_name: "portal-gecep" }],
    r2_buckets: [{ binding: "BUCKET", bucket_name: "portal-gecep-arquivos" }],
    secrets: { required: ["ADMIN_LOGIN", "ADMIN_PASSWORD", "SESSION_SECRET"] },
    ratelimits: [{ name: "LIMITE_LOGIN" }],
  };
  assert.doesNotThrow(() => conferirProducao(config, true));
  assert.throws(() => conferirProducao(config), /database_id/);
  config.d1_databases[0].database_id = "00000000-0000-4000-8000-000000000000";
  assert.throws(() => conferirProducao(config), /database_id/);
  config.d1_databases[0].database_id = crypto.randomUUID();
  assert.doesNotThrow(() => conferirProducao(config));
  assert.throws(() => conferirProducao({ ...config, vars: { AMBIENTE: "local" } }), /produção/);
  assert.throws(() => conferirProducao({ ...config, r2_buckets: [] }), /arquivos/);
  assert.throws(() => conferirProducao({ ...config, ratelimits: [] }), /login/);
  assert.throws(() => conferirProducao({ ...config, secrets: {} }), /segredo/);
  config.vars.ADMIN_PASSWORD = "exemplo";
  assert.throws(() => conferirProducao(config), /segredo/);
});

test("a publicação recusa arquivos de banco, chaves e configurações privadas", async (t) => {
  const pasta = await mkdtemp(join(tmpdir(), "gecep-pacote-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  for (const nome of [".dev.vars", ".env.local", "chave.pem", "backup.sql", "dados.sqlite-wal"]) {
    const caminho = join(pasta, nome);
    await writeFile(caminho, "");
    await assert.rejects(conferirPacote(pasta, true), /dados privados/);
    await rm(caminho);
  }
});

// a senha curta de um ambiente antigo não vira padrão de uma instalação pública
test("um banco novo em produção não aceita uma senha inicial curta", async (t) => {
  const { cookies, sqlite, chamar } = await iniciar(t, {
    AMBIENTE: "producao",
    ADMIN_PASSWORD: "curta",
  });
  assert.equal(cookies.has("gecep_sessao"), false);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM acessos_painel").get().total, 0);
  await chamar("/api/acessos", { esperado: 401 });
});
