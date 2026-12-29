// confere cada etapa no servidor compilado com dados que só existem durante o teste
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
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

// recusa só a gravação do histórico para a troca falhar no último passo
function falharNoHistorico(t, sqlite) {
  sqlite.exec(`CREATE TRIGGER historico_fora BEFORE INSERT ON auditoria_acessos
    BEGIN SELECT RAISE(ABORT, 'D1_ERROR: recusado: SQLITE_CONSTRAINT'); END`);
  const aviso = t.mock.method(console, "error", () => {});
  return () => {
    sqlite.exec("DROP TRIGGER historico_fora");
    aviso.mock.restore();
  };
}
// a tentativa que falhou fica no histórico do painel só como pendente
const lerContas = (sqlite) =>
  JSON.stringify(
    [
      "acessos_painel",
      "pedidos_senha",
      "auditoria_acessos",
      "acoes_painel WHERE situacao = 'concluida'",
    ].map((tabela) => sqlite.prepare("SELECT * FROM " + tabela).all()),
  );
const registros = (sqlite) =>
  sqlite
    .prepare("SELECT autor_nome AS autor, acao, cargo, acesso_id AS alvo FROM auditoria_acessos ORDER BY id")
    .all()
    .map((item) => ({ ...item }));

test("sem o histórico nenhuma etapa da troca vale e a sessão continua aberta", async (t) => {
  const { chamar, cookies, senhaAdmin, base, senha, principal, trocar, sqlite } = await preparar(t);
  // repete a mesma etapa depois da falha e confere que ela deixa um registro só
  async function etapa(jar, method, caminho, corpo, esperado, registro) {
    const antes = lerContas(sqlite);
    const quantos = registros(sqlite).length;
    const religar = falharNoHistorico(t, sqlite);
    const falha = await chamar(caminho, { jar, method, corpo, esperado: 503 });
    religar();
    const texto = await falha.text();
    assert.match(JSON.parse(texto).erro, /Nada foi alterado\./);
    assert.doesNotMatch(texto, /D1_ERROR|"senha"/);
    assert.equal(falha.headers.get("set-cookie")?.includes("gecep_sessao") ?? false, false);
    assert.equal(lerContas(sqlite), antes);
    await chamar("/painel", { jar });
    const resposta = await chamar(caminho, { jar, method, corpo, esperado });
    const dados = await resposta.json();
    const novos = registros(sqlite).slice(quantos);
    const alvo = registro.alvo ?? dados.id;
    assert.deepEqual(novos, [{ cargo: "geral", autor: principal.nome, ...registro, alvo }]);
    return dados;
  }
  const revisado = { senhaAtual: senhaAdmin, confirmado: true };
  const titulares = [];
  for (const cargo of ["presidente", "vice-presidente", "primeiro-secretario"]) {
    const login = cargo.replace("-", "");
    const criado = await etapa(
      cookies,
      "POST",
      "/api/acessos",
      { ...revisado, cargo, login, nome: cargo },
      201,
      { acao: "criou", cargo },
    );
    const jar = await entrarNoTeste(chamar, login, criado.senha);
    const pessoal = "teste.titular." + login;
    await etapa(
      jar,
      "POST",
      "/api/senha-geral",
      {
        acao: "ativar",
        confirmado: true,
        senhaAtual: criado.senha,
        novaSenha: pessoal,
        repetirSenha: pessoal,
      },
      200,
      { acao: "definiu a senha pessoal", autor: cargo, cargo, alvo: criado.id },
    );
    titulares.push({ cargo, senha: pessoal, jar: await entrarNoTeste(chamar, login, pessoal) });
  }
  const { pedidoId } = await etapa(
    cookies,
    "PUT",
    "/api/acessos",
    { ...base, solicitar: true },
    201,
    { acao: "solicitou autorização", alvo: principal.id },
  );
  for (const titular of titulares)
    await etapa(
      titular.jar,
      "POST",
      "/api/senha-geral",
      { acao: "aprovar", pedidoId, senhaAtual: titular.senha, confirmado: true },
      200,
      { acao: "aprovou o pedido", autor: titular.cargo, alvo: principal.id },
    );
  await etapa(
    cookies,
    "PUT",
    "/api/acessos",
    { ...base, pedidoId, novaSenha: senha, repetirSenha: senha },
    200,
    { acao: "trocou a senha", alvo: principal.id },
  );
  // quem trocou continua conectado e a senha antiga já não entra
  await chamar("/api/acessos");
  await trocar(pedidoId, 403);
  await entrarNoTeste(chamar, "admin", senha, true);
  const depois = { senhaAtual: senha, confirmado: true };
  const conta = { cargo: "esportes", nome: "Esportes", login: "esportes" };
  const { id } = await etapa(cookies, "POST", "/api/acessos", { ...depois, ...conta }, 201, {
    acao: "criou",
    cargo: "esportes",
  });
  await etapa(cookies, "PUT", "/api/acessos", { ...depois, ...conta, id }, 200, {
    acao: "trocou a senha",
    cargo: "esportes",
  });
  await etapa(cookies, "DELETE", "/api/acessos", { ...depois, id }, 200, {
    acao: "revogou",
    cargo: "esportes",
    alvo: id,
  });
});

