// testa o histórico com o servidor e um banco descartável
import test from "node:test";
import assert from "node:assert/strict";
import { pdfCompleto } from "./apoio/amostras.mjs";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { dataDoPortal } from "../app/conteudo/periodos.ts";
import { calendarioVazio } from "../app/servicos/calendario.ts";

async function json(resposta) {
  return (await resposta).json();
}

test("interclasses, eventos e reuniões só podem ser excluídos antes da primeira publicação", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite } = portal;
  const casos = [
    [
      "interclasses",
      "campeonatos",
      {
        nome: "Campeonato de teste",
        modalidade: "futsal",
        participantes: [{ nome: "1A" }, { nome: "1B" }],
      },
    ],
    ["eventos", "eventos_internos", { titulo: "Evento de teste", dataInicial: "2026-11-16" }],
    [
      "reunioes",
      "reunioes",
      { titulo: "Reunião de teste", tipo: "representantes", data: "2026-11-16" },
    ],
  ];
  try {
    for (const [rota, tabela, dados] of casos) {
      const api = `/api/${rota}`;
      const rascunho = (
        await json(chamar(api, { method: "POST", corpo: { dados }, esperado: 201 }))
      ).item;
      const exclusao = `${api}?id=${rascunho.id}&acao=excluir`;
      assert.equal(rascunho.jaPublicado, false);
      if (rota === "interclasses")
        await chamar(api, {
          method: "POST",
          corpo: { acao: "duplicar", id: rascunho.id },
          esperado: 400,
        });
      await chamar(exclusao, { method: "DELETE" });
      assert.equal(
        sqlite.prepare(`SELECT id FROM ${tabela} WHERE id = ?`).get(rascunho.id),
        undefined,
      );

      const novo = (await json(chamar(api, { method: "POST", corpo: { dados }, esperado: 201 })))
        .item;
      await chamar(api, { method: "PUT", corpo: { id: novo.id, dados: { publicado: true } } });
      await chamar(`${api}/${novo.id}`, { jar: new Map() });
      await chamar(`${api}?id=${novo.id}&acao=excluir`, { method: "DELETE", esperado: 409 });
      await chamar(`${api}?id=${novo.id}&acao=arquivar`, { method: "DELETE" });
      await chamar(`${api}/${novo.id}`, { jar: new Map(), esperado: 404 });
      await chamar(`${api}?id=${novo.id}&acao=excluir`, { method: "DELETE", esperado: 409 });
      await chamar(api, { method: "PUT", corpo: { id: novo.id, dados: { publicado: true } } });
      await chamar(`${api}/${novo.id}`, { jar: new Map() });
      await chamar(api, { method: "PUT", corpo: { id: novo.id, dados: { publicado: false } } });
      await chamar(`${api}/${novo.id}`, { jar: new Map(), esperado: 404 });
      assert.ok(
        sqlite.prepare(`SELECT arquivado_em FROM ${tabela} WHERE id = ?`).get(novo.id).arquivado_em,
      );
      await chamar(`${api}?id=${novo.id}&acao=excluir`, { method: "DELETE", esperado: 409 });
      assert.equal(
        sqlite.prepare(`SELECT ja_publicado FROM ${tabela} WHERE id = ?`).get(novo.id).ja_publicado,
        1,
      );
    }
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    await portal.fechar();
  }
});

test("complementos privados podem ser excluídos e o histórico publicado continua protegido", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite } = portal;
  try {
    const { item: reuniao } = await json(
      chamar("/api/reunioes", {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: { titulo: "Reunião com votação", tipo: "representantes", data: "2026-11-16" },
        },
      }),
    );
    const dados = {
      titulo: "Decisão fictícia",
      pergunta: "Qual opção?",
      publicado: true,
      interno: false,
      opcoes: [{ texto: "Grupo A" }, { texto: "Grupo B" }],
    };
    const criarVotacao = () =>
      json(
        chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: { entidade: "votacoes", reuniaoId: reuniao.id, dados },
        }),
      );
    const { item: privada } = await criarVotacao();
    await chamar(`/api/reunioes?entidade=votacoes&id=${privada.id}&acao=excluir`, {
      method: "DELETE",
    });
    assert.equal(
      sqlite.prepare("SELECT COUNT(*) total FROM opcoes_votacao_reuniao").get().total,
      0,
    );

    const { item: publica } = await criarVotacao();
    await chamar("/api/reunioes", {
      method: "PUT",
      corpo: { id: reuniao.id, dados: { publicado: true } },
    });
    const rota = `/api/reunioes?entidade=votacoes&id=${publica.id}`;
    await chamar(`${rota}&acao=excluir`, { method: "DELETE", esperado: 409 });
    await chamar(`${rota}&acao=arquivar`, { method: "DELETE" });
    await chamar(`${rota}&acao=excluir`, { method: "DELETE", esperado: 409 });
    const arquivoReuniao = `/api/reunioes/${reuniao.id}?todos=1&arquivo=1`;
    await chamar(arquivoReuniao, { jar: new Map(), esperado: 401 });
    const { itens } = await json(chamar(arquivoReuniao));
    assert.ok(itens.some((item) => item.tipo === "Votação" && item.titulo === dados.titulo));
    assert.equal(
      (await json(chamar(`/api/reunioes/${reuniao.id}`, { jar: new Map() }))).votacoes.length,
      0,
    );
    assert.equal(
      sqlite.prepare("SELECT COUNT(*) total FROM opcoes_votacao_reuniao").get().total,
      2,
    );
  } finally {
    await portal.fechar();
  }
});

