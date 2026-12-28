// usa só o servidor compilado e bancos criados em memória
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import { segredoSessao } from "../app/lib/senhas-painel.ts";
import { garantirBanco } from "../db/inicializar.ts";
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

// uma nova instância usa o banco pronto e ainda confere os mandatos do dia
test("a hospedagem reutiliza a estrutura concluída da última migração", async (t) => {
  const { d1, sqlite } = await iniciar(t, { AMBIENTE: "producao" });
  const ultima = (await readdir("drizzle")).filter((nome) => nome.endsWith(".sql")).sort().at(-1);
  const versao = "portal-" + ultima.slice(0, 4) + "-%";
  assert.ok(sqlite.prepare("SELECT 1 FROM cargas_iniciais WHERE chave LIKE ?").get(versao));
  const banco = { ...d1 };
  const consultas = t.mock.method(banco, "prepare");
  await ambienteDaRequisicao.run({ DB: banco, AMBIENTE: "producao" }, async () => {
    await Promise.all([garantirBanco(), garantirBanco()]);
  });
  const sql = consultas.mock.calls.map((chamada) => chamada.arguments[0]).join("\n");
  assert.match(sql, /UPDATE representantes SET ativo = 0/);
  assert.doesNotMatch(sql, /CREATE |DROP |ALTER |INSERT INTO conteudos/);
  assert.equal(consultas.mock.calls.length, 4);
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
