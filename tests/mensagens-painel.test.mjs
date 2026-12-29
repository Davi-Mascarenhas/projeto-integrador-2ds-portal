// confere os filtros e a preservação das mensagens em um banco isolado
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { comRelogio } from "./apoio/relogio.mjs";

// lê só o texto que a pessoa vê no miolo ou no rodapé da página
function textoVisivel(html, etiqueta) {
  const trecho = html.match(new RegExp(`<${etiqueta}[\\s>][\\s\\S]*</${etiqueta}>`))?.[0] ?? "";
  return trecho
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

test("mensagens começam pelas novas e podem ser filtradas sem permitir exclusão", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const arquivo of (await readdir("drizzle")).filter((nome) => nome.endsWith(".sql")).sort())
      sqlite.exec(await readFile(`drizzle/${arquivo}`, "utf8"));
    const preparar = (sql, valores = []) => ({
      bind: (...recebidos) => preparar(sql, recebidos),
      async first(coluna) {
        const linha = sqlite.prepare(sql).get(...valores) ?? null;
        return coluna ? linha?.[coluna] : linha;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...valores), success: true };
      },
      async run() {
        const resultado = sqlite.prepare(sql).run(...valores);
        return {
          success: true,
          meta: { changes: resultado.changes, last_row_id: Number(resultado.lastInsertRowid) },
        };
      },
    });
    const d1 = {
      prepare: preparar,
      async batch(comandos) {
        sqlite.exec("SAVEPOINT lote");
        try {
          const resultados = [];
          for (const comando of comandos) resultados.push(await comando.all());
          sqlite.exec("RELEASE lote");
          return resultados;
        } catch (erro) {
          sqlite.exec("ROLLBACK TO lote; RELEASE lote");
          throw erro;
        }
      },
    };
    const { default: worker } = await import(`../dist/server/index.js?mensagens=${Date.now()}`);
    const ambiente = {
      DB: d1,
      ADMIN_LOGIN: "admin",
      ADMIN_PASSWORD: "senha.admin*2026.teste",
      SESSION_SECRET: "segredo exclusivo do teste isolado de mensagens",
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
    };
    const cookies = new Map();
    async function chamar(
      caminho,
      { method = "GET", corpo, formulario, esperado = 200, autenticado = true } = {},
    ) {
      const headers = {
        origin: "http://localhost",
        cookie: autenticado
          ? [...cookies].map(([nome, valor]) => `${nome}=${valor}`).join("; ")
          : "",
      };
      if (corpo) headers["content-type"] = "application/json";
      if (formulario) headers["content-type"] = "application/x-www-form-urlencoded";
      const resposta = await worker.fetch(
        new Request(`http://localhost${caminho}`, {
          method,
          headers,
          body: formulario
            ? new URLSearchParams(formulario)
            : corpo
              ? JSON.stringify(corpo)
              : undefined,
        }),
        ambiente,
        { waitUntil() {}, passThroughOnException() {} },
      );
      assert.equal(
        resposta.status,
        esperado,
        `${method} ${caminho}: ${resposta.status === esperado ? "" : await resposta.clone().text()}`,
      );
      for (const cookie of resposta.headers.getSetCookie()) {
        const [nome, ...valor] = cookie.split(";")[0].split("=");
        cookies.set(nome, valor.join("="));
      }
      return resposta;
    }
    await chamar("/api/login", {
      method: "POST",
      formulario: {
        login: "admin",
        senha: ambiente.ADMIN_PASSWORD,
        geral: "1",
        returnTo: "/painel",
      },
      esperado: 303,
    });
    for (const status of ["nova", "em_analise", "respondida", "arquivada"])
      for (let indice = 1; indice <= 7; indice += 1) {
        sqlite
          .prepare(
            "INSERT INTO mensagens (nome,turma,assunto,titulo,mensagem,status,criado_em,anonimo,tipo_contato,contato) VALUES (?,?,?,?,?,?,?,?,?,?)",
          )
          .run(
            "Pessoa fictícia",
            "2DS",
            "Teste",
            `${status} ${indice}`,
            `Texto completo da mensagem ${status} ${indice}\ncom outra linha`,
            status,
            "2026-11-06 12:00:00",
            indice === 1 ? 1 : 0,
            "email",
            "ficticio@example.test",
          );
      }

    // o painel abre pela primeira aba permitida e a api mantém o filtro de novas
    const html = await (await chamar("/painel")).text();
    assert.match(html, /<h1[^>]*>Notícias<\/h1>/);
    assert.match(html, />Mensagens recebidas<\/button>/);
    assert.doesNotMatch(html, /id="busca-protocolo"/);
    const inicio = await (await chamar("/api/mensagens")).json();
    assert.equal(inicio.total, 7);
    assert.equal(inicio.mensagens.length, 6);
    assert.equal(inicio.totalPaginas, 2);
    assert.ok(inicio.mensagens.every((item) => item.status === "nova"));
    for (const status of ["nova", "em_analise", "respondida", "arquivada"]) {
      const lista = await (await chamar(`/api/mensagens?status=${status}`)).json();
      assert.equal(lista.total, 7);
      assert.ok(lista.mensagens.every((item) => item.status === status));
      const segunda = await (await chamar(`/api/mensagens?status=${status}&pagina=2`)).json();
      assert.equal(segunda.mensagens.length, 1);
      assert.ok(segunda.mensagens.every((item) => item.status === status));
      assert.equal(segunda.mensagens[0].anonimo, true);
      for (const campo of ["nome", "turma", "tipoContato", "contato"])
        assert.equal(segunda.mensagens[0][campo], "");
    }
    assert.equal((await (await chamar("/api/mensagens?status=todas")).json()).total, 28);
    assert.equal((await (await chamar("/api/mensagens?arquivadas=1")).json()).total, 7);
    await chamar("/api/mensagens?status=inventado", { esperado: 400 });

    // o protocolo encontra a participação completa em qualquer etapa escolhida
    const mensagem = inicio.mensagens[0];
    const busca = await (
      await chamar(`/api/mensagens?status=todas&busca=${mensagem.protocolo}`)
    ).json();
    assert.equal(busca.total, 1);
    assert.equal(busca.mensagens[0].mensagem, mensagem.mensagem);
    await chamar("/api/mensagens", {
      method: "PUT",
      corpo: { id: mensagem.id, status: "em_analise" },
    });
    assert.equal(
      (await (await chamar(`/api/mensagens?busca=${mensagem.protocolo}`)).json()).total,
      0,
    );
    assert.equal(
      (await (await chamar(`/api/mensagens?status=em_analise&busca=${mensagem.protocolo}`)).json())
        .total,
      1,
    );
    await chamar("/api/mensagens", {
      method: "PUT",
      corpo: { id: mensagem.id, status: "arquivada" },
    });

    // nem a administração consegue apagar um envio já arquivado
    const tentativa = await chamar(`/api/mensagens?id=${mensagem.id}`, {
      method: "DELETE",
      esperado: 405,
    });
    assert.equal(tentativa.headers.get("allow"), "GET, POST, PUT");
    assert.match((await tentativa.json()).erro, /não podem ser apagadas/);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM mensagens").get().total, 28);
    assert.equal(
      sqlite.prepare("SELECT status FROM mensagens WHERE id=?").get(mensagem.id).status,
      "arquivada",
    );
    await chamar("/api/mensagens?id=1", { method: "DELETE", autenticado: false, esperado: 401 });
  } finally {
    sqlite.close();
  }
});

