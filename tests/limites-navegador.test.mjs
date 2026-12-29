import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import "../scripts/registrar-typescript-testes.mjs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { comRelogio } from "./apoio/relogio.mjs";

// carrega as regras reais que serão executadas com um banco temporário
const { ambienteDaRequisicao } = await import("../worker/ambiente.ts");
const {
  consultarLimite,
  conferirComLimite,
  consumirTentativa,
  identificarRede,
  limparTentativasLogin,
  reservarConfirmacao,
  tempoDeEspera,
} = await import("../app/lib/limites.ts");
const { arquivarCiclosEscolares } = await import("../db/ciclos-anuais.ts");
const novoNavegador = () => crypto.randomUUID();
// usa um navegador novo em cada pedido para medir só a rede ou só a conta
const consumirRede = (acao, rede, agora) => consumirTentativa(acao, novoNavegador(), agora, rede);
const confirmar = (acessoId, senha, agora) =>
  reservarConfirmacao(novoNavegador(), acessoId, senha, agora);
const segredo = "segredo exclusivo dos testes de limite por rede";

// usa as mesmas consultas do servidor sem alterar o banco de desenvolvimento
async function comBanco(executar, ambiente = { SESSION_SECRET: segredo }) {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const arquivo of (await readdir("drizzle"))
      .filter((nome) => nome.endsWith(".sql"))
      .sort()) {
      sqlite.exec(await readFile(`drizzle/${arquivo}`, "utf8"));
    }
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
        return Promise.all(comandos.map((comando) => comando.all()));
      },
    };
    return await ambienteDaRequisicao.run({ DB: d1, ...ambiente }, () => executar(sqlite));
  } finally {
    sqlite.close();
  }
}

// garante que outras abas não consigam ultrapassar os três envios
test("permite somente três mensagens simultâneas e libera após uma hora", () =>
  comBanco(async () => {
    const agora = 100_000;
    await consultarLimite("mensagens", "navegador-a", agora);
    const respostas = await Promise.all(
      Array.from({ length: 12 }, () => consumirTentativa("mensagens", "navegador-a", agora)),
    );
    assert.equal(respostas.filter((item) => item.permitido).length, 3);
    assert.equal((await consultarLimite("mensagens", "navegador-a", agora)).tentarEm, 3600);
    assert.equal(
      (await consumirTentativa("mensagens", "navegador-a", agora + 3599)).permitido,
      false,
    );
    assert.equal(
      (await consumirTentativa("mensagens", "navegador-a", agora + 3600)).permitido,
      true,
    );
    assert.equal((await consultarLimite("mensagens", "navegador-a", agora + 3600)).restantes, 2);
  }));

// confere os dois bloqueios sem precisar aguardar no relógio real
test("login espera quinze minutos após cinco erros e um dia após mais cinco", () =>
  comBanco(async () => {
    const agora = 200_000;
    for (let indice = 0; indice < 5; indice += 1)
      assert.equal((await consumirTentativa("login", "navegador-b", agora)).permitido, true);
    assert.equal((await consultarLimite("login", "navegador-b", agora)).tentarEm, 900);
    assert.equal((await consumirTentativa("login", "navegador-b", agora + 899)).permitido, false);
    for (let indice = 0; indice < 5; indice += 1)
      assert.equal((await consumirTentativa("login", "navegador-b", agora + 900)).permitido, true);
    assert.equal((await consultarLimite("login", "navegador-b", agora + 900)).tentarEm, 86400);
    assert.equal(
      (await consumirTentativa("login", "navegador-b", agora + 900 + 86399)).permitido,
      false,
    );
    assert.equal(
      (await consumirTentativa("login", "navegador-b", agora + 900 + 86400)).permitido,
      true,
    );
  }));

// mantém os limites independentes e devolve reservas que falharam
test("separa navegadores e ações e reinicia o contador depois do login", () =>
  comBanco(async () => {
    const agora = 300_000;
    let ultima;
    for (let indice = 0; indice < 3; indice += 1)
      ultima = await consumirTentativa("mensagens", "navegador-c", agora);
    assert.equal((await consultarLimite("mensagens", "outro-navegador", agora)).restantes, 3);
    assert.equal((await consultarLimite("login", "navegador-c", agora)).restantes, 5);
    await ultima.devolver();
    assert.equal((await consultarLimite("mensagens", "navegador-c", agora)).bloqueado, false);
    assert.equal((await consumirTentativa("mensagens", "navegador-c", agora)).permitido, true);
    await consumirTentativa("login", "navegador-c", agora);
    await limparTentativasLogin("navegador-c");
    assert.equal((await consultarLimite("login", "navegador-c", agora)).restantes, 5);
  }));

const pedidoDe = (endereco, outros = {}) =>
  new Request("https://portal.test/", {
    headers: { ...(endereco ? { "cf-connecting-ip": endereco } : {}), ...outros },
  });
const emSegundos = (instante) => Date.parse(instante) / 1000;