test("calendário escolar preserva versões publicadas e permite apagar rascunhos", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  const calendario = calendarioVazio(2027, "anual");
  const rota = "/api/calendario?ano=2027&modalidade=anual";
  try {
    await chamar("/api/calendario", { method: "PUT", corpo: { calendario } });
    await chamar(rota, { method: "DELETE" });
    await chamar("/api/calendario", {
      method: "PUT",
      corpo: { calendario: { ...calendario, publicado: true } },
    });
    const { item } = await json(
      chamar("/api/calendario", { method: "PUT", corpo: { calendario } }),
    );
    assert.equal(item.jaPublicado, true);
    await chamar(rota, { method: "DELETE", esperado: 409 });
    assert.equal(
      (await json(chamar("/api/calendario"))).itens.some((item) => item.ano === 2027),
      false,
    );
  } finally {
    await portal.fechar();
  }
});

test("a retirada de uma notícia preserva o anexo e cadastros operacionais continuam removíveis", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  try {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF5sAAAAASUVORK5CYII=",
      "base64",
    );
    const formulario = new FormData();
    formulario.append("arquivo", new File([png], "teste.png", { type: "image/png" }));
    const arquivo = await json(
      chamar("/api/arquivos", { method: "POST", arquivo: formulario, esperado: 201 }),
    );
    const titulo = "Notícia com anexo preservado";
    const { item } = await json(
      chamar("/api/conteudo", {
        method: "POST",
        esperado: 201,
        corpo: {
          tipo: "noticias",
          publicado: true,
          dados: {
            titulo,
            categoria: "Teste",
            data: "2026-11-16",
            resumo: "Teste de publicação",
            imagemUrl: arquivo.url,
            imagemAlt: "Imagem fictícia",
            creditoImagem: "GECEP",
          },
        },
      }),
    );
    await chamar(arquivo.url, { jar: new Map() });
    await chamar("/api/conteudo", { method: "PUT", corpo: { id: item.id, acao: "arquivar" } });
    await chamar(arquivo.url, { jar: new Map(), esperado: 401 });
    await chamar(arquivo.url, { method: "DELETE", esperado: 409 });
    await chamar(`/api/conteudo?id=${item.id}`, { method: "DELETE", esperado: 409 });
    const { item: cardapio } = await json(
      chamar("/api/conteudo", {
        method: "POST",
        esperado: 201,
        corpo: {
          tipo: "cardapios",
          publicado: true,
          dados: {
            titulo: "Prato fictício",
            categoria: "merenda",
            data: "2026-11-16",
            turno: "manha",
            descricao: "Composição fictícia",
          },
        },
      }),
    );
    await chamar(`/api/conteudo?id=${cardapio.id}`, { method: "DELETE" });
    const { item: sala } = await json(
      chamar("/api/mapa", {
        method: "POST",
        esperado: 201,
        corpo: {
          entidade: "locais",
          dados: {
            nome: "Sala temporária 01",
            ala: "Par",
            tipo: "sala_aula",
            ativo: true,
            publicado: true,
          },
        },
      }),
    );
    await chamar(`/api/mapa?entidade=locais&id=${sala.id}`, { method: "DELETE" });
  } finally {
    await portal.fechar();
  }
});

