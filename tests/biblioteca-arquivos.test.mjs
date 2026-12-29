import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tipoArquivoValido } from "../app/arquivos/formatos.ts";
import { possuiReferenciaPublica } from "../app/arquivos/publicacao.ts";
import { caminhoInterno } from "../app/conteudo/paginas.ts";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import { reduzirImagem } from "../app/lib/reduzir-imagem.ts";
import { documento, pdfCompleto, zip } from "./apoio/amostras.mjs";
import { entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente, comRelogio } from "./apoio/relogio.mjs";

// confere formatos reais e tentativas de trocar apenas o nome do arquivo
test("a biblioteca aceita planilhas e texto mas recusa arquivos disfarçados", async () => {
  const png = new Uint8Array(await readFile("public/logo-gecep.png"));
  assert.equal(tipoArquivoValido("logo.png", "image/png", png), "image/png");
  assert.equal(
    tipoArquivoValido(
      "dados.csv",
      "text/csv",
      new TextEncoder().encode("nome,valor\nexemplo,10\n"),
    ),
    "text/csv",
  );
  assert.equal(
    tipoArquivoValido("dados.txt", "text/plain", new TextEncoder().encode("texto de teste")),
    "text/plain",
  );
  assert.throws(
    () =>
      tipoArquivoValido(
        "imagem.png",
        "image/png",
        new TextEncoder().encode("isto não é uma imagem"),
      ),
    /conteúdo/,
  );
  assert.throws(() => tipoArquivoValido("estatuto.pdf", "application/pdf", png), /conteúdo/);
  assert.throws(
    () => tipoArquivoValido("arquivo.html", "text/html", new TextEncoder().encode("<script>")),
    /Envie/,
  );
  assert.throws(
    () => tipoArquivoValido("dados.csv", "text/csv", new Uint8Array([0, 1, 2])),
    /conteúdo/,
  );
});

// usa o banco completo para verificar a privacidade e os arquivos compartilhados
test("um upload só fica público enquanto houver um vínculo público real", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    for (const arquivo of (await readdir("drizzle")).filter((nome) => nome.endsWith(".sql")).sort())
      sqlite.exec(await readFile(`drizzle/${arquivo}`, "utf8"));
    const preparar = (sql, valores = []) => ({
      bind: (...recebidos) => preparar(sql, recebidos),
      async first() {
        return sqlite.prepare(sql).get(...valores) ?? null;
      },
    });
    await ambienteDaRequisicao.run({ DB: { prepare: preparar } }, async () => {
      const chave = "imagem-teste.png",
        url = `/api/arquivos/${chave}`;
      assert.equal(await possuiReferenciaPublica(chave), false);
      const primeiro = sqlite
        .prepare(
          "INSERT INTO conteudos(tipo,titulo,dados_json,publicado) VALUES ('noticias','Teste',?,0)",
        )
        .run(JSON.stringify({ imagemUrl: url })).lastInsertRowid;
      assert.equal(await possuiReferenciaPublica(chave), false);
      sqlite.prepare("UPDATE conteudos SET publicado = 1 WHERE id = ?").run(primeiro);
      assert.equal(await possuiReferenciaPublica(chave), true);
      const segundo = sqlite
        .prepare(
          "INSERT INTO conteudos(tipo,titulo,dados_json,publicado) VALUES ('noticias','Outro teste',?,1)",
        )
        .run(JSON.stringify({ imagemUrl: url })).lastInsertRowid;
      sqlite.prepare("UPDATE conteudos SET publicado = 0 WHERE id = ?").run(primeiro);
      assert.equal(await possuiReferenciaPublica(chave), true);
      sqlite.prepare("UPDATE conteudos SET publicado = 0 WHERE id = ?").run(segundo);
      sqlite
        .prepare(
          "INSERT INTO conteudos(tipo,titulo,dados_json,publicado) VALUES ('noticias','Campo interno',?,1)",
        )
        .run(JSON.stringify({ observacoesInternas: url }));
      assert.equal(await possuiReferenciaPublica(chave), false);
      sqlite
        .prepare(
          "INSERT INTO documentos_oficiais(chave,titulo,arquivo_url) VALUES ('estatuto','Estatuto',?)",
        )
        .run(url);
      assert.equal(await possuiReferenciaPublica(chave), true);
      sqlite
        .prepare("UPDATE documentos_oficiais SET arquivo_url = '/api/arquivos/outro.pdf'")
        .run();
      assert.equal(await possuiReferenciaPublica(chave), false);
    });
  } finally {
    sqlite.close();
  }
});

// impede que um botão interno seja usado como saída disfarçada
test("os botões internos recusam endereços de outros sites", () => {
  assert.equal(caminhoInterno("/estatuto").pathname, "/estatuto");
  for (const endereco of [
    "https://example.com",
    "//example.com",
    "/\\example.com",
    "/caminho com espaço",
  ])
    assert.equal(caminhoInterno(endereco), null);
});

const json = async (resposta) => (await resposta).json();
const logo = await readFile("public/logo-gecep.png");
const foto = await readFile("public/noticias/copa-cep-2026.jpg");
const webp = await readFile("public/logo-gecep.webp");
const ano = anoVigente();

// reúne os caminhos usados pelos testes da biblioteca
async function abrirBiblioteca(t, variaveis) {
  const portal = await abrirPortalMemoria({ variaveis });
  t.after(() => portal.fechar());
  const { chamar, sqlite, senhaAdmin } = portal;
  const enviar = (nome = "foto.png", conteudo = logo, tipo = "image/png", opcoes = {}) => {
    const arquivo = new FormData();
    arquivo.set("arquivo", new File([conteudo], nome, { type: tipo }));
    return json(chamar("/api/arquivos", { method: "POST", arquivo, esperado: 201, ...opcoes }));
  };
  const noticia = (imagemUrl, outros = {}) => ({
    titulo: "Notícia de teste",
    data: `${ano}-03-10`,
    categoria: "Avisos",
    resumo: "Resumo",
    imagemUrl,
    imagemAlt: "Descrição",
    creditoImagem: "GECEP",
    ...outros,
  });
  const gravar = (caminho, method, corpo, esperado = method === "POST" ? 201 : 200, opcoes = {}) =>
    json(chamar(caminho, { method, corpo, esperado, ...opcoes }));
  const publicar = async (imagemUrl, publicado = true, outros = {}, esperado = 201, opcoes = {}) =>
    (
      await gravar(
        "/api/conteudo",
        "POST",
        { tipo: "noticias", publicado, dados: noticia(imagemUrl, outros) },
        esperado,
        opcoes,
      )
    ).item;
  const editar = (id, imagemUrl, publicado, esperado = 200, outros = {}) =>
    gravar(
      "/api/conteudo",
      "PUT",
      { id, tipo: "noticias", publicado, dados: noticia(imagemUrl, outros) },
      esperado,
    );
  const excluir = (arquivo, esperado = 200, opcoes = {}) =>
    json(chamar(arquivo.url, { method: "DELETE", esperado, ...opcoes }));
  const pedir = (url, cabecalhos = {}) =>
    portal.responder(new Request(`http://localhost${url}`, { headers: cabecalhos }));
  async function abrirConta(cargo, editarMenus) {
    await gravar("/api/cargos", "PUT", {
      cargo,
      editar: editarMenus,
      consultar: [],
      senhaAtual: senhaAdmin,
      confirmado: true,
    });
    const { login, senha } = await gravar("/api/acessos", "POST", {
      cargo,
      login: cargo.replaceAll("-", ""),
      nome: "Pessoa do teste",
      senhaAtual: senhaAdmin,
      confirmado: true,
    });
    return entrarNoTeste(chamar, login, senha);
  }
  const total = (tabela) => sqlite.prepare(`SELECT COUNT(*) n FROM ${tabela}`).get().n;
  const reservas = () =>
    sqlite.prepare("SELECT * FROM limites_navegador WHERE navegador LIKE 'arquivo:%'").all();
  return {
    ...portal,
    enviar,
    noticia,
    gravar,
    publicar,
    editar,
    excluir,
    pedir,
    abrirConta,
    total,
    reservas,
  };
}