test("a página de privacidade abre pelo rodapé e antes do envio", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const visitante = new Map();
    for (const caminho of ["/", "/sugestoes"]) {
      const html = await (await portal.chamar(caminho, { jar: visitante })).text();
      assert.match(html.match(/<footer[\s\S]*<\/footer>/)[0], /href="\/privacidade"/, caminho);
    }
    const sugestoes = await (await portal.chamar("/sugestoes", { jar: visitante })).text();
    const formulario = sugestoes.match(/<form class="formulario-participacao"[\s\S]*?<\/form>/)[0];
    const aviso = formulario.indexOf('href="/privacidade"');
    assert.ok(aviso > 0 && aviso < formulario.indexOf('type="submit"'));
    assert.match(textoVisivel(sugestoes, "main"), /adulto de confiança no colégio/);

    const pagina = await (await portal.chamar("/privacidade", { jar: visitante })).text();
    assert.match(pagina, /<h1[^>]*>Privacidade<\/h1>/);
    // sem responsável definido a pessoa é levada aos canais da gestão
    const { informacoesPrivacidade } = await import("../app/conteudo/privacidade.ts");
    const texto = textoVisivel(pagina, "main");
    for (const [rotulo, valor] of [
      ["Responsável pelos dados:", informacoesPrivacidade.responsavel],
      ["Contato:", informacoesPrivacidade.contato],
    ])
      assert.equal(texto.includes(rotulo), Boolean(valor));
    assert.match(pagina.match(/<main[\s\S]*<\/main>/)[0], /href="\/contato"/);
    assert.match(texto, /gestão do GECEP/);
    assert.match(texto, /adulto de confiança no colégio/);
  } finally {
    await portal.fechar();
  }
});