test("cada seção do catálogo preserva os publicados e permite excluir os rascunhos", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  const data = dataDoPortal();
  const titulo = "Registro de publicação";
  const casos = [
    ["membros", { nome: titulo, diretoria: "Equipe", cargoChave: "apoio", vaga: "apoio" }],
    [
      "projetos",
      { titulo, categoria: "Cultura", estado: "Em andamento", texto: "Texto do projeto" },
    ],
    ["agenda", { titulo, data, modalidade: "ambos", descricao: "Encontro das turmas" }],
    ["noticias", { titulo, categoria: "Comunicado", data, resumo: "Resumo da notícia" }],
    [
      "documentos",
      {
        titulo,
        categoria: "Atas",
        tipo: "PDF",
        texto: "Descrição do documento",
        link: "https://example.org/ata.pdf",
      },
    ],
    ["movimentos", { descricao: titulo, data, tipo: "entrada", categoria: "Doação", valor: 25 }],
    [
      "eventos",
      {
        titulo,
        data,
        horario: "09:00",
        local: "Pátio",
        categoria: "Cultura",
        descricao: "Descrição",
      },
    ],
  ];
  try {
    for (const [tipo, dados] of casos) {
      const criar = () =>
        json(
          chamar("/api/conteudo", {
            method: "POST",
            esperado: 201,
            corpo: { tipo, dados, publicado: false },
          }),
        );
      const { item: rascunho } = await criar();
      await chamar(`/api/conteudo?id=${rascunho.id}`, { method: "DELETE" });
      const { item } = await criar();
      const excluir = `/api/conteudo?id=${item.id}`;
      const publicar = () =>
        chamar("/api/conteudo", {
          method: "PUT",
          corpo: { id: item.id, tipo, dados, publicado: true },
        });
      const publico = async () =>
        (await json(chamar(`/api/conteudo?tipo=${tipo}`, { jar: new Map() }))).itens.some(
          (registro) => registro.id === item.id,
        );
      await publicar();
      assert.equal(await publico(), true, tipo);
      await chamar(excluir, { method: "DELETE", esperado: 409 });
      await chamar("/api/conteudo", { method: "PUT", corpo: { id: item.id, acao: "arquivar" } });
      assert.equal(await publico(), false, tipo);
      const lista = await json(chamar(`/api/conteudo?tipo=${tipo}&todos=1`));
      const arquivado = lista.itens.find((registro) => registro.id === item.id);
      assert.ok(arquivado?.jaPublicado && !arquivado.publicado, tipo);
      await chamar(excluir, { method: "DELETE", esperado: 409 });
      await publicar();
      assert.equal(await publico(), true, tipo);
    }
    const { item: canal } = await json(
      chamar("/api/conteudo", {
        method: "POST",
        esperado: 201,
        corpo: {
          tipo: "canais",
          publicado: true,
          dados: { titulo, descricao: "Canal de teste", link: "https://example.org/canal" },
        },
      }),
    );
    await chamar(`/api/conteudo?id=${canal.id}`, { method: "DELETE" });
  } finally {
    await portal.fechar();
  }
});

test("trocar os anexos do evento preserva cada histórico uma única vez", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite } = portal;
  const links = ["https://example.org/programacao.pdf", "https://example.org/comunicado.pdf"];
  try {
    const dados = {
      titulo: "Anexos do encontro",
      dataInicial: dataDoPortal(),
      documentos: links,
      publicado: true,
    };
    const { item } = await json(
      chamar("/api/eventos", { method: "POST", esperado: 201, corpo: { dados } }),
    );
    const editar = (documentos) =>
      chamar("/api/eventos", { method: "PUT", corpo: { id: item.id, dados: { documentos } } });
    await editar([...links].reverse());
    await editar([links[0]]);
    await editar([links[0]]);
    assert.equal(
      sqlite
        .prepare("SELECT count(*) total FROM documentos_eventos WHERE evento_id = ?")
        .get(item.id).total,
      2,
    );
    const arquivo = await json(chamar(`/api/eventos/${item.id}?todos=1&arquivo=1`));
    assert.deepEqual(
      arquivo.itens.map((anexo) => anexo.link),
      [links[1]],
    );
    const publico = await json(chamar(`/api/eventos/${item.id}`, { jar: new Map() }));
    assert.ok(!JSON.stringify(publico).includes(links[1]));
    assert.ok(JSON.stringify(publico).includes(links[0]));
  } finally {
    await portal.fechar();
  }
});