test("o mesmo pedido em duas abas vale uma vez e deixa um registro só", async (t) => {
  const { chamar, cookies, senhaAdmin, senha, base, principal, responder, sqlite } =
    await preparar(t);
  // envia o mesmo corpo duas vezes sem esperar a primeira resposta
  async function emDuasAbas(jar, method, caminho, corpo, sucesso, acao, registrosEsperados = 1) {
    const cookie = [...jar].map(([nome, valor]) => nome + "=" + valor).join("; ");
    const enviar = () =>
      responder(
        new Request("http://localhost" + caminho, {
          method,
          headers: { cookie, origin: "http://localhost", "content-type": "application/json" },
          body: JSON.stringify({ confirmado: true, ...corpo }),
        }),
      );
    const respostas = await Promise.all([enviar(), enviar()]);
    assert.deepEqual(respostas.map((item) => item.status).sort(), [sucesso, 409], acao);
    const iguais = registros(sqlite).filter((item) => item.acao === acao);
    assert.equal(iguais.length, registrosEsperados, acao);
    return respostas.find((item) => item.status === sucesso).json();
  }
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin, false);
  for (const [posicao, titular] of titulares.entries()) {
    await emDuasAbas(
      titular.sessaoProvisoria,
      "POST",
      "/api/senha-geral",
      {
        acao: "ativar",
        senhaAtual: titular.provisoria,
        novaSenha: titular.senha,
        repetirSenha: titular.senha,
      },
      200,
      "definiu a senha pessoal",
      posicao + 1,
    );
    titular.jar = await entrarNoTeste(chamar, titular.login, titular.senha);
  }
  const { pedidoId } = await emDuasAbas(
    cookies,
    "PUT",
    "/api/acessos",
    { ...base, solicitar: true },
    201,
    "solicitou autorização",
  );
  for (const [posicao, titular] of titulares.entries())
    await emDuasAbas(
      titular.jar,
      "POST",
      "/api/senha-geral",
      { acao: "aprovar", pedidoId, senhaAtual: titular.senha },
      200,
      "aprovou o pedido",
      posicao + 1,
    );
  await emDuasAbas(
    cookies,
    "PUT",
    "/api/acessos",
    { ...base, pedidoId, novaSenha: senha, repetirSenha: senha },
    200,
    "trocou a senha",
  );
  const conta = sqlite.prepare("SELECT versao FROM acessos_painel WHERE id = ?").get(principal.id);
  assert.equal(conta.versao, 2);
});

// derruba a conexão no lote que grava o histórico, com ou sem a gravação concluída
function perderResposta(t, { d1, sqlite }, gravou) {
  const { batch } = d1;
  const aviso = t.mock.method(console, "error", () => {});
  let quedas = 0;
  d1.batch = async (comandos) => {
    const antes = registros(sqlite).length;
    sqlite.exec("SAVEPOINT conexao");
    const resultado = await batch(comandos).finally(() => {
      if (registros(sqlite).length > antes) quedas += 1;
      if (quedas && !gravou) sqlite.exec("ROLLBACK TO conexao");
      sqlite.exec("RELEASE conexao");
    });
    if (quedas) throw new Error("D1_ERROR: Network connection lost.");
    return resultado;
  };
  return () => {
    d1.batch = batch;
    aviso.mock.restore();
    assert.equal(quedas, 1);
  };
}
const duvida = {
  propria: "Tente entrar com a senha nova e, se não funcionar, use a anterior.",
  acessos: "Atualize a página e confira a lista de acessos e o histórico antes de repetir.",
  pedido: "Atualize a página e confira o pedido antes de repetir.",
};