test("a segunda visita a uma foto pública responde 304 sem ler o arquivo", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { bucket, enviar, publicar, pedir } = portal;
  const arquivo = await enviar();
  const item = await publicar(arquivo.url);
  const primeira = await pedir(arquivo.url);
  assert.equal(primeira.status, 200);
  assert.equal(primeira.headers.get("cache-control"), "public, no-cache");
  const etag = primeira.headers.get("etag");
  assert.equal((await primeira.arrayBuffer()).byteLength, logo.length);
  let lidos = 0;
  const get = bucket.get;
  bucket.get = (...valores) => {
    lidos += 1;
    return get(...valores);
  };
  for (const valor of [etag, `W/${etag}`, `"outro", W/${etag}`, `"a,b",${etag}`, "*"]) {
    const resposta = await pedir(arquivo.url, { "if-none-match": valor });
    assert.equal(resposta.status, 304, valor);
    assert.equal((await resposta.arrayBuffer()).byteLength, 0);
    assert.equal(resposta.headers.get("etag"), etag);
    assert.equal(resposta.headers.get("cache-control"), "public, no-cache");
  }
  assert.equal(lidos, 0);
  for (const valor of ['"outro"', etag.replaceAll('"', ""), ""]) {
    const resposta = await pedir(arquivo.url, { "if-none-match": valor });
    assert.equal(resposta.status, 200, valor);
    assert.equal((await resposta.arrayBuffer()).byteLength, logo.length);
  }
  // retirar do ar vale no pedido seguinte mesmo para quem já tem a foto
  await portal.gravar("/api/conteudo", "PUT", { id: item.id, acao: "arquivar" });
  const retirada = await pedir(arquivo.url, { "if-none-match": etag });
  assert.equal(retirada.status, 401);
  // no painel a foto privada vem inteira e não fica guardada no navegador
  const cookie = [...portal.cookies].map((par) => par.join("=")).join("; ");
  const privada = await pedir(arquivo.url, { cookie, "if-none-match": etag });
  assert.equal(privada.status, 200);
  assert.equal(privada.headers.get("cache-control"), "private, no-store");
  assert.equal((await pedir("/api/arquivos/nada.png", { "if-none-match": etag })).status, 404);
});

test("nenhuma área grava um registro novo com arquivo que não existe", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { enviar, gravar, publicar, editar, total, sqlite, abrirConta } = portal;
  const nada = "/api/arquivos/nao-existe.png";
  const bom = await enviar();
  const social = { jar: await abrirConta("social", ["noticias", "eventos", "arquivos"]) };
  const evento = (dados) => ({ dados: { titulo: "Evento de teste", ...dados } });
  const campeonato = (dados) => ({ dados: { nome: "Copa", modalidade: "Futsal", ...dados } });
  const sala = { nome: "Sala de teste", tipo: "sala_aula", ala: "Par", publicado: false };
  const local = (imagemUrl) => ({ entidade: "locais", dados: { ...sala, imagemUrl } });
  const reuniao = { titulo: "Reunião", tipo: "interna_gecep", data: `${ano}-04-01` };
  const anexo = { titulo: "Anexo", tipo: "anexo" };
  const contar = () =>
    [
      "conteudos",
      "eventos_internos",
      "documentos_eventos",
      "campeonatos",
      "documentos_campeonato",
      "reunioes",
      "documentos_reuniao",
      "locais_colegio",
    ].map(total);
  const { item: eventoSalvo } = await gravar(
    "/api/eventos",
    "POST",
    evento({ imagemCapaUrl: bom.url }),
  );
  const { item: copa } = await gravar("/api/interclasses", "POST", campeonato({}));
  const { item: ata } = await gravar("/api/reunioes", "POST", { dados: reuniao });
  const { item: salaSalva } = await gravar("/api/mapa", "POST", local(bom.url));
  const antes = contar();
  for (const opcoes of [{}, social])
    for (const publicado of [true, false]) {
      const recusa = await gravar(
        "/api/conteudo",
        "POST",
        { tipo: "noticias", publicado, dados: portal.noticia(nada) },
        400,
        opcoes,
      );
      assert.match(recusa.erro, /não foi encontrado/);
      for (const dados of [
        { imagemCapaUrl: nada },
        { documentos: [nada] },
        { imagens: [bom.url, nada] },
        { documentos: [{ arquivoUrl: `${nada}?v=1` }] },
      ])
        await gravar(
          "/api/eventos",
          "POST",
          evento({ ...dados, publicado }),
          opcoes === social && dados.imagens ? 403 : 400,
          opcoes,
        );
    }
  const recusados = [
    [
      "/api/conteudo",
      "POST",
      {
        tipo: "documentos",
        dados: { titulo: "D", categoria: "C", tipo: "PDF", texto: "T", link: nada },
      },
    ],
    [
      "/api/conteudo",
      "POST",
      { tipo: "membros", publicado: false, dados: { nome: "Pessoa", fotoUrl: nada } },
    ],
    [
      "/api/conteudo",
      "POST",
      {
        tipo: "chapas",
        publicado: false,
        dados: { nome: "Chapa", resumo: "R", fotos: [{ url: nada, descricao: "Foto" }] },
      },
    ],
    [
      "/api/eventos",
      "POST",
      { entidade: "documentos", eventoId: eventoSalvo.id, dados: { ...anexo, arquivoUrl: nada } },
    ],
    [
      "/api/eventos",
      "POST",
      {
        entidade: "documentos",
        eventoId: eventoSalvo.id,
        dados: { ...anexo, arquivoUrl: "https://example.com/", chave: "nao-existe.png" },
      },
    ],
    ["/api/eventos", "PUT", { id: eventoSalvo.id, dados: { imagemCapaUrl: nada } }],
    ["/api/interclasses", "POST", campeonato({ imagemCapaUrl: nada })],
    ["/api/interclasses", "PUT", { id: copa.id, dados: { imagemCapaUrl: nada } }],
    [
      "/api/interclasses",
      "POST",
      { entidade: "documentos", campeonatoId: copa.id, dados: { ...anexo, arquivoUrl: nada } },
    ],
    [
      "/api/reunioes",
      "POST",
      { entidade: "documentos", reuniaoId: ata.id, dados: { ...anexo, arquivoUrl: nada } },
    ],
    ["/api/mapa", "POST", local(nada)],
    ["/api/mapa", "PUT", { ...local(nada), id: salaSalva.id }],
    [
      "/api/mapa",
      "POST",
      { acao: "importar", confirmar: true, dados: { locais: [{ ...salaSalva, imagemUrl: nada }] } },
    ],
    [
      "/api/documentos-oficiais",
      "PUT",
      { chave: "estatuto", arquivoUrl: "/api/arquivos/nada.pdf" },
    ],
  ];
  for (const [caminho, method, corpo] of recusados)
    assert.match((await gravar(caminho, method, corpo, 400)).erro, /não foi encontrad/, caminho);
  assert.deepEqual(contar(), antes);
  assert.equal(
    sqlite
      .prepare("SELECT imagem_capa_url u FROM eventos_internos WHERE id = ?")
      .get(eventoSalvo.id).u,
    bom.url,
  );
  // um endereço de fora não é conferido
  const externo = await publicar("https://example.com/api/arquivos/nao-existe.png");
  await editar(externo.id, "https://example.com/outra.png", true);
  assert.equal(portal.reservas().length, 0);
});

test("o registro antigo com arquivo ausente continua editável e arquivável", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { enviar, gravar, publicar, editar, objetos, abrirConta, chamar, sqlite } = portal;
  const perder = (arquivo) => objetos.delete(arquivo.chave);
  const social = { jar: await abrirConta("social", ["noticias", "eventos", "arquivos"]) };
  const sumida = await enviar("s.png", logo, "image/png", social);
  const outra = await enviar("o.png", logo, "image/png", social);
  const publicada = await publicar(sumida.url, true, {}, 201, social);
  const rascunho = await publicar(sumida.url, false, {}, 201, social);
  perder(sumida);
  for (const opcoes of [{}, social]) {
    const salvar = (id, publicado, imagemUrl, esperado) =>
      gravar(
        "/api/conteudo",
        "PUT",
        { id, tipo: "noticias", publicado, dados: portal.noticia(imagemUrl, { resumo: "Novo" }) },
        esperado,
        opcoes,
      );
    await salvar(publicada.id, true, sumida.url);
    await salvar(rascunho.id, false, sumida.url);
    // publicar ou trocar por outro arquivo ausente continua recusado
    await salvar(rascunho.id, true, sumida.url, 400);
    await salvar(publicada.id, true, "/api/arquivos/outra-ausente.png", 400);
  }
  await editar(rascunho.id, outra.url, true);
  await gravar("/api/conteudo", "PUT", { id: publicada.id, acao: "arquivar" });

  const capa = await enviar();
  const { item } = await gravar("/api/eventos", "POST", {
    dados: {
      titulo: "Evento antigo",
      imagemCapaUrl: capa.url,
      imagens: [capa.url],
      publicado: true,
    },
  });
  const { item: novo } = await gravar("/api/eventos", "POST", {
    dados: { titulo: "Evento em rascunho", imagens: [capa.url], publicado: false },
  });
  const { item: copa } = await gravar("/api/interclasses", "POST", {
    dados: { nome: "Copa", modalidade: "Futsal", imagemCapaUrl: capa.url, publicado: true },
  });
  const { item: ata } = await gravar("/api/reunioes", "POST", {
    dados: {
      titulo: "Ata",
      tipo: "interna_gecep",
      data: `${ano}-04-01`,
      documentosNovos: [{ titulo: "Anexo", tipo: "anexo", arquivoUrl: capa.url }],
    },
  });
  const documentoId = sqlite
    .prepare("SELECT id FROM documentos_reuniao WHERE reuniao_id = ?")
    .get(ata.id).id;
  perder(capa);
  await gravar("/api/eventos", "PUT", {
    id: item.id,
    dados: { titulo: "Evento revisto", imagemCapaUrl: capa.url, imagens: [capa.url] },
  });
  assert.match(
    (await gravar("/api/eventos", "PUT", { id: novo.id, dados: { publicado: true } }, 400)).erro,
    /não foi encontrado/,
  );
  await gravar("/api/interclasses", "PUT", { id: copa.id, dados: { nome: "Copa revista" } });
  await gravar("/api/interclasses", "PUT", {
    id: copa.id,
    dados: { nome: "Copa revista", imagemCapaUrl: capa.url },
  });
  await gravar("/api/reunioes", "PUT", {
    entidade: "documentos",
    id: documentoId,
    dados: { titulo: "Anexo revisto", arquivoUrl: capa.url },
  });
  // arquivar não acusa falha por causa do arquivo ausente
  await chamar(`/api/eventos?id=${item.id}`, { method: "DELETE" });
  await chamar(`/api/interclasses?id=${copa.id}`, { method: "DELETE" });
  await chamar(`/api/reunioes?id=${ata.id}`, { method: "DELETE" });
  const { item: sala } = await gravar("/api/mapa", "POST", {
    entidade: "locais",
    dados: { nome: "Sala", tipo: "sala_aula", ala: "Par", publicado: true, imagemUrl: outra.url },
  });
  perder(outra);
  await gravar("/api/mapa", "PUT", {
    entidade: "locais",
    id: sala.id,
    dados: { ...sala, andar: "2º" },
  });
  assert.equal(portal.reservas().length, 0);
});