// lista os nomes usados onde o código cria um cookie
async function cookiesDoCodigo() {
  const arquivos = [];
  for (const pasta of ["app", "worker", "db"])
    for (const nome of await readdir(new URL(`../${pasta}/`, import.meta.url), { recursive: true }))
      if (/\.tsx?$/.test(nome))
        arquivos.push(await readFile(new URL(`../${pasta}/${nome}`, import.meta.url), "utf8"));
  const codigo = arquivos.join("\n");
  const criacao =
    /cookies(?:\(\)\))?\s*\.set\(\s*([^,\s]+)|["'`]set-cookie["'`]\s*,\s*["'`]([^=]+)=|document\.cookie\s*=\s*["'`]([^=]+)=/gi;
  const nomes = [...codigo.matchAll(criacao)].map((achado) => {
    const nome = (achado[1] ?? achado[2] ?? achado[3]).replace(/^\$\{|\}$/g, "");
    if (/^["'`]/.test(nome)) return nome.slice(1, -1);
    return codigo.match(new RegExp(`const ${nome} = "([^"]+)"`))?.[1] ?? nome;
  });
  return [...new Set(nomes)].sort();
}

test("o texto de privacidade corresponde ao que o portal guarda", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const visitante = new Map();
    const texto = textoVisivel(
      await (await portal.chamar("/privacidade", { jar: visitante })).text(),
      "main",
    );

    // as mensagens só são arquivadas e o texto não pode prometer outra coisa
    assert.match(texto, /mensagens são arquivadas e não são apagadas/);
    assert.doesNotMatch(texto, /(será|serão|podemos|vamos) (apagar|apagad|excluir|excluíd)/i);
    assert.doesNotMatch(texto, /LGPD|base legal|garantimos/i);

    // o modo anônimo descarta os campos mesmo quando eles chegam ao servidor
    assert.match(texto, /próprio texto pode mostrar quem você é/);
    const envio = await portal.chamar("/api/mensagens", {
      method: "POST",
      jar: visitante,
      esperado: 201,
      corpo: {
        nome: "Pessoa fictícia",
        turma: "2A",
        assunto: "Sugestão",
        titulo: "Título fictício",
        mensagem: "Texto fictício para o teste",
        tipoContato: "email",
        contato: "ficticio@example.test",
        anonimo: true,
      },
    });
    const salva = portal.sqlite
      .prepare("SELECT nome, turma, tipo_contato, contato, mensagem FROM mensagens")
      .get();
    assert.deepEqual(
      { ...salva },
      {
        nome: "",
        turma: "",
        tipo_contato: null,
        contato: null,
        mensagem: "Texto fictício para o teste",
      },
    );

    // os prazos escritos na página são os dos cookies
    const cookieDe = (resposta, nome) =>
      resposta.headers.getSetCookie().find((item) => item.startsWith(`${nome}=`));
    assert.match(cookieDe(envio, "gecep_navegador"), /Max-Age=31536000/);
    assert.match(texto, /gecep_navegador[^.]*\.[^.]*\. Vale por um ano/);
    const entrada = await portal.chamar("/api/login", {
      method: "POST",
      jar: new Map(),
      esperado: 303,
      formulario: { login: "admin", senha: portal.senhaAdmin, geral: "1", returnTo: "/painel" },
    });
    assert.match(cookieDe(entrada, "gecep_sessao"), /Max-Age=28800/);
    assert.match(texto, /gecep_sessao[^.]*\. Vale por até oito horas/);

    // a entrada recusada guarda só o login e por pouco tempo
    const recusada = await portal.chamar("/api/login", {
      method: "POST",
      jar: new Map(),
      esperado: 303,
      formulario: { login: "admin", senha: "senha.errada.ficticia", geral: "1", returnTo: "/painel" },
    });
    assert.match(cookieDe(recusada, "gecep_login_tentativa"), /^gecep_login_tentativa=admin;.*Max-Age=60/);
    assert.match(texto, /gecep_login_tentativa[^.]*\.[^.]*sem a senha[^.]*\. Vale por 60 segundos/);

    // todo cookie criado no código precisa aparecer na página
    const criados = await cookiesDoCodigo();
    for (const nome of criados) assert.ok(texto.includes(nome), `a página não cita ${nome}`);
    assert.equal(criados.length, 3);
    assert.match(texto, /O portal cria três e/);

    // os cargos citados são os que leem as mensagens sem uma liberação extra
    const { cargosPainel, podeAcessar } = await import("../app/lib/cargos.ts");
    assert.deepEqual(
      cargosPainel.filter(({ chave }) => podeAcessar(chave, "mensagens")).map(({ chave }) => chave),
      ["geral", "presidente", "vice-presidente", "comunicacao"],
    );
    assert.match(
      texto,
      /administração geral do portal, a presidência, a vice-presidência e a diretoria de comunicação/,
    );
  } finally {
    await portal.fechar();
  }
});

