// verifica o servidor real com um banco isolado e senhas usadas apenas neste teste
import test from "node:test";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { cadastrarTitulares, autorizar, entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import {
  cargosPainel,
  podeAcessar,
  areaRestrita,
  obterCargo,
  areasPainel,
} from "../app/lib/cargos.ts";
import {
  prepararSenha,
  conferirSenha,
  garantirAcessos,
  autenticarSenha,
} from "../app/lib/senhas-painel.ts";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import { loginValido, senhaPermitida } from "../app/lib/regras-acesso.ts";

// aceita acentos e símbolos de senha sem aceitar formatos fora das regras
test("login usa só letras minúsculas e senha não aceita espaços nem underline", () => {
  for (const login of ["admin", "andré", "joão", "a\u0301rvore"])
    assert.equal(loginValido(login), true);
  for (const login of [
    "Admin",
    "andré1",
    "joão silva",
    "joao_silva",
    "joao.silva",
    "",
    "a".repeat(61),
  ])
    assert.equal(loginValido(login), false);
  for (const senha of ["Teste*2026.1234", "ábÇ.789!abcde"])
    assert.equal(senhaPermitida(senha), true);
  for (const senha of [
    "Tem espaço1234",
    "tem_underline1234",
    "tab\t12345678",
    "quebra\n12345678",
    "",
    "a".repeat(201),
  ])
    assert.equal(senhaPermitida(senha), false);
});

test("os cargos do estatuto separam edição, consulta e administração de senhas", () => {
  assert.equal(
    cargosPainel.filter((cargo) => /^Art\. (4[6-9]|5[0-8])$/.test(cargo.artigo)).length,
    13,
  );
  for (const cargo of cargosPainel)
    assert.equal(podeAcessar(cargo.chave, "geral", true), cargo.chave === "geral");
  assert.equal(podeAcessar("esportes", "interclasses", true), true);
  assert.equal(podeAcessar("esportes", "noticias", true), true);
  assert.equal(podeAcessar("comunicacao", "noticias", true), true);
  assert.equal(podeAcessar("esportes", "movimentos", true), false);
  assert.equal(podeAcessar("conselho-fiscal-manha", "movimentos"), true);
  assert.equal(podeAcessar("conselho-fiscal-manha", "movimentos", true), false);
  assert.equal(areaRestrita("esportes"), "esportes");
  assert.equal(areaRestrita("comunicacao"), null);
  assert.equal(podeAcessar("cargo-inventado", "noticias"), false);
  for (const cargo of ["professor-conselheiro", "suplente", "vice-representante", "coe-fiscal"]) {
    assert.equal(obterCargo(cargo), undefined);
    assert.equal(podeAcessar(cargo, "noticias"), false);
  }
  assert.ok(areasPainel.some((area) => area.chave === "colegio"));
});

test("as senhas usam sal diferente e não ficam recuperáveis no banco", async () => {
  await ambienteDaRequisicao.run(
    { SESSION_SECRET: "segredo isolado do teste de hashes" },
    async () => {
      const a = await prepararSenha("senha isolada de teste");
      const b = await prepararSenha("senha isolada de teste");
      assert.notEqual(a.sal, b.sal);
      assert.notEqual(a.resumo, b.resumo);
      assert.equal(a.busca, b.busca);
      assert.equal(await conferirSenha("senha isolada de teste", a), true);
      assert.equal(await conferirSenha("outra senha", a), false);
    },
  );
});

// acrescenta identificadores aos bancos antigos e mantém os mesmos resumos protegidos
test("a migração preserva senhas antigas e só a configuração altera o login principal", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    const migracoes = (await readdir("drizzle")).filter((nome) => nome.endsWith(".sql")).sort();
    for (const arquivo of migracoes.slice(0, -1))
      sqlite.exec(await readFile(`drizzle/${arquivo}`, "utf8"));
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
    const ambiente = {
      DB: d1,
      ADMIN_LOGIN: "admin",
      ADMIN_PASSWORD: "nao.recriar*2026",
      SESSION_SECRET: "segredo do teste de migração de login",
    };
    await ambienteDaRequisicao.run(ambiente, async () => {
      for (const [cargo, vaga, senha] of [
        ["geral", 1, "senha.geral*2026"],
        ["esportes", 2, "senha.esporte*2026"],
      ]) {
        const protegido = await prepararSenha(senha);
        sqlite
          .prepare(
            "INSERT INTO acessos_painel (cargo, vaga, nome, resumo, sal, busca) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .run(cargo, vaga, cargo, protegido.resumo, protegido.sal, protegido.busca);
      }
      sqlite.exec("INSERT INTO cargas_iniciais (chave) VALUES ('acessos-painel-v1')");
      const resumos = sqlite.prepare("SELECT resumo, sal FROM acessos_painel ORDER BY id").all();
      await garantirAcessos();
      assert.equal((await autenticarSenha("admin", "senha.geral*2026", true)).id, 1);
      assert.equal((await autenticarSenha("esportesb", "senha.esporte*2026", false)).id, 2);
      const versao = sqlite.prepare("SELECT versao FROM acessos_painel WHERE id = 1").get().versao;
      ambiente.ADMIN_LOGIN = "gestão";
      await garantirAcessos();
      assert.equal(await autenticarSenha("admin", "senha.geral*2026", true), null);
      assert.equal((await autenticarSenha("gestão", "senha.geral*2026", true)).id, 1);
      assert.equal(
        sqlite.prepare("SELECT versao FROM acessos_painel WHERE id = 1").get().versao,
        versao + 1,
      );
      assert.deepEqual(
        sqlite.prepare("SELECT resumo, sal FROM acessos_painel ORDER BY id").all(),
        resumos,
      );
    });
  } finally {
    sqlite.close();
  }
});