test("a exclusão informa todos os usos que o cargo pode ver", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { enviar, gravar, publicar, editar, excluir, chamar, sqlite, abrirConta, objetos } = portal;
  const arquivo = await enviar();
  const rascunho = await publicar(arquivo.url, false, { titulo: "Rascunho da foto" });
  const { usos, outrosUsos } = await excluir(arquivo, 409);
  assert.deepEqual(usos, [
    { tipo: "noticias", id: rascunho.id, titulo: "Rascunho da foto", publicado: false },
  ]);
  assert.equal(outrosUsos, 0);
  assert.ok(objetos.has(arquivo.chave));
  const { item: evento } = await gravar("/api/eventos", "POST", {
    dados: { titulo: "Festa", imagemCapaUrl: arquivo.url, documentos: [`${arquivo.url}?v=2`] },
  });
  await gravar("/api/interclasses", "POST", {
    dados: { nome: "Copa", modalidade: "Futsal", imagemCapaUrl: arquivo.url, publicado: true },
  });
  await gravar("/api/reunioes", "POST", {
    dados: {
      titulo: "Ata",
      tipo: "interna_gecep",
      data: `${ano}-04-01`,
      documentosNovos: [
        {
          titulo: "Anexo",
          tipo: "anexo",
          arquivoUrl: "https://example.com/",
          arquivoChave: arquivo.chave,
        },
      ],
    },
  });
  await gravar("/api/mapa", "POST", {
    entidade: "locais",
    dados: {
      nome: "Sala da foto",
      tipo: "sala_aula",
      ala: "Par",
      publicado: false,
      imagemUrl: arquivo.url,
    },
  });
  sqlite
    .prepare(
      "INSERT INTO versoes_documentos_oficiais (chave, versao, arquivo_url) VALUES ('estatuto', 'antiga', ?)",
    )
    .run(arquivo.url);
  sqlite
    .prepare("UPDATE documentos_oficiais SET arquivo_url = ? WHERE chave = 'regimento'")
    .run(arquivo.url);
  sqlite
    .prepare("INSERT OR REPLACE INTO modulos_portal (chave, dados_json) VALUES ('teste', ?)")
    .run(JSON.stringify({ imagem: arquivo.url }));
  const completa = await excluir(arquivo, 409);
  assert.deepEqual(completa.usos.map((uso) => uso.tipo).sort(), [
    "campeonato",
    "documento-evento",
    "documento-oficial",
    "documento-reuniao",
    "evento",
    "local",
    "modulo",
    "noticias",
    "versao-oficial",
  ]);
  for (const uso of completa.usos)
    assert.deepEqual(Object.keys(uso), ["tipo", "id", "titulo", "publicado"]);
  assert.equal(completa.usos.find((uso) => uso.tipo === "campeonato").publicado, true);
  assert.equal(completa.usos.find((uso) => uso.tipo === "evento").id, evento.id);

  // outra área só fica sabendo quantos usos existem
  const jar = await abrirConta("social", ["noticias", "arquivos"]);
  const texto = JSON.stringify(await excluir(arquivo, 409, { jar }));
  const parcial = JSON.parse(texto);
  assert.deepEqual(parcial.usos, []);
  assert.equal(parcial.outrosUsos, 9);
  assert.ok(!/Rascunho da foto|Festa|Sala da foto|Copa/.test(texto));

  // o que nunca foi usado sai de vez
  const livre = await enviar("livre.png");
  await excluir(livre);
  await chamar(livre.url, { esperado: 404 });

  // trocar a foto de um rascunho libera a antiga, mas a que já foi publicada fica
  const deRascunho = await enviar("rascunho.png");
  const outra = await enviar("outra.png");
  const item = await publicar(deRascunho.url, false);
  await editar(item.id, outra.url, false);
  await excluir(deRascunho);
  await editar(item.id, outra.url, true);
  await editar(item.id, arquivo.url, true);
  const historico = await excluir(outra, 409);
  assert.deepEqual(historico.usos, []);
  assert.match(historico.erro, /já foi publicado/);
  assert.ok(objetos.has(outra.chave));
});

test("a foto publicada de cada área continua guardada depois de trocada", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { enviar, gravar, excluir, chamar } = portal;
  const nova = await enviar("nova.png");
  const conferir = async (criar, trocar) => {
    const antiga = await enviar("antiga.png");
    await trocar(await criar(antiga.url));
    assert.match((await excluir(antiga, 409)).erro, /já foi publicado/);
  };
  const evento = { titulo: "Festa", publicado: true };
  await conferir(
    async (imagemCapaUrl) =>
      (await gravar("/api/eventos", "POST", { dados: { ...evento, imagemCapaUrl } })).item,
    ({ id }) => gravar("/api/eventos", "PUT", { id, dados: { imagemCapaUrl: nova.url } }),
  );
  await conferir(
    async (imagemCapaUrl) =>
      (
        await gravar("/api/interclasses", "POST", {
          dados: { nome: "Copa", modalidade: "Futsal", publicado: true, imagemCapaUrl },
        })
      ).item,
    ({ id }) => gravar("/api/interclasses", "PUT", { id, dados: { imagemCapaUrl: "" } }),
  );
  const local = { nome: "Sala", tipo: "sala_aula", ala: "Par", publicado: true };
  const criarSala = async (imagemUrl) =>
    (await gravar("/api/mapa", "POST", { entidade: "locais", dados: { ...local, imagemUrl } }))
      .item;
  await conferir(criarSala, ({ id }) =>
    gravar("/api/mapa", "PUT", { entidade: "locais", id, dados: { imagemUrl: nova.url } }),
  );
  await conferir(criarSala, ({ id }) =>
    chamar(`/api/mapa?entidade=locais&id=${id}`, { method: "DELETE" }),
  );
  await conferir(criarSala, async ({ id }) => {
    await gravar("/api/mapa", "PUT", { entidade: "locais", id, dados: { publicado: false } });
    await gravar("/api/mapa", "PUT", { entidade: "locais", id, dados: { imagemUrl: "" } });
  });
  // um canal pode ser apagado, mas o arquivo que ele mostrou fica
  await conferir(
    async (link) =>
      (
        await gravar("/api/conteudo", "POST", {
          tipo: "canais",
          publicado: true,
          dados: { titulo: "Canal", descricao: "D", link },
        })
      ).item,
    ({ id }) => chamar(`/api/conteudo?id=${id}`, { method: "DELETE" }),
  );
});

