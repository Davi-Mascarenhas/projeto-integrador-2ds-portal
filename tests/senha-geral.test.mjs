// confere cada etapa no servidor compilado com dados que só existem durante o teste
import test from "node:test";
import assert from "node:assert/strict";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { ativarTitular, cadastrarTitulares, entrarNoTeste, votar } from "./apoio/aprovacoes.mjs";

async function preparar(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, cookies, senhaAdmin, sqlite } = portal;
  const principal = (await (await chamar("/api/acessos")).json()).itens.find(
    (item) => item.loginAmbiente,
  );
  const base = {
    id: principal.id,
    nome: principal.nome,
    login: principal.login,
    senhaAtual: senhaAdmin,
    confirmado: true,
  };
  const senha = "nova.senha.geral*teste";
  const pedir = async (esperado = 201, extras = {}) =>
    (
      await (
        await chamar("/api/acessos", {
          method: "PUT",
          esperado,
          corpo: { ...base, solicitar: true, ...extras },
        })
      ).json()
    ).pedidoId;
  const trocar = async (pedidoId, esperado = 409, extras = {}, jar = cookies) =>
    chamar("/api/acessos", {
      jar,
      method: "PUT",
      esperado,
      corpo: { ...base, novaSenha: senha, repetirSenha: senha, pedidoId, ...extras },
    });
  const consultar = async (jar = cookies) => {
    const resposta = await chamar("/api/senha-geral", { jar });
    assert.match(resposta.headers.get("cache-control"), /no-store/);
    return (await resposta.json()).pedido;
  };
  const total = () => sqlite.prepare("SELECT count(*) AS n FROM pedidos_senha").get().n;
  return { ...portal, principal, base, senha, pedir, trocar, consultar, total };
}

test("o administrador entra sem titulares e só a troca de senha exige as três contas ativas", async (t) => {
  const { chamar, senhaAdmin, cookies, pedir, trocar, consultar, total, sqlite } =
    await preparar(t);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM acessos_painel").get().n, 1);
  const html = await (await chamar("/painel")).text();
  assert.match(html, /Senha do administrador/);
  assert.match(html, /Mensagens recebidas/);
  await chamar("/api/conteudo?tipo=noticias&todos=1");
  await chamar("/api/senha-geral", { jar: new Map(), esperado: 401 });
  await pedir(409);
  await trocar(undefined);
  await trocar("inexistente");
  assert.equal(await consultar(), null);
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin, false);
  await pedir(409);
  for (const titular of titulares) {
    await chamar("/api/senha-geral", { jar: titular.sessaoProvisoria, esperado: 403 });
    await pedir(409);
    await ativarTitular(chamar, titular);
    await chamar("/api/senha-geral", { jar: titular.sessaoProvisoria, esperado: 401 });
    await chamar("/api/acessos", { jar: titular.jar, esperado: 403 });
    assert.equal(await consultar(titular.jar), null);
    assert.match(
      await (await chamar("/painel", { jar: titular.jar })).text(),
      /Senha do administrador/,
    );
  }
  assert.equal(total(), 0);
  await pedir(400, { novaSenha: "antes.da.hora" });
  await pedir(403, { senhaAtual: "incorreta" });
  const pedido = await pedir();
  assert.ok(pedido);
  await pedir(409);
  assert.equal(total(), 1);
  const dados = await consultar();
  assert.equal(dados.votos.length, 3);
  assert.equal(dados.expiraEm - dados.criadoEm, 7 * 24 * 3600);
  assert.equal(dados.votos.filter((v) => v.aprovado).length, 0);
});