test("a rede vem só do cabeçalho da hospedagem e nunca mostra o endereço", () =>
  comBanco(async () => {
    const agora = emSegundos("2026-08-10T12:00:00-03:00");
    const rede = (endereco, outros) => identificarRede(pedidoDe(endereco, outros), agora);
    for (const nome of ["x-forwarded-for", "x-real-ip", "true-client-ip", "forwarded"]) {
      assert.equal(await rede("", { [nome]: "203.0.113.9" }), null);
      assert.equal(await rede("203.0.113.8", { [nome]: "203.0.113.9" }), await rede("203.0.113.8"));
    }
    for (const invalido of ["endereço inválido", "999.51.100.88", "203.0.113.256", "1.2.3"])
      assert.equal(await rede(invalido), null, invalido);
    assert.notEqual(await rede("255.255.255.255"), null);
    // o servidor local informa o próprio computador e fica só com o limite por navegador
    for (const local of ["127.0.0.1", "::1", "::ffff:127.0.0.1"])
      assert.equal(await rede(local), null, local);
    assert.match(await rede("203.0.113.8"), /^rede:[a-f0-9]{64}$/);
    assert.notEqual(await rede("203.0.113.8"), await rede("203.0.113.9"));
    // um aparelho troca o final do ipv6 mas continua na mesma rede
    assert.equal(await rede("2001:db8:1:2::1"), await rede("2001:0DB8:1:2:aaaa:bbbb:cccc:dddd"));
    assert.notEqual(await rede("2001:db8:1:2::1"), await rede("2001:db8:1:3::1"));
    assert.equal(await rede("::ffff:203.0.113.8"), await rede("203.0.113.8"));
  }));

test("o código da rede muda à meia-noite do paraná e depende da chave do servidor", async (t) => {
  const pedido = pedidoDe("203.0.113.8");
  const rede = (instante) => identificarRede(pedido, emSegundos(instante));
  let primeiro;
  await comBanco(async () => {
    primeiro = await rede("2026-08-10T00:00:00-03:00");
    assert.equal(await rede("2026-08-10T23:59:59-03:00"), primeiro);
    assert.notEqual(await rede("2026-08-11T00:00:00-03:00"), primeiro);
    // a reserva feita antes da meia-noite volta para o contador do dia em que nasceu
    const antes = emSegundos("2026-08-10T23:59:59-03:00");
    const reserva = await consumirRede("login", primeiro, antes);
    const depois = await rede("2026-08-11T00:00:00-03:00");
    await consumirRede("login", depois, antes + 1);
    await reserva.devolver();
    const livres = await Promise.all(
      Array.from({ length: 50 }, () => consumirRede("login", depois, antes + 1)),
    );
    assert.equal(livres.filter((item) => item.permitido).length, 39);
  });
  await comBanco(
    async () => assert.notEqual(await rede("2026-08-10T12:00:00-03:00"), primeiro),
    { SESSION_SECRET: "outra chave do servidor usada somente neste teste" },
  );
  // sem a chave vale só o limite por navegador e o aviso estruturado não revela a rede
  const avisos = t.mock.method(console, "error", () => {});
  await comBanco(async () => assert.equal(await rede("2026-08-10T12:00:00-03:00"), null), {
    SESSION_SECRET: "",
  });
  const registrado = JSON.parse(avisos.mock.calls[0].arguments[0]);
  assert.equal(registrado.evento, "falha_interna");
  assert.equal(registrado.tipoErro, "ConfiguracaoPainelInvalida");
  assert.equal(registrado.ponto, "limites_rede");
  assert.doesNotMatch(avisos.mock.calls[0].arguments.join(" "), /203/);
});

test("pedidos simultâneos da mesma rede não passam do limite", () =>
  comBanco(async () => {
    const agora = 400_000;
    for (const [acao, maximo, periodo] of [
      ["mensagens", 300, 3600],
      ["login", 40, 900],
    ]) {
      const consumir = (instante, rede = "rede:a") => consumirRede(acao, rede, instante);
      const respostas = await Promise.all(
        Array.from({ length: maximo + 50 }, () => consumir(agora)),
      );
      const aceitas = respostas.filter((item) => item.permitido);
      assert.equal(aceitas.length, maximo);
      assert.equal(respostas.at(-1).limite.tentarEm, periodo);
      assert.equal((await consumir(agora, "rede:b")).permitido, true);
      assert.equal((await consumir(agora, null)).permitido, true);
      // devolver uma reserva abre só uma vaga
      await aceitas[0].devolver();
      assert.equal((await consumir(agora + 1)).permitido, true);
      assert.equal((await consumir(agora + 1)).permitido, false);
      assert.equal((await consumir(agora + periodo - 1)).permitido, false);
      assert.equal((await consumir(agora + periodo)).permitido, true);
      // uma reserva antiga não mexe no período seguinte
      await aceitas[1].devolver();
      const novas = await Promise.all(
        Array.from({ length: maximo }, () => consumir(agora + periodo)),
      );
      assert.equal(novas.filter((item) => item.permitido).length, maximo - 1);
    }
  }));

test("a conta aceita cinco confirmações erradas e volta sozinha em quinze minutos", () =>
  comBanco(async () => {
    const agora = 500_000;
    const respostas = await Promise.all(
      Array.from({ length: 50 }, () => confirmar(1, "propria", agora)),
    );
    assert.equal(respostas.filter((item) => item.permitido).length, 5);
    assert.equal(respostas.at(-1).tentarEm, 900);
    assert.equal((await confirmar(1, "geral", agora)).permitido, false);
    assert.equal((await confirmar(2, "propria", agora)).permitido, true);
    assert.equal((await confirmar(1, "propria", agora + 899)).permitido, false);
    assert.equal((await confirmar(1, "propria", agora + 900)).permitido, true);
  }));