for (const gravou of [true, false])
  test(`sem a resposta do banco o aviso não afirma nada e repetir é seguro (${gravou ? "gravou" : "não gravou"})`, async (t) => {
    const portal = await preparar(t);
    const { chamar, cookies, senhaAdmin, senha, base, sqlite, consultar } = portal;
    // depois da queda repete o mesmo envio e confere que só existe um registro
    async function etapa(jar, method, caminho, corpo, texto, acao, sucesso, repetida) {
      const quantos = () => registros(sqlite).filter((item) => item.acao === acao).length;
      const antes = quantos();
      const opcoes = { jar, method, corpo: { confirmado: true, ...corpo } };
      const voltar = perderResposta(t, portal, gravou);
      const falha = await chamar(caminho, { ...opcoes, esperado: 503 });
      voltar();
      assert.equal(
        (await falha.json()).erro,
        `Não foi possível confirmar a alteração. ${texto}`,
        acao,
      );
      assert.equal(falha.headers.get("set-cookie")?.includes("gecep_sessao") ?? false, false);
      assert.equal(quantos(), antes + Number(gravou), acao);
      const resposta = await chamar(caminho, { ...opcoes, esperado: gravou ? repetida : sucesso });
      assert.equal(quantos(), antes + 1, acao);
      return resposta.json();
    }
    const revisado = { senhaAtual: senhaAdmin };
    const titulares = [];
    for (const cargo of ["presidente", "vice-presidente", "primeiro-secretario"]) {
      const login = cargo.replace("-", "");
      const provisoria = "senha.provisoria." + login;
      await etapa(
        cookies,
        "POST",
        "/api/acessos",
        { ...revisado, cargo, login, nome: cargo, novaSenha: provisoria },
        duvida.acessos,
        "criou",
        201,
        409,
      );
      const { itens } = await (await chamar("/api/acessos")).json();
      assert.equal(itens.filter((item) => item.login === login).length, 1);
      const pessoal = "teste.titular." + login;
      await etapa(
        await entrarNoTeste(chamar, login, provisoria),
        "POST",
        "/api/senha-geral",
        { acao: "ativar", senhaAtual: provisoria, novaSenha: pessoal, repetirSenha: pessoal },
        duvida.propria,
        "definiu a senha pessoal",
        200,
        401,
      );
      titulares.push({ senha: pessoal, jar: await entrarNoTeste(chamar, login, pessoal) });
    }
    await etapa(
      cookies,
      "PUT",
      "/api/acessos",
      { ...base, solicitar: true },
      duvida.acessos,
      "solicitou autorização",
      201,
      409,
    );
    const { id: pedidoId } = await consultar();
    for (const titular of titulares) {
      await etapa(
        titular.jar,
        "POST",
        "/api/senha-geral",
        { acao: "aprovar", pedidoId, senhaAtual: titular.senha },
        duvida.pedido,
        "aprovou o pedido",
        200,
        409,
      );
      assert.equal((await consultar(titular.jar)).votos.find((voto) => voto.meu).aprovado, true);
    }
    const troca = { ...base, pedidoId, novaSenha: senha, repetirSenha: senha };
    await etapa(
      cookies,
      "PUT",
      "/api/acessos",
      troca,
      duvida.propria,
      "trocou a senha",
      200,
      401,
    );
    // a senha nova entra e nem uma nova sessão usa o pedido outra vez
    const jar = await entrarNoTeste(chamar, "admin", senha, true);
    await chamar("/api/acessos", {
      jar,
      method: "PUT",
      corpo: { ...troca, senhaAtual: senha, novaSenha: "outra.senha.geral", repetirSenha: "outra.senha.geral" },
      esperado: 409,
    });
    assert.equal(
      sqlite.prepare("SELECT versao FROM acessos_painel WHERE login = 'admin'").get().versao,
      2,
    );
    assert.deepEqual(
      sqlite.prepare("SELECT estado FROM pedidos_senha").all().map((item) => item.estado),
      ["concluido"],
    );
    // uma conta comum revogada também não é revogada de novo
    const conta = await chamar("/api/acessos", {
      jar,
      method: "POST",
      esperado: 201,
      corpo: {
        cargo: "esportes",
        login: "esportes",
        nome: "Esportes",
        senhaAtual: senha,
        confirmado: true,
      },
    });
    const comum = await conta.json();
    await etapa(
      jar,
      "DELETE",
      "/api/acessos",
      { senhaAtual: senha, id: comum.id },
      duvida.acessos,
      "revogou",
      200,
      404,
    );
  });