test("os votos persistem entre entradas e só liberam uma troca para o pedido aprovado", async (t) => {
  const { chamar, cookies, senhaAdmin, pedir, trocar, consultar, senha, sqlite } =
    await preparar(t);
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin);
  const pedidoId = await pedir();
  await votar(chamar, { jar: cookies, senha: senhaAdmin }, pedidoId, "aprovar", 403);
  await votar(chamar, { ...titulares[0], senha: "senha.errada" }, pedidoId, "aprovar", 403);
  for (const [posicao, titular] of titulares.entries()) {
    const antes = await consultar(titular.jar);
    assert.equal(antes.votos.find((voto) => voto.meu).cargo, titular.cargo);
    assert.equal(antes.votos.filter((voto) => voto.aprovado).length, posicao);
    await trocar(pedidoId);
    await votar(chamar, titular, pedidoId);
    await votar(chamar, titular, pedidoId, "aprovar", 409);
    await votar(chamar, titular, pedidoId, "recusar", 409);
    // simula as respostas em dias diferentes sem depender do relógio do servidor
    sqlite
      .prepare("UPDATE pedidos_senha SET criado_em=criado_em-86400, expira_em=expira_em-86400")
      .run();
  }
  const novaSessao = await entrarNoTeste(chamar, "admin", senhaAdmin, true);
  const dados = await consultar(novaSessao);
  assert.equal(
    dados.votos.every((voto) => voto.aprovado),
    true,
  );
  assert.equal(dados.meuPedido, true);
  await trocar(pedidoId, 409, { nome: "Outro nome" }, novaSessao);
  await trocar(pedidoId, 400, { repetirSenha: "nao.confere" }, novaSessao);
  await trocar(pedidoId, 403, { senhaAtual: "incorreta" }, novaSessao);
  const resultado = await trocar(pedidoId, 200, {}, novaSessao);
  assert.equal("senha" in (await resultado.json()), false);
  assert.equal(await consultar(novaSessao), null);
  await chamar("/api/acessos", { jar: cookies, esperado: 401 });
  const tentativa = await chamar("/api/login", {
    jar: new Map(),
    method: "POST",
    esperado: 303,
    formulario: { login: "admin", senha: senhaAdmin, geral: "1" },
  });
  assert.match(tentativa.headers.get("location"), /erro=1/);
  await entrarNoTeste(chamar, "admin", senha, true);
  await trocar(
    pedidoId,
    409,
    { senhaAtual: senha, novaSenha: "outra.senha.de.teste", repetirSenha: "outra.senha.de.teste" },
    novaSessao,
  );
  assert.equal(sqlite.prepare("SELECT estado FROM pedidos_senha").get().estado, "concluido");
  const historico = sqlite
    .prepare("SELECT resumo FROM acoes_painel WHERE recurso='senha-geral'")
    .all();
  assert.equal(historico.filter((item) => item.resumo.includes("aprovada")).length, 3);
  for (const tabela of [
    "auditoria_acessos",
    "pedidos_senha",
    "entradas_painel",
    "acoes_painel",
    "acessos_painel",
  ]) {
    const texto = JSON.stringify(sqlite.prepare("SELECT * FROM " + tabela).all());
    for (const segredo of [
      senha,
      senhaAdmin,
      ...titulares.flatMap((item) => [item.provisoria, item.senha]),
    ])
      assert.equal(texto.includes(segredo), false);
  }
});

test("recusa, cancelamento, expiração e mudança de titular encerram a autorização", async (t) => {
  const { chamar, cookies, senhaAdmin, pedir, trocar, consultar, sqlite } = await preparar(t);
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin);
  const [presidente, vice, secretario] = titulares;
  const recusado = await pedir();
  await votar(chamar, vice, recusado);
  await votar(chamar, secretario, recusado, "recusar");
  assert.equal(await consultar(), null);
  await votar(chamar, presidente, recusado, "aprovar", 409);
  await trocar(recusado);
  const cancelado = await pedir();
  await votar(chamar, vice, cancelado, "cancelar", 403);
  await votar(chamar, { jar: cookies, senha: senhaAdmin }, cancelado, "cancelar");
  assert.equal(await consultar(), null);
  const expirado = await pedir();
  await Promise.all(titulares.map((titular) => votar(chamar, titular, expirado)));
  assert.equal(
    (await consultar()).votos.every((voto) => voto.aprovado),
    true,
  );
  sqlite.prepare("UPDATE pedidos_senha SET expira_em=unixepoch()-1 WHERE id=?").run(expirado);
  await trocar(expirado);
  const antigo = await pedir();
  await Promise.all(titulares.map((titular) => votar(chamar, titular, antigo)));
  sqlite.prepare("UPDATE acessos_painel SET versao=versao+1 WHERE id=?").run(presidente.id);
  assert.equal(await consultar(), null);
  await trocar(antigo);
  await pedir();
  assert.equal(
    (await consultar()).votos.some((voto) => voto.aprovado),
    false,
  );
});

test("a segunda vaga e os outros cargos não substituem titulares nem alteram a conta geral", async (t) => {
  const { chamar, cookies, senhaAdmin, pedir, trocar, consultar, responder } = await preparar(t);
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin);
  const pedido = await pedir();
  for (const cargo of [
    "presidente",
    "vice-presidente",
    "primeiro-secretario",
    "segundo-secretario",
    "esportes",
  ]) {
    const login = "outro" + cargo.replace("-", "");
    const { senha } = await (
      await chamar("/api/acessos", {
        method: "POST",
        esperado: 201,
        corpo: { cargo, login, nome: "Conta secundária", confirmado: true, senhaAtual: senhaAdmin },
      })
    ).json();
    const jar = await entrarNoTeste(chamar, login, senha);
    await chamar("/api/senha-geral", { jar, esperado: 403 });
    await votar(chamar, { jar, senha }, pedido, "aprovar", 403);
    await trocar(pedido, 403, { senhaAtual: senha }, jar);
    assert.doesNotMatch(
      await (await chamar("/painel", { jar })).text(),
      />Senha do administrador</,
    );
  }
  assert.equal(
    (await consultar()).votos.some((voto) => voto.aprovado),
    false,
  );
  for (const titular of titulares) {
    for (const method of ["DELETE", "PUT"])
      await chamar("/api/acessos", {
        method,
        esperado: 409,
        corpo: { id: titular.id, nome: titular.cargo, senhaAtual: senhaAdmin, confirmado: true },
      });
  }
  await chamar("/api/acessos", {
    method: "POST",
    esperado: 409,
    corpo: {
      cargo: "geral",
      nome: "Sem autorização",
      login: "outrageral",
      senhaAtual: senhaAdmin,
      confirmado: true,
    },
  });
  const cruzada = await responder(
    new Request("http://localhost/api/senha-geral", {
      method: "POST",
      headers: { origin: "https://example.org" },
    }),
  );
  assert.equal(cruzada.status, 403);
  for (let i = 0; i < 5; i++)
    await votar(chamar, { ...titulares[0], senha: "incorreta" }, pedido, "aprovar", 403);
  await votar(chamar, titulares[0], pedido, "aprovar", 429);
});

