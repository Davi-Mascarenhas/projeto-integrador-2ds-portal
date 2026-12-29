// verifica as permissões reais em um banco isolado sem alterar o desenvolvimento
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import { cargosPainel, obterCargo } from "../app/lib/cargos.ts";
import { cargosAprovadores } from "../app/lib/regras-acesso.ts";
import { pdfCompleto } from "./apoio/amostras.mjs";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { ativarTitular, entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { anoDoPortal, dataDoPortal } from "../app/conteudo/periodos.ts";

test("a administração gerencia cargos sem transferir seus privilégios e a consulta não permite mudanças", async () => {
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
        return {
          results: sqlite.prepare(sql).all(...valores),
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
    const { default: worker } = await import(`../dist/server/index.js?permissoes=${Date.now()}`);
    const senhaAdmin = "senha.admin*2026.teste";
    const ambiente = {
      DB: d1,
      BUCKET: bucket,
      ADMIN_LOGIN: "admin",
      ADMIN_PASSWORD: senhaAdmin,
      SESSION_SECRET: "segredo exclusivo dos testes de permissões de cargos",
      ASSETS: { fetch: async () => new Response("", { status: 404 }) },
    };
    async function chamar(
      caminho,
      { jar = new Map(), method = "GET", corpo, formulario, arquivo, esperado = 200 } = {},
    ) {
      const headers = {
        origin: "http://localhost",
        cookie: [...jar].map(([nome, valor]) => `${nome}=${valor}`).join("; "),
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
      assert.equal(
        resposta.status,
        esperado,
        `${method} ${caminho}: ${resposta.status === esperado ? "" : await resposta.clone().text()}`,
      );
      for (const cookie of resposta.headers.getSetCookie()) {
        const [nome, ...valor] = cookie.split(";")[0].split("=");
        jar.set(nome, valor.join("="));
      }
      return resposta;
    }
    async function entrar(login, senha, geral = false) {
      const jar = new Map();
      const resposta = await chamar("/api/login", {
        jar,
        method: "POST",
        formulario: { login, senha, geral: geral ? "1" : "0", returnTo: "/painel" },
        esperado: 303,
      });
      return { jar, destino: resposta.headers.get("location") };
    }
    const admin = (await entrar("admin", senhaAdmin, true)).jar;
    const editar = (cargo, dados = {}, esperado = 200, jar = admin) =>
      chamar("/api/cargos", {
        jar,
        method: "PUT",
        corpo: {
          cargo,
          editar: [],
          consultar: [],
          senhaAtual: senhaAdmin,
          confirmado: true,
          ...dados,
        },
        esperado,
      });
    async function criarAcesso(cargo, login) {
      return (
        await chamar("/api/acessos", {
          jar: admin,
          method: "POST",
          corpo: {
            cargo,
            login,
            nome: `Pessoa fictícia ${login}`,
            senhaAtual: senhaAdmin,
            confirmado: true,
          },
          esperado: 201,
        })
      ).json();
    }
    const apoio = await criarAcesso("apoio", "apoioteste");
    const leitor = (await entrar(apoio.login, apoio.senha)).jar;
    const cadastro = await (await chamar("/api/cargos", { jar: admin })).json();
    assert.equal(
      cadastro.itens.some((item) => item.chave === "representante"),
      false,
    );
    assert.equal(
      cargosPainel.some((item) => item.chave === "representante"),
      false,
    );
    assert.equal(
      cadastro.menus.some((item) => item.chave === "geral"),
      false,
    );
    for (const cargo of ["geral", "presidente", "vice-presidente"])
      assert.equal(cadastro.itens.find((item) => item.chave === cargo).protegido, true);
    await chamar("/api/cargos", { esperado: 401 });
    await chamar("/api/cargos", { jar: leitor, esperado: 403 });
    await editar("apoio", {}, 403, leitor);
    await editar("apoio", { confirmado: false }, 400);
    await editar("apoio", { senhaAtual: "senha.incorreta*2026" }, 403);
    for (const cargo of ["geral", "presidente", "vice-presidente"]) {
      await editar(cargo, {}, 403);
      await editar(cargo, { restaurar: true }, 403);
    }
    for (const cargo of ["representante", "inventado"]) await editar(cargo, {}, 400);
    for (const recurso of ["geral", "acessos", "cargos", "historico-acessos", "inventado"])
      await editar("apoio", { editar: [recurso] }, 400);
    await editar("apoio", { editar: ["noticias", "noticias"] }, 400);
    await editar("apoio", { editar: ["noticias"], consultar: ["noticias"] }, 400);
    await editar("apoio", { editar: "noticias" }, 400);
    await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: leitor, esperado: 403 });

    // a mesma sessão recebe a permissão nova sem precisar conhecer uma senha diferente
    await editar("apoio", { editar: ["noticias"] });
    const noticia = {
      tipo: "noticias",
      dados: {
        titulo: "Rascunho exclusivo da consulta",
        categoria: "Aviso",
        resumo: "Resumo fictício da verificação de cargos",
        data: "2026-11-06",
        areaResponsavel: "geral",
      },
      publicado: false,
    };
    const rascunho = (
      await (
        await chamar("/api/conteudo", {
          jar: leitor,
          method: "POST",
          corpo: noticia,
          esperado: 201,
        })
      ).json()
    ).item;
    const publicada = (
      await (
        await chamar("/api/conteudo", {
          jar: admin,
          method: "POST",
          corpo: {
            ...noticia,
            dados: { ...noticia.dados, titulo: "Notícia arquivada da consulta" },
            publicado: true,
          },
          esperado: 201,
        })
      ).json()
    ).item;
    await chamar("/api/conteudo", {
      jar: admin,
      method: "PUT",
      corpo: { tipo: "noticias", id: publicada.id, dados: publicada.dados, publicado: false },
    });
    const evento = (
      await (
        await chamar("/api/eventos", {
          jar: admin,
          method: "POST",
          corpo: {
            dados: {
              titulo: "Evento arquivado da consulta",
              categoria: "Social",
              dataInicial: "2026-11-06",
              publicado: false,
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    await chamar(`/api/eventos?id=${evento.id}`, { jar: admin, method: "DELETE" });
    const arquivoForm = new FormData();
    arquivoForm.set(
      "arquivo",
      new File(["arquivo privado fictício"], "consulta.txt", { type: "text/plain" }),
    );
    const arquivo = await (
      await chamar("/api/arquivos", {
        jar: admin,
        method: "POST",
        arquivo: arquivoForm,
        esperado: 201,
      })
    ).json();
    sqlite
      .prepare(
        "INSERT INTO mensagens (nome,turma,assunto,titulo,mensagem,status) VALUES ('Pessoa fictícia','2DS','Teste','Mensagem arquivada da consulta','Conteúdo fictício','arquivada')",
      )
      .run();

    // a consulta enxerga os registros internos mas não consegue gravar nem por chamadas diretas
    await editar("apoio", { consultar: cadastro.menus.map((item) => item.chave) });
    for (const tipo of ["projetos", "membros", "movimentos", "documentos", "canais"])
      await chamar(`/api/conteudo?tipo=${tipo}&todos=1`, { jar: leitor });
    for (const recurso of ["interclasses", "reunioes", "representantes"]) {
      await chamar(`/api/${recurso}?todos=1`, { jar: leitor });
      await chamar(`/api/${recurso}`, {
        jar: leitor,
        method: "POST",
        corpo: { dados: {} },
        esperado: 403,
      });
    }
    await chamar("/api/documentos-oficiais", { jar: leitor });
    await chamar("/api/documentos-oficiais", {
      jar: leitor,
      method: "PUT",
      corpo: {},
      esperado: 403,
    });
    const leitura = await (
      await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: leitor })
    ).json();
    assert.ok(leitura.itens.some((item) => item.id === rascunho.id));
    assert.ok(
      leitura.itens.some(
        (item) => item.id === publicada.id && !item.publicado && item.dados.jaPublicada,
      ),
    );
    const arquivadas = await (
      await chamar("/api/conteudo?tipo=noticias&todos=1&visao=arquivadas&ano=2026", { jar: leitor })
    ).json();
    assert.ok(arquivadas.itens.some((item) => item.id === publicada.id));
    // a consulta paginada mantém os rascunhos das páginas seguintes disponíveis
    const inserirRascunho = sqlite.prepare(
      "INSERT INTO conteudos (tipo,titulo,dados_json,publicado) VALUES ('noticias',?,?,0)",
    );
    for (let indice = 0; indice < 22; indice++)
      inserirRascunho.run(
        `Rascunho paginado ${indice}`,
        JSON.stringify({
          ...noticia.dados,
          titulo: `Rascunho paginado ${indice}`,
          jaPublicada: false,
        }),
      );
    const primeiraPagina = await (
      await chamar("/api/conteudo?tipo=noticias&todos=1&visao=rascunhos&ano=2026&pagina=1", {
        jar: leitor,
      })
    ).json();
    const segundaPagina = await (
      await chamar("/api/conteudo?tipo=noticias&todos=1&visao=rascunhos&ano=2026&pagina=2", {
        jar: leitor,
      })
    ).json();
    assert.equal(primeiraPagina.itens.length, 20);
    assert.ok(segundaPagina.itens.length > 0);
    assert.ok(
      !segundaPagina.itens.some((item) =>
        primeiraPagina.itens.some((anterior) => anterior.id === item.id),
      ),
    );
    const eventos = await (
      await chamar("/api/eventos?todos=1&situacao=arquivado", { jar: leitor })
    ).json();
    assert.ok(eventos.itens.some((item) => item.id === evento.id));
    await chamar(`/api/eventos/${evento.id}?todos=1`, { jar: leitor });
    const mensagens = await (await chamar("/api/mensagens?arquivadas=1", { jar: leitor })).json();
    assert.ok(mensagens.mensagens.some((item) => item.titulo === "Mensagem arquivada da consulta"));
    await chamar("/api/arquivos", { jar: leitor });
    await chamar(arquivo.url, { jar: leitor });
    await chamar("/api/mapa?todos=1&secao=turmas", { jar: leitor });
    await chamar("/api/mapa?todos=1&secao=locais", { jar: leitor });
    await chamar("/api/conteudo", { jar: leitor, method: "POST", corpo: noticia, esperado: 403 });
    await chamar("/api/conteudo", {
      jar: leitor,
      method: "PUT",
      corpo: { ...noticia, id: rascunho.id },
      esperado: 403,
    });
    await chamar(`/api/conteudo?id=${rascunho.id}`, {
      jar: leitor,
      method: "DELETE",
      esperado: 403,
    });
    for (const method of ["POST", "PUT", "DELETE"])
      await chamar(`/api/eventos${method === "DELETE" ? `?id=${evento.id}` : ""}`, {
        jar: leitor,
        method,
        corpo: method === "DELETE" ? undefined : { id: evento.id, dados: {} },
        esperado: 403,
      });
    await chamar("/api/arquivos", {
      jar: leitor,
      method: "POST",
      arquivo: arquivoForm,
      esperado: 403,
    });
    await chamar(arquivo.url, { jar: leitor, method: "PUT", corpo: {}, esperado: 403 });
    await chamar(arquivo.url, { jar: leitor, method: "DELETE", esperado: 403 });
    await chamar("/api/mensagens", {
      jar: leitor,
      method: "PUT",
      corpo: { id: 1, status: "respondida" },
      esperado: 403,
    });
    await chamar("/api/mensagens?id=1", { jar: leitor, method: "DELETE", esperado: 403 });
    await chamar("/api/mapa", {
      jar: leitor,
      method: "POST",
      corpo: { entidade: "turmas", dados: {} },
      esperado: 403,
    });

    // turmas e salas podem ter permissões de edição diferentes
    await editar("apoio", { editar: ["mapa"], consultar: ["turmas"] });
    const sala = (
      await (
        await chamar("/api/mapa", {
          jar: leitor,
          method: "POST",
          corpo: {
            entidade: "locais",
            dados: {
              nome: "Sala do teste de permissões",
              tipo: "sala_aula",
              ala: "Par",
              publicado: false,
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    await chamar("/api/mapa", {
      jar: leitor,
      method: "POST",
      corpo: { entidade: "turmas", dados: {} },
      esperado: 403,
    });
    await editar("apoio", { editar: ["turmas"] });
    const paginaTurmas = await (await chamar("/painel", { jar: leitor })).text();
    const menuTurmas =
      paginaTurmas.match(/<nav aria-label="Seções do painel">([\s\S]*?)<\/nav>/)?.[1] || "";
    assert.match(menuTurmas, />Turmas</);
    assert.doesNotMatch(menuTurmas, />Notícias</);
    assert.match(paginaTurmas, /<h1[^>]*>Turmas<\/h1>/);
    await chamar("/api/mapa?todos=1", { jar: leitor });
    await chamar("/api/mapa?todos=1&secao=locais", { jar: leitor, esperado: 403 });
    await chamar("/api/mapa?todos=1&secao=turmas", { jar: leitor });
    await chamar("/api/mapa", {
      jar: leitor,
      method: "PUT",
      corpo: { entidade: "locais", id: sala.id, dados: sala },
      esperado: 403,
    });
    await chamar("/api/mapa", {
      jar: leitor,
      method: "POST",
      corpo: {
        entidade: "turmas",
        dados: {
          nome: "Turma do teste de permissões",
          tipo: "aula_regular",
          turno: "manha",
          nivelEnsino: "medio",
          publicado: false,
        },
      },
      esperado: 201,
    });
    await chamar("/api/acessos", { jar: leitor, esperado: 403 });
    await chamar("/api/historico-acessos", { jar: leitor, esperado: 403 });

    // um cargo com somente documentos abre as publicações e não a biblioteca bloqueada
    await editar("apoio", { consultar: ["documentos"] });
    const paginaDocumentos = await (await chamar("/painel", { jar: leitor })).text();
    const abasDocumentos =
      paginaDocumentos.match(/<div class="abas-documentos"[^>]*>([\s\S]*?)<\/div>/)?.[1] || "";
    assert.match(abasDocumentos, />Publicações</);
    assert.doesNotMatch(abasDocumentos, />Arquivos</);
    assert.match(paginaDocumentos, /<h1[^>]*>Documentos<\/h1>/);

    // restaurar o padrão devolve exatamente os acessos previstos para o cargo
    await editar("apoio", { restaurar: true });
    const restaurado = (await (await chamar("/api/cargos", { jar: admin })).json()).itens.find(
      (item) => item.chave === "apoio",
    );
    assert.equal(restaurado.personalizado, false);
    assert.deepEqual(restaurado.editar, obterCargo("apoio").editar);
    assert.deepEqual(restaurado.consultar, obterCargo("apoio").consultar);
    await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: leitor, esperado: 403 });

    // dados adulterados nunca concedem a administração ou retiram as proteções fixas
    sqlite
      .prepare(
        "INSERT OR REPLACE INTO permissoes_cargos (cargo,editar_json,consultar_json) VALUES ('apoio','[\"geral\"]','[]')",
      )
      .run();
    for (const caminho of ["/api/cargos", "/api/acessos", "/api/historico-acessos"])
      await chamar(caminho, { jar: leitor, esperado: 403 });
    for (const cargo of ["geral", "presidente", "vice-presidente"])
      sqlite
        .prepare(
          "INSERT OR REPLACE INTO permissoes_cargos (cargo,editar_json,consultar_json) VALUES (?,'[]','[]')",
        )
        .run(cargo);
    await chamar("/api/cargos", { jar: admin });
    for (const [cargo, login] of [
      ["presidente", "presidenciateste"],
      ["vice-presidente", "viceteste"],
    ]) {
      const acesso = await criarAcesso(cargo, login);
      const titular = { login, provisoria: acesso.senha, senha: "senha.pessoal." + login };
      titular.sessaoProvisoria = (await entrar(login, acesso.senha)).jar;
      await ativarTitular(chamar, titular);
      const protegido = titular.jar;
      await chamar("/api/conteudo", {
        jar: protegido,
        method: "POST",
        corpo: noticia,
        esperado: 201,
      });
      await chamar("/api/cargos", { jar: protegido, esperado: 403 });
    }

    // o cargo removido não aparece nem consegue usar uma senha ou sessão antiga
    const legado = await criarAcesso("apoio", "legadoteste");
    const jarLegado = (await entrar(legado.login, legado.senha)).jar;
    sqlite.prepare("UPDATE acessos_painel SET cargo = 'representante' WHERE id = ?").run(legado.id);
    assert.match((await entrar(legado.login, legado.senha)).destino, /erro=1/);
    await chamar("/api/conteudo?tipo=noticias&todos=1", { jar: jarLegado, esperado: 401 });
    const senhas = await (await chamar("/api/acessos", { jar: admin })).json();
    assert.equal(
      senhas.itens.some((item) => item.id === legado.id),
      false,
    );
    await chamar("/api/acessos", {
      jar: admin,
      method: "POST",
      corpo: {
        cargo: "representante",
        login: "representanteteste",
        nome: "Cargo removido",
        senhaAtual: senhaAdmin,
        confirmado: true,
      },
      esperado: 400,
    });
  } finally {
    sqlite.close();
  }
});

const json = async (resposta) => (await resposta).json();
const reservado = "Anotação reservada da outra seção";
const dadosSala = {
  nome: "Sala do mapa",
  tipo: "sala_aula",
  ala: "Par",
  publicado: true,
};
const dadosTurma = {
  nome: "Turma do mapa",
  ano: anoDoPortal(),
  tipo: "aula_regular",
  turno: "manha",
  nivelEnsino: "medio",
  publicado: true,
};

// abre um portal com contas que recebem somente as permissões pedidas
async function prepararMapa(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, sqlite, objetos, senhaAdmin, cookies } = portal;
  async function abrirConta(cargo, permissoes) {
    if (permissoes)
      await chamar("/api/cargos", {
        method: "PUT",
        corpo: {
          cargo,
          editar: [],
          consultar: [],
          ...permissoes,
          senhaAtual: senhaAdmin,
          confirmado: true,
        },
      });
    const { login, senha } = await json(
      chamar("/api/acessos", {
        method: "POST",
        esperado: 201,
        corpo: {
          cargo,
          login: cargo.replaceAll("-", ""),
          nome: "Pessoa do teste",
          senhaAtual: senhaAdmin,
          confirmado: true,
        },
      }),
    );
    const jar = await entrarNoTeste(chamar, login, senha);
    if (!cargosAprovadores.includes(cargo)) return jar;
    // o titular cria a senha pessoal antes de usar o painel
    const titular = { login, provisoria: senha, senha: "senha.pessoal." + login };
    await ativarTitular(chamar, Object.assign(titular, { sessaoProvisoria: jar }));
    return titular.jar;
  }
  const pedir = (jar, method, corpo, esperado = 200) =>
    json(chamar("/api/mapa", { jar, method, corpo, esperado }));
  const criar = async (entidade, dados, jar = cookies) =>
    (await pedir(jar, "POST", { entidade, dados }, 201)).item;
  const tabelas = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((linha) => linha.name);
  // a linha provisória sai do histórico, mas o contador interno da tabela avança
  const ler = (nome) =>
    sqlite
      .prepare(`SELECT * FROM "${nome}"`)
      .all()
      .filter((linha) => nome !== "sqlite_sequence" || linha.name !== "acoes_painel");
  const fotografar = () =>
    JSON.stringify([
      tabelas.map(ler),
      [...objetos].map(([chave, { bytes, ...dados }]) => [chave, [...bytes], dados]),
    ]);
  // a recusa só vale se o banco e os arquivos continuarem iguais
  async function recusar(caminho, opcoes, esperado) {
    const antes = fotografar();
    const texto = await (await chamar(caminho, { ...opcoes, esperado })).text();
    assert.ok(!texto.includes(reservado));
    assert.equal(fotografar(), antes, `${opcoes.method || "GET"} ${caminho} alterou os dados`);
    return texto;
  }
  async function enviar(tipo, jar = cookies) {
    const pdf = tipo === "pdf";
    const formulario = new FormData();
    formulario.set(
      "arquivo",
      new File(
        [pdf ? pdfCompleto() : await readFile("public/icone-gecep-32-v1.png")],
        pdf ? "reservado.pdf" : "reservada.png",
        { type: pdf ? "application/pdf" : "image/png" },
      ),
    );
    return json(
      chamar("/api/arquivos", {
        jar,
        method: "POST",
        arquivo: formulario,
        esperado: 201,
      }),
    );
  }
  return { ...portal, abrirConta, pedir, criar, recusar, enviar };
}

test("quem edita só uma seção do mapa não grava na outra", async (t) => {
  const { chamar, cookies, abrirConta, criar, recusar, pedir } = await prepararMapa(t);
  const sala = await criar("locais", dadosSala);
  const turma = await criar("turmas", { ...dadosTurma, publicado: false });
  const { categorias } = await json(chamar("/api/mapa?todos=1"));
  const categoria = categorias.find((item) => item.grupo === "local");
  const copia = await json(chamar("/api/mapa?todos=1&exportar=1"));
  copia.locais.find((item) => item.id === sala.id).nome = "Sala trocada pela cópia";
  const registros = {
    locais: { id: sala.id, dados: { ...dadosSala, nome: "Sala tomada" } },
    turmas: { id: turma.id, dados: { ...dadosTurma, nome: "Turma tomada" } },
    categorias: {
      id: categoria.id,
      dados: { ...categoria, nome: "Categoria tomada" },
    },
  };
  const contas = [
    {
      jar: await abrirConta("apoio", { editar: ["turmas"] }),
      propria: "turmas",
      bloqueadas: ["locais", "categorias"],
    },
    {
      jar: await abrirConta("social", { editar: ["mapa"] }),
      propria: "locais",
      bloqueadas: ["turmas", "categorias"],
    },
  ];
  for (const { jar, propria, bloqueadas } of contas) {
    for (const entidade of bloqueadas) {
      const { id, dados } = registros[entidade];
      for (const method of ["POST", "PUT"]) {
        const corpo = { entidade, id, dados };
        await recusar("/api/mapa", { jar, method, corpo }, 403);
        // o endereço não escolhe a permissão nem para quem pode tudo
        for (const sessao of [jar, cookies])
          await recusar(`/api/mapa?entidade=${propria}`, { jar: sessao, method, corpo }, 400);
      }
      const rota = `/api/mapa?entidade=${entidade}&id=${id}`;
      await recusar(rota, { jar, method: "DELETE" }, 403);
      await recusar("/api/mapa", { jar, method: "DELETE", corpo: { entidade, id } }, 403);
      await recusar(
        `/api/mapa?entidade=${propria}&id=${registros[propria].id}`,
        { jar, method: "DELETE", corpo: { entidade, id } },
        400,
      );
    }
    // importar mexe nas duas seções e não pode ser reduzido a uma delas
    const importar = { acao: "importar", confirmar: true, dados: copia };
    await recusar("/api/mapa", { jar, method: "POST", corpo: importar }, 403);
    for (const sessao of [jar, cookies]) {
      const opcoes = { jar: sessao, method: "POST" };
      await recusar(`/api/mapa?entidade=${propria}`, { ...opcoes, corpo: importar }, 400);
      await recusar("/api/mapa", { ...opcoes, corpo: { ...importar, entidade: propria } }, 400);
    }
  }
  await recusar("/api/mapa", { jar: new Map(), method: "POST", corpo: {} }, 401);
  await pedir(cookies, "POST", {
    acao: "importar",
    confirmar: true,
    dados: copia,
  });
  const { locais } = await json(chamar("/api/mapa?todos=1"));
  assert.equal(locais.find((item) => item.id === sala.id).nome, "Sala trocada pela cópia");
});

test("a leitura parcial do mapa mostra a seção permitida e o que a tela usa da outra", async (t) => {
  const { chamar, criar, recusar, abrirConta } = await prepararMapa(t);
  const interno = {
    descricao: reservado,
    observacoes: reservado,
    publicado: false,
  };
  const salaPublica = await criar("locais", dadosSala);
  const salaRascunho = await criar("locais", {
    ...dadosSala,
    ...interno,
    nome: "Sala oculta",
  });
  const salaRetirada = await criar("locais", {
    ...dadosSala,
    nome: "Sala retirada",
  });
  // uma sala pode ter só o número
  const salaNumerada = await criar("locais", {
    ...dadosSala,
    nome: "",
    numero: "Z9",
    publicado: false,
  });
  const turmaPublica = await criar("turmas", {
    ...dadosTurma,
    salaId: salaRetirada.id,
  });
  const turmaRascunho = await criar("turmas", {
    ...dadosTurma,
    ...interno,
    nome: "Turma oculta",
    salaId: salaPublica.id,
  });
  for (const grupo of ["local", "atividade"])
    await criar("categorias", {
      grupo,
      nome: `Categoria oculta ${grupo}`,
      ativo: false,
    });
  // retira a sala depois do vínculo para conferir o nome mostrado na turma
  await chamar("/api/mapa", {
    method: "PUT",
    corpo: {
      entidade: "locais",
      id: salaRetirada.id,
      dados: { ...interno },
    },
  });
  await criar("ensalamentos", {
    turmaAtividadeId: turmaPublica.id,
    localId: salaNumerada.id,
    turno: "manha",
    tipo: "aula_regular",
  });
  const completo = await json(chamar("/api/mapa?todos=1"));
  const ids = (lista) => lista.map((item) => item.id);
  const semSecao = "/api/mapa?todos=1";

  for (const modo of ["editar", "consultar"]) {
    const cargos = modo === "editar" ? ["apoio", "social"] : ["saude", "cultura"];
    const jarTurmas = await abrirConta(cargos[0], { [modo]: ["turmas"] });
    const jarMapa = await abrirConta(cargos[1], { [modo]: ["mapa"] });

    for (const caminho of [semSecao, `${semSecao}&secao=turmas`]) {
      const dados = await json(chamar(caminho, { jar: jarTurmas }));
      assert.deepEqual(dados.turmas, completo.turmas);
      assert.deepEqual(dados.ensalamentos, completo.ensalamentos);
      assert.ok(!JSON.stringify([dados.locais, dados.categorias]).includes(reservado));
      assert.ok(!ids(dados.locais).includes(salaRascunho.id));
      const publica = dados.locais.find((item) => item.id === salaPublica.id);
      assert.ok(publica.ativo && publica.publicado);
      const retirada = dados.locais.find((item) => item.id === salaRetirada.id);
      assert.deepEqual(retirada, {
        id: salaRetirada.id,
        nome: "Sala retirada",
        numero: "",
        ativo: true,
        publicado: false,
      });
      const numerada = dados.locais.find((item) => item.id === salaNumerada.id);
      assert.equal(numerada.numero, "Z9");
      assert.ok(dados.categorias.some((item) => item.nome === "Categoria oculta atividade"));
      assert.ok(!dados.categorias.some((item) => item.nome === "Categoria oculta local"));
    }
    for (const caminho of [semSecao, `${semSecao}&secao=locais`]) {
      const dados = await json(chamar(caminho, { jar: jarMapa }));
      assert.deepEqual(dados.locais, completo.locais);
      const resto = JSON.stringify([dados.turmas, dados.ensalamentos, dados.categorias]);
      assert.ok(!resto.includes(reservado) && !resto.includes("Turma oculta"));
      const publica = dados.turmas.find((item) => item.id === turmaPublica.id);
      assert.ok(publica.ativo && publica.publicado);
      assert.ok(!ids(dados.turmas).includes(turmaRascunho.id));
      // a lista de salas continua sabendo quais estão ocupadas
      const uso = dados.ensalamentos.find((item) => item.localId === salaPublica.id);
      assert.deepEqual(Object.keys(uso).sort(), ["ativo", "id", "localId", "turmaAtividadeId"]);
      assert.ok(dados.categorias.some((item) => item.nome === "Categoria oculta local"));
      assert.ok(!dados.categorias.some((item) => item.nome === "Categoria oculta atividade"));
    }
    // a busca não revela qual registro da outra seção contém o texto reservado
    const busca = `${semSecao}&busca=${encodeURIComponent(reservado)}`;
    const dasTurmas = await json(chamar(busca, { jar: jarTurmas }));
    assert.deepEqual(ids(dasTurmas.turmas), [turmaRascunho.id]);
    const dasSalas = await json(chamar(busca, { jar: jarMapa }));
    assert.deepEqual(ids(dasSalas.locais).sort(), [salaRascunho.id, salaRetirada.id].sort());

    await recusar(`${semSecao}&secao=locais`, { jar: jarTurmas }, 403);
    await recusar(`${semSecao}&secao=turmas`, { jar: jarMapa }, 403);
    for (const jar of [jarTurmas, jarMapa])
      for (const secao of ["", "&secao=turmas", "&secao=locais"])
        await recusar(`/api/mapa?exportar=1${secao}`, { jar }, 403);
  }
  await recusar(semSecao, { jar: new Map() }, 401);
  await recusar("/api/mapa?exportar=1", { jar: new Map() }, 401);
});

test("um arquivo privado de outra área não é usado em nenhuma publicação", async (t) => {
  const portal = await prepararMapa(t);
  const { chamar, cookies, abrirConta, criar, pedir, recusar, enviar } = portal;
  const jar = await abrirConta("social", {
    editar: ["eventos", "interclasses", "mapa", "turmas", "oficiais", "arquivos"],
  });
  const pdf = await enviar("pdf");
  const imagem = await enviar("imagem");
  const dadosEvento = {
    titulo: "Evento da área social",
    categoria: "Social",
    dataInicial: dataDoPortal(),
    publicado: true,
  };
  const dadosCampeonato = {
    nome: "Campeonato do teste",
    modalidade: "Futsal",
    ano: anoDoPortal(),
    dataInicial: dataDoPortal(),
    publicado: true,
  };
  const pais = {
    "/api/eventos": ["eventoId", dadosEvento],
    "/api/interclasses": ["campeonatoId", dadosCampeonato],
  };
  for (const [rota, [campoPai, dados]] of Object.entries(pais)) {
    const pai = (await json(chamar(rota, { jar, method: "POST", corpo: { dados }, esperado: 201 })))
      .item.id;
    const corpo = (anexo) => ({
      entidade: "documentos",
      [campoPai]: pai,
      dados: {
        titulo: "Anexo do teste",
        tipo: "documento",
        linkExterno: "https://example.org/a.pdf",
        publicado: true,
        ...anexo,
      },
    });
    const anexos = [
      { arquivoChave: pdf.chave },
      { chave: pdf.chave },
      { chave: ` ${pdf.chave} ` },
      { arquivoUrl: pdf.url },
      { arquivoUrl: ` ${pdf.url}` },
    ];
    for (const anexo of anexos)
      await recusar(rota, { jar, method: "POST", corpo: corpo(anexo) }, 403);
    const { item } = await json(
      chamar(rota, { jar, method: "POST", corpo: corpo({}), esperado: 201 }),
    );
    for (const anexo of anexos)
      await recusar(rota, { jar, method: "PUT", corpo: { ...corpo(anexo), id: item.id } }, 403);
    // o arquivo da própria área continua aceito pelos dois nomes
    const proprio = await enviar("pdf", jar);
    for (const campo of ["chave", "arquivoChave"])
      await chamar(rota, {
        jar,
        method: "POST",
        corpo: corpo({ [campo]: proprio.chave }),
        esperado: 201,
      });
  }

  const sala = await criar("locais", { ...dadosSala, publicado: false });
  const ligada = await criar("locais", {
    ...dadosSala,
    nome: "Sala com imagem",
    imagemUrl: imagem.url,
    publicado: false,
  });
  const outra = await enviar("imagem");
  for (const url of [outra.url, ` ${outra.url} `, imagem.url]) {
    const dados = { ...dadosSala, imagemUrl: url };
    await recusar("/api/mapa", { jar, method: "POST", corpo: { entidade: "locais", dados } }, 403);
    // o número enviado em um cadastro novo não vale como registro já ligado
    await recusar(
      "/api/mapa",
      {
        jar,
        method: "POST",
        corpo: { entidade: "locais", id: ligada.id, dados },
      },
      403,
    );
    await recusar(
      "/api/mapa",
      { jar, method: "PUT", corpo: { entidade: "locais", id: sala.id, dados } },
      403,
    );
    const importar = {
      acao: "importar",
      confirmar: true,
      dados: { locais: [ligada, { ...sala, ...dados }] },
    };
    await recusar("/api/mapa", { jar, method: "POST", corpo: importar }, 403);
  }
  const oficial = (arquivoUrl) => ({
    chave: "estatuto",
    arquivoUrl,
    versao: "Teste",
  });
  const rotaOficial = "/api/documentos-oficiais";
  await recusar(rotaOficial, { jar, method: "PUT", corpo: oficial(pdf.url) }, 403);
  for (const { url } of [pdf, imagem, outra]) await chamar(url, { jar: new Map(), esperado: 401 });

  // salvar a sala sem trocar a imagem e devolver a própria cópia continuam funcionando
  await pedir(jar, "PUT", {
    entidade: "locais",
    id: ligada.id,
    dados: { ...ligada, andar: "2º" },
  });
  const copia = await json(chamar("/api/mapa?todos=1&exportar=1", { jar }));
  await pedir(jar, "POST", { acao: "importar", confirmar: true, dados: copia });
  // a área usa os próprios arquivos e a gestão geral usa todos
  const minha = await enviar("imagem", jar);
  await criar("locais", { ...dadosSala, nome: "Sala da área", imagemUrl: minha.url }, jar);
  await criar("locais", { ...dadosSala, nome: "Sala geral", imagemUrl: outra.url }, cookies);
  await chamar(rotaOficial, {
    jar,
    method: "PUT",
    corpo: oficial((await enviar("pdf", jar)).url),
  });
  await chamar(rotaOficial, { method: "PUT", corpo: oficial(pdf.url) });
  // trocar só a identificação mantém o pdf atual, mesmo enviado por outra área
  await chamar(rotaOficial, {
    jar,
    method: "PUT",
    corpo: { ...oficial(pdf.url), versao: "Outra identificação" },
  });
});

test("os pedidos das telas de salas e turmas continuam aceitos em cada cargo", async (t) => {
  const { chamar, cookies, abrirConta, criar, pedir, responder } = await prepararMapa(t);
  const contas = [
    { jar: cookies, editar: ["mapa", "turmas"] },
    { jar: await abrirConta("presidente"), editar: ["mapa", "turmas"] },
    {
      jar: await abrirConta("primeiro-secretario"),
      editar: ["mapa", "turmas"],
    },
    { jar: await abrirConta("social", { editar: ["mapa"] }), editar: ["mapa"] },
    {
      jar: await abrirConta("apoio", { editar: ["turmas"] }),
      editar: ["turmas"],
    },
    { jar: await abrirConta("esportes"), editar: [] },
  ];
  // a tela exclui avisando que o corpo é json, mas sem enviar corpo
  const excluir = async (jar, entidade, id) => {
    const resposta = await responder(
      new Request(`http://localhost/api/mapa?entidade=${entidade}&id=${id}`, {
        method: "DELETE",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
          cookie: [...jar].map(([nome, valor]) => `${nome}=${valor}`).join("; "),
        },
      }),
    );
    assert.equal(resposta.status, 200, await resposta.clone().text());
  };
  for (const { jar, editar } of contas) {
    const sala = await criar("locais", {
      ...dadosSala,
      nome: "Sala vinculada",
    });
    const turma = await criar("turmas", {
      ...dadosTurma,
      nome: "Turma vinculada",
    });
    if (!editar.length)
      for (const consulta of ["todos=1", "todos=1&secao=turmas&ano=2026", "todos=1&secao=locais"])
        await chamar(`/api/mapa?${consulta}`, { jar });
    if (editar.includes("mapa")) {
      const nova = await criar("locais", { ...dadosSala, nome: "Sala nova" }, jar);
      const { locais } = await json(chamar("/api/mapa?todos=1", { jar }));
      const local = locais.find((item) => item.id === nova.id);
      await pedir(jar, "PUT", {
        entidade: "locais",
        id: nova.id,
        dados: { ...local, andar: "2º" },
      });
      // vincular grava também nos ensalamentos e pede as duas permissões
      await pedir(
        jar,
        "PUT",
        {
          entidade: "locais",
          id: nova.id,
          dados: { ...local, turmaId: turma.id, substituirOcupacoes: [] },
        },
        editar.includes("turmas") ? 200 : 403,
      );
      const rascunho = await criar("locais", { ...dadosSala, publicado: false }, jar);
      await excluir(jar, "locais", rascunho.id);
    }
    if (editar.includes("turmas")) {
      const nova = await criar(
        "turmas",
        { ...dadosTurma, salaId: sala.id, substituirOcupacoes: [] },
        jar,
      );
      const { turmas } = await json(chamar("/api/mapa?todos=1", { jar }));
      const item = turmas.find((registro) => registro.id === nova.id);
      for (const dados of [
        { ...item, desvincularSala: true, substituirOcupacoes: [] },
        { ...item, ativo: false, publicado: false },
        { ...item, ativo: true, publicado: false },
      ])
        await pedir(jar, "PUT", { entidade: "turmas", id: nova.id, dados });
      await chamar(`/api/mapa?historico=${nova.id}`, { jar });
      const rascunho = await criar("turmas", { ...dadosTurma, publicado: false }, jar);
      await excluir(jar, "turmas", rascunho.id);
    }
    if (editar.length === 2) {
      const copia = await json(chamar("/api/mapa?todos=1&exportar=1", { jar }));
      await pedir(jar, "POST", { acao: "importar", dados: copia }, 400);
      await pedir(jar, "POST", {
        acao: "importar",
        confirmar: true,
        dados: copia,
      });
      const categoria = await criar("categorias", { grupo: "local", nome: "Categoria nova" }, jar);
      const corpo = { entidade: "categorias", id: categoria.id };
      await pedir(jar, "PUT", { ...corpo, dados: { ...categoria, ordem: 9 } });
      // a exclusão enviada só pelo corpo também continua valendo
      await pedir(jar, "DELETE", corpo);
    }
  }
});

test("a foto privada que já estava na sala não é publicada por outra área", async (t) => {
  const { chamar, abrirConta, criar, pedir, recusar, enviar } = await prepararMapa(t);
  const jar = await abrirConta("esportes", { editar: ["mapa", "turmas", "arquivos"] });
  const foto = await enviar("imagem");
  const importar = (locais) => ({ acao: "importar", confirmar: true, dados: { locais } });
  const editar = (id, dados) => ({ entidade: "locais", id, dados });
  const privada = () => chamar(foto.url, { jar: new Map(), esperado: 401 });
  for (const estado of [
    { ativo: true, publicado: false },
    { ativo: false, publicado: true },
    { ativo: false, publicado: false },
  ]) {
    const sala = await criar("locais", { ...dadosSala, ...estado, imagemUrl: foto.url });
    const publicar = { ativo: true, publicado: true };
    const mudanca = Object.fromEntries(
      Object.entries(publicar).filter(([campo, valor]) => estado[campo] !== valor),
    );
    for (const [method, corpo] of [
      ["PUT", editar(sala.id, mudanca)],
      ["PUT", editar(String(sala.id), { ...sala, ...publicar })],
      ["PUT", editar(sala.id, { ...publicar, imagemUrl: ` ${foto.url} ` })],
      ["POST", importar([{ ...sala, ...publicar }])],
    ]) {
      const { erro } = JSON.parse(await recusar("/api/mapa", { jar, method, corpo }, 403));
      assert.match(erro, /Troque a foto ou peça ajuda à área que a enviou/);
      await privada();
    }
    // editar ou importar sem publicar continua valendo e a foto segue privada
    await pedir(jar, "PUT", editar(sala.id, { andar: "1º" }));
    await pedir(jar, "PUT", editar(sala.id, { ...sala, andar: "2º" }));
    await pedir(jar, "POST", importar([sala]));
    await privada();
    // trocar ou retirar a foto libera a publicação
    const minha = await enviar("imagem", jar);
    await pedir(jar, "PUT", editar(sala.id, { ...publicar, imagemUrl: minha.url }));
    const outra = await criar("locais", { ...dadosSala, ...estado, imagemUrl: foto.url });
    await pedir(jar, "PUT", editar(outra.id, { ...publicar, imagemUrl: "" }));
    await privada();
  }
  // uma sala que já está pública continua podendo ser salva
  const publica = await criar("locais", { ...dadosSala, imagemUrl: foto.url });
  await pedir(jar, "PUT", editar(publica.id, { andar: "1º" }));
  await pedir(jar, "PUT", editar(publica.id, publica));
  await pedir(jar, "POST", importar([publica]));
  await chamar(foto.url, { jar: new Map() });
});

test("dados malformados do mapa e dos documentos oficiais são recusados com 400", async (t) => {
  const { cookies, abrirConta, criar, recusar } = await prepararMapa(t);
  const jar = await abrirConta("social", { editar: ["mapa", "turmas", "oficiais"] });
  const sala = await criar("locais", { ...dadosSala, publicado: false });
  const objetos = [{ toString: "locais" }, { a: 1 }, ["locais"], 5, true];
  const tortos = ["/api/arquivos/%E0%A4%A", "/api/arquivos/%", `/api/arquivos/${"a".repeat(600)}`];
  for (const sessao of [jar, cookies]) {
    const mapa = (method, corpo) => recusar("/api/mapa", { jar: sessao, method, corpo }, 400);
    for (const valor of objetos) {
      for (const method of ["POST", "PUT", "DELETE"])
        await mapa(method, { entidade: valor, id: sala.id, dados: dadosSala });
      await mapa("POST", { acao: valor, confirmar: true, dados: { locais: [sala] } });
    }
    for (const id of [{ toString: "1" }, { a: 1 }])
      for (const method of ["PUT", "DELETE"])
        await mapa(method, { entidade: "locais", id, dados: dadosSala });
    for (const imagemUrl of [...tortos, { toString: "x" }, { a: 1 }, [sala.imagemUrl]]) {
      const dados = { ...dadosSala, imagemUrl };
      await mapa("POST", { entidade: "locais", dados });
      await mapa("PUT", { entidade: "locais", id: sala.id, dados });
      await mapa("POST", {
        acao: "importar",
        confirmar: true,
        dados: { locais: [{ ...sala, imagemUrl }] },
      });
    }
    for (const dados of [null, "texto", 5, []]) await mapa("POST", { entidade: "locais", dados });
    await mapa("POST", { acao: "importar", confirmar: true, dados: { locais: [null] } });
    const oficial = (corpo) =>
      recusar(
        "/api/documentos-oficiais",
        { jar: sessao, method: "PUT", corpo: { chave: "estatuto", versao: "1", ...corpo } },
        400,
      );
    for (const arquivoUrl of [...tortos, { toString: "x" }, ["/api/arquivos/a"], 5])
      await oficial({ arquivoUrl });
    for (const chave of [{ toString: "x" }, ["estatuto"], 5]) await oficial({ chave });
    await oficial({ arquivoUrl: "/api/arquivos/a", versao: { toString: "x" } });
  }
});

test("vincular uma turma pela sala exige também a permissão de turmas", async (t) => {
  const { chamar, cookies, abrirConta, criar, pedir, recusar } = await prepararMapa(t);
  const jar = await abrirConta("social", { editar: ["mapa"], consultar: ["turmas"] });
  const sala = await criar("locais", dadosSala);
  const outra = await criar("locais", { ...dadosSala, nome: "Outra sala" });
  const turma = await criar("turmas", { ...dadosTurma, salaId: sala.id });
  const vinculos = async () =>
    (await json(chamar("/api/mapa?todos=1"))).ensalamentos.filter(
      (item) => item.turmaAtividadeId === turma.id,
    );
  const antes = await vinculos();
  for (const turmaId of [turma.id, String(turma.id), null]) {
    const dados = { ...outra, turmaId, substituirOcupacoes: [antes[0].id] };
    await recusar("/api/mapa", { jar, method: "POST", corpo: { entidade: "locais", dados } }, 403);
    await recusar(
      "/api/mapa",
      { jar, method: "PUT", corpo: { entidade: "locais", id: outra.id, dados } },
      403,
    );
  }
  // salvar a sala sem mexer no vínculo não falha nem desocupa a turma
  for (const dados of [{ andar: "3º" }, { ...sala, andar: "4º" }])
    await pedir(jar, "PUT", { entidade: "locais", id: sala.id, dados });
  assert.deepEqual(await vinculos(), antes);
  // nenhum cargo padrão perde o vínculo pela tela de salas
  for (const cargo of cargosPainel)
    assert.equal(cargo.editar.includes("mapa"), cargo.editar.includes("turmas"), cargo.chave);
  await pedir(cookies, "PUT", {
    entidade: "locais",
    id: outra.id,
    dados: { ...outra, turmaId: turma.id },
  });
  assert.equal((await vinculos()).find((item) => item.ativo).localId, outra.id);
});