test("acertar a própria senha não zera os erros feitos com a senha geral", () =>
  comBanco(async () => {
    const acertar = (senha) => conferirComLimite(novoNavegador(), 1, senha, async () => true);
    const agora = Math.floor(Date.now() / 1000);
    for (let indice = 0; indice < 4; indice += 1)
      assert.equal((await confirmar(1, "geral", agora)).permitido, true);
    assert.equal((await acertar("propria")).correta, true);
    assert.equal((await confirmar(1, "geral", agora)).permitido, true);
    assert.equal((await confirmar(1, "propria", agora)).permitido, false);
    assert.equal((await acertar("geral")).correta, false);
  }));

test("a espera da conta conta desde a última senha conferida", () =>
  comBanco(async (sqlite) => {
    const agora = 600_000;
    for (let indice = 0; indice < 4; indice += 1) await confirmar(1, "geral", agora);
    const conta = () =>
      sqlite.prepare("SELECT * FROM limites_navegador WHERE navegador = 'conta:1'").all();
    const antes = conta();
    // o navegador bloqueado não muda as tentativas nem o prazo da conta
    sqlite.exec("INSERT INTO limites_navegador VALUES ('preso', 'login', 5, 700000, 700000)");
    const recusas = await Promise.all(
      Array.from({ length: 20 }, () => reservarConfirmacao("preso", 1, "propria", agora + 600)),
    );
    assert.ok(recusas.every((item) => !item.permitido));
    assert.deepEqual(conta(), antes);
    // uma falha do servidor também devolve o prazo antigo
    await (await confirmar(1, "geral", agora + 700)).devolver();
    assert.deepEqual(conta(), antes);
    assert.equal((await confirmar(1, "propria", agora + 800)).permitido, true);
    assert.equal((await confirmar(1, "propria", agora + 1699)).permitido, false);
    assert.equal((await confirmar(1, "propria", agora + 1700)).permitido, true);
  }));

test("falhas simultâneas não apagam o erro nem o prazo de quem errou junto", () =>
  comBanco(async () => {
    const agora = 650_000;
    for (let indice = 0; indice < 2; indice += 1) await confirmar(1, "propria", agora);
    const [a, errada, b] = await Promise.all(
      [500, 500, 501].map((espera) => confirmar(1, "propria", agora + espera)),
    );
    assert.ok(errada.permitido);
    await Promise.all([a.devolver(), b.devolver()]);
    // sobraram três erros e o prazo do último
    for (const permitido of [true, true, false])
      assert.equal((await confirmar(1, "geral", agora + 1399)).permitido, permitido);
  }));

test("uma devolução antiga não abre vaga no período seguinte do navegador", () =>
  comBanco(async () => {
    const agora = 800_000;
    const antiga = await consumirTentativa("mensagens", "a", agora);
    for (let indice = 0; indice < 3; indice += 1)
      await consumirTentativa("mensagens", "a", agora + 3600);
    await antiga.devolver();
    assert.equal((await consumirTentativa("mensagens", "a", agora + 3600)).permitido, false);

    const entrada = await consumirTentativa("login", "a", agora);
    for (let indice = 0; indice < 5; indice += 1)
      await consumirTentativa("login", "a", agora + 86_400);
    await entrada.devolver();
    assert.equal((await consumirTentativa("login", "a", agora + 86_400)).permitido, false);
  }));

const linhaDe = (sqlite, navegador) => ({
  ...sqlite.prepare("SELECT * FROM limites_navegador WHERE navegador = ?").get(navegador),
});
// chega ao quinto ou ao décimo erro respeitando a primeira espera
async function errarAte(total, entrar, agora) {
  for (let indice = 0; indice < total; indice += 1) await entrar(agora + (indice < 5 ? 0 : 900));
}

test("uma falha isolada do servidor desfaz as esperas de quinze minutos e de um dia", () =>
  comBanco(async (sqlite) => {
    const agora = 900_000;
    for (const [total, espera] of [
      [5, 900],
      [10, 86_400],
    ]) {
      const navegador = `isolada-${total}`;
      const entrar = (instante) => consumirTentativa("login", navegador, instante);
      await errarAte(total - 1, entrar, agora);
      const antes = linhaDe(sqlite, navegador);
      const falha = await entrar(agora + 901);
      assert.equal(falha.limite.tentarEm, espera);
      await falha.devolver();
      assert.deepEqual(linhaDe(sqlite, navegador), antes);
      assert.equal((await entrar(agora + 902)).permitido, true);
    }
  }));

test("uma devolução atrasada nunca desfaz o bloqueio de quem errou depois", () =>
  comBanco(async (sqlite) => {
    const agora = 920_000;
    for (const total of [5, 10])
      for (const acertou of [false, true]) {
        const navegador = `pendente-${total}-${acertou}`;
        const entrar = (instante) => consumirTentativa("login", navegador, instante);
        const pendente = await entrar(agora);
        if (acertou) await limparTentativasLogin(navegador);
        // sem o acerto o pedido pendente já ocupa uma das tentativas
        await errarAte(acertou ? total : 4, entrar, agora);
        if (!acertou && total === 10) await errarAte(5, entrar, agora + 900);
        const bloqueio = linhaDe(sqlite, navegador);
        assert.equal(bloqueio.tentativas, total);
        await pendente.devolver();
        assert.deepEqual(linhaDe(sqlite, navegador), bloqueio);
        assert.equal((await entrar(bloqueio.bloqueado_ate - 1)).permitido, false);
      }
    // o quinto pedido falha depois da espera e de mais um erro
    const entrar = (instante) => consumirTentativa("login", "quinto", instante);
    await errarAte(4, entrar, agora);
    const quinto = await entrar(agora);
    await entrar(agora + 900);
    const depois = linhaDe(sqlite, "quinto");
    await quinto.devolver();
    assert.deepEqual(linhaDe(sqlite, "quinto"), depois);
  }));