test("vínculo e exclusão ao mesmo tempo nunca deixam um registro sem arquivo", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { bucket, enviar, publicar, excluir, objetos, reservas, total, gravar } = portal;
  const { head, delete: apagar } = bucket;
  const restaurar = () => Object.assign(bucket, { head, delete: apagar });
  const vinculos = {
    noticia: (url, esperado) => publicar(url, true, {}, esperado),
    evento: (imagemCapaUrl, esperado) =>
      gravar(
        "/api/eventos",
        "POST",
        { dados: { titulo: `Festa ${esperado}`, imagemCapaUrl } },
        esperado,
      ),
    sala: (imagemUrl, esperado) =>
      gravar(
        "/api/mapa",
        "POST",
        { entidade: "locais", dados: { nome: "Sala", tipo: "sala_aula", ala: "Par", imagemUrl } },
        esperado,
      ),
  };
  for (const [nome, vincular] of Object.entries(vinculos)) {
    // a exclusão chega depois da conferência e antes da gravação
    const primeiro = await enviar();
    bucket.head = async (chave) => {
      restaurar();
      const encontrado = await head(chave);
      await excluir(primeiro, 409);
      return encontrado;
    };
    await vincular(primeiro.url, 201);
    assert.ok(objetos.has(primeiro.chave), nome);
    await excluir(primeiro, 409);

    // o vínculo chega depois da conferência dos usos e antes de apagar
    const segundo = await enviar();
    bucket.delete = async (chave) => {
      restaurar();
      await vincular(segundo.url, 400);
      return apagar(chave);
    };
    await excluir(segundo);
    assert.ok(!objetos.has(segundo.chave), nome);
  }

  // uma falha do armazenamento não apaga, não grava e não deixa o arquivo preso
  const arquivo = await enviar();
  bucket.delete = async () => {
    throw new Error("armazenamento fora do ar");
  };
  assert.match((await excluir(arquivo, 503)).erro, /Tente novamente/);
  restaurar();
  const antes = total("conteudos");
  bucket.head = async () => {
    throw new Error("armazenamento fora do ar");
  };
  await publicar(arquivo.url, true, {}, 503);
  restaurar();
  assert.equal(total("conteudos"), antes);
  assert.equal(reservas().length, 0);
  await publicar(arquivo.url);
  assert.ok(objetos.has(arquivo.chave));

  // uma reserva esquecida por uma queda do servidor deixa de valer sozinha
  const preso = await enviar();
  portal.sqlite
    .prepare("INSERT INTO limites_navegador VALUES (?, 'vinculo:antigo', 1, 1, 0)")
    .run(`arquivo:${preso.chave}`);
  await excluir(preso);
});

// deixa outro pedido terminar no meio de um salvamento que já conferiu os arquivos
async function noMeio(bucket, chave, outroPedido, salvar) {
  const { head } = bucket;
  let entrou = 0;
  bucket.head = async (recebida) => {
    const encontrado = await head(recebida);
    if (recebida === chave) {
      bucket.head = head;
      entrou += 1;
      await outroPedido();
    }
    return encontrado;
  };
  await salvar();
  bucket.head = head;
  assert.equal(entrou, 1);
}

// cada caso cria um rascunho com um arquivo e sabe publicar e trocar esse arquivo
function areasComArquivo({ gravar, publicar, editar }) {
  const salvar = (caminho, corpo) => (id, dados) =>
    gravar(caminho, "PUT", { ...corpo, id, dados: { ...dados } });
  const criar = async (caminho, corpo) => (await gravar(caminho, "POST", corpo)).item;
  let numero = 0;
  const evento = { titulo: "Festa" };
  const copa = { nome: "Copa", modalidade: "Futsal" };
  const ata = { titulo: "Reunião", tipo: "interna_gecep", data: `${ano}-04-01` };
  const sala = { nome: "Sala", tipo: "sala_aula", ala: "Par", publicado: false };
  // o endereço público sai do título e não pode se repetir
  const unico = (dados) => {
    numero += 1;
    return dados.nome
      ? { ...dados, nome: `${dados.nome} ${numero}` }
      : { ...dados, titulo: `${dados.titulo} ${numero}` };
  };
  const anexo = (caminho, pai, dadosDoPai) => {
    const mudar = salvar(caminho, { entidade: "documentos" });
    return {
      async criar(arquivoUrl) {
        const { id } = await criar(caminho, {
          dados: { ...unico(dadosDoPai), publicado: true },
        });
        const dados = { titulo: "Anexo", tipo: "anexo", arquivoUrl };
        return (await criar(caminho, { entidade: "documentos", [pai]: id, dados })).id;
      },
      publicar: (id) => mudar(id, { publicado: true }),
      trocar: (id, arquivoUrl) => mudar(id, { arquivoUrl }),
    };
  };
  const capa = (caminho, dados) => {
    const mudar = salvar(caminho, {});
    return {
      criar: async (imagemCapaUrl) =>
        (await criar(caminho, { dados: { ...unico(dados), imagemCapaUrl } })).id,
      publicar: (id) => mudar(id, { publicado: true }),
      trocar: (id, imagemCapaUrl) => mudar(id, { imagemCapaUrl }),
    };
  };
  const mudarSala = salvar("/api/mapa", { entidade: "locais" });
  return {
    noticia: {
      criar: async (url) => (await publicar(url, false)).id,
      publicar: (id, url) => editar(id, url, true),
      trocar: (id, url) => editar(id, url, true),
    },
    evento: capa("/api/eventos", evento),
    interclasses: capa("/api/interclasses", copa),
    "anexo de evento": anexo("/api/eventos", "eventoId", evento),
    "anexo de interclasses": anexo("/api/interclasses", "campeonatoId", copa),
    "anexo de reunião": anexo("/api/reunioes", "reuniaoId", ata),
    sala: {
      criar: async (imagemUrl) =>
        (await criar("/api/mapa", { entidade: "locais", dados: { ...sala, imagemUrl } })).id,
      publicar: (id) => mudarSala(id, { publicado: true }),
      trocar: (id, imagemUrl) => mudarSala(id, { imagemUrl }),
    },
    "sala importada": {
      criar: async (imagemUrl) =>
        (await criar("/api/mapa", { entidade: "locais", dados: { ...sala, imagemUrl } })).id,
      publicar: (id) => mudarSala(id, { publicado: true }),
      trocar: (id, imagemUrl) =>
        gravar(
          "/api/mapa",
          "POST",
          {
            acao: "importar",
            confirmar: true,
            dados: { locais: [{ ...sala, id, imagemUrl }] },
          },
          200,
        ),
    },
  };
}

test("publicar durante a troca do arquivo conserva o que foi ao ar", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { bucket, enviar, excluir, objetos, pedir, reservas } = portal;
  for (const [nome, area] of Object.entries(areasComArquivo(portal))) {
    // a publicação termina depois que a troca já leu o rascunho
    const [antes, depois] = [await enviar(), await enviar()];
    const id = await area.criar(antes.url);
    await noMeio(
      bucket,
      depois.chave,
      async () => {
        await area.publicar(id, antes.url);
        assert.equal((await pedir(antes.url)).status, 200, nome);
      },
      () =>
        // o evento tem versão e recusa a troca de quem abriu a página antes
        nome === "evento"
          ? assert.rejects(area.trocar(id, depois.url), /alterado em outra aba/)
          : area.trocar(id, depois.url),
    );
    const aviso = nome === "evento" ? /ainda é usado/ : /já foi publicado/;
    assert.match((await excluir(antes, 409)).erro, aviso, nome);
    assert.ok(objetos.has(antes.chave), nome);

    // a troca termina antes da publicação e o arquivo antigo nunca foi ao ar
    const [rascunho, publicado] = [await enviar(), await enviar()];
    const outro = await area.criar(rascunho.url);
    await area.trocar(outro, publicado.url);
    await area.publicar(outro, publicado.url);
    await excluir(rascunho);
    await excluir(publicado, 409);
  }
  assert.equal(reservas().length, 0);
});

