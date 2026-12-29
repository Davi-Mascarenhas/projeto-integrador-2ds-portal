// confere se a área verificada é sempre a do registro que será lido ou gravado
import test from "node:test";
import assert from "node:assert/strict";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { dataDoPortal } from "../app/conteudo/periodos.ts";

const json = async (resposta) => (await resposta).json();
const segredo = "Anotação reservada da outra área";
const recursos = [
  {
    api: "/api/eventos",
    tabela: "eventos_internos",
    campoPai: "eventoId",
    outroPai: "reuniaoId",
    prefixo: "evento-",
    pagina: "/eventos/internos",
    dados: { dataInicial: dataDoPortal() },
    subitens: { documentos: "documentos_eventos" },
  },
  {
    api: "/api/reunioes",
    tabela: "reunioes",
    campoPai: "reuniaoId",
    outroPai: "eventoId",
    prefixo: "reuniao-",
    pagina: "/eventos/reunioes",
    dados: { tipo: "representantes", data: dataDoPortal() },
    subitens: {
      documentos: "documentos_reuniao",
      itens: "itens_reuniao",
      votacoes: "votacoes_reuniao",
      presencas: "presencas_reuniao",
    },
  },
];
const dadosDoSubitem = {
  documentos: { titulo: "Anexo", tipo: "documento", linkExterno: "https://example.org/a.pdf" },
  itens: { tipo: "pauta", titulo: "Item", conteudo: "Texto do item" },
  votacoes: { titulo: "Votação", opcoes: [{ texto: "Sim" }, { texto: "Não" }] },
  presencas: { nome: "Presença do teste", publicado: false },
};

// abre o portal com um registro da área social e outro da área eleitoral
async function preparar(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, sqlite, senhaAdmin } = portal;
  const conta = await json(
    chamar("/api/acessos", {
      method: "POST",
      esperado: 201,
      corpo: {
        cargo: "coe-presidente",
        nome: "Pessoa do teste",
        login: "eleitoral",
        senhaAtual: senhaAdmin,
        confirmado: true,
      },
    }),
  );
  const jar = await entrarNoTeste(chamar, conta.login, conta.senha);
  const criar = async (recurso, dados, sessao) =>
    (
      await json(
        chamar(recurso.api, {
          method: "POST",
          esperado: 201,
          corpo: { dados: { ...recurso.dados, ...dados } },
          ...(sessao ? { jar: sessao } : {}),
        }),
      )
    ).item;
  const registros = {};
  for (const recurso of recursos) {
    // afasta os números para o registro alheio não coincidir com o próprio por acaso
    for (let i = 0; i < 5; i++) await criar(recurso, { titulo: `Cadastro anterior ${i}` });
    registros[recurso.api] = {
      alheio: await criar(recurso, {
        titulo: "Registro da área social",
        observacoesInternas: segredo,
        areaResponsavel: "social",
      }),
      proprio: await criar(recurso, { titulo: "Registro eleitoral" }, jar),
    };
  }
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
    JSON.stringify(tabelas.map(ler));
  // a recusa só vale se nenhuma linha do banco mudar
  async function recusar(caminho, opcoes, esperado) {
    const antes = fotografar();
    const texto = await (await chamar(caminho, { jar, ...opcoes, esperado })).text();
    assert.ok(!texto.includes(segredo));
    assert.equal(fotografar(), antes, `${opcoes.method} ${caminho} alterou o banco`);
  }
  async function criarSubitem(recurso, entidade, pai, sessao) {
    const resposta = await chamar(recurso.api, {
      method: "POST",
      esperado: 201,
      corpo: { entidade, [recurso.campoPai]: pai, dados: dadosDoSubitem[entidade] },
      ...(sessao ? { jar: sessao } : {}),
    });
    return (await resposta.json()).item;
  }
  // deixa um subitem próprio com o mesmo número do registro da outra área
  async function subitemComNumero(recurso, entidade) {
    const { alheio, proprio } = registros[recurso.api];
    const { id } = await criarSubitem(recurso, entidade, proprio.id, jar);
    sqlite
      .prepare(`UPDATE ${recurso.subitens[entidade]} SET id = ? WHERE id = ?`)
      .run(alheio.id, id);
    return alheio.id;
  }
  return { ...portal, jar, registros, criar, recusar, criarSubitem, subitemComNumero, fotografar };
}

test("a entidade no endereço não troca o registro conferido na edição", async (t) => {
  const { registros, recusar, subitemComNumero, cookies } = await preparar(t);
  for (const recurso of recursos) {
    const { alheio, proprio } = registros[recurso.api];
    for (const entidade of Object.keys(recurso.subitens)) {
      await subitemComNumero(recurso, entidade);
      const caminho = `${recurso.api}?entidade=${entidade}`;
      const corpo = { id: alheio.id, dados: { titulo: "Registro tomado" } };
      await recusar(recurso.api, { method: "PUT", corpo }, 403);
      await recusar(caminho, { method: "PUT", corpo }, 400);
      await recusar(caminho, { method: "PUT", corpo, jar: cookies }, 400);
      await recusar(
        caminho,
        {
          method: "POST",
          corpo: { [recurso.campoPai]: proprio.id, dados: { ...recurso.dados, titulo: "Novo" } },
        },
        400,
      );
    }
    // o número no endereço também não substitui o que falta no corpo
    await recusar(
      `${recurso.api}?id=${proprio.id}`,
      { method: "PUT", corpo: { dados: { titulo: "Sem número" } } },
      403,
    );
  }
});