test("a espera iniciada no fim do dia continua com o tempo certo", () =>
  comBanco(async () => {
    const agora = 950_000;
    for (let indice = 0; indice < 4; indice += 1) await consumirTentativa("login", "a", agora);
    await consumirTentativa("login", "a", agora + 86_399);
    const recusa = await consumirTentativa("login", "a", agora + 86_400);
    assert.equal(recusa.permitido, false);
    assert.equal(recusa.limite.tentarEm, 899);
  }));

test("a virada diária apaga uma vez por dia só os contadores vencidos há mais de um dia", () =>
  comBanco(async (sqlite) => {
    const agora = emSegundos("2026-08-10T00:01:00-03:00");
    const guardar = (nome, vencimento) =>
      sqlite
        .prepare("INSERT INTO limites_navegador VALUES (?, 'login', 1, ?, 0)")
        .run(nome, vencimento);
    const nomes = () =>
      sqlite
        .prepare("SELECT navegador FROM limites_navegador ORDER BY navegador")
        .all()
        .map((item) => item.navegador);
    const virar = (dia, instante) =>
      arquivarCiclosEscolares(2026, ambienteDaRequisicao.getStore().DB, dia, instante);
    guardar("antigo", agora - 86_401);
    guardar("recente", agora - 86_400);
    guardar("valido", agora + 60);
    await virar("2026-08-10", agora);
    assert.deepEqual(nomes(), ["recente", "valido"]);
    // no mesmo dia ou com o relógio atrasado nada é apagado
    guardar("antigo", agora - 86_401);
    await virar("2026-08-10", agora);
    await virar("2026-08-09", agora);
    assert.deepEqual(nomes(), ["antigo", "recente", "valido"]);
    await virar("2026-08-11", agora + 86_400);
    assert.deepEqual(nomes(), ["valido"]);
  }));

test("a limpeza não roda quando outra instância termina a virada antes", () =>
  comBanco(async (sqlite) => {
    const { DB } = ambienteDaRequisicao.getStore();
    sqlite.exec("INSERT INTO limites_navegador VALUES ('antigo', 'login', 1, 1, 0)");
    const atrasada = {
      ...DB,
      batch(comandos) {
        sqlite.exec("INSERT INTO cargas_iniciais VALUES ('virada-diaria', '2026-08-10')");
        return DB.batch(comandos);
      },
    };
    await arquivarCiclosEscolares(2026, atrasada, "2026-08-10", 10_000_000);
    assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM limites_navegador").get().n, 1);
  }));

// envia pelo servidor completo com o endereço que a hospedagem informaria
async function abrirComRede(t, variaveis) {
  const portal = await abrirPortalMemoria({ variaveis });
  t.after(() => portal.fechar());
  const enviar = (caminho, { rede, corpo, formulario, cookie = "", metodo = "POST" }) =>
    portal.responder(
      new Request(`http://localhost${caminho}`, {
        method: metodo,
        headers: {
          origin: "http://localhost",
          cookie,
          ...(corpo ? { "content-type": "application/json" } : {}),
          ...(rede ? { "cf-connecting-ip": rede } : {}),
        },
        body: formulario ? new URLSearchParams(formulario) : corpo && JSON.stringify(corpo),
      }),
    );
  return {
    ...portal,
    enviar,
    sessao: () => `gecep_sessao=${portal.cookies.get("gecep_sessao")}`,
    entrar: (rede, senha, cookie) =>
      enviar("/api/login", { rede, cookie, formulario: { login: "admin", senha, geral: "1" } }),
  };
}

const sugestao = {
  anonimo: true,
  assunto: "Sugestão",
  titulo: "Mensagem fictícia",
  mensagem: "Texto fictício para conferir o limite de envio.",
};
const colegio = "198.51.100.23";
const fora = "203.0.113.77";
const destino = (resposta) => resposta.headers.get("location");

test("a rede para depois de trezentos envios mesmo sem cookie e o endereço nunca é salvo", async (t) => {
  const { enviar, sqlite } = await abrirComRede(t);
  const registros = ["log", "info", "warn", "error"].map((nome) =>
    t.mock.method(console, nome, () => {}),
  );
  for (let indice = 0; indice < 300; indice += 1)
    assert.equal((await enviar("/api/mensagens", { rede: colegio, corpo: sugestao })).status, 201);
  const recusada = await enviar("/api/mensagens", { rede: colegio, corpo: sugestao });
  assert.equal(recusada.status, 429);
  const { limite } = await recusada.json();
  assert.equal(limite.bloqueado, true);
  assert.equal(recusada.headers.get("retry-after"), String(limite.tentarEm));
  assert.ok(limite.tentarEm > 3500 && limite.tentarEm <= 3600);
  // a tela mostra a mesma espera ao recarregar
  const consulta = await enviar("/api/limites?acao=mensagens", { rede: colegio, metodo: "GET" });
  assert.equal((await consulta.json()).limite.bloqueado, true);
  assert.equal((await enviar("/api/mensagens", { rede: fora, corpo: sugestao })).status, 201);
  assert.equal((await enviar("/api/mensagens", { corpo: sugestao })).status, 201);

  const tabelas = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map(({ name }) => JSON.stringify(sqlite.prepare(`SELECT * FROM "${name}"`).all()));
  const falado = registros.flatMap((item) => item.mock.calls.map((c) => c.arguments.join(" ")));
  for (const texto of [...tabelas, ...falado, JSON.stringify(limite)]) {
    assert.equal(texto.includes(colegio), false);
    assert.equal(texto.includes(fora), false);
  }
});