test("uma falha antes da gravação garante que nada mudou", async (t) => {
  const { chamar, cookies, senhaAdmin, senha, base, pedir, d1, sqlite } = await preparar(t);
  const { prepare } = d1;
  t.mock.method(console, "error", () => {});
  // derruba uma leitura que acontece antes do lote
  async function falharAntes(leitura, jar, method, caminho, corpo) {
    const antes = lerContas(sqlite);
    const cair = async () => {
      throw new Error("D1_ERROR: Network connection lost.");
    };
    const comando = { bind: () => comando, first: cair, all: cair, run: cair };
    d1.prepare = (sql) => (leitura.test(sql) ? comando : prepare(sql));
    const falha = await chamar(caminho, { jar, method, corpo, esperado: 503 });
    d1.prepare = prepare;
    assert.match((await falha.json()).erro, /Nada foi alterado\.$/);
    assert.equal(lerContas(sqlite), antes);
  }
  const titulares = await cadastrarTitulares(chamar, cookies, senhaAdmin, false);
  const [titular] = titulares;
  await falharAntes(
    /SELECT \* FROM acessos_painel WHERE id = \? AND versao/,
    titular.sessaoProvisoria,
    "POST",
    "/api/senha-geral",
    {
      acao: "ativar",
      confirmado: true,
      senhaAtual: titular.provisoria,
      novaSenha: titular.senha,
      repetirSenha: titular.senha,
    },
  );
  for (const item of titulares) await ativarTitular(chamar, item);
  const pedidoId = await pedir();
  const revisado = { confirmado: true, senhaAtual: senhaAdmin };
  const conta = { cargo: "esportes", login: "esportes", nome: "Esportes" };
  const aprovar = { acao: "aprovar", pedidoId, senhaAtual: titulares[0].senha, confirmado: true };
  const novas = { novaSenha: senha, repetirSenha: senha };
  const abrir = { ...revisado, ...conta };
  const trocar = { ...base, ...novas, pedidoId };
  await falharAntes(/WHERE login = \? AND id/, cookies, "POST", "/api/acessos", abrir);
  await falharAntes(/WHERE busca = \?/, cookies, "PUT", "/api/acessos", trocar);
  await falharAntes(/v\.key AS posicao/, titular.jar, "POST", "/api/senha-geral", aprovar);
});

// lê a pasta das rotas para uma rota nova entrar na conferência sem mudar o teste
async function listarRotas(pasta, arquivo) {
  const itens = await readdir(pasta, { recursive: true });
  return itens.filter((item) => item === arquivo || item.endsWith("/" + arquivo)).sort();
}