test("dois envios simultâneos aplicam uma única senha e consomem o pedido uma vez", async (t) => {
  const { chamar, cookies, senhaAdmin, pedir, responder, base, sqlite } = await preparar(t);
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin);
  const pedidoId = await pedir();
  await Promise.all(titulares.map((titular) => votar(chamar, titular, pedidoId)));
  const cookie = [...cookies].map(([nome, valor]) => nome + "=" + valor).join("; ");
  const respostas = await Promise.all(
    ["senha.teste.alfa", "senha.teste.beta"].map((novaSenha) =>
      responder(
        new Request("http://localhost/api/acessos", {
          method: "PUT",
          headers: { cookie, origin: "http://localhost", "content-type": "application/json" },
          body: JSON.stringify({ ...base, pedidoId, novaSenha, repetirSenha: novaSenha }),
        }),
      ),
    ),
  );
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    sqlite.prepare("SELECT versao FROM acessos_painel WHERE login_ambiente=1").get().versao,
    2,
  );
  assert.equal(sqlite.prepare("SELECT estado FROM pedidos_senha").get().estado, "concluido");
});

// o primeiro login reforça a proteção sem mudar a senha nem a conta
test("o formato de senha anterior é atualizado só depois de entrar com a mesma senha", async (t) => {
  const { sqlite, chamar, senhaAdmin, principal } = await preparar(t);
  const { pbkdf2Sync } = await import("node:crypto");
  const sal = "apenas-nos-testes-de-compatibilidade";
  const resumo = pbkdf2Sync(senhaAdmin, sal, 100000, 32, "sha256").toString("hex");
  sqlite
    .prepare("UPDATE acessos_painel SET sal = ?, resumo = ? WHERE id = ?")
    .run(sal, resumo, principal.id);
  await chamar("/api/login", {
    method: "POST",
    jar: new Map(),
    formulario: { login: principal.login, senha: "senha.incorreta", geral: "1" },
    esperado: 303,
  });
  assert.equal(sqlite.prepare("SELECT resumo FROM acessos_painel").get().resumo, resumo);
  const jar = await entrarNoTeste(chamar, principal.login, senhaAdmin, true);
  await chamar("/api/acessos", { jar });
  const acessos = sqlite.prepare("SELECT resumo, sal, versao FROM acessos_painel").all();
  assert.equal(acessos.length, 1);
  assert.notEqual(acessos[0].sal, sal);
  let reforcado = senhaAdmin;
  for (let rodada = 1; rodada <= 6; rodada++)
    reforcado = pbkdf2Sync(reforcado, `${acessos[0].sal}:${rodada}`, 100000, 32, "sha256");
  assert.equal(acessos[0].resumo, "pbkdf2-sha256-6x100000$" + reforcado.toString("hex"));
  assert.equal(acessos[0].versao, 1);
  await entrarNoTeste(chamar, principal.login, senhaAdmin, true);
});

// cada aprovação pertence à operação que os titulares leram
test("a autorização não pode ser transferida para outro administrador ou outra operação", async (t) => {
  const { chamar, cookies, senhaAdmin, pedir, trocar, sqlite } = await preparar(t);
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin);
  const criar = {
    cargo: "geral",
    nome: "Outra conta",
    login: "segunda",
    confirmado: true,
    senhaAtual: senhaAdmin,
  };
  const envio = await chamar("/api/acessos", {
    method: "POST",
    esperado: 201,
    corpo: { ...criar, solicitar: true },
  });
  const { pedidoId } = await envio.json();
  for (const titular of titulares) await votar(chamar, titular, pedidoId);
  await trocar(pedidoId);
  const outra = await (
    await chamar("/api/acessos", { method: "POST", esperado: 201, corpo: { ...criar, pedidoId } })
  ).json();
  const jar = await entrarNoTeste(chamar, "segunda", outra.senha, true);
  const pedidoTroca = await pedir();
  for (const titular of titulares) await votar(chamar, titular, pedidoTroca);
  await trocar(pedidoTroca, 409, { senhaAtual: outra.senha }, jar);
  await votar(chamar, { jar, senha: outra.senha }, pedidoTroca, "cancelar", 409);
  await chamar("/api/acessos", {
    method: "DELETE",
    esperado: 409,
    corpo: { pedidoId: pedidoTroca, id: outra.id, senhaAtual: senhaAdmin, confirmado: true },
  });
  assert.equal(
    sqlite.prepare("SELECT count(*) AS total FROM acessos_painel WHERE cargo='geral'").get().total,
    2,
  );
  await trocar(pedidoTroca, 200);
});