test("trezentos alunos do colégio enviam ao mesmo tempo", async (t) => {
  const { enviar, sqlite } = await abrirComRede(t);
  const respostas = await Promise.all(
    Array.from({ length: 300 }, () =>
      enviar("/api/mensagens", {
        rede: colegio,
        corpo: sugestao,
        cookie: `gecep_navegador=${crypto.randomUUID()}`,
      }),
    ),
  );
  assert.ok(respostas.every((resposta) => resposta.status === 201));
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM mensagens").get().n, 300);
});

test("quem já esgotou os três envios não gasta o limite dos colegas", async (t) => {
  const { enviar, sqlite } = await abrirComRede(t);
  const cookie = `gecep_navegador=${crypto.randomUUID()}`;
  const situacoes = [];
  for (let indice = 0; indice < 6; indice += 1)
    situacoes.push(
      (await enviar("/api/mensagens", { rede: colegio, corpo: sugestao, cookie })).status,
    );
  assert.deepEqual(situacoes, [201, 201, 201, 429, 429, 429]);
  const daRede = () =>
    sqlite
      .prepare("SELECT tentativas FROM limites_navegador WHERE navegador LIKE 'rede:%'")
      .get().tentativas;
  assert.equal(daRede(), 3);
  // uma mensagem que o banco não salvou também devolve a vaga
  t.mock.method(console, "error", () => {});
  sqlite.exec(
    "CREATE TRIGGER falha BEFORE INSERT ON mensagens BEGIN SELECT RAISE(ABORT, 'falha'); END",
  );
  assert.equal((await enviar("/api/mensagens", { rede: colegio, corpo: sugestao })).status, 500);
  assert.equal(daRede(), 3);
});

test("erros feitos de outra rede não impedem a entrada do titular", async (t) => {
  const usos = new Map();
  const { entrar, senhaAdmin } = await abrirComRede(t, {
    LIMITE_LOGIN: {
      async limit({ key }) {
        assert.equal(key.includes(fora) || key.includes(colegio), false);
        usos.set(key, (usos.get(key) ?? 0) + 1);
        return { success: usos.get(key) <= 12 };
      },
    },
  });
  const erros = await Promise.all(Array.from({ length: 13 }, () => entrar(fora, "incorreta")));
  assert.ok(erros.some((resposta) => /erro=aguarde/.test(destino(resposta))));
  assert.match(destino(await entrar(colegio, senhaAdmin)), /\/painel$/);
});

test("a rede aceita quarenta erros de login e os acertos não contam", async (t) => {
  const { entrar, enviar, senhaAdmin, sqlite } = await abrirComRede(t);
  const erros = () =>
    sqlite
      .prepare("SELECT tentativas FROM limites_navegador WHERE navegador LIKE 'rede:%'")
      .get().tentativas;
  await entrar(colegio, "incorreta");
  for (let indice = 0; indice < 3; indice += 1)
    assert.match(destino(await entrar(colegio, senhaAdmin)), /\/painel$/);
  assert.equal(erros(), 1);

  const respostas = await Promise.all(Array.from({ length: 50 }, () => entrar(colegio, "errada")));
  assert.equal(respostas.filter((item) => /erro=1/.test(destino(item))).length, 39);
  assert.equal(erros(), 40);
  // a espera da rede não gasta as tentativas do navegador
  const navegador = crypto.randomUUID();
  const barrada = await entrar(colegio, senhaAdmin, `gecep_navegador=${navegador}`);
  assert.match(destino(barrada), /erro=limite/);
  assert.ok(Number(barrada.headers.get("retry-after")) > 0);
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) n FROM limites_navegador WHERE navegador = ?").get(navegador).n,
    0,
  );
  const consulta = await enviar("/api/limites?acao=login", { rede: colegio, metodo: "GET" });
  assert.equal((await consulta.json()).limite.bloqueado, true);
  assert.match(destino(await entrar(fora, senhaAdmin)), /\/painel$/);
  await comRelogio(new Date(Date.now() + 15 * 60_000 + 1000).toISOString(), async () =>
    assert.match(destino(await entrar(colegio, senhaAdmin)), /\/painel$/),
  );
});