test("as versões anteriores das normas ficam no painel e o pdf antigo não pode ser excluído", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  async function enviar(nome) {
    const arquivo = new FormData();
    arquivo.append("arquivo", new File([pdfCompleto()], nome, { type: "application/pdf" }));
    return (await json(chamar("/api/arquivos", { method: "POST", arquivo, esperado: 201 }))).url;
  }
  const salvar = (arquivoUrl, versao) =>
    chamar("/api/documentos-oficiais", {
      method: "PUT",
      corpo: { chave: "estatuto", arquivoUrl, versao },
    });
  try {
    const primeira = await enviar("estatuto-antigo.pdf");
    const segunda = await enviar("estatuto-atual.pdf");
    await salvar(primeira, "Primeira versão");
    await salvar(segunda, "Segunda versão");
    await salvar(segunda, "Segunda versão");
    const rota = "/api/documentos-oficiais";
    const norma = (lista) => lista.itens.find((item) => item.chave === "estatuto");
    const atual = norma(await json(chamar(rota, { jar: new Map() })));
    assert.equal(atual.arquivoUrl, segunda);
    assert.equal(atual.anteriores, undefined);
    await chamar(rota + "?todos=1", { jar: new Map(), esperado: 401 });
    const historico = norma(await json(chamar(rota + "?todos=1"))).anteriores;
    assert.equal(
      historico.filter((item) => item.arquivoUrl === primeira && item.versao === "Primeira versão")
        .length,
      1,
    );
    assert.ok(!historico.some((item) => item.arquivoUrl === segunda));
    await chamar(primeira, { jar: new Map(), esperado: 401 });
    await chamar(primeira);
    await chamar(primeira, { method: "DELETE", esperado: 409 });
    await chamar(segunda, { jar: new Map() });
  } finally {
    await portal.fechar();
  }
});

test("as presenças selecionadas são publicadas juntas e preservadas ao sair do portal", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  try {
    const { item: reuniao } = await json(
      chamar("/api/reunioes", {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            titulo: "Presenças da reunião",
            tipo: "representantes",
            data: dataDoPortal(),
            publicado: true,
          },
        },
      }),
    );
    const presencas = [];
    for (const nome of ["Primeira presença", "Segunda presença"]) {
      const { item } = await json(
        chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: {
            entidade: "presencas",
            reuniaoId: reuniao.id,
            dados: { nome, observacaoInterna: "Nota privada", publicado: false },
          },
        }),
      );
      presencas.push(item.id);
    }
    const alterar = (ids, publicado, esperado = 200) =>
      chamar("/api/reunioes", {
        method: "PUT",
        esperado,
        corpo: {
          acao: "publicacao_presencas",
          id: reuniao.id,
          ids,
          publicado,
        },
      });
    const consultar = () => json(chamar(`/api/reunioes/${reuniao.id}`, { jar: new Map() }));
    await alterar([presencas[0], 999999], true, 409);
    assert.equal((await consultar()).presencas.length, 0);
    await alterar(presencas, true);
    const publicas = (await consultar()).presencas;
    assert.equal(publicas.length, 2);
    assert.ok(!JSON.stringify(publicas).includes("Nota privada"));
    await alterar(presencas, false);
    assert.equal((await consultar()).presencas.length, 0);
    for (const id of presencas) {
      await chamar(`/api/reunioes?entidade=presencas&id=${id}&acao=excluir`, {
        method: "DELETE",
        esperado: 409,
      });
    }
  } finally {
    await portal.fechar();
  }
});

test("o painel conserva os jogos e as fases de uma chave publicada que foi sorteada de novo", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  try {
    const api = "/api/interclasses";
    const { item } = await json(
      chamar(api, {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            nome: "Tabela de histórico",
            modalidade: "futsal",
            participantes: ["1A", "1B", "2A", "2B"].map((nome) => ({ nome })),
          },
        },
      }),
    );
    const id = item.id;
    await chamar(api, { method: "PUT", corpo: { id, acao: "gerar_chave" } });
    await chamar(api, {
      method: "PUT",
      corpo: { id, dados: { publicado: true, chavePublicada: true } },
    });
    const publico = await json(chamar(`${api}/${id}`, { jar: new Map() }));
    assert.equal(publico.partidas.length, 3);
    await chamar(api, { method: "PUT", corpo: { id, acao: "gerar_chave", confirmar: true } });
    const rota = `${api}/${id}?todos=1&arquivo=1`;
    await chamar(rota, { jar: new Map(), esperado: 401 });
    const { itens } = await json(chamar(rota));
    assert.equal(itens.filter((item) => item.tipo === "Jogo").length, 3);
    assert.equal(itens.filter((item) => item.tipo === "Fase").length, 2);
    const apos = await json(chamar(`${api}/${id}`, { jar: new Map() }));
    assert.equal(apos.partidas.length, 0);
  } finally {
    await portal.fechar();
  }
});