test("importar o mapa nunca devolve à sala uma foto excluída no meio do pedido", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { d1, bucket, enviar, excluir, gravar, objetos, reservas, sqlite } = portal;
  const { batch } = d1;
  const sala = { nome: "Sala", tipo: "sala_aula", ala: "Par", publicado: false };
  const editar = (id, dados, esperado) =>
    gravar("/api/mapa", "PUT", { entidade: "locais", id, dados }, esperado);
  const importar = (locais, esperado) =>
    gravar("/api/mapa", "POST", { acao: "importar", confirmar: true, dados: { locais } }, esperado);
  const fotoSalva = (id) =>
    sqlite.prepare("SELECT imagem_url u FROM locais_colegio WHERE id = ?").get(id).u;
  // faz outro pedido terminar logo antes de um lote do banco
  const antesDoLote = (trecho, outroPedido) => {
    d1.batch = async (comandos) => {
      if (comandos.some(({ sql }) => sql.includes(trecho))) {
        d1.batch = batch;
        await outroPedido();
      }
      return batch(comandos);
    };
  };
  const salvar = {
    importação: (id, dados, esperado) => importar([{ ...dados, id }], esperado),
    edição: (id, dados, esperado) => editar(id, dados, esperado),
  };
  for (const [nome, repetir] of Object.entries(salvar)) {
    const criar = async () => {
      const arquivo = await enviar();
      const dados = { ...sala, imagemUrl: arquivo.url };
      const { item } = await gravar("/api/mapa", "POST", { entidade: "locais", dados });
      return { arquivo, dados, id: item.id };
    };
    // a foto sai da sala depois da reserva e continua guardada
    const primeira = await criar();
    antesDoLote("JOIN locais_colegio r", async () => {
      await editar(primeira.id, { imagemUrl: "" });
      await excluir(primeira.arquivo, 409);
    });
    await repetir(primeira.id, primeira.dados, 200);
    assert.equal(d1.batch, batch);
    assert.equal(fotoSalva(primeira.id), primeira.arquivo.url, nome);
    assert.ok(objetos.has(primeira.arquivo.chave), nome);

    // a foto sai da sala e é apagada entre a leitura e a reserva
    const segunda = await criar();
    antesDoLote("INSERT INTO limites_navegador", async () => {
      await editar(segunda.id, { imagemUrl: "" });
      await excluir(segunda.arquivo);
    });
    assert.match((await repetir(segunda.id, segunda.dados, 400)).erro, /não foi encontrada/, nome);
    assert.equal(d1.batch, batch);
    assert.equal(fotoSalva(segunda.id), "", nome);

    // a exclusão que já começou também impede manter a foto
    const terceira = await criar();
    const inserir = sqlite.prepare("INSERT INTO limites_navegador VALUES (?, 'exclusao', 1, ?, 0)");
    inserir.run(`arquivo:${terceira.arquivo.chave}`, Math.floor(Date.now() / 1000) + 60);
    await repetir(terceira.id, terceira.dados, 400);
    sqlite.exec("DELETE FROM limites_navegador WHERE acao = 'exclusao'");
    assert.equal(reservas().length, 0, nome);
  }

  // fotos antigas ausentes não impedem a cópia nem contam no limite de arquivos
  const antigas = sqlite.prepare(
    "INSERT INTO locais_colegio (nome, tipo, ala, imagem_url, publicado) VALUES ('Sala antiga', 'sala_aula', 'Par', ?, 0) RETURNING id",
  );
  const locais = Array.from({ length: 501 }, (_, indice) => {
    const imagemUrl = `/api/arquivos/antiga-${indice}.png`;
    return { ...sala, id: antigas.get(imagemUrl).id, imagemUrl };
  });
  const { head } = bucket;
  let consultas = 0;
  bucket.head = (chave) => {
    consultas += 1;
    return head(chave);
  };
  await importar(locais, 200);
  assert.equal(consultas, 0);
  assert.equal(fotoSalva(locais[500].id), locais[500].imagemUrl);
  assert.equal(reservas().length, 0);
});

test("a edição parcial da sala não grava uma foto que o pedido não reservou", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { d1, enviar, excluir, gravar, objetos, reservas, sqlite } = portal;
  const { prepare } = d1;
  const sala = { nome: "Sala", tipo: "sala_aula", ala: "Par", publicado: false };
  const editar = (id, dados, esperado) =>
    gravar("/api/mapa", "PUT", { entidade: "locais", id, dados }, esperado);
  const criar = async (imagemUrl) => {
    const corpo = { entidade: "locais", dados: { ...sala, imagemUrl } };
    return (await gravar("/api/mapa", "POST", corpo)).item.id;
  };
  const salva = (id) => ({
    ...sqlite.prepare("SELECT imagem_url foto, andar FROM locais_colegio WHERE id = ?").get(id),
  });
  // muda a sala depois da última conferência das fotos e antes de completar os campos
  const antesDeCompletar = (conferencias, outroPedido) => {
    let leituras = 0;
    d1.prepare = (sql, ...resto) => {
      const comando = prepare(sql, ...resto);
      if (sql !== "SELECT * FROM locais_colegio") return comando;
      const { all } = comando;
      comando.all = async () => {
        const resultado = await all.call(comando);
        leituras += 1;
        if (leituras === conferencias) {
          d1.prepare = prepare;
          await outroPedido();
        }
        return resultado;
      };
      return comando;
    };
  };
  for (const inicial of [(await enviar()).url, ""]) {
    const id = await criar(inicial);
    const nova = await enviar();
    // sem foto não há reserva e a conferência acontece uma vez só
    antesDeCompletar(inicial ? 2 : 1, () =>
      gravar(
        "/api/mapa",
        "POST",
        {
          acao: "importar",
          confirmar: true,
          dados: { locais: [{ ...sala, id, imagemUrl: nova.url }] },
        },
        200,
      ),
    );
    const { erro } = await editar(id, { andar: "2º" }, 409);
    assert.match(erro, /As fotos das salas mudaram agora/);
    assert.equal(d1.prepare, prepare);
    assert.deepEqual(salva(id), { foto: nova.url, andar: "" });
    assert.equal(reservas().length, 0);
    // sem disputa a mesma edição é aceita e conserva a foto
    await editar(id, { andar: "2º" }, 200);
    assert.deepEqual(salva(id), { foto: nova.url, andar: "2º" });
    await editar(id, { imagemUrl: "" }, 200);
    await excluir(nova);
  }
  // a foto antiga ausente e a sala sem foto continuam aceitando a edição parcial
  const antiga = await enviar();
  for (const id of [await criar(antiga.url), await criar("")]) {
    objetos.delete(antiga.chave);
    await editar(id, { andar: "3º" }, 200);
    assert.equal(salva(id).andar, "3º");
  }
});

test("só o endereço do próprio portal guarda o arquivo como já publicado", async (t) => {
  const oficial = "https://portal.example.org:2443";
  const portal = await abrirBiblioteca(t, { ENDERECO_PORTAL: oficial });
  const { enviar, excluir, sqlite, editar } = portal;
  const marcas = () =>
    sqlite
      .prepare("SELECT COUNT(*) n FROM cargas_iniciais WHERE chave LIKE 'arquivo-publicado:%'")
      .get().n;
  const areas = areasComArquivo(portal);
  const trocar = async (area, endereco) => {
    const id = await area.criar(endereco);
    await area.publicar(id, endereco);
    await area.trocar(id, (await enviar()).url);
  };
  for (const [nome, area] of Object.entries(areas)) {
    for (const fora of [
      "https://example.com",
      "http://localhost.example.com",
      "https://portal.example.org",
      "https://portal.example.org.example.com:2443",
      "https://example.com/?volta=",
      "https://example.com/http://localhost",
    ]) {
      const arquivo = await enviar();
      const antes = marcas();
      await trocar(area, fora + arquivo.url);
      assert.equal(marcas(), antes, `${nome} ${fora}`);
      await excluir(arquivo);
    }
    for (const base of ["", "http://localhost", oficial, "HTTPS://PORTAL.example.org:2443"]) {
      const arquivo = await enviar();
      await trocar(area, base + arquivo.url);
      assert.match((await excluir(arquivo, 409)).erro, /já foi publicado/, `${nome} ${base}`);
    }
  }
  // registros antigos podem guardar outras grafias do mesmo endereço
  for (const base of ["//localhost", "HTTP://LOCALHOST", "https://Portal.Example.org:2443"]) {
    const arquivo = await enviar();
    const { lastInsertRowid } = sqlite
      .prepare(
        "INSERT INTO conteudos (tipo, titulo, dados_json, publicado) VALUES ('noticias', 'Antiga', ?, 1)",
      )
      .run(JSON.stringify(portal.noticia(` ${base}${arquivo.url}`)));
    await editar(Number(lastInsertRowid), "", true);
    assert.match((await excluir(arquivo, 409)).erro, /já foi publicado/, base);
  }
});

test("a conferência de um arquivo de 10 MB é rápida mesmo com conteúdo repetido", () => {
  const tamanho = 10 * 1024 * 1024;
  const encher = (inicio, parte) =>
    new Uint8Array(Buffer.concat([inicio, Buffer.alloc(tamanho - inicio.length, parte)]));
  const riff = Buffer.from("RIFF\0\0\0\0WEBP");
  riff.writeUInt32LE(tamanho - 8, 4);
  const docx = documento("docx");
  const casos = [
    ["sem-final.pdf", encher(Buffer.from("%PDF-1.7\n"), "startxref ")],
    ["final-antes.pdf", encher(pdfCompleto(), "\n% startxref ")],
    ["uma-letra.pdf", encher(Buffer.from("%PDF-1.7\n"), "s")],
    ["linhas.pdf", encher(pdfCompleto(), "\n1\n0\n\n\n")],
    ["uma-letra.docx", encher(docx.subarray(0, 4), "P")],
    ["quase-final.docx", encher(docx, Buffer.from([80, 75, 5, 7]))],
    ["blocos.png", encher(logo.subarray(0, 33), Buffer.alloc(12))],
    ["blocos.webp", encher(riff, Buffer.alloc(1))],
    ["marcas.jpg", encher(Buffer.from([255, 216, 255]), Buffer.from([224, 0, 2, 255]))],
  ];
  for (const [nome, bytes] of casos) {
    // o tempo de processador não conta a espera quando o computador está ocupado
    const tempos = [1, 2, 3].map(() => {
      const inicio = process.cpuUsage();
      try {
        tipoArquivoValido(nome, "", bytes);
      } catch (erro) {
        assert.match(erro.message, /incompleto|conteúdo/, nome);
      }
      const { user, system } = process.cpuUsage(inicio);
      return (user + system) / 1000;
    });
    assert.ok(Math.min(...tempos) < 200, `${nome}: ${Math.min(...tempos).toFixed(0)} ms`);
  }
});