test("a sexta confirmação errada bloqueia a conta em qualquer tela e sem cookie", async (t) => {
  const { enviar, sessao, senhaAdmin } = await abrirComRede(t);
  // cada pedido chega como um navegador novo
  const telas = telasDeSenha(enviar, sessao());
  for (const nome of ["acessos", "cargos", "votos", "gestao"])
    assert.equal((await telas[nome]("incorreta")).status, 403, nome);
  // depois de quatro erros a senha certa ainda vale
  assert.equal((await telas.cargos(senhaAdmin)).status, 200);
  assert.equal((await telas.gestao(senhaAdmin)).status, 200);

  const respostas = await Promise.all(
    Array.from({ length: 50 }, (_, indice) => Object.values(telas)[indice % 4]("incorreta")),
  );
  assert.equal(respostas.filter((resposta) => resposta.status === 403).length, 5);
  assert.equal(respostas.filter((resposta) => resposta.status === 429).length, 45);
  for (const nome of Object.keys(telas)) assert.equal((await telas[nome](senhaAdmin)).status, 429);
  await comRelogio(new Date(Date.now() + 14 * 60_000).toISOString(), async () =>
    assert.equal((await telas.gestao(senhaAdmin)).status, 429),
  );
  await comRelogio(new Date(Date.now() + 15 * 60_000 + 1000).toISOString(), async () => {
    assert.equal((await telas.gestao(senhaAdmin)).status, 200);
    assert.equal((await telas.cargos(senhaAdmin)).status, 200);
  });
});

test("um navegador já bloqueado não gasta as confirmações da conta", async (t) => {
  const { enviar, sessao, senhaAdmin, sqlite } = await abrirComRede(t);
  const navegador = crypto.randomUUID();
  sqlite
    .prepare("INSERT INTO limites_navegador VALUES (?, 'login', 5, 9999999999, 9999999999)")
    .run(navegador);
  const confirmar = (outros) =>
    enviar("/api/equipe/proximo-ano", {
      cookie: `${sessao()}${outros}`,
      corpo: { senha: senhaAdmin },
    });
  for (let indice = 0; indice < 6; indice += 1)
    assert.equal((await confirmar(`; gecep_navegador=${navegador}`)).status, 429);
  assert.equal((await confirmar("")).status, 200);
});

// troca um comando do servidor por outro que sempre falha
function falharEm(portal, trecho) {
  const original = portal.d1.prepare;
  portal.d1.prepare = (sql) => original(trecho.test(sql) ? "SELECT falha_provocada" : sql);
  return () => (portal.d1.prepare = original);
}
// a falha pode virar uma resposta 500 ou chegar inteira à hospedagem
const situacao = (tarefa) =>
  tarefa.then(
    (resposta) => resposta.status,
    () => 500,
  );
const contagem = (sqlite, filtro) =>
  sqlite
    .prepare(`SELECT COALESCE(SUM(tentativas), 0) n FROM limites_navegador WHERE ${filtro}`)
    .get().n;
const emDobro = (tarefa) => Promise.all(Array.from({ length: 8 }, () => situacao(tarefa())));
const comCookie = (navegador) => `gecep_navegador=${navegador}`;
// a primeira falha acontece na segunda reserva do lote
const reservaDoNavegador = /INSERT INTO limites_navegador[^;]*bloqueado_ate = CASE/;

test("a falha do servidor devolve todas as vagas do envio de mensagens", async (t) => {
  const portal = await abrirComRede(t);
  const registros = t.mock.method(console, "error", () => {});
  const cookie = comCookie(novoNavegador());
  const enviar = () => portal.enviar("/api/mensagens", { rede: colegio, corpo: sugestao, cookie });
  for (const passo of [reservaDoNavegador, /INSERT INTO mensagens/]) {
    const voltar = falharEm(portal, passo);
    assert.equal(await situacao(enviar()), 500, String(passo));
    assert.equal(contagem(portal.sqlite, "acao = 'mensagens'"), 0, String(passo));
    // em falhas simultâneas só o navegador pode continuar com tentativas contadas
    const respostas = await emDobro(() =>
      portal.enviar("/api/mensagens", {
        rede: colegio,
        corpo: sugestao,
        cookie: comCookie("00000000-0000-4000-8000-000000000001"),
      }),
    );
    voltar();
    assert.ok(respostas.includes(500), String(passo));
    assert.equal(contagem(portal.sqlite, "navegador LIKE 'rede:%'"), 0, String(passo));
  }
  // a falha da devolução não esconde o primeiro erro
  registros.mock.resetCalls();
  portal.sqlite.exec(
    "CREATE TRIGGER falha_original BEFORE INSERT ON mensagens BEGIN SELECT RAISE(ABORT, 'erro original'); END",
  );
  const voltar = falharEm(portal, /tentativas - 1/);
  const resposta = await enviar();
  voltar();
  portal.sqlite.exec("DROP TRIGGER falha_original");
  assert.equal(resposta.status, 500);
  assert.equal((await resposta.json()).erro, "Não foi possível concluir a operação.");
  const final = JSON.parse(registros.mock.calls.at(-1).arguments[0]);
  assert.equal(final.evento, "falha_interna");
  assert.equal(final.rota, "/api/mensagens");
  assert.equal(final.status, 500);
  assert.doesNotMatch(registros.mock.calls.at(-1).arguments[0], /erro original/);
});