test("o protocolo é levado à gestão e nenhuma página promete consulta pelo site", async () => {
  const fonte = await readFile("app/componentes/FormularioParticipacao.tsx", "utf8");
  const confirmacao = fonte.match(/className="confirmacao-formulario"[\s\S]*?<\/p>/)[0];
  assert.match(confirmacao, /\{protocolo\}/);
  assert.match(confirmacao, /informe\s+esse\s+número\s+à\s+gestão/);
  assert.match(confirmacao, /não\s+tem\s+consulta\s+de\s+protocolo/);

  const portal = await abrirPortalMemoria();
  try {
    const gestao = await (await portal.chamar("/gestao", { jar: new Map() })).text();
    assert.doesNotMatch(textoVisivel(gestao, "main"), /permitir seu acompanhamento/);
  } finally {
    await portal.fechar();
  }
});

test("sete envios simultâneos com a mesma chave geram um único protocolo e uma só cobrança", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const navegador = crypto.randomUUID();
  const chave = crypto.randomUUID();
  const rede = "198.51.100.44";
  const envio = (corpo, cookie = `gecep_navegador=${navegador}`) =>
    portal.responder(
      new Request("http://localhost/api/mensagens", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
          cookie,
          "cf-connecting-ip": rede,
        },
        body: JSON.stringify(corpo),
      }),
    );
  const base = {
    nome: "Pessoa Fictícia",
    turma: "2º DS",
    assunto: "Sugestão",
    titulo: "Envio repetido",
    mensagem: "Texto completo enviado ao mesmo tempo para conferir idempotência.",
    tipoContato: "",
    contato: "",
    anonimo: false,
    chaveEnvio: chave,
  };

  // sete pedidos paralelos com a mesma chave devolvem o mesmo protocolo e cobram uma vez
  const respostas = await Promise.all(Array.from({ length: 7 }, () => envio(base)));
  assert.ok(respostas.every((resposta) => resposta.status === 201));
  const dados = await Promise.all(respostas.map((resposta) => resposta.json()));
  const protocolo = dados[0].protocolo;
  assert.match(protocolo, /^GECEP-\d{4}-\d{5,}$/);
  for (const item of dados) {
    assert.equal(item.enviado, true);
    assert.equal(item.protocolo, protocolo);
    assert.equal(item.criadoEm, dados[0].criadoEm);
    assert.equal(item.limite.restantes, 2);
    assert.equal(item.limite.bloqueado, false);
  }
  assert.equal(portal.sqlite.prepare("SELECT COUNT(*) n FROM mensagens").get().n, 1);
  assert.equal(
    portal.sqlite
      .prepare("SELECT tentativas FROM limites_navegador WHERE navegador = ? AND acao = 'mensagens'")
      .get(navegador).tentativas,
    1,
  );
  assert.equal(
    portal.sqlite
      .prepare("SELECT tentativas FROM limites_navegador WHERE navegador LIKE 'rede:%' AND acao = 'mensagens'")
      .get().tentativas,
    1,
  );

  // a chave nunca aparece na lista do painel
  const lista = await (await portal.chamar("/api/mensagens?status=todas")).text();
  assert.equal(lista.includes(chave), false);
  assert.equal(lista.includes("chaveEnvio"), false);
  assert.equal(lista.includes("chave_envio"), false);

  // mais dois envios distintos passam (total 3) e o quarto recebe 429
  const chave2 = crypto.randomUUID();
  const chave3 = crypto.randomUUID();
  const r2 = await envio({ ...base, titulo: "Segunda mensagem", chaveEnvio: chave2 });
  assert.equal(r2.status, 201);
  const p2 = (await r2.json()).protocolo;
  assert.notEqual(p2, protocolo);

  // mesmo com apenas 1 vaga restante, sete envios simultâneos da 3ª chave retornam 201
  const terceiraLote = await Promise.all(
    Array.from({ length: 7 }, () => envio({ ...base, titulo: "Terceira mensagem", chaveEnvio: chave3 })),
  );
  assert.ok(terceiraLote.every((resposta) => resposta.status === 201));
  const dadosTerceira = await Promise.all(terceiraLote.map((resposta) => resposta.json()));
  const p3 = dadosTerceira[0].protocolo;
  assert.ok(dadosTerceira.every((item) => item.protocolo === p3));

  // repetir uma chave já gravada mesmo depois do limite continua devolvendo o mesmo protocolo
  const repetida = await envio({ ...base, titulo: "Terceira mensagem", chaveEnvio: chave3 });
  assert.equal(repetida.status, 201);
  assert.equal((await repetida.json()).protocolo, p3);

  // quarto envio distinto recebe 429
  const quarta = await envio({ ...base, titulo: "Quarta mensagem", chaveEnvio: crypto.randomUUID() });
  assert.equal(quarta.status, 429);
  assert.equal(portal.sqlite.prepare("SELECT COUNT(*) n FROM mensagens").get().n, 3);
});