test("o registro publicado apagado conserva o arquivo que ganhou no meio do pedido", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { gravar, enviar, excluir, chamar, sqlite } = portal;
  const [antigo, novo] = [await enviar(), await enviar()];
  const canal = (link) => ({ titulo: "Canal", descricao: "D", link });
  const { item } = await gravar("/api/conteudo", "POST", {
    tipo: "canais",
    publicado: false,
    dados: canal(antigo.url),
  });
  // o banco troca e publica o arquivo logo antes de apagar, depois de qualquer leitura
  const preparar = portal.d1.prepare;
  portal.d1.prepare = (sql, ...resto) => {
    if (/^DELETE FROM conteudos/.test(sql.trim())) {
      portal.d1.prepare = preparar;
      sqlite
        .prepare("UPDATE conteudos SET publicado = 1, dados_json = ? WHERE id = ?")
        .run(JSON.stringify(canal(novo.url)), item.id);
    }
    return preparar(sql, ...resto);
  };
  await chamar(`/api/conteudo?id=${item.id}`, { method: "DELETE" });
  assert.match((await excluir(novo, 409)).erro, /já foi publicado/);
  await excluir(antigo);
});

test("uma falha ao guardar o histórico desfaz a troca e solta a reserva", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { enviar, excluir, pedir, reservas, sqlite } = portal;
  for (const [nome, area] of Object.entries(areasComArquivo(portal))) {
    const [antes, depois] = [await enviar(), await enviar()];
    const id = await area.criar(antes.url);
    await area.publicar(id, antes.url);
    sqlite.exec(`CREATE TRIGGER falhar_marca BEFORE INSERT ON cargas_iniciais
      WHEN NEW.chave LIKE 'arquivo-publicado:%' BEGIN SELECT RAISE(ABORT, 'falha do teste'); END`);
    await assert.rejects(area.trocar(id, depois.url), nome);
    sqlite.exec("DROP TRIGGER falhar_marca");
    assert.equal(reservas().length, 0, nome);
    assert.equal((await pedir(antes.url)).status, 200, nome);
    await excluir(depois);
  }
});

test("o endereço completo do portal passa pela mesma conferência do curto", async (t) => {
  const oficial = "https://portal.example.org";
  const portal = await abrirBiblioteca(t, { ENDERECO_PORTAL: oficial });
  const { bucket, enviar, excluir, gravar, publicar, editar, objetos, abrirConta, sqlite } = portal;
  const { delete: apagar } = bucket;
  const areas = areasComArquivo(portal);
  for (const base of ["http://localhost", oficial, oficial.toUpperCase().replace("HTTPS", "https")])
    for (const [nome, area] of Object.entries(areas)) {
      const rotulo = `${nome} ${base}`;
      await assert.rejects(
        area.criar(`${base}/api/arquivos/nao-existe.png`),
        /não foi encontrad/,
        rotulo,
      );
      // a exclusão começou primeiro e o vínculo é recusado
      const primeiro = await enviar();
      bucket.delete = async (chave) => {
        bucket.delete = apagar;
        await assert.rejects(area.criar(base + primeiro.url), /não foi encontrad/, rotulo);
        return apagar(chave);
      };
      await excluir(primeiro);
      // o vínculo chegou primeiro e o arquivo fica
      const segundo = await enviar();
      await noMeio(
        bucket,
        segundo.chave,
        () => excluir(segundo, 409),
        () => area.criar(base + segundo.url),
      );
      await excluir(segundo, 409);
      assert.ok(objetos.has(segundo.chave), rotulo);
    }
  // o valor fica como foi escrito e trocar a grafia conserva o que já foi publicado
  const arquivo = await enviar();
  const item = await publicar(`${oficial}${arquivo.url}`);
  assert.equal(
    sqlite
      .prepare("SELECT json_extract(dados_json, '$.imagemUrl') u FROM conteudos WHERE id = ?")
      .get(item.id).u,
    oficial + arquivo.url,
  );
  await editar(item.id, "", true);
  assert.match((await excluir(arquivo, 409)).erro, /já foi publicado/);
  // o arquivo privado de outra área continua protegido
  const social = { jar: await abrirConta("social", ["noticias", "arquivos"]) };
  await publicar(oficial + (await enviar()).url, false, {}, 400, social);
  // outro site com o mesmo caminho é um link comum
  for (const fora of ["https://example.com", "https://portal.example.org.example.com"]) {
    const imagemCapaUrl = `${fora}/api/arquivos/nao-existe.png`;
    await publicar(imagemCapaUrl);
    await gravar("/api/eventos", "POST", { dados: { titulo: `Link de ${fora}`, imagemCapaUrl } });
  }
});

test("a foto pública abre mesmo quando o registro guarda as barras escapadas", async (t) => {
  const { enviar, sqlite, pedir, excluir } = await abrirBiblioteca(t);
  const inserir = sqlite.prepare(
    "INSERT INTO conteudos (tipo, titulo, dados_json, publicado) VALUES (?, 'Antigo', ?, 1)",
  );
  const casos = [
    ["noticias", (url) => ({ imagemUrl: url })],
    ["chapas", (url) => ({ ano, fotos: [{ url, descricao: "Foto" }] })],
    ["movimentos", (url) => ({ data: `${ano - 1}-05-10`, comprovanteUrl: url })],
  ];
  for (const [tipo, dados] of casos)
    for (const escapar of ["\\/", "\\u002f", "\\u002F"]) {
      const arquivo = await enviar();
      inserir.run(tipo, JSON.stringify(dados(arquivo.url)).replaceAll("/", escapar));
      assert.equal((await pedir(arquivo.url)).status, 200, `${tipo} ${escapar}`);
      await excluir(arquivo, 409);
    }
});

test("reativar um registro com arquivo ausente é recusado sem gravar nada", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { gravar, enviar, chamar, objetos, sqlite } = portal;
  const criar = async (caminho, corpo) => (await gravar(caminho, "POST", corpo)).item;
  const estado = (tabela, id) => sqlite.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).get(id);
  const conferir = async (caminho, tabela, corpo, dados) => {
    const antes = estado(tabela, corpo.id);
    assert.match(
      (await gravar(caminho, "PUT", { ...corpo, dados }, 400)).erro,
      /não foi encontrado/,
    );
    assert.deepEqual(estado(tabela, corpo.id), antes);
  };
  for (const [caminho, tabela, pai, base] of [
    ["/api/eventos", "documentos_eventos", "eventoId", { titulo: "Festa" }],
    [
      "/api/interclasses",
      "documentos_campeonato",
      "campeonatoId",
      { nome: "Copa", modalidade: "F" },
    ],
    [
      "/api/reunioes",
      "documentos_reuniao",
      "reuniaoId",
      { titulo: "Ata", tipo: "interna_gecep", data: `${ano}-04-01` },
    ],
  ]) {
    const arquivo = await enviar();
    const { id: idPai } = await criar(caminho, { dados: { ...base, publicado: true } });
    const dados = { titulo: "Anexo", arquivoUrl: arquivo.url, publicado: true };
    const { id } = await criar(caminho, { entidade: "documentos", [pai]: idPai, dados });
    await chamar(`${caminho}?entidade=documentos&id=${id}`, { method: "DELETE" });
    objetos.delete(arquivo.chave);
    const corpo = { entidade: "documentos", id };
    await conferir(caminho, tabela, corpo, { ativo: true, publicado: true });
    await conferir(caminho, tabela, corpo, { ativo: true });
    // corrigir o anexo sem voltar a mostrá-lo continua aceito
    await gravar(caminho, "PUT", { ...corpo, dados: { titulo: "Corrigido" } });
  }
  for (const [caminho, tabela, base] of [
    ["/api/eventos", "eventos_internos", { titulo: "Festa inativa" }],
    ["/api/interclasses", "campeonatos", { nome: "Copa inativa", modalidade: "Futsal" }],
  ]) {
    const arquivo = await enviar();
    const { id } = await criar(caminho, { dados: { ...base, imagemCapaUrl: arquivo.url } });
    sqlite.prepare(`UPDATE ${tabela} SET publicado = 1, ativo = 0 WHERE id = ?`).run(id);
    objetos.delete(arquivo.chave);
    await conferir(caminho, tabela, { id }, { ativo: true });
  }
});