test("a falha do servidor no login não conta como erro de senha", async (t) => {
  let limiteFalha = false;
  const portal = await abrirComRede(t, {
    LIMITE_LOGIN: {
      async limit() {
        if (limiteFalha) throw new Error("limite indisponível");
        return { success: true };
      },
    },
  });
  t.mock.method(console, "error", () => {});
  let cookie;
  let erros = 0;
  const entrar = () => portal.entrar(colegio, portal.senhaAdmin, cookie);
  const passos = [
    reservaDoNavegador,
    /SELECT \* FROM acessos_painel WHERE login/,
    /DELETE FROM limites_navegador WHERE navegador = \? AND acao = 'login'/,
    null,
  ];
  for (const passo of passos) {
    const navegador = novoNavegador();
    cookie = comCookie(navegador);
    await portal.entrar(colegio, "incorreta", cookie);
    erros += 1;
    limiteFalha = !passo;
    const voltar = passo ? falharEm(portal, passo) : () => {};
    const esperado = passo ? 500 : 503;
    // continuam valendo só os erros de senha feitos antes
    assert.equal(await situacao(entrar()), esperado, String(passo));
    assert.equal(contagem(portal.sqlite, `navegador = '${navegador}'`), 1, String(passo));
    assert.equal(contagem(portal.sqlite, "navegador LIKE 'rede:%'"), erros, String(passo));
    const respostas = await emDobro(entrar);
    voltar();
    limiteFalha = false;
    assert.ok(respostas.includes(esperado), String(passo));
    assert.equal(contagem(portal.sqlite, "navegador LIKE 'rede:%'"), erros, String(passo));
  }
  cookie = comCookie(novoNavegador());
  const voltar = falharEm(portal, /INSERT INTO entradas_painel/);
  assert.equal(await situacao(entrar()), 500);
  voltar();
  assert.equal(contagem(portal.sqlite, "navegador LIKE 'rede:%'"), erros);
  assert.match(destino(await entrar()), /\/painel$/);
});

test("um login que falha atrasado não libera o navegador bloqueado depois", async (t) => {
  let segurar = null;
  const portal = await abrirComRede(t, {
    LIMITE_LOGIN: {
      limit: () => (segurar ? segurar() : Promise.resolve({ success: true })),
    },
  });
  t.mock.method(console, "error", () => {});
  for (const total of [5, 10])
    for (const acertou of [false, true]) {
      const navegador = novoNavegador();
      const entrar = (senha) => portal.entrar(colegio, senha, comCookie(navegador));
      let falhar;
      const parado = new Promise((avisar) => {
        segurar = () =>
          new Promise((_, recusar) => {
            falhar = () => recusar(new Error("limite indisponível"));
            avisar();
          });
      });
      const pendente = situacao(entrar("incorreta"));
      await parado;
      segurar = null;
      if (acertou) assert.match(destino(await entrar(portal.senhaAdmin)), /\/painel$/);
      const primeiros = acertou ? 5 : 4;
      for (let indice = 0; indice < primeiros; indice += 1) await entrar("incorreta");
      if (total === 10)
        await comRelogio(new Date(Date.now() + 901_000).toISOString(), async () => {
          for (let indice = 0; indice < 5; indice += 1) await entrar("incorreta");
        });
      const bloqueio = linhaDe(portal.sqlite, navegador);
      assert.equal(bloqueio.tentativas, total);
      const daRede = contagem(portal.sqlite, "navegador LIKE 'rede:%'");
      falhar();
      assert.equal(await pendente, 503);
      assert.deepEqual(linhaDe(portal.sqlite, navegador), bloqueio);
      // a vaga da rede volta quando ela ainda está no mesmo período
      assert.equal(
        contagem(portal.sqlite, "navegador LIKE 'rede:%'"),
        total === 5 ? daRede - 1 : daRede,
      );
      assert.match(destino(await entrar(portal.senhaAdmin)), /erro=limite/);
      portal.sqlite.exec("DELETE FROM limites_navegador WHERE navegador LIKE 'rede:%'");
    }
});

const telasDeSenha = (enviar, cookie) => ({
  acessos: (senhaAtual) =>
    enviar("/api/acessos", { metodo: "PUT", cookie, corpo: { confirmado: true, senhaAtual } }),
  cargos: (senhaAtual) =>
    enviar("/api/cargos", {
      metodo: "PUT",
      cookie,
      corpo: { cargo: "apoio", restaurar: true, confirmado: true, senhaAtual },
    }),
  votos: (senhaAtual) =>
    enviar("/api/senha-geral", { cookie, corpo: { confirmado: true, senhaAtual } }),
  gestao: (senha) => enviar("/api/equipe/proximo-ano", { cookie, corpo: { senha } }),
});

test("a falha do servidor não gasta as confirmações da conta nem do navegador", async (t) => {
  const portal = await abrirComRede(t);
  t.mock.method(console, "error", () => {});
  await telasDeSenha(portal.enviar, portal.sessao()).cargos("incorreta");
  // defeitos internos nas telas de senha respondem 500 sem consumir tentativas
  for (const [nome, falha] of [["acessos", 500], ["cargos", 500], ["votos", 500], ["gestao", 500]])
    for (const passo of [
      reservaDoNavegador,
      /SELECT \* FROM acessos_painel WHERE (id = \? AND versao|cargo = 'geral')/,
      /DELETE FROM limites_navegador WHERE navegador = \? AND acao = 'login'/,
    ]) {
      const navegador = novoNavegador();
      const cookie = `${portal.sessao()}; ${comCookie(navegador)}`;
      const tela = telasDeSenha(portal.enviar, cookie)[nome];
      const voltar = falharEm(portal, passo);
      assert.equal(await situacao(tela(portal.senhaAdmin)), falha, `${nome} ${passo}`);
      assert.equal(contagem(portal.sqlite, `navegador = '${navegador}'`), 0, `${nome} ${passo}`);
      const respostas = await emDobro(() => tela(portal.senhaAdmin));
      voltar();
      assert.ok(respostas.includes(falha), `${nome} ${passo}`);
      assert.equal(contagem(portal.sqlite, "navegador LIKE 'conta:%'"), 1, `${nome} ${passo}`);
    }
  const telas = telasDeSenha(portal.enviar, portal.sessao());
  for (const nome of ["cargos", "gestao"])
    assert.equal((await telas[nome](portal.senhaAdmin)).status, 200);
});