test("mesma chave com conteúdo diferente responde 409 sem expor protocolo nem alterar registro", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const visitante = new Map();
  const chave = crypto.randomUUID();
  const original = {
    nome: "Pessoa Original",
    turma: "3º A",
    assunto: "Sugestão",
    titulo: "Título original",
    mensagem: "Mensagem original que não pode ser trocada nem revelada.",
    anonimo: false,
    chaveEnvio: chave,
  };
  const primeiro = await (
    await portal.chamar("/api/mensagens", {
      method: "POST",
      jar: visitante,
      esperado: 201,
      corpo: original,
    })
  ).json();

  const conflito = await portal.chamar("/api/mensagens", {
    method: "POST",
    jar: visitante,
    esperado: 409,
    corpo: { ...original, mensagem: "Outro texto tentando reutilizar a mesma chave." },
  });
  const textoConflito = await conflito.text();
  assert.equal(textoConflito.includes(primeiro.protocolo), false);
  assert.equal(textoConflito.includes("Pessoa Original"), false);
  assert.equal(textoConflito.includes("Mensagem original"), false);

  const salva = portal.sqlite.prepare("SELECT * FROM mensagens").all();
  assert.equal(salva.length, 1);
  assert.equal(salva[0].mensagem, original.mensagem);

  // pedido sem chave continua aceito e chaves em formato inválido respondem 400
  const semChave = await portal.chamar("/api/mensagens", {
    method: "POST",
    jar: visitante,
    esperado: 201,
    corpo: {
      assunto: "Dúvida",
      titulo: "Aba aberta antes",
      mensagem: "Envio sem chave continua aceito normalmente.",
      anonimo: true,
    },
  });
  assert.match((await semChave.json()).protocolo, /^GECEP-\d{4}-\d{5,}$/);

  for (const invalida of ["", "curta", "com espaco 12345678", "a".repeat(65), 12345, { x: 1 }]) {
    await portal.chamar("/api/mensagens", {
      method: "POST",
      jar: visitante,
      esperado: 400,
      corpo: { ...original, chaveEnvio: invalida },
    });
  }
});