test("um endereço de arquivo em texto livre não impede o salvamento", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { gravar, publicar, enviar, abrirConta, excluir, bucket } = portal;
  const endereco = "/api/arquivos/antigo-que-sumiu.pdf";
  const { item } = await gravar("/api/eventos", "POST", {
    dados: { titulo: "Evento", descricao: endereco, observacoesInternas: "/api/arquivos/%zz" },
  });
  await gravar("/api/eventos", "PUT", { id: item.id, dados: { descricao: endereco } });
  await publicar("", true, { resumo: endereco, texto: endereco });
  await gravar("/api/mapa", "POST", {
    entidade: "locais",
    dados: { nome: "Sala", tipo: "sala_aula", ala: "Par", descricao: endereco },
  });
  // os campos de arquivo e de link continuam conferidos
  for (const dados of [{ linkExterno: endereco }, { imagem: endereco }, { imagens: [endereco] }])
    await gravar("/api/eventos", "POST", { dados: { titulo: "Evento", ...dados } }, 400);
  await publicar("", true, { link: endereco }, 400);
  // o arquivo privado de outra área continua protegido em qualquer campo
  const privado = await enviar();
  const social = { jar: await abrirConta("social", ["noticias", "eventos", "arquivos"]) };
  await gravar(
    "/api/eventos",
    "POST",
    { dados: { titulo: "E", descricao: privado.url } },
    403,
    social,
  );
  // citado no texto, o arquivo também não é excluído durante o salvamento
  const citado = await enviar();
  await noMeio(
    bucket,
    citado.chave,
    () => excluir(citado, 409),
    () => publicar("", true, { resumo: citado.url }),
  );
});

test("um pedido aceita até 500 arquivos diferentes", async (t) => {
  const { gravar, bucket, objetos, enviar, reservas } = await abrirBiblioteca(t);
  const modelo = objetos.get((await enviar()).chave);
  const enderecos = Array.from({ length: 501 }, (_, indice) => {
    objetos.set(`foto-${indice}.png`, modelo);
    return `/api/arquivos/foto-${indice}.png`;
  });
  const { head } = bucket;
  let consultas = 0;
  bucket.head = (chave) => {
    consultas += 1;
    return head(chave);
  };
  const enviarCom = (extras, esperado) =>
    gravar("/api/eventos", "POST", { dados: { titulo: "Evento", extras } }, esperado);
  assert.match((await enviarCom(enderecos, 400)).erro, /500 arquivos/);
  assert.equal(consultas, 0);
  assert.equal(reservas().length, 0);
  await enviarCom([...enderecos.slice(1), ...enderecos.slice(1)], 201);
  assert.equal(consultas, 500);
});

test("uma falha depois de salvar não acusa erro em um evento já publicado", async (t) => {
  const { bucket, enviar, gravar, total } = await abrirBiblioteca(t);
  const arquivo = await enviar();
  bucket.put = async () => {
    throw new Error("armazenamento fora do ar");
  };
  await gravar("/api/eventos", "POST", {
    dados: { titulo: "Festa", imagemCapaUrl: arquivo.url, publicado: true },
  });
  assert.equal(total("eventos_internos"), 1);
});

test("arquivos inteiros são aceitos e os cortados ou trocados são recusados", () => {
  const conferir = (nome, bytes) => tipoArquivoValido(nome, "", new Uint8Array(bytes));
  const extras = Buffer.from("\r\n\0\0 sobra do programa que enviou");
  const inteiros = {
    "logo.png": logo,
    "logo-com-sobra.png": Buffer.concat([logo, extras]),
    "foto.jpg": foto,
    "foto-com-sobra.jpeg": Buffer.concat([foto, extras]),
    "logo.webp": webp,
    "atual.pdf": pdfCompleto({ versao: "1.7" }),
    "antigo.pdf": pdfCompleto({ versao: "1.2", linha: "\r" }),
    "com-sobra.pdf": Buffer.concat([pdfCompleto(), extras, Buffer.alloc(5000)]),
    "revisado.pdf": Buffer.concat([pdfCompleto(), pdfCompleto()]),
    ...Object.fromEntries(
      ["docx", "xlsx", "pptx", "odt", "ods", "odp"].map((tipo) => [`a.${tipo}`, documento(tipo)]),
    ),
    "tamanho-depois.docx": documento("docx", { depois: true }),
    "campos-longos.xlsx": documento("xlsx", { zip64: true }),
    "pela-web.docx": documento("docx", { principal: "word/document2.xml" }),
    "tipo-compactado.odt": documento("odt", { compactado: true }),
    "com-sobra.pptx": Buffer.concat([documento("pptx"), extras]),
  };
  for (const [nome, bytes] of Object.entries(inteiros)) assert.ok(conferir(nome, bytes), nome);
  for (const nome of [
    "logo.png",
    "foto.jpg",
    "logo.webp",
    "atual.pdf",
    "antigo.pdf",
    "a.docx",
    "a.xlsx",
    "a.pptx",
    "a.odt",
  ])
    for (const parte of [0.1, 0.5, 0.9, 0.99])
      assert.throws(
        () => conferir(nome, inteiros[nome].subarray(0, Math.floor(inteiros[nome].length * parte))),
        /incompleto ou danificado|conteúdo/,
        `${nome} ${parte}`,
      );
  // um comentário depois do fim não muda o documento
  for (const comentario of [
    "% nota sobre obj e endstream",
    "ver o startxref do obj 1",
    "% 1 0 obj",
    "% página 1\n0 obj",
    "% startxref\n".repeat(5),
    "% startxref\n".repeat(900),
  ])
    assert.ok(
      conferir("nota.pdf", Buffer.concat([pdfCompleto(), Buffer.from(`\n${comentario}\n`)])),
    );
  // uma revisão cortada não pode passar pelo final da versão anterior
  const revisao = Buffer.concat([
    pdfCompleto(),
    pdfCompleto({ conteudo: "a".repeat(500) }).subarray(9, 400),
  ]);
  assert.throws(() => conferir("revisao.pdf", revisao), /incompleto/);
  // os números do objeto podem ficar em linhas separadas da palavra
  const separar = (pdf, vao) =>
    Buffer.from(pdf.toString("latin1").replace(/(\d) 0 obj/g, vao), "latin1");
  for (const vao of ["$1\n0 obj", "$1 0\nobj", "$1\r\n0\r\nobj", "$1\f\0 0\t\r\n obj"]) {
    const atualizacao = separar(pdfCompleto({ conteudo: "a".repeat(500) }), vao).subarray(9);
    const inteiro = Buffer.concat([pdfCompleto(), atualizacao]);
    assert.ok(conferir("separado.pdf", inteiro), vao);
    for (const corte of [30, 400])
      assert.throws(
        () => conferir("separado.pdf", inteiro.subarray(0, pdfCompleto().length + corte)),
        /incompleto/,
        `${JSON.stringify(vao)} ${corte}`,
      );
  }
  assert.throws(() => conferir("a.xlsx", inteiros["a.docx"]), /conteúdo/);
  assert.throws(() => conferir("a.odt", documento("ods")), /conteúdo/);
  assert.throws(() => conferir("a.docx", zip([["foto.txt", "oi"]])), /conteúdo/);
  const enorme = documento("docx", { declarado: { "word/document.xml": 3_000_000_000 } });
  assert.throws(() => conferir("a.docx", enorme), /grande demais/);
  const muitas = zip([
    ["[Content_Types].xml", "x"],
    ["word/document.xml", "x"],
    ...Array.from({ length: 10_001 }, (_, i) => [`word/${i}`, "", true]),
  ]);
  assert.throws(() => conferir("a.docx", muitas), /grande demais/);
});