test("as confirmações dizem quantos minutos faltam de verdade", async (t) => {
  const portal = await abrirComRede(t);
  const telas = telasDeSenha(portal.enviar, portal.sessao());
  for (let indice = 0; indice < 5; indice += 1) await telas.gestao("incorreta");
  const inicio = Date.now();
  for (const [segundos, tempo] of [
    [0, "15 minutos"],
    [6 * 60 + 5, "9 minutos"],
    [14 * 60 + 5, "1 minuto"],
  ])
    await comRelogio(new Date(inicio + segundos * 1000).toISOString(), async () => {
      for (const [nome, tela] of Object.entries(telas)) {
        const resposta = await tela(portal.senhaAdmin);
        assert.equal(resposta.status, 429);
        assert.equal(
          (await resposta.json()).erro,
          nome === "cargos"
            ? `Aguarde ${tempo} antes de tentar confirmar sua senha novamente.`
            : `Você fez cinco tentativas sem conseguir entrar. Por segurança, aguarde ${tempo} antes de tentar novamente.`,
        );
      }
    });
  // o bloqueio maior do navegador também informa o tempo que falta
  const navegador = novoNavegador();
  const fim = Math.floor(inicio / 1000) + 2 * 3600;
  portal.sqlite
    .prepare("INSERT INTO limites_navegador VALUES (?, 'login', 10, ?, ?)")
    .run(navegador, fim, fim);
  const presas = telasDeSenha(portal.enviar, `${portal.sessao()}; gecep_navegador=${navegador}`);
  assert.match((await (await presas.votos(portal.senhaAdmin)).json()).erro, /aguarde 2 horas antes/);
});

test("a espera aparece em horas a partir de sessenta minutos", () => {
  for (const [segundos, texto] of [
    [1, "1 minuto"],
    [61, "2 minutos"],
    [59 * 60, "59 minutos"],
    [59 * 60 + 1, "1 hora"],
    [60 * 60, "1 hora"],
    [60 * 60 + 1, "2 horas"],
    [1380 * 60, "23 horas"],
    [24 * 60 * 60, "24 horas"],
  ])
    assert.equal(tempoDeEspera(segundos), texto);
});

test("a tela mostra a espera que termina por último", async (t) => {
  const { enviar, sqlite } = await abrirComRede(t);
  const cookie = `gecep_navegador=${novoNavegador()}`;
  for (const [acao, caminho] of [
    ["mensagens", "/api/mensagens"],
    ["login", "/api/login"],
  ]) {
    await enviar(caminho, {
      rede: colegio,
      cookie,
      ...(acao === "login"
        ? { formulario: { login: "admin", senha: "incorreta", geral: "1" } }
        : { corpo: sugestao }),
    });
    const agora = Math.floor(Date.now() / 1000);
    for (const [doNavegador, daRede] of [
      [60, 600],
      [600, 60],
    ]) {
      sqlite
        .prepare(
          `UPDATE limites_navegador SET tentativas = CASE WHEN navegador LIKE 'rede:%' THEN 300 ELSE 3 END,
          expira_em = ?1 + CASE WHEN navegador LIKE 'rede:%' THEN ?2 ELSE ?3 END,
          bloqueado_ate = CASE WHEN navegador LIKE 'rede:%' THEN 0 ELSE ?1 + ?3 END WHERE acao = ?4`,
        )
        .run(agora, daRede, doNavegador, acao);
      const resposta = await enviar(`/api/limites?acao=${acao}`, {
        rede: colegio,
        cookie,
        metodo: "GET",
      });
      const { limite } = await resposta.json();
      assert.ok(limite.tentarEm > 590 && limite.tentarEm <= 600, `${acao} ${limite.tentarEm}`);
      assert.equal(/rede/.test(limite.aviso), daRede === 600);
    }
  }
});

test("quem está bloqueado não disputa a última vaga da rede", async (t) => {
  const { enviar, sqlite } = await abrirComRede(t);
  await enviar("/api/mensagens", { rede: colegio, corpo: sugestao });
  sqlite.exec("UPDATE limites_navegador SET tentativas = 299 WHERE navegador LIKE 'rede:%'");
  const esgotado = novoNavegador();
  sqlite
    .prepare("INSERT INTO limites_navegador VALUES (?, 'mensagens', 3, 9999999999, 9999999999)")
    .run(esgotado);
  const [recusado, colega] = await Promise.all([
    enviar("/api/mensagens", {
      rede: colegio,
      corpo: sugestao,
      cookie: `gecep_navegador=${esgotado}`,
    }),
    enviar("/api/mensagens", { rede: colegio, corpo: sugestao }),
  ]);
  assert.deepEqual([recusado.status, colega.status], [429, 201]);
});
