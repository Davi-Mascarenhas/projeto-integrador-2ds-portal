import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { unstable_readConfig } from "wrangler";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { comRelogio } from "./apoio/relogio.mjs";
import { ErroArmazenamento, ErroArquivoPrivado } from "../app/arquivos/acesso.ts";
import { ErroJsonInvalido } from "../app/lib/corpo-json.ts";
import { ErroEntrada } from "../app/lib/entrada.ts";
import { ErroEventos } from "../app/eventos/validacao.ts";
import { ErroMapa } from "../app/mapa/validacao.ts";
import { BancoDesatualizado } from "../db/inicializar.ts";
import {
  comContextoRegistro,
  gerarCodigoOcorrencia,
  normalizarRota,
  registrar,
} from "../app/lib/registro.ts";
import {
  ehIndisponibilidadeServico,
  ErroServicoIndisponivel,
  executarArmazenamento,
  responderErro,
} from "../app/lib/erros-api.ts";

// todas as 30 rotas de app/api precisam estar cobertas nesta tabela
const ROTAS_API = [
  {
    arquivo: "acessos/route.ts",
    leitura: "/api/acessos",
    escritaJson: { method: "POST", caminho: "/api/acessos" },
    escritaValida: {
      method: "POST",
      caminho: "/api/acessos",
      corpo: (admin) => ({
        confirmado: true,
        senhaAtual: admin,
        cargo: "comunicacao",
        nome: "Teste",
        login: "comunicacaoteste",
      }),
    },
    autenticada: true,
  },
  {
    arquivo: "arquivos/route.ts",
    leitura: "/api/arquivos",
    escritaOutroTipo: { method: "POST", caminho: "/api/arquivos" },
    usaR2: true,
    autenticada: true,
  },
  {
    arquivo: "arquivos/[chave]/route.ts",
    leitura: "/api/arquivos/arquivo-teste.txt",
    escritaJson: { method: "PUT", caminho: "/api/arquivos/arquivo-teste.txt" },
    usaR2: true,
    precisaArquivo: true,
  },
  {
    arquivo: "calendario/route.ts",
    leitura: "/api/calendario?todos=1",
    leituraPublica: "/api/calendario",
    escritaJson: { method: "PUT", caminho: "/api/calendario" },
    autenticada: true,
  },
  {
    arquivo: "cargos/route.ts",
    leitura: "/api/cargos",
    escritaJson: { method: "PUT", caminho: "/api/cargos" },
    autenticada: true,
  },
  {
    arquivo: "conteudo/route.ts",
    leitura: "/api/conteudo?tipo=noticias&todos=1",
    leituraPublica: "/api/conteudo?tipo=noticias",
    escritaJson: { method: "POST", caminho: "/api/conteudo" },
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "documentos-oficiais/route.ts",
    leitura: "/api/documentos-oficiais?todos=1",
    leituraPublica: "/api/documentos-oficiais",
    escritaJson: { method: "PUT", caminho: "/api/documentos-oficiais" },
    usaR2: true,
  },
  {
    arquivo: "documentos-oficiais/[chave]/route.ts",
    leitura: "/api/documentos-oficiais/estatuto",
    leituraPublica: "/api/documentos-oficiais/estatuto",
  },
  {
    arquivo: "equipe-presencas/route.ts",
    leitura: "/api/equipe-presencas",
    autenticada: true,
  },
  {
    arquivo: "equipe/proximo-ano/route.ts",
    escritaJson: { method: "POST", caminho: "/api/equipe/proximo-ano" },
    autenticada: true,
  },
  {
    arquivo: "eventos/route.ts",
    leitura: "/api/eventos?todos=1",
    leituraPublica: "/api/eventos",
    escritaJson: { method: "POST", caminho: "/api/eventos" },
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "eventos/[id]/route.ts",
    leitura: "/api/eventos/1?todos=1",
    leituraPublica: "/api/eventos/1",
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "historico-acessos/route.ts",
    leitura: "/api/historico-acessos",
    autenticada: true,
  },
  {
    arquivo: "interclasses/route.ts",
    leitura: "/api/interclasses?todos=1",
    leituraPublica: "/api/interclasses",
    escritaJson: { method: "POST", caminho: "/api/interclasses" },
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "interclasses/[id]/route.ts",
    leitura: "/api/interclasses/1?todos=1",
    leituraPublica: "/api/interclasses/1",
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "interclasses/[id]/partidas/route.ts",
    leitura: "/api/interclasses/1/partidas?todos=1",
    leituraPublica: "/api/interclasses/1/partidas",
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "interclasses/[id]/partidas/[jogo]/route.ts",
    leitura: "/api/interclasses/1/partidas/1?todos=1",
    leituraPublica: "/api/interclasses/1/partidas/1",
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "interclasses/[id]/jogos/[jogo]/route.ts",
    leitura: "/api/interclasses/1/jogos/1?todos=1",
    leituraPublica: "/api/interclasses/1/jogos/1",
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "limites/route.ts",
    leitura: "/api/limites?acao=login",
    leituraPublica: "/api/limites?acao=login",
  },
  {
    arquivo: "login/route.ts",
    escritaOutroTipo: { method: "POST", caminho: "/api/login" },
  },
  {
    arquivo: "logout/route.ts",
    somenteSaida: true,
  },
  {
    arquivo: "mapa/route.ts",
    leitura: "/api/mapa?todos=1",
    leituraPublica: "/api/mapa",
    escritaJson: { method: "POST", caminho: "/api/mapa" },
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "mensagens/route.ts",
    leitura: "/api/mensagens",
    escritaJson: { method: "POST", caminho: "/api/mensagens" },
    autenticada: true,
  },
  {
    arquivo: "modulos/route.ts",
    leitura: "/api/modulos",
    leituraPublica: "/api/modulos",
    escritaJson: { method: "PUT", caminho: "/api/modulos" },
  },
  {
    arquivo: "paginas/route.ts",
    leitura: "/api/paginas",
    autenticada: true,
  },
  {
    arquivo: "representantes/route.ts",
    leitura: "/api/representantes?todos=1",
    leituraPublica: "/api/representantes",
    escritaJson: { method: "POST", caminho: "/api/representantes" },
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "representantes/[id]/route.ts",
    leitura: "/api/representantes/1?todos=1",
    leituraPublica: "/api/representantes/1",
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "reunioes/route.ts",
    leitura: "/api/reunioes?todos=1",
    leituraPublica: "/api/reunioes",
    escritaJson: { method: "POST", caminho: "/api/reunioes" },
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "reunioes/[id]/route.ts",
    leitura: "/api/reunioes/1?todos=1",
    leituraPublica: "/api/reunioes/1",
    garantirAntesDaSessao: true,
  },
  {
    arquivo: "senha-geral/route.ts",
    leitura: "/api/senha-geral",
    escritaJson: { method: "POST", caminho: "/api/senha-geral" },
    autenticada: true,
  },
];