test("uma ação em massa não aceita a entidade de um subitem", async (t) => {
  const { chamar, registros, recusar, criar, criarSubitem, subitemComNumero, cookies } =
    await preparar(t);
  const reunioes = recursos[1];
  const { alheio } = registros[reunioes.api];
  const presenca = await criarSubitem(reunioes, "presencas", alheio.id);
  await chamar(reunioes.api, {
    method: "PUT",
    corpo: { id: alheio.id, dados: { publicado: true } },
  });
  await subitemComNumero(reunioes, "itens");
  const acoes = [
    { acao: "publicacao_presencas", ids: [presenca.id], publicado: true },
    { acao: "status_presencas", ids: [presenca.id], situacao: "presente" },
    { acao: "gerar_presencas" },
  ];
  for (const acao of acoes) {
    const corpo = { ...acao, id: alheio.id };
    await recusar(reunioes.api, { method: "PUT", corpo }, 403);
    for (const jar of [undefined, cookies])
      await recusar(
        reunioes.api,
        { method: "PUT", corpo: { ...corpo, entidade: "itens" }, ...(jar ? { jar } : {}) },
        400,
      );
  }
  const publica = await (await chamar(`${reunioes.api}/${alheio.id}`, { jar: new Map() })).text();
  assert.ok(!publica.includes(dadosDoSubitem.presencas.nome));
  // a mesma regra vale para eventos
  const eventos = recursos[0];
  const evento = await criar(eventos, { titulo: "Outro evento" });
  await recusar(
    eventos.api,
    {
      method: "PUT",
      corpo: { acao: "qualquer", entidade: "documentos", id: evento.id, dados: {} },
    },
    400,
  );
});

test("cada complemento aceita um único registro pai", async (t) => {
  const { registros, recusar, criarSubitem, jar, cookies } = await preparar(t);
  for (const recurso of recursos) {
    const { alheio, proprio } = registros[recurso.api];
    for (const entidade of Object.keys(recurso.subitens)) {
      const dados = dadosDoSubitem[entidade];
      const enviar = (method, corpo, esperado, sessao = jar) =>
        recusar(
          recurso.api,
          { method, corpo: { entidade, dados, ...corpo }, jar: sessao },
          esperado,
        );
      for (const [campo, outro] of [
        ["id", recurso.outroPai],
        [recurso.campoPai, recurso.outroPai],
        [recurso.outroPai, recurso.campoPai],
        [recurso.campoPai, "id"],
        ["id", recurso.campoPai],
      ]) {
        const pais = { [campo]: alheio.id, [outro]: proprio.id };
        await enviar("POST", pais, 400);
        await enviar("POST", pais, 400, cookies);
      }
      await enviar("POST", { [recurso.campoPai]: alheio.id }, 403);
      // o pai informado na edição precisa ser o pai que está salvo
      const { id } = await criarSubitem(recurso, entidade, proprio.id, jar);
      await enviar("PUT", { id, [recurso.campoPai]: alheio.id }, 400);
      const subitemAlheio = await criarSubitem(recurso, entidade, alheio.id);
      await enviar("PUT", { id: subitemAlheio.id, [recurso.campoPai]: alheio.id }, 403);
      await enviar("PUT", { id: subitemAlheio.id }, 403);
      await recusar(
        `${recurso.api}?entidade=${entidade}&id=${subitemAlheio.id}&acao=excluir`,
        { method: "DELETE" },
        403,
      );
    }
    await recusar(
      recurso.api,
      { method: "PUT", corpo: { entidade: "outra", id: proprio.id, dados: {} } },
      400,
    );
  }
});

test("um endereço que parece número não abre nem altera o registro de outra área", async (t) => {
  const { chamar, sqlite, jar, registros, criar, recusar, fotografar, criarSubitem } =
    await preparar(t);
  for (const recurso of recursos) {
    const { alheio } = registros[recurso.api];
    const anexo = await criarSubitem(recurso, "documentos", alheio.id);
    sqlite
      .prepare(`UPDATE ${recurso.subitens.documentos} SET ativo = 0, titulo = ? WHERE id = ?`)
      .run(segredo, anexo.id);
    const n = alheio.id;
    for (const slug of [`${n}`, `0x${n.toString(16)}`, `${n}e0`, `0${n}`]) {
      const colisao = await criar(recurso, { titulo: `Colisão ${slug}` }, jar);
      sqlite.prepare(`UPDATE ${recurso.tabela} SET slug = ? WHERE id = ?`).run(slug, colisao.id);
      const antes = fotografar();
      for (const consulta of ["todos=1", "todos=1&arquivo=1"]) {
        // só dígitos indicam o número; os outros endereços abrem o registro que os usa
        const resposta = await chamar(`${recurso.api}/${slug}?${consulta}`, {
          jar,
          esperado: /^\d+$/.test(slug) ? 403 : 200,
        });
        assert.ok(!(await resposta.text()).includes(segredo), `${recurso.api}/${slug}?${consulta}`);
      }
      assert.equal(fotografar(), antes);
      await recusar(
        recurso.api,
        { method: "PUT", corpo: { id: slug, dados: { titulo: "Registro tomado" } } },
        403,
      );
      await recusar(`${recurso.api}?id=${slug}`, { method: "DELETE" }, 403);
      await recusar(`${recurso.api}?id=${slug}&acao=excluir`, { method: "DELETE" }, 403);
      for (const entidade of Object.keys(recurso.subitens))
        await recusar(
          recurso.api,
          {
            method: "POST",
            corpo: { entidade, [recurso.campoPai]: slug, dados: dadosDoSubitem[entidade] },
          },
          403,
        );
    }
  }
});