test("protocolo novo segue o horário do Paraná e protocolos antigos continuam idênticos e pesquisáveis", async (t) => {
  await comRelogio("2027-01-01T01:15:00Z", async () => {
    const portal = await abrirPortalMemoria();
    t.after(() => portal.fechar());
    // simula mensagem antiga gravada antes da atualização entre 21h e meia-noite de 31/12
    portal.sqlite
      .prepare(
        "INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem, status, criado_em, ano_protocolo) VALUES (1, 'Antiga', '2A', 'Sugestão', 'Legada virada', 'Texto legado', 'nova', '2027-01-01 01:15:00', 2027)",
      )
      .run();

    // nova mensagem às 22h15 de 31/12/2026 no Paraná recebe GECEP-2026-
    const nova2026 = await (
      await portal.chamar("/api/mensagens", {
        method: "POST",
        jar: new Map(),
        esperado: 201,
        corpo: {
          anonimo: true,
          assunto: "Sugestão",
          titulo: "Virada no Paraná",
          mensagem: "Enviada às 22h15 de 31/12/2026 no horário do Paraná.",
          chaveEnvio: crypto.randomUUID(),
        },
      })
    ).json();
    assert.match(nova2026.protocolo, /^GECEP-2026-/);

    // busca no painel encontra tanto a antiga (2027) quanto a nova (2026)
    const buscaAntiga = await (
      await portal.chamar("/api/mensagens?status=todas&busca=GECEP-2027-00001")
    ).json();
    assert.equal(buscaAntiga.total, 1);
    assert.equal(buscaAntiga.mensagens[0].protocolo, "GECEP-2027-00001");

    const buscaNova = await (
      await portal.chamar(`/api/mensagens?status=todas&busca=${nova2026.protocolo}`)
    ).json();
    assert.equal(buscaNova.total, 1);
    assert.equal(buscaNova.mensagens[0].protocolo, nova2026.protocolo);

    const anoErrado = nova2026.protocolo.replace("GECEP-2026-", "GECEP-2027-");
    const semCorrespondencia = await (
      await portal.chamar(`/api/mensagens?status=todas&busca=${anoErrado}`)
    ).json();
    assert.equal(semCorrespondencia.total, 0);
  });

  // a partir de 03:00Z (00:00 no Paraná) o protocolo passa para 2027
  await comRelogio("2027-01-01T03:00:00Z", async () => {
    const portal = await abrirPortalMemoria();
    t.after(() => portal.fechar());
    const nova2027 = await (
      await portal.chamar("/api/mensagens", {
        method: "POST",
        jar: new Map(),
        esperado: 201,
        corpo: {
          anonimo: true,
          assunto: "Sugestão",
          titulo: "Meia-noite no Paraná",
          mensagem: "Enviada exatamente na virada do horário do Paraná.",
          chaveEnvio: crypto.randomUUID(),
        },
      })
    ).json();
    assert.match(nova2027.protocolo, /^GECEP-2027-/);
  });
});

test("envio usa um único lote sem leitura posterior e falha no lote desfaz mensagem e limites", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  t.mock.method(console, "error", () => {});

  const navegador = crypto.randomUUID();
  const rede = "198.51.100.88";
  const mandar = (chaveEnvio) =>
    portal.responder(
      new Request("http://localhost/api/mensagens", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
          cookie: `gecep_navegador=${navegador}`,
          "cf-connecting-ip": rede,
        },
        body: JSON.stringify({
          anonimo: true,
          assunto: "Sugestão",
          titulo: "Teste atômico",
          mensagem: "Texto completo para conferir que o lote não depende de leitura posterior.",
          chaveEnvio,
        }),
      }),
    );

  // uma falha em qualquer passo dentro do lote não grava mensagem nem gasta vaga de navegador ou rede
  const batchOriginal = portal.d1.batch;
  for (const padrao of [
    /INSERT INTO mensagens/,
    /INSERT INTO limites_navegador[^;]*bloqueado_ate = CASE/,
    /SELECT tentativas, expira_em, bloqueado_ate FROM limites_navegador/,
  ]) {
    const prepareOriginal = portal.d1.prepare;
    portal.d1.prepare = (sql, valores) =>
      prepareOriginal(padrao.test(sql) ? "SELECT falha_no_lote" : sql, valores);
    const falha = await mandar(crypto.randomUUID());
    portal.d1.prepare = prepareOriginal;
    assert.equal(falha.status, 500, String(padrao));
    assert.equal(portal.sqlite.prepare("SELECT COUNT(*) n FROM mensagens").get().n, 0, String(padrao));
    assert.equal(
      portal.sqlite
        .prepare("SELECT COALESCE(SUM(tentativas), 0) n FROM limites_navegador WHERE acao = 'mensagens'")
        .get().n,
      0,
      String(padrao),
    );
  }

  // no envio bem-sucedido só existe uma chamada d1.batch e nenhuma consulta ao banco depois dela
  let lotes = 0;
  let chamadasDepoisDoLote = 0;
  const prepareOriginal = portal.d1.prepare;
  portal.d1.prepare = (sql, valores) => {
    if (lotes > 0) chamadasDepoisDoLote += 1;
    return prepareOriginal(sql, valores);
  };
  portal.d1.batch = async (comandos) => {
    lotes += 1;
    return batchOriginal(comandos);
  };
  const ok = await mandar(crypto.randomUUID());
  portal.d1.prepare = prepareOriginal;
  portal.d1.batch = batchOriginal;

  assert.equal(ok.status, 201);
  assert.equal(lotes, 1);
  assert.equal(chamadasDepoisDoLote, 0);
  const corpo = await ok.json();
  assert.equal(corpo.enviado, true);
  assert.equal(corpo.limite.restantes, 2);
});