test("o painel protege os cargos, as vagas e as sessões em todo o ciclo de senhas", async () => {
  const ano = anoVigente();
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
        const results = sqlite.prepare(sql).all(...valores);
        return {
          results,
          success: true,
          meta: { changes: sqlite.prepare("SELECT changes() AS total").get().total },
        };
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
          const resultado = [];
          for (const comando of comandos) resultado.push(await comando.all());
          sqlite.exec("RELEASE lote");
          return resultado;
        } catch (erro) {
          sqlite.exec("ROLLBACK TO lote; RELEASE lote");
          throw erro;
        }
      },
    };
    const objetos = new Map();
    const bucket = {
      async put(chave, bytes, metadados) {
        objetos.set(chave, { bytes: new Uint8Array(bytes), ...metadados });
      },
      async head(chave) {
        return this.get(chave);
      },
      async get(chave) {
        const item = objetos.get(chave);
        return item
          ? {
              ...item,
              body: item.bytes,
              httpEtag: "teste",
              arrayBuffer: async () => item.bytes.buffer,
              writeHttpMetadata(headers) {
                headers.set("content-type", item.httpMetadata?.contentType || "text/plain");
              },
            }
          : null;
      },
      async list() {
        return {
          objects: [...objetos].map(([key, item]) => ({
            key,
            size: item.bytes.length,
            uploaded: new Date(),
            ...item,
          })),
          truncated: false,
        };
      },
      async delete(chave) {
        objetos.delete(chave);
      },
    };
    const { default: worker } = await import(`../dist/server/index.js?acessos=${Date.now()}`);
    const senhaInicial = "senha.geral.apenas.do.teste.isolado";
    const loginsPorSenha = new Map([[senhaInicial, "admin"]]);
    let numeroLogin = 0;
    const novoLogin = (cargo) =>
      cargo.replace(/[^a-z]/g, "") + String.fromCharCode(97 + numeroLogin++);
    const ambiente = {
      DB: d1,
      BUCKET: bucket,
      ADMIN_PASSWORD: senhaInicial,
      ADMIN_LOGIN: "admin",
      SESSION_SECRET: "segredo longo exclusivo do banco de teste",
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
    };
    async function chamar(
      caminho,
      { jar = new Map(), method = "GET", corpo, formulario, arquivo, esperado = 200 } = {},
    ) {
      const headers = {
        origin: "http://localhost",
        cookie: [...jar].map(([chave, valor]) => `${chave}=${valor}`).join("; "),
      };
      if (corpo) headers["content-type"] = "application/json";
      if (formulario) headers["content-type"] = "application/x-www-form-urlencoded";
      const resposta = await worker.fetch(
        new Request(`http://localhost${caminho}`, {
          method,
          headers,
          body:
            arquivo ||
            (formulario
              ? new URLSearchParams(formulario)
              : corpo
                ? JSON.stringify(corpo)
                : undefined),
        }),
        ambiente,
        { waitUntil() {}, passThroughOnException() {} },
      );
      assert.equal(resposta.status, esperado, `${method} ${caminho}`);
      for (const cookie of resposta.headers.getSetCookie()) {
        const [nome, ...valor] = cookie.split(";")[0].split("=");
        jar.set(nome, valor.join("="));
      }
      if (caminho === "/api/acessos" && resposta.ok && method !== "GET") {
        const criado = await resposta.clone().json();
        if (criado.senha) loginsPorSenha.set(criado.senha, criado.login);
      }
      return resposta;
    }
    async function entrar(
      senha,
      geral = false,
      jar = new Map(),
      login = loginsPorSenha.get(senha) || "admin",
    ) {
      const resposta = await chamar("/api/login", {
        jar,
        method: "POST",
        formulario: { login, senha, geral: geral ? "1" : "0", returnTo: "/painel" },
        esperado: 303,
      });
      return { jar, destino: resposta.headers.get("location") };
    }
    const geral = (await entrar(senhaInicial, true)).jar;
    // a senha sozinha e logins fora do padrão não concedem uma sessão
    const semLogin = await chamar("/api/login", {
      method: "POST",
      formulario: { senha: senhaInicial, geral: "1" },
      esperado: 303,
    });
    assert.match(semLogin.headers.get("location"), /erro=1/);
    for (const login of ["Admin", "admin1", "admin ", "admin_", "outro"])
      assert.match((await entrar(senhaInicial, true, new Map(), login)).destino, /erro=1/);
    await chamar("/api/historico-acessos", { esperado: 401 });
    const entradasIniciais = await (await chamar("/api/historico-acessos", { jar: geral })).json();
    assert.equal(entradasIniciais.total, 1);
    const entradaGeral = entradasIniciais.itens[0].id;
    assert.ok(entradasIniciais.itens[0].entradaEm);
    const outraEntrada = (await entrar(senhaInicial, true)).jar;
    const entradasRepetidas = await (
      await chamar("/api/historico-acessos", { jar: outraEntrada })
    ).json();
    assert.equal(entradasRepetidas.total, 2);
    assert.notEqual(entradasRepetidas.itens[0].id, entradaGeral);
    const semAcoes = await (
      await chamar(`/api/historico-acessos?id=${entradasRepetidas.itens[0].id}`, { jar: geral })
    ).json();
    assert.equal(semAcoes.total, 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM acessos_painel").get().total, 1);
    assert.match((await entrar(senhaInicial)).destino, /erro=1/);
    await chamar("/api/acessos", { esperado: 401 });
    const semConfirmar = {
      cargo: "esportes",
      nome: "Teste esportes",
      login: "tentativa",
      senhaAtual: senhaInicial,
    };
    await chamar("/api/acessos", {
      jar: geral,
      method: "POST",
      corpo: semConfirmar,
      esperado: 400,
    });
    await chamar("/api/acessos", {
      jar: geral,
      method: "POST",
      corpo: { ...semConfirmar, confirmado: true, senhaAtual: "errada" },
      esperado: 403,
    });
    async function criar(cargo, nome = "Pessoa do teste", login = novoLogin(cargo)) {
      return (
        await chamar("/api/acessos", {
          jar: geral,
          method: "POST",
          corpo: { cargo, nome, login, senhaAtual: senhaInicial, confirmado: true },
          esperado: 201,
        })
      ).json();
    }
    const esportes1 = await criar("esportes", "Pessoa do teste", "andré");
    const esportes2 = await criar("esportes");
    await chamar("/api/acessos", {
      jar: geral,
      method: "POST",
      corpo: { ...semConfirmar, confirmado: true },
      esperado: 409,
    });
    assert.equal(
      sqlite.prepare("SELECT COUNT(*) AS total FROM acessos_painel WHERE cargo='esportes'").get()
        .total,
      2,
    );
    assert.match((await entrar(esportes1.senha, true)).destino, /erro=1/);
    const esportes = (await entrar(esportes1.senha)).jar;
    assert.equal(esportes1.login, "andré");
    assert.match(
      (await entrar(esportes1.senha, false, new Map(), "andre\u0301")).destino,
      /\/painel$/,
    );
    assert.match((await entrar(esportes1.senha, false, new Map(), "André")).destino, /erro=1/);
    // o servidor também impede nomes repetidos e senhas proibidas sem depender do formulário
    await chamar("/api/acessos", {
      jar: geral,
      method: "POST",
      corpo: {
        cargo: "apoio",
        login: "andre\u0301",
        nome: "Duplicado",
        senhaAtual: senhaInicial,
        confirmado: true,
      },
      esperado: 409,
    });
    for (const novaSenha of ["com espaço123456", "com_underline123456", "com\tcontrole123456"])
      await chamar("/api/acessos", {
        jar: geral,
        method: "POST",
        corpo: {
          cargo: "apoio",
          login: "invalido",
          nome: "Inválido",
          novaSenha,
          senhaAtual: senhaInicial,
          confirmado: true,
        },
        esperado: 400,
      });
    const principalConfigurado = sqlite
      .prepare("SELECT id FROM acessos_painel WHERE login_ambiente = 1")
      .get();
    await chamar("/api/acessos", {
      jar: geral,
      method: "PUT",
      corpo: {
        id: principalConfigurado.id,
        login: "alterado",
        nome: "Principal",
        senhaAtual: senhaInicial,
        confirmado: true,
      },
      esperado: 400,
    });
    await chamar("/api/acessos", { jar: esportes, esperado: 403 });
    await chamar("/api/historico-acessos", { jar: esportes, esperado: 403 });
    await chamar(`/api/historico-acessos?id=${entradaGeral}`, { jar: esportes, esperado: 403 });
    await chamar("/api/conteudo?tipo=movimentos&todos=1", { jar: esportes, esperado: 403 });
    await chamar("/api/documentos-oficiais", {
      jar: esportes,
      method: "PUT",
      corpo: {},
      esperado: 403,
    });
    await chamar("/api/mapa", { jar: esportes, method: "POST", corpo: {}, esperado: 403 });
    // o histórico recebe frases do servidor e ignora consultas e operações recusadas
    const totalAntesFalha = sqlite
      .prepare("SELECT COUNT(*) AS total FROM acoes_painel WHERE entrada_id = ?")
      .get(entradaGeral).total;
    await chamar("/api/representantes", {
      jar: geral,
      method: "POST",
      corpo: { dados: {} },
      esperado: 400,
    });
    await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: geral });
    assert.equal(
      sqlite
        .prepare("SELECT COUNT(*) AS total FROM acoes_painel WHERE entrada_id = ?")
        .get(entradaGeral).total,
      totalAntesFalha,
    );
    const turmaHistorico = (
      await (
        await chamar("/api/mapa", {
          jar: geral,
          method: "POST",
          corpo: {
            entidade: "turmas",
            dados: {
              nome: "3Z",
              ano,
              nivelEnsino: "medio",
              serie: "3",
              turma: "Z",
              tipo: "aula_regular",
              turno: "manha",
              ativo: true,
              publicado: true,
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    const representanteHistorico = (
      await (
        await chamar("/api/representantes", {
          jar: geral,
          method: "POST",
          corpo: {
            dados: {
              nome: "Davi do teste de histórico",
              nivelEnsino: "Ensino Médio",
              serie: "3ª série",
              turma: "3º Z",
              turno: "manha",
              funcao: "titular",
              inicioMandato: "2000-01-01",
              fimMandato: "2199-12-31",
              publicado: false,
              ativo: true,
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    assert.equal(representanteHistorico.turmaAtividadeId, turmaHistorico.id);
    await chamar(`/api/representantes?id=${representanteHistorico.id}`, {
      jar: geral,
      method: "DELETE",
    });
    const acoesRepresentante = await (
      await chamar(`/api/historico-acessos?id=${entradaGeral}`, { jar: geral })
    ).json();
    assert.ok(
      acoesRepresentante.acoes.some(
        (item) => item.resumo === "Representante “Davi do teste de histórico” cadastrado",
      ),
    );
    assert.ok(
      acoesRepresentante.acoes.some(
        (item) => item.resumo === "Representante “Davi do teste de histórico” arquivado",
      ),
    );
    const textoHistorico = JSON.stringify(acoesRepresentante);
    for (const segredo of [senhaInicial, esportes1.senha, esportes2.senha])
      assert.equal(textoHistorico.includes(segredo), false);
    const noticia = {
      tipo: "noticias",
      dados: {
        titulo: "Notícia de teste",
        categoria: "Aviso",
        resumo: "Resumo",
        data: `${ano}-11-03`,
        areaResponsavel: "social",
      },
      publicado: true,
    };
    const idSocial = (
      await (
        await chamar("/api/conteudo", { jar: geral, method: "POST", corpo: noticia, esperado: 201 })
      ).json()
    ).item.id;
    const propria = (
      await (
        await chamar("/api/conteudo", {
          jar: esportes,
          method: "POST",
          corpo: noticia,
          esperado: 201,
        })
      ).json()
    ).item;
    assert.equal(propria.dados.areaResponsavel, "esportes");
    const listaEsportes = await (
      await chamar(
        `/api/conteudo?tipo=noticias&todos=1&visao=ativas&ano=${ano}&areaResponsavel=social`,
        { jar: esportes },
      )
    ).json();
    assert.equal(listaEsportes.total, 1);
    assert.equal(listaEsportes.itens[0].id, propria.id);
    await chamar("/api/conteudo", {
      jar: esportes,
      method: "PUT",
      corpo: { ...noticia, id: idSocial },
      esperado: 403,
    });
    await chamar(`/api/conteudo?id=${idSocial}`, {
      jar: esportes,
      method: "DELETE",
      corpo: { senha: esportes1.senha },
      esperado: 403,
    });
    // uma notícia publicada continua protegida mesmo depois de arquivada
    await chamar(`/api/conteudo?id=${propria.id}`, {
      jar: esportes,
      method: "DELETE",
      corpo: { senha: senhaInicial },
      esperado: 409,
    });
    await chamar("/api/conteudo", {
      jar: esportes,
      method: "PUT",
      corpo: { id: propria.id, acao: "arquivar" },
    });
    await chamar(`/api/conteudo?id=${propria.id}`, {
      jar: esportes,
      method: "DELETE",
      corpo: { senha: esportes1.senha },
      esperado: 409,
    });
    const evento = {
      dados: {
        titulo: "Evento social teste",
        categoria: "Social",
        dataInicial: `${ano}-11-03`,
        areaResponsavel: "social",
      },
    };
    const eventoSocial = (
      await (
        await chamar("/api/eventos", { jar: geral, method: "POST", corpo: evento, esperado: 201 })
      ).json()
    ).item;
    const eventoEsportes = (
      await (
        await chamar("/api/eventos", {
          jar: esportes,
          method: "POST",
          corpo: { dados: { ...evento.dados, titulo: "Evento esportivo teste" } },
          esperado: 201,
        })
      ).json()
    ).item;
    const eventos = await (
      await chamar("/api/eventos?todos=1&areaResponsavel=social", { jar: esportes })
    ).json();
    assert.deepEqual(
      eventos.itens.map((item) => item.id),
      [eventoEsportes.id],
    );
    await chamar(`/api/eventos/${eventoSocial.id}?todos=1`, { jar: esportes, esperado: 403 });
    await chamar("/api/eventos", {
      jar: esportes,
      method: "PUT",
      corpo: { id: eventoSocial.id, dados: { titulo: "Tentativa bloqueada" } },
      esperado: 403,
    });
    await chamar(`/api/eventos?id=${eventoSocial.id}`, {
      jar: esportes,
      method: "DELETE",
      esperado: 403,
    });
    const documentoEvento = (
      await (
        await chamar("/api/eventos", {
          jar: geral,
          method: "POST",
          corpo: {
            entidade: "documentos",
            eventoId: eventoSocial.id,
            dados: {
              titulo: "Anexo do evento",
              tipo: "documento",
              linkExterno: "https://example.org/teste.pdf",
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    await chamar(`/api/eventos?entidade=documentos&id=${documentoEvento.id}`, {
      jar: esportes,
      method: "DELETE",
      esperado: 403,
    });
    // uploads grandes continuam privados e não podem ser publicados por outra área
    const formularioArquivo = new FormData();
    formularioArquivo.set(
      "arquivo",
      new File(["a".repeat(7 * 1024 * 1024)], "arquivo-grande-teste.txt", { type: "text/plain" }),
    );
    const arquivoPrivado = await (
      await chamar("/api/arquivos", {
        jar: geral,
        method: "POST",
        arquivo: formularioArquivo,
        esperado: 201,
      })
    ).json();
    await chamar(arquivoPrivado.url, { esperado: 401 });
    await chamar(arquivoPrivado.url, { jar: esportes, esperado: 403 });
    const bibliotecaEsportes = await (await chamar("/api/arquivos", { jar: esportes })).json();
    assert.equal(
      bibliotecaEsportes.itens.some((item) => item.chave === arquivoPrivado.chave),
      false,
    );
    await chamar("/api/conteudo", {
      jar: esportes,
      method: "POST",
      corpo: {
        ...noticia,
        dados: {
          ...noticia.dados,
          imagemUrl: arquivoPrivado.url,
          imagemAlt: "Teste",
          creditoImagem: "Teste",
        },
      },
      esperado: 400,
    });
    await chamar("/api/eventos", {
      jar: esportes,
      method: "POST",
      corpo: {
        entidade: "documentos",
        eventoId: eventoEsportes.id,
        dados: {
          titulo: "Tentativa de anexo",
          arquivoChave: arquivoPrivado.chave,
          tipo: "documento",
        },
      },
      esperado: 403,
    });
    const formularioProprio = new FormData();
    formularioProprio.set(
      "arquivo",
      new File(["arquivo da área"], "esportes.txt", { type: "text/plain" }),
    );
    const arquivoProprio = await (
      await chamar("/api/arquivos", {
        jar: esportes,
        method: "POST",
        arquivo: formularioProprio,
        esperado: 201,
      })
    ).json();
    await chamar(arquivoProprio.url, { jar: esportes });
    await chamar(arquivoProprio.url, { esperado: 401 });
    await chamar("/api/eventos", { jar: esportes, method: "PUT", corpo: null, esperado: 400 });
    // as reuniões e seus anexos também respeitam a área eleitoral
    const eleitoral = await criar("coe-secretario");
    const eleitoralJar = (await entrar(eleitoral.senha)).jar;
    const reuniao = {
      dados: { titulo: "Reunião geral teste", tipo: "interna_gecep", data: `${ano}-11-03` },
    };
    const reuniaoGeral = (
      await (
        await chamar("/api/reunioes", { jar: geral, method: "POST", corpo: reuniao, esperado: 201 })
      ).json()
    ).item;
    const reuniaoEleitoral = (
      await (
        await chamar("/api/reunioes", {
          jar: eleitoralJar,
          method: "POST",
          corpo: { dados: { ...reuniao.dados, titulo: "Reunião eleitoral teste" } },
          esperado: 201,
        })
      ).json()
    ).item;
    await chamar(`/api/reunioes/${reuniaoGeral.id}?todos=1`, { jar: eleitoralJar, esperado: 403 });
    await chamar("/api/reunioes", {
      jar: eleitoralJar,
      method: "PUT",
      corpo: { id: reuniaoGeral.id, dados: { titulo: "Tentativa bloqueada" } },
      esperado: 403,
    });
    const reunioesEleitorais = await (
      await chamar("/api/reunioes?todos=1", { jar: eleitoralJar })
    ).json();
    assert.deepEqual(
      reunioesEleitorais.itens.map((item) => item.id),
      [reuniaoEleitoral.id],
    );
    const imprensa = await criar("comunicacao");
    const imprensaJar = (await entrar(imprensa.senha)).jar;
    assert.ok(
      (
        await (
          await chamar(`/api/conteudo?tipo=noticias&todos=1&visao=ativas&ano=${ano}`, {
            jar: imprensaJar,
          })
        ).json()
      ).itens.some((item) => item.id === idSocial),
    );
    // assuntos do colégio podem ser publicados pela gestão e acompanhados pela imprensa
    const noticiaColegio = (
      await (
        await chamar("/api/conteudo", {
          jar: geral,
          method: "POST",
          corpo: {
            ...noticia,
            dados: { ...noticia.dados, titulo: "Aviso do colégio", areaResponsavel: "colegio" },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    assert.equal(noticiaColegio.dados.areaResponsavel, "colegio");
    const noticiasImprensa = await (
      await chamar(`/api/conteudo?tipo=noticias&todos=1&visao=ativas&ano=${ano}`, {
        jar: imprensaJar,
      })
    ).json();
    assert.ok(noticiasImprensa.itens.some((item) => item.id === noticiaColegio.id));
    await chamar("/api/conteudo", {
      jar: esportes,
      method: "PUT",
      corpo: { ...noticia, id: noticiaColegio.id },
      esperado: 403,
    });
    const fiscal = await criar("conselho-fiscal-manha");
    const fiscalJar = (await entrar(fiscal.senha)).jar;
    await chamar("/api/conteudo?tipo=movimentos&todos=1", { jar: fiscalJar });
    await chamar("/api/conteudo", {
      jar: fiscalJar,
      method: "POST",
      corpo: {
        tipo: "movimentos",
        dados: {
          descricao: "Teste",
          data: `${ano}-11-03`,
          tipo: "entrada",
          categoria: "Teste",
          valor: 1,
        },
      },
      esperado: 403,
    });
    const tesouraria = await criar("primeiro-tesoureiro");
    const tesourariaJar = (await entrar(tesouraria.senha)).jar;
    await chamar("/api/conteudo?tipo=movimentos&todos=1", { jar: tesourariaJar });
    const movimentoTeste = (
      await (
        await chamar("/api/conteudo", {
          jar: tesourariaJar,
          method: "POST",
          corpo: {
            tipo: "movimentos",
            dados: {
              descricao: "Teste financeiro",
              data: `${ano}-11-03`,
              tipo: "entrada",
              categoria: "Teste",
              valor: 1,
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    await chamar(`/api/conteudo?id=${movimentoTeste.id}`, {
      jar: tesourariaJar,
      method: "DELETE",
      esperado: 409,
    });
    await chamar("/api/conteudo", {
      jar: tesourariaJar,
      method: "PUT",
      corpo: { id: movimentoTeste.id, acao: "arquivar" },
    });
    const documentoSocial = (
      await (
        await chamar("/api/conteudo", {
          jar: geral,
          method: "POST",
          corpo: {
            tipo: "documentos",
            dados: {
              titulo: "Documento social de teste",
              categoria: "Social",
              tipo: "pdf",
              texto: "Teste",
              link: "https://example.org/doc.pdf",
              areaResponsavel: "social",
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    await chamar(`/api/conteudo?id=${documentoSocial.id}`, {
      jar: tesourariaJar,
      method: "DELETE",
      esperado: 403,
    });
    const apoio = await criar("apoio");
    const apoioJar = (await entrar(apoio.senha)).jar;
    await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: apoioJar, esperado: 403 });
    await chamar("/api/conteudo?tipo=noticias", { jar: apoioJar });
    // uma troca encerra as sessões anteriores e inutiliza a senha antiga
    const novaSenha = (
      await (
        await chamar("/api/acessos", {
          jar: geral,
          method: "PUT",
          corpo: {
            id: esportes1.id,
            nome: "Esportes atualizado",
            senhaAtual: senhaInicial,
            confirmado: true,
          },
        })
      ).json()
    ).senha;
    await chamar("/api/interclasses?todos=1", { jar: esportes, esperado: 401 });
    assert.match((await entrar(esportes1.senha)).destino, /erro=1/);
    const esportesNovo = (await entrar(novaSenha)).jar;
    await chamar("/api/interclasses?todos=1", { jar: esportesNovo });
    await chamar("/api/acessos", {
      jar: geral,
      method: "DELETE",
      corpo: { id: esportes1.id, senhaAtual: senhaInicial, confirmado: true },
    });
    await chamar("/api/interclasses?todos=1", { jar: esportesNovo, esperado: 401 });
    const cadastro = await (await chamar("/api/acessos", { jar: geral })).json();
    assert.ok(cadastro.historico.length > 0);
    assert.equal("resumo" in cadastro.itens[0], false);
    assert.equal("senha" in cadastro.itens[0], false);
    const principal = cadastro.itens.find((item) => item.cargo === "geral");
    await chamar("/api/acessos", {
      jar: geral,
      method: "DELETE",
      corpo: { id: principal.id, senhaAtual: senhaInicial, confirmado: true },
      esperado: 409,
    });
    // um segundo acesso geral também precisa passar pelas três aprovações
    const titulares = await cadastrarTitulares(chamar, geral, senhaInicial);
    async function criarGeral(login) {
      const corpo = {
        cargo: "geral",
        nome: "Geral de teste",
        login,
        confirmado: true,
        senhaAtual: senhaInicial,
      };
      const pedidoId = await autorizar(chamar, titulares, geral, "POST", corpo);
      return (
        await chamar("/api/acessos", {
          jar: geral,
          method: "POST",
          esperado: 201,
          corpo: { ...corpo, pedidoId },
        })
      ).json();
    }
    const geral2 = await criarGeral("segundogeral");
    await criarGeral("terceirogeral");
    await chamar("/api/acessos", {
      jar: geral,
      method: "POST",
      corpo: {
        cargo: "geral",
        nome: "Excesso",
        login: "excesso",
        senhaAtual: senhaInicial,
        confirmado: true,
      },
      esperado: 409,
    });
    // a própria senha geral pode ser trocada sem derrubar quem fez a troca
    const segundoJar = (await entrar(geral2.senha, true)).jar;
    const antigoJar = new Map(segundoJar);
    const entradasAntesTroca = sqlite
      .prepare("SELECT COUNT(*) AS total FROM entradas_painel")
      .get().total;
    const atualizada = "senha.geral.nova*2026";
    const alterarGeral = {
      id: geral2.id,
      nome: "Geral alterado",
      senhaAtual: geral2.senha,
      confirmado: true,
    };
    const pedidoGeral = await autorizar(chamar, titulares, segundoJar, "PUT", alterarGeral);
    const troca = await chamar("/api/acessos", {
      jar: segundoJar,
      method: "PUT",
      corpo: {
        ...alterarGeral,
        pedidoId: pedidoGeral,
        novaSenha: atualizada,
        repetirSenha: atualizada,
      },
    });
    assert.equal("senha" in (await troca.json()), false);
    assert.equal(
      sqlite.prepare("SELECT COUNT(*) AS total FROM entradas_painel").get().total,
      entradasAntesTroca,
    );
    await chamar("/api/acessos", { jar: segundoJar });
    await chamar("/api/acessos", { jar: antigoJar, esperado: 401 });
    assert.match((await entrar(geral2.senha, true)).destino, /erro=1/);
    // a senha inicial não volta a funcionar depois de ser trocada
    const alterarPrincipal = {
      id: principal.id,
      nome: "Principal alterado",
      senhaAtual: atualizada,
      confirmado: true,
    };
    const pedidoPrincipal = await autorizar(chamar, titulares, segundoJar, "PUT", alterarPrincipal);
    const senhaPrincipal = "senha.principal*alterada";
    await chamar("/api/acessos", {
      jar: segundoJar,
      method: "PUT",
      corpo: {
        ...alterarPrincipal,
        pedidoId: pedidoPrincipal,
        novaSenha: senhaPrincipal,
        repetirSenha: senhaPrincipal,
      },
    });
    assert.match((await entrar(senhaInicial, true)).destino, /erro=1/);
    // cargos retirados não podem criar acessos nem reutilizar senhas e sessões antigas
    const cargosRemovidos = [
      "professor-conselheiro",
      "suplente",
      "vice-representante",
      "coe-fiscal",
    ];
    for (const cargo of cargosRemovidos) {
      await chamar("/api/acessos", {
        jar: segundoJar,
        method: "POST",
        corpo: { cargo, nome: "Cargo removido", senhaAtual: atualizada, confirmado: true },
        esperado: 400,
      });
    }
    const legado = await criarAcessoLegado();
    const legadoJar = (await entrar(legado.senha)).jar;
    for (const cargo of cargosRemovidos) {
      sqlite.prepare("UPDATE acessos_painel SET cargo = ? WHERE id = ?").run(cargo, legado.id);
      assert.match((await entrar(legado.senha)).destino, /erro=1/);
      await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: legadoJar, esperado: 401 });
      const cadastroAtual = await (await chamar("/api/acessos", { jar: segundoJar })).json();
      assert.equal(
        cadastroAtual.itens.some((item) => item.id === legado.id),
        false,
      );
      assert.equal(
        cadastroAtual.cargos.some((item) => item.chave === cargo),
        false,
      );
    }
    async function criarAcessoLegado() {
      return (
        await chamar("/api/acessos", {
          jar: segundoJar,
          method: "POST",
          corpo: {
            cargo: "apoio",
            nome: "Acesso anterior de teste",
            login: "anterior",
            senhaAtual: atualizada,
            confirmado: true,
          },
          esperado: 201,
        })
      ).json();
    }
    // cinco tentativas erradas bloqueiam inclusive o modo geral no mesmo navegador
    const limitado = new Map();
    for (let tentativa = 0; tentativa < 5; tentativa++)
      await entrar("senha incorreta", tentativa % 2 === 0, limitado);
    const bloqueado = await entrar(atualizada, true, limitado);
    assert.match(bloqueado.destino, /erro=limite/);
    const estadoLimite = await (await chamar("/api/limites?acao=login", { jar: limitado })).json();
    assert.equal(estadoLimite.limite.bloqueado, true);
    // as ações continuam separadas depois de trocar ou revogar uma senha
    const historicoPreservado = await (
      await chamar(`/api/historico-acessos?id=${entradaGeral}`, { jar: segundoJar })
    ).json();
    assert.ok(
      historicoPreservado.acoes.some((item) => item.resumo.includes("Davi do teste de histórico")),
    );
    const paginaHistorico = await (
      await chamar("/api/historico-acessos", { jar: segundoJar })
    ).json();
    assert.ok(paginaHistorico.itens.length <= 20);
    await chamar("/api/historico-acessos?id=inválido", { jar: segundoJar, esperado: 400 });
    await chamar("/api/historico-acessos?id=9999999", { jar: segundoJar, esperado: 404 });
    const buscaSemCuringa = await (
      await chamar("/api/historico-acessos?busca=%25", { jar: segundoJar })
    ).json();
    assert.equal(buscaSemCuringa.total, 0);
    // a segunda vaga permanece utilizável após revogar a primeira
    assert.match((await entrar(esportes2.senha)).destino, /\/painel$/);
  } finally {
    sqlite.close();
  }
});

// conta os cálculos e recusa o que a hospedagem também recusaria
function observarCalculos(t, { teto = Infinity, aoCalcular = () => {} } = {}) {
  const original = crypto.pbkdf2;
  const pedidos = [];
  t.mock.method(crypto, "pbkdf2", (senha, sal, iteracoes, ...resto) => {
    pedidos.push(iteracoes);
    if (iteracoes > teto) throw new Error(`iteration counts above ${teto} are not supported`);
    aoCalcular();
    return original(senha, sal, iteracoes, ...resto);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  return pedidos;
}

// grava a mesma senha como as versões anteriores do portal gravavam
const formatosAnteriores = {
  "100 mil": (senha, sal) => crypto.pbkdf2Sync(senha, sal, 100000, 32, "sha256").toString("hex"),
  "600 mil": (senha, sal) =>
    "pbkdf2-sha256$600000$" + crypto.pbkdf2Sync(senha, sal, 600000, 32, "sha256").toString("hex"),
};
function gravarFormatoAnterior(sqlite, formato, senha, login = "admin") {
  const sal = "sal-anterior-" + login;
  const resumo = formatosAnteriores[formato](senha, sal);
  sqlite.prepare("UPDATE acessos_painel SET resumo=?, sal=? WHERE login=?").run(resumo, sal, login);
  return resumo;
}
const lerAcesso = (sqlite, login = "admin") =>
  sqlite.prepare("SELECT * FROM acessos_painel WHERE login=?").get(login);

async function tentarEntrar(chamar, login, senha, geral = true) {
  const jar = new Map();
  const resposta = await chamar("/api/login", {
    jar,
    method: "POST",
    formulario: { login, senha, geral: geral ? "1" : "0" },
    esperado: 303,
  });
  return { jar, destino: resposta.headers.get("location") };
}

test("em produção o primeiro acesso, o login e a troca respeitam o teto da hospedagem", async (t) => {
  const pedidos = observarCalculos(t, { teto: 100000 });
  const portal = await abrirPortalMemoria({ variaveis: { AMBIENTE: "producao" } });
  t.after(() => portal.fechar());
  const { chamar, cookies, senhaAdmin, sqlite } = portal;
  assert.match(lerAcesso(sqlite).resumo, /^pbkdf2-sha256-6x100000\$[a-f0-9]{64}$/);
  await entrarNoTeste(chamar, "admin", senhaAdmin, true);
  // cria, confirma e troca as senhas dos três titulares
  const [titular] = await cadastrarTitulares(chamar, cookies, senhaAdmin);
  assert.match(
    (await tentarEntrar(chamar, titular.login, titular.provisoria, false)).destino,
    /erro=1/,
  );
  await chamar("/api/acessos", {
    method: "POST",
    esperado: 403,
    corpo: {
      cargo: "apoio",
      nome: "Apoio",
      login: "apoio",
      senhaAtual: "errada",
      confirmado: true,
    },
  });
  assert.deepEqual([...new Set(pedidos)], [100000]);
});

test("o resumo encadeia seis cálculos e muda o sal em cada rodada", async () => {
  await ambienteDaRequisicao.run(
    { SESSION_SECRET: "segredo isolado do teste de hashes" },
    async () => {
      const senha = "sénha*do.encadeamento";
      const { sal, resumo } = await prepararSenha(senha);
      let valor = senha;
      for (let rodada = 1; rodada <= 6; rodada++)
        valor = crypto.pbkdf2Sync(valor, `${sal}:${rodada}`, 100000, 32, "sha256");
      assert.equal(resumo, "pbkdf2-sha256-6x100000$" + valor.toString("hex"));
    },
  );
});

test("as senhas dos formatos anteriores entram e são regravadas sem mudar a conta", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, cookies, senhaAdmin, sqlite } = portal;
  const provisorio = await (
    await chamar("/api/acessos", {
      method: "POST",
      esperado: 201,
      corpo: {
        cargo: "presidente",
        nome: "Titular",
        login: "titular",
        senhaAtual: senhaAdmin,
        confirmado: true,
      },
    })
  ).json();
  for (const formato of Object.keys(formatosAnteriores)) {
    for (const [login, senha, geral] of [
      ["admin", senhaAdmin, true],
      ["titular", provisorio.senha, false],
    ]) {
      const anterior = gravarFormatoAnterior(sqlite, formato, senha, login);
      const antes = lerAcesso(sqlite, login);
      assert.match((await tentarEntrar(chamar, login, "senha.errada", geral)).destino, /erro=1/);
      assert.equal(lerAcesso(sqlite, login).resumo, anterior);
      const jar = await entrarNoTeste(chamar, login, senha, geral);
      const { resumo, sal, ...depois } = lerAcesso(sqlite, login);
      assert.match(resumo, /^pbkdf2-sha256-6x100000\$/);
      assert.notEqual(sal, antes.sal);
      assert.deepEqual({ ...depois, resumo: anterior, sal: antes.sal }, { ...antes });
      // a senha provisória continua servindo só para criar a pessoal
      await chamar(geral ? "/api/acessos" : "/api/senha-geral", {
        jar,
        esperado: geral ? 200 : 403,
      });
      await entrarNoTeste(chamar, login, senha, geral);
    }
    // quem já estava conectado continua no painel
    await chamar("/api/acessos", { jar: cookies });
  }
});

test("em produção a senha de 100 mil entra e a de 600 mil é recusada sem erro", async (t) => {
  const pedidos = observarCalculos(t, { teto: 100000 });
  const portal = await abrirPortalMemoria({ variaveis: { AMBIENTE: "producao" } });
  t.after(() => portal.fechar());
  const { chamar, senhaAdmin, sqlite } = portal;
  gravarFormatoAnterior(sqlite, "100 mil", senhaAdmin);
  await entrarNoTeste(chamar, "admin", senhaAdmin, true);
  assert.match(lerAcesso(sqlite).resumo, /^pbkdf2-sha256-6x100000\$/);
  const anterior = gravarFormatoAnterior(sqlite, "600 mil", senhaAdmin);
  assert.match((await tentarEntrar(chamar, "admin", senhaAdmin)).destino, /erro=1/);
  assert.equal(lerAcesso(sqlite).resumo, anterior);
  assert.equal(Math.max(...pedidos), 100000);
});

test("uma falha ao regravar não impede a entrada nem estraga a senha salva", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, senhaAdmin, sqlite } = portal;
  const avisos = t.mock.method(console, "error", () => {});
  const anterior = gravarFormatoAnterior(sqlite, "100 mil", senhaAdmin);
  sqlite.exec(`CREATE TRIGGER falhar_regravacao AFTER UPDATE OF resumo ON acessos_painel
    BEGIN SELECT RAISE(ABORT, 'falha simulada'); END`);
  const jar = await entrarNoTeste(chamar, "admin", senhaAdmin, true);
  await chamar("/api/acessos", { jar });
  assert.equal(lerAcesso(sqlite).resumo, anterior);
  assert.equal(avisos.mock.callCount(), 1);
  assert.equal(JSON.stringify(avisos.mock.calls[0].arguments).includes(senhaAdmin), false);
  sqlite.exec("DROP TRIGGER falhar_regravacao");
  await entrarNoTeste(chamar, "admin", senhaAdmin, true);
  assert.match(lerAcesso(sqlite).resumo, /^pbkdf2-sha256-6x100000\$/);
});

test("dois logins ao mesmo tempo regravam a senha e mantêm as duas sessões", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, senhaAdmin, sqlite } = portal;
  gravarFormatoAnterior(sqlite, "100 mil", senhaAdmin);
  const sessoes = await Promise.all(
    [1, 2].map(() => entrarNoTeste(chamar, "admin", senhaAdmin, true)),
  );
  for (const jar of sessoes) await chamar("/api/acessos", { jar });
  assert.equal(lerAcesso(sqlite).versao, 1);
  await entrarNoTeste(chamar, "admin", senhaAdmin, true);
});

test("a regravação não desfaz uma troca de senha feita durante o login", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, senhaAdmin, sqlite } = portal;
  gravarFormatoAnterior(sqlite, "100 mil", senhaAdmin);
  let trocou = false;
  observarCalculos(t, {
    aoCalcular() {
      if (!trocou)
        sqlite.exec(
          "UPDATE acessos_painel SET resumo='outra', versao=versao+1 WHERE login='admin'",
        );
      trocou = true;
    },
  });
  assert.match((await tentarEntrar(chamar, "admin", senhaAdmin)).destino, /erro=1/);
  assert.equal(lerAcesso(sqlite).resumo, "outra");
});

test("trocar a chave de sessão mantém as senhas salvas", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { d1, senhaAdmin, sqlite } = portal;
  const antes = lerAcesso(sqlite);
  const ambiente = {
    DB: d1,
    ADMIN_LOGIN: "admin",
    ADMIN_PASSWORD: senhaAdmin,
    SESSION_SECRET: "outra chave de sessão usada só neste teste",
  };
  await ambienteDaRequisicao.run(ambiente, async () => {
    assert.equal((await autenticarSenha("admin", senhaAdmin, true)).id, antes.id);
    assert.equal((await autenticarSenha("admin", senhaAdmin, true)).id, antes.id);
    assert.equal(await autenticarSenha("admin", "senha.errada", true), null);
  });
  const depois = lerAcesso(sqlite);
  assert.notEqual(depois.busca, antes.busca);
  assert.equal(depois.resumo, antes.resumo);
});

test("login inexistente, modo errado e senha errada fazem os mesmos cálculos", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, senhaAdmin, sqlite } = portal;
  const pedidos = observarCalculos(t);
  const medir = async (login, senha, geral = true) => {
    pedidos.length = 0;
    const { destino } = await tentarEntrar(chamar, login, senha, geral);
    assert.match(destino, /erro=1/);
    return [...pedidos];
  };
  const esperado = Array(6).fill(100000);
  assert.deepEqual(await medir("admin", "senha.errada"), esperado);
  assert.deepEqual(await medir("inexistente", "senha.errada"), esperado);
  assert.deepEqual(await medir("admin", senhaAdmin, false), esperado);
  gravarFormatoAnterior(sqlite, "100 mil", senhaAdmin);
  assert.deepEqual(await medir("admin", "senha.errada"), esperado);
});