test("endereços numéricos novos ganham prefixo e os já publicados continuam abrindo", async (t) => {
  const { chamar, sqlite, criar } = await preparar(t);
  for (const recurso of recursos) {
    for (const titulo of ["2026", "0x1F", "6e0", "06", "0b11"]) {
      const { slug } = await criar(recurso, { titulo });
      assert.equal(slug, recurso.prefixo + titulo.toLowerCase());
    }
    assert.equal((await criar(recurso, { titulo: "2026-1" })).slug, "2026-1");
    assert.equal((await criar(recurso, { titulo: "Feira 2026" })).slug, "feira-2026");
    // um endereço vazio continua sendo recusado
    await chamar(recurso.api, {
      method: "POST",
      esperado: 400,
      corpo: { dados: { ...recurso.dados, titulo: "???" } },
    });

    for (const slug of ["7000", "0x7000", "07001"]) {
      const { id } = await criar(recurso, { titulo: `Publicado ${slug}`, publicado: true });
      sqlite.prepare(`UPDATE ${recurso.tabela} SET slug = ? WHERE id = ?`).run(slug, id);
      const abrir = async () => {
        const resposta = await chamar(`${recurso.api}/${slug}`, { jar: new Map() });
        assert.equal((await resposta.json()).item.id, id);
        await chamar(`${recurso.pagina}/${slug}`, { jar: new Map() });
      };
      await abrir();
      // salvar pela tela reenvia o endereço e não pode trocar o link publicado
      for (const dados of [{ slug, local: "Auditório" }, { local: "Pátio" }]) {
        const { item } = await json(chamar(recurso.api, { method: "PUT", corpo: { id, dados } }));
        assert.equal(item.slug, slug);
      }
      await abrir();
      const outro = await criar(recurso, { titulo: `Outro ${slug}` });
      const { item } = await json(
        chamar(recurso.api, { method: "PUT", corpo: { id: outro.id, dados: { slug } } }),
      );
      assert.equal(item.slug, recurso.prefixo + slug);
    }
  }
});

test("os pedidos feitos pelas telas continuam aceitos nos dois níveis de acesso", async (t) => {
  const { chamar, jar, cookies, criar } = await preparar(t);
  for (const sessao of [jar, cookies]) {
    for (const recurso of recursos) {
      const { id } = await criar(recurso, { titulo: `Fluxo ${sessao === jar}` }, sessao);
      const pedir = (method, corpo, esperado = 200) =>
        json(chamar(recurso.api, { method, corpo, esperado, jar: sessao }));
      // a lista do painel pode guardar o número como texto
      for (const numero of [id, String(id)])
        await pedir("PUT", { id: numero, dados: { local: "Sala 1" } });
      for (const entidade of Object.keys(recurso.subitens)) {
        const pai = { [recurso.campoPai]: id };
        const dados = dadosDoSubitem[entidade];
        const { item } = await pedir("POST", { entidade, ...pai, dados }, 201);
        await pedir("PUT", { entidade, ...pai, id: item.id, dados: { ...dados, id: item.id } });
        await pedir("PUT", { entidade, id: item.id, dados });
        if (entidade === "presencas") {
          const ids = [item.id];
          await pedir("PUT", { acao: "gerar_presencas", id, filtros: {} });
          await pedir("PUT", { acao: "status_presencas", id, ids, situacao: "presente" });
          await pedir("PUT", { acao: "publicacao_presencas", id, ids, publicado: false });
        }
        await chamar(`${recurso.api}?entidade=${entidade}&id=${item.id}&acao=excluir`, {
          method: "DELETE",
          jar: sessao,
        });
        const outro = await pedir("POST", { entidade, id, dados }, 201);
        await chamar(`${recurso.api}?entidade=${entidade}&id=${outro.item.id}&acao=arquivar`, {
          method: "DELETE",
          jar: sessao,
        });
      }
      await chamar(`${recurso.api}/${id}?todos=1`, { jar: sessao });
      await chamar(`${recurso.api}?id=${id}&acao=excluir`, { method: "DELETE", jar: sessao });
    }
  }
});
