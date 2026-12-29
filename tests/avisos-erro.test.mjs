import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const importar = () => import("../app/lib/requisicao.ts");

function simular(t, responder) {
  const original = globalThis.fetch;
  const janela = globalThis.window;
  const avisos = [];
  globalThis.fetch = async (url, opcoes) => responder(url, opcoes);
  globalThis.window = new EventTarget();
  window.addEventListener("gecep-sessao-encerrada", (evento) => avisos.push(evento.detail));
  t.after(() => {
    globalThis.fetch = original;
    if (janela === undefined) delete globalThis.window;
    else globalThis.window = janela;
  });
  return avisos;
}
const falhaDe = async (promessa) => {
  try {
    await promessa;
  } catch (falha) {
    return falha;
  }
  assert.fail("a requisição deveria falhar");
};
const html = (status) =>
  new Response("<html>Internal Server Error</html>", {
    status,
    headers: { "content-type": "text/html" },
  });

test("queda de rede vira aviso em português", async (t) => {
  const { requisitar, ErroRequisicao } = await importar();
  simular(t, () => {
    throw new TypeError("Failed to fetch");
  });
  const falha = await falhaDe(requisitar("/api/teste"));
  assert.ok(falha instanceof ErroRequisicao);
  assert.equal(falha.codigo, "rede");
  assert.equal(falha.status, 0);
  assert.equal(falha.message, "Sem conexão. Tente novamente.");
});

test("resposta interrompida no meio também é falta de conexão", async (t) => {
  const { requisitar } = await importar();
  simular(
    t,
    () =>
      new Response(
        new ReadableStream({
          start(controle) {
            controle.error(new TypeError("network error"));
          },
        }),
      ),
  );
  assert.equal((await falhaDe(requisitar("/api/teste"))).codigo, "rede");
});

test("resposta que não é JSON vira aviso em português", async (t) => {
  const { requisitar } = await importar();
  for (const status of [200, 500, 503]) {
    const avisos = simular(t, () => html(status));
    const falha = await falhaDe(requisitar("/api/teste"));
    assert.equal(falha.codigo, "resposta");
    assert.equal(falha.status, status);
    assert.equal(falha.message, "Não foi possível concluir a operação. Tente novamente.");
    assert.equal(avisos.length, 0);
  }
});

test("somente a resposta 401 avisa que a sessão terminou", async (t) => {
  const { requisitar } = await importar();
  let resposta;
  const avisos = simular(t, () => resposta);
  for (const status of [400, 403, 409, 429, 503]) {
    resposta = Response.json({ erro: `Aviso ${status}`, limite: 3 }, { status });
    const falha = await falhaDe(requisitar("/api/teste"));
    assert.equal(falha.codigo, "servidor");
    assert.equal(falha.message, `Aviso ${status}`);
    assert.deepEqual(falha.dados, { erro: `Aviso ${status}`, limite: 3 });
  }
  assert.equal(avisos.length, 0);
  resposta = Response.json({ erro: "Entre no painel para realizar esta ação." }, { status: 401 });
  const falha = await falhaDe(requisitar("/api/teste"));
  assert.equal(falha.codigo, "sessao");
  assert.equal(falha.message, "Entre no painel para realizar esta ação.");
  assert.equal(avisos.length, 1);
  resposta = html(401);
  assert.equal((await falhaDe(requisitar("/api/teste"))).codigo, "sessao");
  assert.equal(avisos.length, 2);
  // a consulta automática não abre o aviso enquanto a pessoa digita
  resposta = Response.json({}, { status: 401 });
  assert.equal((await falhaDe(requisitar("/api/teste", { silenciosa: true }))).codigo, "sessao");
  assert.equal(avisos.length, 2);
});

test("respostas certas e cancelamentos seguem como antes", async (t) => {
  const { requisitar } = await importar();
  let resposta = () => Response.json({ item: 1 });
  simular(t, () => resposta());
  assert.deepEqual(await requisitar("/api/teste"), { item: 1 });
  resposta = () => {
    throw new DOMException("cancelado", "AbortError");
  };
  assert.equal((await falhaDe(requisitar("/api/teste"))).name, "AbortError");
});

test("consulta sem conteúdo vira aviso e envio sem conteúdo continua certo", async (t) => {
  const { requisitar } = await importar();
  let resposta;
  simular(t, () => resposta());
  const vazias = [
    () => new Response(""),
    () => new Response(null, { status: 204 }),
    () => Response.json({}),
    () => Response.json(null),
  ];
  for (resposta of vazias) {
    const falha = await falhaDe(requisitar("/api/teste"));
    assert.equal(falha.codigo, "resposta");
    assert.equal(falha.message, "Não foi possível concluir a operação. Tente novamente.");
  }
  resposta = () => Response.json({ itens: [] });
  assert.deepEqual(await requisitar("/api/teste"), { itens: [] });
  for (const method of ["POST", "PUT", "DELETE"])
    for (resposta of vazias.slice(0, 3))
      assert.deepEqual(await requisitar("/api/teste", { method }), {});
});

test("a tela que usa o registro devolvido avisa quando ele não vem", async (t) => {
  const { requisitar } = await importar();
  let resposta = () => new Response("");
  simular(t, () => resposta());
  const opcoes = { method: "PUT", precisa: "item" };
  const falha = await falhaDe(requisitar("/api/teste", opcoes));
  assert.equal(falha.codigo, "resposta");
  assert.match(falha.message, /Não foi possível confirmar se a alteração foi salva/);
  resposta = () => Response.json({ item: { id: 1 } });
  assert.deepEqual(await requisitar("/api/teste", opcoes), { item: { id: 1 } });
});