const detalhesTecnicos = /SQLITE|D1_ERROR|Cannot read properties|at\s+\w+\s*\(|SELECT\s+.*FROM|INSERT\s+INTO/i;

function capturarRegistros(t) {
  const linhas = [];
  const guardar = (nivel) => (texto) => {
    linhas.push({ nivel, texto: String(texto) });
  };
  t.mock.method(console, "error", guardar("error"));
  t.mock.method(console, "warn", guardar("warn"));
  return {
    linhas,
    json() {
      return linhas.map(({ nivel, texto }) => ({ nivel, dados: JSON.parse(texto) }));
    },
  };
}

function derrubarD1(portal, filtro = () => true, mensagem = "D1_ERROR: indisponível") {
  const { prepare, batch } = portal.d1;
  const falhar = async () => {
    throw new Error(mensagem);
  };
  const executar = () => {
    throw new Error(mensagem);
  };
  const comando = { bind: () => comando, first: falhar, all: falhar, run: falhar, executar };
  portal.d1.prepare = (sql) => (filtro(sql) ? comando : prepare(sql));
  if (filtro("")) portal.d1.batch = falhar;
  return () => {
    portal.d1.prepare = prepare;
    portal.d1.batch = batch;
  };
}

function derrubarR2(portal, mensagem = "R2 indisponível") {
  const original = {
    get: portal.bucket.get,
    head: portal.bucket.head,
    put: portal.bucket.put,
    list: portal.bucket.list,
    delete: portal.bucket.delete,
  };
  const falhar = async () => {
    throw new Error(mensagem);
  };
  portal.bucket.get = falhar;
  portal.bucket.head = falhar;
  portal.bucket.put = falhar;
  portal.bucket.list = falhar;
  portal.bucket.delete = falhar;
  return () => Object.assign(portal.bucket, original);
}

test("a tabela de testes cobre todas as rotas existentes em app/api", async () => {
  const arquivos = (await readdir("app/api", { recursive: true }))
    .filter((item) => item.endsWith("route.ts"))
    .map((item) => item.replaceAll(path.sep, "/"))
    .sort();
  const tabelados = ROTAS_API.map((item) => item.arquivo).sort();
  assert.deepEqual(arquivos, tabelados);
});

test("normalizarRota remove ids, slugs, parâmetros e origem", () => {
  assert.equal(normalizarRota("/api/eventos/42?todos=1&busca=segredo"), "/api/eventos/[id]");
  assert.equal(
    normalizarRota("GET /api/arquivos/17123-segredo-foto.png?v=1"),
    "/api/arquivos/[chave]",
  );
  assert.equal(
    normalizarRota("https://gecep.exemplo/api/interclasses/copa-2026/jogos/99?todos=1"),
    "/api/interclasses/[id]/jogos/[jogo]",
  );
  assert.equal(
    normalizarRota("/api/interclasses/copa-2026/partidas/12"),
    "/api/interclasses/[id]/partidas/[jogo]",
  );
  assert.equal(
    normalizarRota("/api/documentos-oficiais/estatuto?x=1"),
    "/api/documentos-oficiais/[chave]",
  );
  assert.equal(normalizarRota("/api/reunioes/ata-marco"), "/api/reunioes/[id]");
  assert.equal(normalizarRota("/api/representantes/15"), "/api/representantes/[id]");
  assert.equal(normalizarRota("/api/mensagens?busca=GECEP-2026-00001"), "/api/mensagens");
});

test("registrar emite JSON único por pedido, limita rajadas e nunca derruba a chamada", async (t) => {
  const logs = capturarRegistros(t);

  // uma linha por pedido mesmo com duas chamadas no mesmo contexto
  comContextoRegistro(() => {
    registrar("falha_interna", {
      rota: "/api/eventos/123?busca=sigilo",
      status: 500,
      id: gerarCodigoOcorrencia(),
      ponto: "teste",
      tipoErro: "TypeError",
    });
    registrar("servico_indisponivel", {
      rota: "/api/eventos/123",
      status: 503,
      id: gerarCodigoOcorrencia(),
    });
  });
  assert.equal(logs.linhas.length, 1);
  const primeiro = logs.json()[0];
  assert.equal(primeiro.nivel, "error");
  assert.equal(primeiro.dados.evento, "falha_interna");
  assert.equal(primeiro.dados.rota, "/api/eventos/[id]");
  assert.equal(primeiro.dados.status, 500);
  assert.match(primeiro.dados.id, /^[a-z0-9]{8,24}$/i);
  assert.doesNotMatch(logs.linhas[0].texto, /123|sigilo/);

  // limite atingido em sequência não gera avalanche na mesma janela
  logs.linhas.length = 0;
  const inicio = "2026-12-29T15:00:00-03:00";
  await comRelogio(inicio, async () => {
    for (let i = 0; i < 15; i += 1) {
      registrar("limite_atingido", {
        rota: "/api/mensagens?chave=abc",
        status: 429,
        id: gerarCodigoOcorrencia(),
      });
    }
  });
  assert.equal(logs.linhas.length, 1);
  assert.equal(logs.json()[0].dados.evento, "limite_atingido");
  assert.equal(logs.json()[0].dados.rota, "/api/mensagens");

  // depois da janela, volta a emitir informando quantas ocorrências foram suprimidas
  await comRelogio("2026-12-29T15:02:00-03:00", async () => {
    registrar("limite_atingido", {
      rota: "/api/mensagens",
      status: 429,
      id: gerarCodigoOcorrencia(),
    });
  });
  assert.equal(logs.linhas.length, 2);
  assert.equal(logs.json()[1].dados.suprimidos, 14);

  // falha no console nunca derruba o pedido
  t.mock.method(console, "error", () => {
    throw new Error("falha no logger");
  });
  assert.doesNotThrow(() =>
    registrar("falha_interna", {
      rota: "/api/conteudo",
      status: 500,
      id: gerarCodigoOcorrencia(),
    }),
  );
});

test("responderErro distingue entrada 4xx, indisponibilidade 503 e bug interno 500", async (t) => {
  capturarRegistros(t);

  // erros de domínio mantêm texto e status 4xx
  assert.equal(responderErro(new ErroJsonInvalido("JSON ruim."), "/api/mensagens").status, 400);
  assert.equal(responderErro(new ErroEntrada("Campo inválido."), "/api/conteudo").status, 400);
  assert.equal(responderErro(new ErroArquivoPrivado("Privado."), "/api/conteudo").status, 403);
  assert.equal(responderErro(new ErroEventos("Não achou.", 404), "/api/eventos").status, 404);
  assert.equal(responderErro(new ErroMapa("Conflito.", 409), "/api/mapa").status, 409);

  // quedas reais de D1/R2/serviço viram 503 sem vazar detalhes
  const falhaSessao = Object.assign(new Error("O banco não respondeu durante a conferência da sessão."), {
    name: "SessaoIndisponivel",
  });
  for (const erro of [
    new Error("D1_ERROR: Network connection lost."),
    new Error("D1_ERROR: SQLITE_BUSY: database is locked"),
    new Error("O banco de dados do portal não está disponível."),
    new ErroArmazenamento(new Error("R2 timeout")),
    new ErroServicoIndisponivel("Serviço fora.", "limitador"),
    new BancoDesatualizado(),
    falhaSessao,
  ]) {
    assert.equal(ehIndisponibilidadeServico(erro), true, erro.message);
    const res = responderErro(erro, "/api/conteudo");
    assert.equal(res.status, 503, erro.message);
    assert.equal(res.headers.get("retry-after"), "60");
    const texto = await res.text();
    assert.doesNotMatch(texto, detalhesTecnicos);
  }

  // defeito do código e regra/restrição do banco nunca viram 503
  const gatilhoSqlite = Object.assign(new Error("D1_ERROR: fora do ar: SQLITE_BUSY"), {
    errcode: 1811,
  });
  const colunaAusente = Object.assign(new Error("no such column: falha_provocada"), {
    errcode: 1,
  });
  for (const erro of [
    new TypeError("Cannot read properties of null (reading 'data')"),
    new ReferenceError("x is not defined"),
    new Error("D1_ERROR: gatilho: SQLITE_CONSTRAINT_TRIGGER"),
    new Error("UNIQUE constraint failed: acessos_painel.login"),
    new Error("FOREIGN KEY constraint failed"),
    gatilhoSqlite,
    colunaAusente,
  ]) {
    assert.equal(ehIndisponibilidadeServico(erro), false, erro.message);
    const res = responderErro(erro, "/api/calendario");
    assert.equal(res.status, 500, erro.message);
    const texto = await res.text();
    assert.doesNotMatch(texto, detalhesTecnicos);
    const corpo = JSON.parse(texto);
    assert.ok(corpo.erro);
    assert.match(corpo.codigo, /^[a-z0-9]{8,24}$/i);
  }

  // falha em executarArmazenamento sempre vira ErroArmazenamento (503)
  await assert.rejects(
    executarArmazenamento(async () => {
      throw new Error("falha interna do bucket");
    }),
    ErroArmazenamento,
  );
});

test("todas as rotas de app/api respondem corretamente para JSON inválido, tipo errado e quedas", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  capturarRegistros(t);

  const cookieSessao = "gecep_sessao=" + portal.cookies.get("gecep_sessao");
  await portal.bucket.put("arquivo-teste.txt", new TextEncoder().encode("ok"), {
    httpMetadata: { contentType: "text/plain" },
    customMetadata: { nomeOriginal: "arquivo-teste.txt", visibilidade: "privada", areaResponsavel: "geral" },
  });

  const pedir = (method, caminho, { body, headers = {}, cookie = cookieSessao } = {}) =>
    portal.responder(
      new Request(`http://localhost${caminho}`, {
        method,
        headers: {
          origin: "http://localhost",
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        body,
      }),
    );

  // 1. JSON inválido e corpo de outro tipo em todas as rotas de escrita
  for (const rota of ROTAS_API) {
    if (rota.escritaJson) {
      const { method, caminho } = rota.escritaJson;
      const invalido = await pedir(method, caminho, {
        body: "{json-quebrado",
        headers: { "content-type": "application/json" },
      });
      assert.equal(invalido.status, 400, `JSON inválido em ${method} ${caminho}`);
      const corpoInvalido = await invalido.json();
      assert.ok(corpoInvalido.erro);
      assert.doesNotMatch(corpoInvalido.erro, detalhesTecnicos);

      for (const outroTipo of ["[]", '"texto"', "42", "null"]) {
        const res = await pedir(method, caminho, {
          body: outroTipo,
          headers: { "content-type": "application/json" },
        });
        assert.equal(res.status, 400, `Corpo ${outroTipo} em ${method} ${caminho}`);
        const corpo = await res.json();
        assert.ok(corpo.erro);
        assert.doesNotMatch(corpo.erro, detalhesTecnicos);
      }
    }
    if (rota.escritaOutroTipo) {
      const { method, caminho } = rota.escritaOutroTipo;
      const res = await pedir(method, caminho, {
        body: "[]",
        headers: { "content-type": "application/json" },
      });
      assert.equal(res.status, 400, `Corpo de outro tipo em ${method} ${caminho}`);
      const corpo = await res.json();
      assert.ok(corpo.erro);
    }
  }

  // 2. Banco fora na leitura (após a sessão para rotas autenticadas, e em todas as públicas)
  for (const rota of ROTAS_API) {
    if (!rota.leitura) continue;
    const religar = derrubarD1(
      portal,
      (sql) => !/JOIN entradas_painel|FROM permissoes_cargos WHERE cargo = \?/.test(sql),
    );
    const res = await pedir("GET", rota.leitura);
    religar();
    assert.equal(res.status, 503, `D1 fora na leitura em GET ${rota.leitura}`);
    const texto = await res.text();
    assert.doesNotMatch(texto, detalhesTecnicos);
    if (
      rota.arquivo === "arquivos/[chave]/route.ts" ||
      rota.arquivo === "documentos-oficiais/[chave]/route.ts"
    ) {
      assert.match(res.headers.get("content-type") || "", /^text\/plain/i);
      assert.equal(res.headers.get("retry-after"), "60");
      assert.ok(texto.trim().length > 0);
      assert.equal(texto.trim().startsWith("{"), false);
    } else {
      assert.ok(JSON.parse(texto).erro, `GET ${rota.leitura} deve devolver JSON com erro`);
    }
  }

  // 3. Leituras públicas com D1 totalmente fora
  for (const rota of ROTAS_API) {
    if (!rota.leituraPublica) continue;
    const religar = derrubarD1(portal);
    const res = await pedir("GET", rota.leituraPublica, { cookie: "" });
    religar();
    assert.equal(res.status, 503, `D1 fora na leitura pública em GET ${rota.leituraPublica}`);
    const texto = await res.text();
    assert.doesNotMatch(texto, detalhesTecnicos);
    if (rota.arquivo === "documentos-oficiais/[chave]/route.ts") {
      assert.match(res.headers.get("content-type") || "", /^text\/plain/i);
      assert.equal(res.headers.get("retry-after"), "60");
      assert.equal(texto.trim().startsWith("{"), false);
    } else {
      assert.ok(JSON.parse(texto).erro);
    }
  }

  // 4. R2 fora nas rotas de arquivos
  {
    const religar = derrubarR2(portal);
    const getLista = await pedir("GET", "/api/arquivos");
    assert.equal(getLista.status, 503);
    assert.doesNotMatch(await getLista.text(), detalhesTecnicos);

    const getItem = await pedir("GET", "/api/arquivos/arquivo-teste.txt");
    assert.equal(getItem.status, 503);
    assert.match(getItem.headers.get("content-type") || "", /^text\/plain/i);
    assert.equal(getItem.headers.get("retry-after"), "60");
    const textoGetItem = await getItem.text();
    assert.doesNotMatch(textoGetItem, detalhesTecnicos);
    assert.equal(textoGetItem.trim().startsWith("{"), false);

    const putItem = await pedir("PUT", "/api/arquivos/arquivo-teste.txt", {
      body: JSON.stringify({ visibilidade: "privada" }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(putItem.status, 503);
    assert.doesNotMatch(await putItem.text(), detalhesTecnicos);

    const delItem = await pedir("DELETE", "/api/arquivos/arquivo-teste.txt");
    assert.equal(delItem.status, 503);
    assert.doesNotMatch(await delItem.text(), detalhesTecnicos);

    // R2 fora ao referenciar arquivo interno em documentos-oficiais, conteudo, eventos e mapa
    const r2Doc = await pedir("PUT", "/api/documentos-oficiais", {
      body: JSON.stringify({
        chave: "estatuto",
        arquivoUrl: "/api/arquivos/arquivo-teste.txt",
        versao: "2026",
      }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(r2Doc.status, 503);
    assert.doesNotMatch(await r2Doc.text(), detalhesTecnicos);

    const r2Conteudo = await pedir("POST", "/api/conteudo", {
      body: JSON.stringify({
        tipo: "canais",
        publicado: false,
        dados: {
          titulo: "Canal R2",
          descricao: "Desc",
          link: "/api/arquivos/arquivo-teste.txt",
        },
      }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(r2Conteudo.status, 503);
    assert.doesNotMatch(await r2Conteudo.text(), detalhesTecnicos);

    const r2Evento = await pedir("POST", "/api/eventos", {
      body: JSON.stringify({
        titulo: "Evento R2",
        dataInicial: "2026-08-10",
        publicado: false,
        imagemCapaUrl: "/api/arquivos/arquivo-teste.txt",
      }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(r2Evento.status, 503);
    assert.doesNotMatch(await r2Evento.text(), detalhesTecnicos);

    const r2Mapa = await pedir("POST", "/api/mapa", {
      body: JSON.stringify({
        entidade: "locais",
        dados: { nome: "Sala R2", imagemUrl: "/api/arquivos/arquivo-teste.txt" },
      }),
      headers: { "content-type": "application/json" },
    });
    assert.equal(r2Mapa.status, 503);
    assert.doesNotMatch(await r2Mapa.text(), detalhesTecnicos);
    religar();
  }

  // 5. Banco fora na sessão em todas as rotas autenticadas e de escrita
  {
    const religar = derrubarD1(portal, (sql) => /JOIN entradas_painel/.test(sql));
    for (const rota of ROTAS_API) {
      if (rota.autenticada && rota.leitura) {
        const res = await pedir("GET", rota.leitura);
        assert.equal(res.status, 503, `Sessão D1 fora em GET ${rota.leitura}`);
        assert.doesNotMatch(await res.text(), detalhesTecnicos);
      }
      if (rota.escritaJson && rota.arquivo !== "mensagens/route.ts") {
        const res = await pedir(rota.escritaJson.method, rota.escritaJson.caminho, {
          body: "{}",
          headers: { "content-type": "application/json" },
        });
        assert.equal(res.status, 503, `Sessão D1 fora em ${rota.escritaJson.method} ${rota.escritaJson.caminho}`);
        assert.doesNotMatch(await res.text(), detalhesTecnicos);
      }
    }
    const resLogout = await pedir("POST", "/api/logout");
    assert.equal(resLogout.status, 503);
    assert.doesNotMatch(await resLogout.text(), detalhesTecnicos);
    religar();
  }

  // 6. Banco fora na gravação (após sessão e preparação do histórico)
  {
    const { itens: calendarios } = await (await portal.chamar("/api/calendario?todos=1")).json();
    const { modulos } = await (await portal.chamar("/api/modulos")).json();
    const gravacoes = [
      {
        method: "PUT",
        caminho: "/api/calendario",
        corpo: { calendario: calendarios[0] },
        alvo: /INSERT INTO calendarios_escolares/,
      },
      {
        method: "PUT",
        caminho: "/api/modulos",
        corpo: { modulos },
        alvo: /INSERT INTO modulos_portal/,
      },
      {
        method: "POST",
        caminho: "/api/mensagens",
        corpo: {
          anonimo: true,
          assunto: "Sugestão",
          titulo: "Teste D1",
          mensagem: "Mensagem válida para testar indisponibilidade do banco.",
        },
        alvo: /INSERT INTO mensagens/,
      },
      {
        method: "POST",
        caminho: "/api/eventos",
        corpo: { titulo: "Evento D1", dataInicial: "2026-08-10", publicado: false },
        alvo: /INSERT INTO eventos_internos/,
      },
      {
        method: "POST",
        caminho: "/api/reunioes",
        corpo: { titulo: "Reunião D1", tipo: "interna_gecep", data: "2026-08-10", publicado: false },
        alvo: /INSERT INTO reunioes/,
      },
      {
        method: "POST",
        caminho: "/api/interclasses",
        corpo: { nome: "Copa D1", modalidade: "Futsal" },
        alvo: /INSERT INTO campeonatos/,
      },
      {
        method: "POST",
        caminho: "/api/mapa",
        corpo: { entidade: "locais", dados: { nome: "Sala D1", ala: "Par" } },
        alvo: /INSERT INTO locais_colegio/,
      },
      {
        method: "POST",
        caminho: "/api/equipe/proximo-ano",
        corpo: { senha: portal.senhaAdmin },
        alvo: /FROM acessos_painel WHERE cargo = 'geral'/,
      },
    ];
    for (const item of gravacoes) {
      const religar = derrubarD1(portal, (sql) => item.alvo.test(sql));
      const res = await pedir(item.method, item.caminho, {
        body: JSON.stringify(item.corpo),
        headers: { "content-type": "application/json" },
      });
      religar();
      assert.equal(res.status, 503, `D1 fora na gravação em ${item.method} ${item.caminho}`);
      const texto = await res.text();
      assert.doesNotMatch(texto, detalhesTecnicos);
      assert.ok(JSON.parse(texto).erro);
    }
  }
});

test("servidor recém-iniciado com banco fora responde 503 em leituras autenticadas (garantirBanco antes da sessão)", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  capturarRegistros(t);

  // gera um cookie válido e depois abre uma instância nova com o D1 fora
  const cookie = "gecep_sessao=" + portal.cookies.get("gecep_sessao");
  const novo = await abrirPortalMemoria({ entrar: false });
  t.after(() => novo.fechar());
  const religar = derrubarD1(novo);

  for (const caminho of [
    "/api/eventos?todos=1",
    "/api/reunioes?todos=1",
    "/api/interclasses?todos=1",
    "/api/representantes?todos=1",
    "/api/conteudo?tipo=noticias&todos=1",
    "/api/mapa?todos=1",
    "/api/calendario?todos=1",
    "/api/modulos",
    "/api/paginas",
    "/api/acessos",
    "/api/senha-geral",
    "/api/limites?acao=login",
  ]) {
    const res = await novo.responder(
      new Request(`http://localhost${caminho}`, { headers: { cookie } }),
    );
    assert.equal(res.status, 503, `cold start D1 fora em ${caminho}`);
    const texto = await res.text();
    assert.doesNotMatch(texto, detalhesTecnicos);
    assert.ok(JSON.parse(texto).erro);
  }
  religar();
});

test("POST /api/login responde 503 quando D1 ou limitador falham em qualquer etapa", async (t) => {
  const logs = capturarRegistros(t);
  let derrubarLimite = false;
  const portal = await abrirPortalMemoria({
    variaveis: {
      LIMITE_LOGIN: {
        async limit() {
          if (derrubarLimite) throw new Error("limite indisponível");
          return { success: true };
        },
      },
    },
  });
  t.after(() => portal.fechar());

  const enviar = (accept = "*/*") =>
    portal.responder(
      new Request("http://localhost/api/login", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          accept,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          login: "admin",
          senha: portal.senhaAdmin,
          geral: "1",
          returnTo: "/painel",
        }),
      }),
    );

  // falha na reserva, autenticação e registro da entrada
  for (const padrao of [
    /FROM limites_navegador/,
    /SELECT \* FROM acessos_painel WHERE login/,
    /INSERT INTO entradas_painel/,
  ]) {
    const religar = derrubarD1(portal, (sql) => padrao.test(sql));
    const res = await enviar();
    religar();
    assert.equal(res.status, 503, String(padrao));
    const texto = await res.text();
    assert.doesNotMatch(texto, detalhesTecnicos);
    assert.ok(JSON.parse(texto).erro);
  }

  // falha no limitador externo
  derrubarLimite = true;
  const resLimite = await enviar();
  assert.equal(resLimite.status, 503);
  assert.doesNotMatch(await resLimite.text(), detalhesTecnicos);

  // formulário sem JS (Accept: text/html) recebe página HTML 503 em português
  const resHtml = await enviar("text/html,application/xhtml+xml");
  derrubarLimite = false;
  assert.equal(resHtml.status, 503);
  assert.match(resHtml.headers.get("content-type") || "", /^text\/html/);
  assert.doesNotMatch(await resHtml.text(), detalhesTecnicos);

  // falha na autenticação E também na devolução da tentativa mantém o mesmo código na resposta e no log
  logs.linhas.length = 0;
  const religarDupla = derrubarD1(
    portal,
    (sql) =>
      /SELECT \* FROM acessos_painel WHERE login|UPDATE limites_navegador/.test(sql),
  );
  const resDupla = await enviar();
  religarDupla();
  assert.equal(resDupla.status, 503);
  const corpoDupla = await resDupla.json();
  assert.ok(corpoDupla.codigo);
  const linhasDupla = logs.json();
  assert.equal(linhasDupla.length, 1);
  assert.equal(corpoDupla.codigo, linhasDupla[0].dados.id);
});

test("acessos e senha-geral devolvem 500 para defeito interno e 503 para indisponibilidade mantendo o histórico pendente", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const logs = capturarRegistros(t);

  const contarPendentes = () =>
    portal.sqlite
      .prepare("SELECT COUNT(*) AS n FROM acoes_painel WHERE situacao = 'pendente'")
      .get().n;

  // defeito SQL em /api/acessos vira 500 com falha_interna e mesmo texto ao usuário
  const originalPrepare = portal.d1.prepare;
  portal.d1.prepare = (sql) =>
    originalPrepare(
      /SELECT count\(\*\) AS total FROM acessos_painel/.test(sql) ? "SELECT coluna_inexistente" : sql,
    );
  const pendentesAntes = contarPendentes();
  const resDefeito = await portal.chamar("/api/acessos", {
    method: "POST",
    corpo: {
      confirmado: true,
      senhaAtual: portal.senhaAdmin,
      cargo: "comunicacao",
      nome: "Teste",
      login: "comunicacaoteste",
    },
    esperado: 500,
  });
  portal.d1.prepare = originalPrepare;
  const corpoDefeito = await resDefeito.json();
  assert.match(corpoDefeito.erro, /Não foi possível alterar o acesso\. Nada foi alterado\./);
  assert.equal(resDefeito.headers.get("retry-after"), null);
  assert.equal(contarPendentes(), pendentesAntes + 1);
  const logDefeito = logs.json().at(-1).dados;
  assert.equal(logDefeito.evento, "falha_interna");
  assert.equal(logDefeito.status, 500);
  assert.equal(logDefeito.id, corpoDefeito.codigo);

  // indisponibilidade real em /api/acessos continua 503 com servico_indisponivel
  logs.linhas.length = 0;
  const religar = derrubarD1(portal, (sql) =>
    /SELECT count\(\*\) AS total FROM acessos_painel/.test(sql),
  );
  const resFora = await portal.chamar("/api/acessos", {
    method: "POST",
    corpo: {
      confirmado: true,
      senhaAtual: portal.senhaAdmin,
      cargo: "comunicacao",
      nome: "Teste",
      login: "comunicacaoteste",
    },
    esperado: 503,
  });
  religar();
  const corpoFora = await resFora.json();
  assert.match(corpoFora.erro, /Nada foi alterado\./);
  assert.equal(resFora.headers.get("retry-after"), "60");
  assert.equal(contarPendentes(), pendentesAntes + 2);
  const logFora = logs.json().at(-1).dados;
  assert.equal(logFora.evento, "servico_indisponivel");
  assert.equal(logFora.status, 503);
  assert.equal(logFora.id, corpoFora.codigo);

  // defeito SQL em /api/senha-geral vira 500 com falha_interna e mantém ação pendente
  logs.linhas.length = 0;
  portal.d1.prepare = (sql) =>
    originalPrepare(/UPDATE pedidos_senha/.test(sql) ? "SELECT coluna_inexistente" : sql);
  const resVotoDefeito = await portal.chamar("/api/senha-geral", {
    method: "POST",
    corpo: {
      confirmado: true,
      senhaAtual: portal.senhaAdmin,
      pedidoId: "pedido-teste",
      acao: "cancelar",
    },
    esperado: 500,
  });
  portal.d1.prepare = originalPrepare;
  const corpoVotoDefeito = await resVotoDefeito.json();
  assert.match(corpoVotoDefeito.erro, /Não foi possível registrar sua decisão\. Nada foi alterado\./);
  assert.equal(resVotoDefeito.headers.get("retry-after"), null);
  assert.equal(contarPendentes(), pendentesAntes + 3);
  const logVotoDefeito = logs.json().at(-1).dados;
  assert.equal(logVotoDefeito.evento, "falha_interna");
  assert.equal(logVotoDefeito.status, 500);
  assert.equal(logVotoDefeito.id, corpoVotoDefeito.codigo);
});

test("calendário com dia nulo e lançamento com tipo inválido respondem 400 sem detalhe técnico", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  capturarRegistros(t);

  const { itens } = await (await portal.chamar("/api/calendario?todos=1")).json();
  const quebrado = { ...itens[0], dias: [null, ...itens[0].dias.slice(1)] };
  const resCal = await portal.chamar("/api/calendario", {
    method: "PUT",
    corpo: { calendario: quebrado },
    esperado: 400,
  });
  const textoCal = await resCal.text();
  assert.doesNotMatch(textoCal, detalhesTecnicos);
  assert.ok(JSON.parse(textoCal).erro);

  const resMov = await portal.chamar("/api/conteudo", {
    method: "POST",
    corpo: {
      tipo: "movimentos",
      publicado: false,
      dados: {
        descricao: "Teste tipo inválido",
        data: `${new Date().getFullYear()}-05-10`,
        tipo: "transferencia",
        categoria: "Eventos",
        valor: "10.00",
      },
    },
    esperado: 400,
  });
  assert.equal((await resMov.json()).erro, "Escolha entrada ou saída.");
});

test("falha após gravar em parte nunca afirma que nada foi salvo", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  capturarRegistros(t);

  // 1. PUT /api/cargos falha na leitura após gravar permissões
  const religarCargos = derrubarD1(
    portal,
    (sql) =>
      /SELECT cargo, editar_json, consultar_json FROM permissoes_cargos WHERE cargo = \?/.test(sql),
  );
  const resCargos = await portal.chamar("/api/cargos", {
    method: "PUT",
    corpo: {
      cargo: "apoio",
      restaurar: true,
      confirmado: true,
      senhaAtual: portal.senhaAdmin,
    },
    esperado: 503,
  });
  religarCargos();
  const erroCargos = (await resCargos.json()).erro;
  assert.doesNotMatch(erroCargos, /nada foi (salvo|alterado)/i);

  // 2. PUT /api/arquivos/[chave] falha em bucket.put
  await portal.bucket.put("parcial.txt", new TextEncoder().encode("conteudo"), {
    httpMetadata: { contentType: "text/plain" },
    customMetadata: { nomeOriginal: "parcial.txt", visibilidade: "privada", areaResponsavel: "geral" },
  });
  const putOriginal = portal.bucket.put;
  portal.bucket.put = async () => {
    throw new Error("R2 timeout");
  };
  const resArq = await portal.chamar("/api/arquivos/parcial.txt", {
    method: "PUT",
    corpo: { visibilidade: "privada" },
    esperado: 503,
  });
  portal.bucket.put = putOriginal;
  assert.doesNotMatch((await resArq.json()).erro, /nada foi (salvo|alterado)/i);

  // 3. POST /api/conteudo falha durante INSERT
  const religarConteudo = derrubarD1(portal, (sql) => /INSERT INTO conteudos/.test(sql));
  const resCont = await portal.chamar("/api/conteudo", {
    method: "POST",
    corpo: {
      tipo: "canais",
      publicado: false,
      dados: { titulo: "Canal teste", descricao: "Desc", link: "https://example.org" },
    },
    esperado: 503,
  });
  religarConteudo();
  assert.doesNotMatch((await resCont.json()).erro, /nada foi (salvo|alterado)/i);
});

test("queda ao gravar a área não deixa evento nem reunião salvos", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  capturarRegistros(t);

  const contar = (tabela) => portal.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n;

  // falha no mesmo lote da gravação de evento com área
  const eventosAntes = contar("eventos_internos");
  portal.sqlite.exec(`CREATE TRIGGER falha_area_evento BEFORE INSERT ON eventos_internos
    WHEN NEW.area_responsavel IS NOT NULL
    BEGIN SELECT RAISE(ABORT, 'falha_area'); END`);
  const resEv = await portal.chamar("/api/eventos", {
    method: "POST",
    corpo: {
      titulo: "Evento com área falhando",
      dataInicial: "2026-08-10",
      publicado: false,
      documentos: ["https://example.org/doc.pdf"],
    },
    esperado: 500,
  });
  portal.sqlite.exec("DROP TRIGGER falha_area_evento");
  assert.doesNotMatch(await resEv.text(), detalhesTecnicos);
  assert.equal(contar("eventos_internos"), eventosAntes);

  // falha no mesmo lote da gravação de reunião com área
  const reunioesAntes = contar("reunioes");
  portal.sqlite.exec(`CREATE TRIGGER falha_area_reuniao BEFORE INSERT ON reunioes
    WHEN NEW.area_responsavel IS NOT NULL
    BEGIN SELECT RAISE(ABORT, 'falha_area'); END`);
  const resRe = await portal.chamar("/api/reunioes", {
    method: "POST",
    corpo: {
      titulo: "Reunião com área falhando",
      tipo: "interna_gecep",
      data: "2026-08-10",
      publicado: false,
    },
    esperado: 500,
  });
  portal.sqlite.exec("DROP TRIGGER falha_area_reuniao");
  assert.doesNotMatch(await resRe.text(), detalhesTecnicos);
  assert.equal(contar("reunioes"), reunioesAntes);
});

test("login errado e limite atingido geram registro JSON sem credenciais, texto ou avalanche", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const logs = capturarRegistros(t);

  const loginSigiloso = "loginsigilosoteste";
  const senhaSigilosa = "Senha.Super.Secreta!2026";
  await portal.chamar("/api/login", {
    jar: new Map(),
    method: "POST",
    formulario: { login: loginSigiloso, senha: senhaSigilosa, geral: "0", returnTo: "/painel" },
    esperado: 303,
  });

  const recusados = logs.json().filter(({ dados }) => dados.evento === "login_recusado");
  assert.equal(recusados.length, 1);
  assert.equal(recusados[0].dados.rota, "/api/login");
  assert.doesNotMatch(logs.linhas.map((l) => l.texto).join("\n"), new RegExp(`${loginSigiloso}|${senhaSigilosa}`));

  // estoura o limite de mensagens e envia 6 pedidos seguidos bloqueados
  logs.linhas.length = 0;
  const jar = new Map();
  const textoSigiloso = "Relato confidencial do estudante sobre a cantina";
  const enviarMensagem = (indice) =>
    portal.chamar("/api/mensagens", {
      jar,
      method: "POST",
      corpo: {
        anonimo: false,
        nome: "Estudante Secreto",
        turma: "2DS",
        assunto: "Sugestão",
        titulo: `Mensagem ${indice}`,
        mensagem: `${textoSigiloso} ${indice}`,
      },
      esperado: indice < 3 ? 201 : 429,
    });
  for (let i = 0; i < 9; i += 1) await enviarMensagem(i);

  const limites = logs.json().filter(({ dados }) => dados.evento === "limite_atingido");
  assert.equal(limites.length, 1, "6 bloqueios seguidos na mesma janela não devem gerar avalanche");
  assert.equal(limites[0].dados.rota, "/api/mensagens");
  assert.equal(limites[0].dados.status, 429);
  assert.doesNotMatch(
    logs.linhas.map((l) => l.texto).join("\n"),
    /Estudante Secreto|Relato confidencial/,
  );
});

test("nenhum console.error cru resta em app/ ou worker/ fora de app/lib/registro.ts", async () => {
  for (const pasta of ["app", "worker"]) {
    for (const arquivo of await readdir(pasta, { recursive: true })) {
      if (!/\.(ts|tsx)$/.test(arquivo)) continue;
      const relativo = `${pasta}/${arquivo.replaceAll(path.sep, "/")}`;
      if (relativo === "app/lib/registro.ts") continue;
      const fonte = await readFile(relativo, "utf8");
      assert.doesNotMatch(fonte, /\bconsole\.error\s*\(/, `console.error cru em ${relativo}`);
    }
  }
});

test("wrangler.jsonc ativa observability com amostragem, ocultação de query string e invocation_logs desligado", () => {
  for (const env of [undefined, "homologacao", "producao"]) {
    const config = unstable_readConfig({ config: "wrangler.jsonc", ...(env ? { env } : {}) });
    assert.equal(config.observability?.enabled, true, `observability.enabled em ${env ?? "raiz"}`);
    assert.equal(
      config.observability?.redact_query_string,
      true,
      `redact_query_string em ${env ?? "raiz"}`,
    );
    assert.equal(config.observability?.logs?.enabled, true, `logs.enabled em ${env ?? "raiz"}`);
    assert.equal(
      config.observability?.logs?.invocation_logs,
      false,
      `invocation_logs em ${env ?? "raiz"}`,
    );
    assert.equal(config.observability?.logs?.persist, true, `logs.persist em ${env ?? "raiz"}`);
    assert.equal(
      config.observability?.logs?.head_sampling_rate,
      1,
      `head_sampling_rate em ${env ?? "raiz"}`,
    );
  }
});

test("docs-dev/recuperacao.md documenta alertas, eventos, retenção e ações para a gestão", async (t) => {
  if (!existsSync("docs-dev/recuperacao.md")) {
    t.skip("docs-dev/ não está presente nesta cópia (pasta local fora do GitHub)");
    return;
  }
  const guia = await readFile("docs-dev/recuperacao.md", "utf8");
  for (const termo of [
    "login_recusado",
    "limite_atingido",
    "servico_indisponivel",
    "falha_interna",
    "7 dias",
    "observability",
    "invocation_logs",
    "amostragem",
  ]) {
    assert.match(guia, new RegExp(termo, "i"), `docs-dev/recuperacao.md deve explicar ${termo}`);
  }
});