test("a senha provisória só abre o painel, cria a senha pessoal e sai", async (t) => {
  const { chamar, cookies, senhaAdmin, responder, sqlite, objetos } = await preparar(t);
  objetos.set("privado.pdf", { bytes: new Uint8Array([1]), uploaded: new Date() });
  const [titular] = await cadastrarTitulares(chamar, cookies, senhaAdmin, false);
  const jar = titular.sessaoProvisoria;
  const cookie = [...jar].map(([nome, valor]) => nome + "=" + valor).join("; ");
  const pedir = (method, caminho, comSessao = true) =>
    responder(
      new Request("http://localhost" + caminho, {
        method,
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
          ...(comSessao ? { cookie } : {}),
        },
        body: ["GET", "HEAD"].includes(method) ? undefined : "{}",
      }),
    );
  // estas respondem a qualquer visitante e continuam iguais para quem está conectado
  const publicas = [
    "GET /api/arquivos/[chave]",
    "GET /api/calendario",
    "GET /api/conteudo",
    "GET /api/documentos-oficiais",
    "GET /api/documentos-oficiais/[chave]",
    "GET /api/eventos",
    "GET /api/eventos/[id]",
    "GET /api/interclasses",
    "GET /api/interclasses/[id]",
    "GET /api/interclasses/[id]/jogos/[jogo]",
    "GET /api/interclasses/[id]/partidas",
    "GET /api/interclasses/[id]/partidas/[jogo]",
    "GET /api/limites",
    "GET /api/mapa",
    "GET /api/modulos",
    "GET /api/representantes",
    "GET /api/representantes/[id]",
    "GET /api/reunioes",
    "GET /api/reunioes/[id]",
    "POST /api/login",
    "POST /api/mensagens",
  ];
  const daSenha = ["GET /api/logout", "POST /api/logout", "GET /api/senha-geral", "POST /api/senha-geral"];
  const conferidas = [];
  const antes = lerContas(sqlite);
  for (const arquivo of await listarRotas("app/api", "route.ts")) {
    const rota = "/api/" + arquivo.replace("/route.ts", "");
    const codigo = await readFile("app/api/" + arquivo, "utf8");
    const metodos = [
      ...codigo.matchAll(/^export (?:async function |function |const |\{ )([A-Z]+)\b/gm),
    ];
    assert.ok(metodos.length, rota);
    for (const [, metodo] of metodos) {
      if (metodo === "HEAD") continue;
      const nome = `${metodo} ${rota}`;
      conferidas.push(nome);
      if (daSenha.includes(nome)) continue;
      const caminho = rota.replace(/\[\w+\]/g, "1");
      if (publicas.includes(nome)) {
        const visitante = await pedir(metodo, caminho, false);
        const conectado = await pedir(metodo, caminho);
        assert.equal(conectado.status, visitante.status, nome);
        continue;
      }
      const resposta = await pedir(metodo, caminho);
      assert.equal(resposta.status, 403, nome);
      assert.equal((await resposta.json()).erro, "Conclua o primeiro acesso para continuar.", nome);
    }
  }
  for (const nome of [...publicas, ...daSenha]) assert.ok(conferidas.includes(nome), nome);
  // as mesmas consultas com rascunhos e dados internos ficam fechadas
  for (const caminho of [
    "/api/arquivos/privado.pdf",
    "/api/calendario?todos=1",
    "/api/conteudo?tipo=noticias&todos=1",
    "/api/documentos-oficiais?todos=1",
    "/api/eventos?todos=1",
    "/api/eventos/1?todos=1",
    "/api/interclasses?todos=1",
    "/api/interclasses/1?todos=1",
    "/api/mapa?todos=1",
    "/api/mapa?exportar=1",
    "/api/mapa?historico=1",
    "/api/representantes?todos=1",
    "/api/representantes/1?todos=1",
    "/api/reunioes?todos=1",
    "/api/reunioes/1?todos=1",
  ])
    assert.equal((await pedir("GET", caminho)).status, 403, caminho);
  assert.equal(lerContas(sqlite), antes);
  // só a página inicial do painel recebe a sessão provisória
  for (const arquivo of await listarRotas("app", "page.tsx")) {
    const codigo = await readFile("app/" + arquivo, "utf8");
    if (arquivo === "painel/page.tsx") continue;
    assert.doesNotMatch(
      codigo,
      /exigirUsuarioPainel\("\/painel"\)|aceitarProvisoria|obterUsuarioPeloToken|conferirSessaoDoPedido/,
      arquivo,
    );
  }
  assert.match(await (await chamar("/painel", { jar })).text(), /Ative sua participação/);
  // a saída vale para a entrada provisória e a ativação aparece para a administração
  const outra = await entrarNoTeste(chamar, titular.login, titular.provisoria);
  const saindo = new Map(outra);
  await chamar("/api/logout", { jar: outra, method: "POST", esperado: 303 });
  assert.equal((await chamar("/painel", { jar: saindo, esperado: 307 })).status, 307);
  await ativarTitular(chamar, titular);
  await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: titular.jar });
  const { historico } = await (await chamar("/api/acessos")).json();
  assert.equal(historico[0].acao, "definiu a senha pessoal");
  assert.equal(historico[0].autor, titular.cargo);
});