test("o nome do arquivo chega inteiro ao navegador", async (t) => {
  const { enviar, chamar, objetos } = await abrirBiblioteca(t);
  const nomes = [
    "ata d'água (versão 2) *final*.txt",
    "reunião 📷 çãõ.txt",
    'relatório "anual" 100%.txt',
    `${"é".repeat(250)}.txt`,
  ];
  for (const nome of nomes) {
    const arquivo = await enviar(nome, "texto", "text/plain");
    // o formulário troca só as aspas, como o navegador faz
    const { nomeOriginal } = objetos.get(arquivo.chave).customMetadata;
    const cabecalho = (await chamar(arquivo.url)).headers.get("content-disposition");
    const [, valor] = cabecalho.match(/^attachment; filename\*=UTF-8''([\w.%!#$&+^`|~-]+)$/);
    assert.equal(decodeURIComponent(valor), nomeOriginal);
    assert.equal(nomeOriginal, nome);
  }
  const { nome } = await enviar(`${"📷".repeat(400)}.txt`, "texto", "text/plain");
  assert.match(nome, /^(📷)+\.txt$/u);
  assert.ok(nome.length <= 255);
});

test("cada acesso guarda até 500 MB por dia no horário do Paraná", async (t) => {
  const portal = await abrirBiblioteca(t);
  const { bucket, sqlite, cookies, chamar, objetos, abrirConta } = portal;
  const mega = 1024 * 1024;
  const outra = await abrirConta("social", ["arquivos"]);
  const enviar = (esperado = 201, tamanho = 10 * mega, jar = cookies) =>
    portal.enviar("grande.txt", "a".repeat(tamanho), "text/plain", { esperado, jar });
  const linhas = () =>
    sqlite.prepare("SELECT * FROM limites_navegador WHERE navegador LIKE 'acesso:%'").all();
  const usar = (bytes) =>
    sqlite
      .prepare("UPDATE limites_navegador SET tentativas = ? WHERE navegador LIKE 'acesso:%'")
      .run(bytes);
  // 23h do dia 10 no Paraná, já dia 11 em utc
  await comRelogio(`${ano}-05-11T02:00:00Z`, async () => {
    const jar = await entrarNoTeste(chamar, "admin", portal.senhaAdmin, true);
    for (const [nome, valor] of jar) cookies.set(nome, valor);
    await enviar(201, 1000);
    assert.equal(linhas().length, 1);
    assert.match(linhas()[0].navegador, /^acesso:\d+$/);
    assert.equal(linhas()[0].tentativas, 1000);
    // o que foi recusado ou falhou não conta
    await enviar(400, 0);
    await portal.enviar("falsa.png", "texto", "image/png", { esperado: 400 });
    const { put } = bucket;
    bucket.put = async () => {
      throw new Error("armazenamento fora do ar");
    };
    assert.match((await enviar(503, 1000)).erro, /confira a biblioteca antes de enviar de novo/i);
    bucket.put = put;
    assert.equal(linhas()[0].tentativas, 1000);
    // três envios juntos disputam o espaço de um só
    usar(485 * mega);
    const antes = objetos.size;
    const arquivo = () => {
      const formulario = new FormData();
      formulario.set("arquivo", new File(["a".repeat(10 * mega)], "g.txt", { type: "text/plain" }));
      return formulario;
    };
    const cookie = [...cookies].map((par) => par.join("=")).join("; ");
    const respostas = await Promise.all(
      [1, 2, 3].map(() =>
        portal.responder(
          new Request("http://localhost/api/arquivos", {
            method: "POST",
            headers: { cookie, origin: "http://localhost" },
            body: arquivo(),
          }),
        ),
      ),
    );
    assert.deepEqual(respostas.map((item) => item.status).sort(), [201, 429, 429]);
    const recusa = await respostas.find((item) => item.status === 429).json();
    assert.match(recusa.erro, /500 MB/);
    assert.equal(objetos.size, antes + 1);
    // o espaço que sobrou ainda aceita um arquivo menor e a outra conta segue livre
    await enviar(201, 5 * mega);
    await enviar(429, 1);
  });
  await comRelogio(`${ano}-05-11T02:59:00Z`, () => enviar(429, 1, cookies));
  await comRelogio(`${ano}-05-11T03:01:00Z`, () => enviar(201, 1, cookies));
  await enviar(201, 1, outra);
  // a limpeza diária tira só a contagem vencida e conserva as outras contas da tabela
  const ultimo = Math.max(Date.now(), Date.parse(`${ano}-05-11T03:01:00Z`));
  const dias = (total) => ultimo + total * 24 * 60 * 60 * 1000;
  sqlite
    .prepare("INSERT INTO limites_navegador VALUES ('conta:teste', 'login', 3, ?, 0)")
    .run(Math.floor(dias(10) / 1000));
  await comRelogio(new Date(dias(3)).toISOString(), () => chamar("/", { jar: new Map() }));
  assert.equal(linhas().length, 0);
  assert.equal(
    sqlite
      .prepare("SELECT tentativas t FROM limites_navegador WHERE navegador = 'conta:teste'")
      .get().t,
    3,
  );
});

// imita só o que a redução usa do navegador
async function comNavegador({ largura = 4000, altura = 3000, saida = {}, falha = false }, tarefa) {
  const chamadas = { desenhos: [], liberados: 0 };
  const originais = { Image: globalThis.Image, document: globalThis.document };
  const { createObjectURL, revokeObjectURL } = URL;
  globalThis.Image = class {
    naturalWidth = largura;
    naturalHeight = altura;
    async decode() {
      if (falha) throw new Error("imagem ilegível");
    }
  };
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        drawImage: (_, x, y, l, a) => chamadas.desenhos.push([x, y, l, a]),
      }),
      toBlob(entregar, tipo) {
        const { tamanho = 100, tipo: gerado = tipo, vazio = false } = saida;
        entregar(vazio ? null : new Blob([new Uint8Array(tamanho)], { type: gerado }));
      },
    }),
  };
  URL.createObjectURL = () => "blob:teste";
  URL.revokeObjectURL = () => (chamadas.liberados += 1);
  try {
    return { resultado: await tarefa(), chamadas };
  } finally {
    Object.assign(globalThis, originais);
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  }
}

test("a foto é reduzida antes do envio e o original vai quando não compensa", async () => {
  const jpeg = new File([foto], "Férias.na.praia.JPG", { type: "image/jpeg" });
  const png = new File([logo], "logo.png", { type: "image/png" });
  const reduzir = (arquivo, opcoes = {}) => comNavegador(opcoes, () => reduzirImagem(arquivo));

  const deitada = await reduzir(jpeg);
  assert.equal(deitada.resultado.name, "Férias.na.praia.webp");
  assert.equal(deitada.resultado.type, "image/webp");
  assert.deepEqual(deitada.chamadas.desenhos, [[0, 0, 1600, 1200]]);
  assert.equal(deitada.chamadas.liberados, 1);
  const emPe = await reduzir(jpeg, { largura: 3000, altura: 4000 });
  assert.deepEqual(emPe.chamadas.desenhos, [[0, 0, 1200, 1600]]);
  const pequena = await reduzir(png, { largura: 300, altura: 200 });
  assert.deepEqual(pequena.chamadas.desenhos, [[0, 0, 300, 200]]);
  const faixa = await reduzir(png, { largura: 8000, altura: 2 });
  assert.deepEqual(faixa.chamadas.desenhos, [[0, 0, 1600, 1]]);

  for (const opcoes of [
    { saida: { tamanho: foto.length } },
    { saida: { tipo: "image/png" } },
    { saida: { vazio: true } },
    { falha: true },
    { largura: 0, altura: 0 },
  ]) {
    const { resultado, chamadas } = await reduzir(jpeg, opcoes);
    assert.equal(resultado, jpeg);
    assert.equal(chamadas.liberados, 1);
  }
  // uma imagem cortada segue como veio para o servidor explicar o problema
  const animada = Buffer.concat([
    webp.subarray(0, 12),
    Buffer.from("ANIM\x06\0\0\0\0\0\0\0\0\0", "latin1"),
    webp.subarray(12),
  ]);
  animada.writeUInt32LE(animada.length - 8, 4);
  const movimento = Buffer.concat([
    logo.subarray(0, 33),
    Buffer.from("\0\0\0\x08acTL\0\0\0\x02\0\0\0\0\0\0\0\0", "latin1"),
    logo.subarray(33),
  ]);
  for (const arquivo of [
    new File([foto.subarray(0, 5000)], "cortada.jpg", { type: "image/jpeg" }),
    new File([animada], "animada.webp", { type: "image/webp" }),
    new File([movimento], "animada.png", { type: "image/png" }),
    new File([pdfCompleto()], "ata.pdf", { type: "application/pdf" }),
    new File([documento("docx")], "ata.docx"),
    new File(["a,b"], "dados.csv", { type: "text/csv" }),
  ]) {
    const { resultado, chamadas } = await reduzir(arquivo);
    assert.equal(resultado, arquivo, arquivo.name);
    assert.equal(chamadas.desenhos.length, 0);
  }
  // o webp que já está no tamanho certo não perde qualidade outra vez
  const pronto = new File([webp], "pronto.webp", { type: "image/webp" });
  assert.equal((await reduzir(pronto, { largura: 1600, altura: 900 })).resultado, pronto);
  assert.equal(
    (await reduzir(pronto, { largura: 1601, altura: 900 })).resultado.name,
    "pronto.webp",
  );
});