test("o aviso de sessão informa se o pedido é anterior ao fechamento", async (t) => {
  const { requisitar, ultimoPedido } = await importar();
  const respostas = [];
  const avisos = simular(t, () => new Promise((certo) => respostas.push(certo)));
  const antigos = [requisitar("/api/a"), requisitar("/api/b")].map(falhaDe);
  const fechadoEm = ultimoPedido();
  const novo = falhaDe(requisitar("/api/c"));
  for (const responder of respostas) responder(Response.json({}, { status: 401 }));
  await Promise.all([...antigos, novo]);
  assert.deepEqual(
    avisos.map((pedido) => pedido > fechadoEm),
    [false, false, true],
  );
});

test("o aviso só deixa o foco em paz quando a pessoa mexeu depois do envio", async () => {
  const { campoMexido, iniciarPedido, observarCampos, terminarPedido } =
    await import("../app/lib/envios.ts");
  const documento = new EventTarget();
  observarCampos(documento);
  // simula um evento vindo de um campo ou de um botão
  const agir = (tipo, alvo, tecla) => {
    const evento = new Event(tipo);
    Object.defineProperty(evento, "target", {
      value: { closest: (seletor) => (seletor.startsWith(alvo) ? {} : null) },
    });
    if (tecla) evento.key = tecla;
    documento.dispatchEvent(evento);
  };
  const pausa = () => new Promise((certo) => setTimeout(certo, 150));

  // digita, envia com Enter e espera
  agir("input", "input");
  agir("keydown", "input", "Enter");
  iniciarPedido();
  assert.equal(campoMexido(), false);
  terminarPedido();
  await pausa();

  // volta a digitar durante o envio e clica em um botão antes da resposta
  agir("click", "button");
  iniciarPedido();
  agir("input", "input");
  agir("click", "button");
  assert.equal(campoMexido(), true);
  // um segundo envio da mesma ação não esquece o que a pessoa fez
  terminarPedido();
  iniciarPedido();
  assert.equal(campoMexido(), true);
  terminarPedido();
  await pausa();

  // a troca de uma lista que já envia não conta como mexer depois
  agir("input", "input");
  iniciarPedido();
  assert.equal(campoMexido(), false);
  terminarPedido();
  await pausa();

  // um erro local depois de um envio antigo ainda leva ao aviso
  agir("input", "input");
  agir("click", "button");
  assert.equal(campoMexido(), false);
});

test("mensagem do navegador nunca chega à tela", async () => {
  const { ErroRequisicao, textoDoErro } = await importar();
  assert.equal(textoDoErro(new TypeError("Failed to fetch"), "Falhou."), "Falhou.");
  assert.equal(textoDoErro(new ErroRequisicao("Aviso", 400, "servidor"), "Falhou."), "Aviso");
});

test("não é possível sair durante o envio", async (t) => {
  const { requisitar } = await importar();
  const { enviando } = await import("../app/lib/envios.ts");
  let liberar;
  simular(t, () => new Promise((certo) => (liberar = () => certo(Response.json({ item: 1 })))));
  const leitura = requisitar("/api/teste");
  assert.equal(enviando(), false);
  liberar();
  await leitura;
  const envio = requisitar("/api/teste", { method: "POST" });
  assert.equal(enviando(), true);
  liberar();
  await envio;
  assert.equal(enviando(), false);
  simular(t, () => {
    throw new TypeError("Failed to fetch");
  });
  await falhaDe(requisitar("/api/teste", { method: "DELETE" }));
  assert.equal(enviando(), false);
});

test("a sala ocupada chega à tela com o nome da turma", async () => {
  const { ErroRequisicao } = await importar();
  const { conflitosDaSala } = await import("../app/mapa/conflitos.ts");
  const conflitos = [{ id: 1, nome: "1º A" }];
  const falha = (status, dados) => new ErroRequisicao("Aviso", status, "servidor", dados);
  assert.deepEqual(conflitosDaSala(falha(409, { conflitos })), conflitos);
  assert.equal(conflitosDaSala(falha(409, { erro: "Já existe" })), null);
  assert.equal(conflitosDaSala(falha(400, { conflitos })), null);
  assert.equal(conflitosDaSala(new TypeError("Failed to fetch")), null);
});

// a estrutura atualiza os módulos em silêncio e a calculadora só usa as próprias regras
const semRequisitar = ["EstruturaPortal.tsx", "CalculadoraFaltas.tsx"];

test("as telas usam a mesma requisição e não mostram a mensagem do navegador", async () => {
  for (const pasta of ["app/componentes", "app/eventos", "app/conteudo", "app/mapa-do-colegio"]) {
    for (const nome of await readdir(pasta, { recursive: true })) {
      if (!/\.tsx?$/.test(nome) || semRequisitar.includes(nome)) continue;
      const fonte = await readFile(`${pasta}/${nome}`, "utf8");
      if (!/^["']use client["']/.test(fonte)) continue;
      assert.doesNotMatch(fonte, /(?<![\w.])fetch\(/, `${pasta}/${nome}`);
      assert.doesNotMatch(fonte, /instanceof Error\b/, `${pasta}/${nome}`);
    }
  }
});

test("a reunião só abre para edição com o detalhe carregado", async () => {
  const fonte = await readFile("app/componentes/PainelReunioes.tsx", "utf8");
  assert.doesNotMatch(fonte, /\.catch\(\(\) => \(\{ item \}\)\)/);
});

test("toda saída do painel continua possível com um envio sem resposta", async () => {
  const fonte = await readFile("app/componentes/useSaidaPainel.ts", "utf8");
  assert.match(fonte, /protegerSaida/);
  assert.doesNotMatch(fonte, /confirmarSaida\(/);
  assert.equal(fonte.match(/await confirmarSaidaDoPainel\(\)/g)?.length, 3);
});
