import assert from "node:assert/strict";
import "../scripts/registrar-typescript-testes.mjs";
import test from "node:test";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const ano = anoVigente();
const hoje = `${ano}-01-15`;
const estrela = "🌟";
const usar = (caminho) => import(new URL(`../app/${caminho}.ts`, import.meta.url));

async function comPortal(tarefa) {
  const portal = await abrirPortalMemoria();
  const enviar = async (caminho, corpo, { method = "POST", esperado = 201 } = {}) =>
    (await portal.chamar(caminho, { method, corpo, esperado })).json();
  const conteudo = (tipo, dados, opcoes) => enviar("/api/conteudo", { tipo, dados }, opcoes);
  const editar = (id, tipo, dados, esperado = 200, extra = {}) =>
    enviar("/api/conteudo", { id, tipo, dados, ...extra }, { method: "PUT", esperado });
  // grava como uma versão antiga do portal gravaria
  const guardar = (tipo, titulo, dados, publicado = 1) =>
    Number(
      portal.sqlite
        .prepare("INSERT INTO conteudos (tipo, titulo, dados_json, publicado) VALUES (?, ?, ?, ?)")
        .run(tipo, titulo, JSON.stringify(dados), publicado).lastInsertRowid,
    );
  const salvo = (id) =>
    JSON.parse(
      portal.sqlite.prepare("SELECT dados_json FROM conteudos WHERE id = ?").get(id).dados_json,
    );
  try {
    return await tarefa({
      ...portal,
      enviar,
      conteudo,
      editar,
      guardar,
      salvo,
    });
  } finally {
    await portal.fechar();
  }
}

// os dados que cada formulário do painel envia em um cadastro comum
const formularios = {
  noticias: {
    titulo: "Notícia comum",
    data: hoje,
    categoria: "Avisos",
    resumo: "Resumo da notícia",
    conteudo: "Primeira linha\n\nSegunda linha",
    imagemUrl: "https://exemplo.org/foto.png",
    imagemAlt: "Descrição da foto",
    creditoImagem: "Equipe",
    link: "https://exemplo.org/fonte",
    cor: "azul",
    destaque: true,
    destaqueAte: `${ano}-12-31`,
    botaoInternoAtivo: true,
    botaoInternoTexto: "Ver projetos",
    botaoInternoUrl: "/projetos",
    botaoExternoAtivo: true,
    botaoExternoTexto: "Abrir site",
    botaoExternoUrl: "https://exemplo.org/destino",
    areaResponsavel: "geral",
  },
  agenda: {
    titulo: "Compromisso",
    data: hoje,
    dataFim: "",
    horario: "08:30",
    modalidade: "ambos",
    descricao: "Encontro da turma",
    paginaUrl: "/projetos",
    areaResponsavel: "geral",
  },
  cardapios: {
    titulo: "Suco",
    categoria: "gecep",
    data: hoje,
    dataFim: `${ano}-02-15`,
    turno: "todos",
    descricao: "Copo de 300 ml",
    preco: "4,50",
    imagemUrl: "",
    areaResponsavel: "geral",
  },
  eventos: {
    titulo: "Evento",
    data: hoje,
    horario: "12h30",
    local: "Pátio",
    categoria: "Reunião",
    descricao: "Descrição do evento",
    linkInscricao: "https://exemplo.org/inscricao",
    areaResponsavel: "geral",
  },
  projetos: {
    ano,
    titulo: "Projeto",
    categoria: "Cultura",
    estado: "Planejado",
    texto: "Descrição do projeto",
    link: "https://exemplo.org/projeto",
    areaResponsavel: "geral",
  },
  membros: {
    ano,
    nome: "Pessoa de Teste Completa",
    nomeExibicao: "Pessoa",
    cargo: "",
    cargoChave: "presidente",
    diretoria: "",
    turma: "3J",
    biografia: "Apresentação curta.",
    fotoUrl: "https://exemplo.org/pessoa.png",
    vaga: "",
    turno: "",
    contatos: [
      { tipo: "instagram", valor: "@exemplo" },
      { tipo: "email", valor: "contato@exemplo.org" },
      { tipo: "link", valor: "/equipe" },
    ],
    enquadramentoFoto: undefined,
    areaResponsavel: "geral",
  },
  chapas: {
    ano,
    nome: "Chapa",
    tituloBanner: "Gestão Chapa",
    numeroChapa: "10",
    resumo: "Apresentação",
    descricao: "Sobre a eleição",
    logoUrl: "",
    dataEleicao: hoje,
    votos: 30,
    votosValidos: 50,
    planoAcaoUrl: "https://exemplo.org/plano.pdf",
    fotos: [{ url: "https://exemplo.org/chapa.png", descricao: "Foto da chapa" }],
    links: [{ url: "/projetos", titulo: "Projetos" }],
    areaResponsavel: "geral",
  },
  documentos: {
    titulo: "Documento",
    categoria: "Atas",
    tipo: "PDF",
    dataDocumento: hoje,
    texto: "Descrição",
    link: "https://exemplo.org/ata.pdf",
    real: true,
    areaResponsavel: "geral",
  },
  canais: {
    titulo: "Instagram",
    descricao: "Fale com o grêmio",
    link: "https://www.instagram.com/exemplo/",
    icone: "◎",
    areaResponsavel: "geral",
  },
  movimentos: {
    descricao: "Venda de lanches",
    data: hoje,
    tipo: "entrada",
    categoria: "Eventos",
    valor: 10.5,
    comprovanteUrl: "",
    areaResponsavel: "geral",
  },
};

test("o cadastro comum de cada formulário continua gravando os mesmos dados", async () => {
  await comPortal(async ({ conteudo, editar, salvo }) => {
    const calculados = {
      noticias: { jaPublicada: true, arquivada: false },
      agenda: { ano, dataFim: hoje },
      cardapios: { ano },
      membros: {
        cargo: "Presidente",
        cargoExibicao: "Presidente",
      },
    };
    for (const [tipo, dados] of Object.entries(formularios)) {
      const { item } = await conteudo(tipo, dados);
      const gravado = salvo(item.id);
      const esperado = JSON.parse(JSON.stringify({ ...dados, ...calculados[tipo] }));
      for (const [campo, valor] of Object.entries(esperado))
        if (!(tipo === "membros" && ["diretoria", "vaga", "turno"].includes(campo)))
          assert.deepEqual(gravado[campo], valor, `${tipo}.${campo}`);
      // abrir e salvar sem mudar nada também conserva tudo
      await editar(item.id, tipo, {
        ...dados,
        ...gravado,
        contatos: dados.contatos,
      });
      assert.deepEqual(salvo(item.id), gravado, `${tipo} depois da edição`);
    }
  });
});

test("as regras de texto, número e valor recusam o que antes era aproximado", async () => {
  const { centavos, idRecebido, textoRecebido } = await usar("lib/entrada");
  const recusado = (acao, trecho) =>
    assert.throws(
      acao,
      (erro) => erro.status === 400 && (!trecho || erro.message.includes(trecho)),
    );

  assert.equal(textoRecebido(" a\0b ", "Nome", 10), "ab");
  assert.equal(textoRecebido(undefined, "Nome", 10), "");
  assert.equal(textoRecebido(null, "Nome", 10), "");
  assert.equal(textoRecebido(estrela.repeat(3), "Nome", 3), estrela.repeat(3));
  recusado(() => textoRecebido(`${estrela.repeat(3)}a`, "Nome", 3), "Nome");
  for (const valor of [{}, [], ["a"], true, 5]) recusado(() => textoRecebido(valor, "Nome", 10));

  assert.equal(idRecebido(7), 7);
  assert.equal(idRecebido("7"), 7);
  for (const valor of [0, -1, 1.5, "1e3", "", null, true, {}, [7], 2 ** 53, "9007199254740993"])
    recusado(() => idRecebido(valor));

  assert.equal(centavos(0), 0);
  assert.equal(centavos(0.1) + centavos(0.2), 30);
  assert.equal(centavos(1.15), 115);
  assert.equal(centavos("12.5"), 1250);
  assert.equal(centavos(10_000_000), 1_000_000_000);
  for (const valor of [
    "1e3",
    1.005,
    0.1 + 0.2,
    Infinity,
    NaN,
    -1,
    10_000_000.01,
    "",
    " ",
    null,
    true,
    [5],
    "0x10",
    "12,345",
  ])
    recusado(() => centavos(valor));
});

test("o conteúdo diz qual campo passou do limite em vez de cortar o texto", async () => {
  await comPortal(async ({ conteudo, salvo }) => {
    const recusar = async (tipo, mudanca, ...trechos) => {
      const { erro } = await conteudo(
        tipo,
        { ...formularios[tipo], ...mudanca },
        { esperado: 400 },
      );
      for (const trecho of trechos) assert.ok(erro.includes(trecho), `${tipo}: ${erro}`);
    };
    await recusar("noticias", { conteudo: "a".repeat(12001) }, "Texto completo", "12.000");
    await recusar("noticias", { titulo: "a".repeat(181) }, "Título", "180");
    await recusar("agenda", { descricao: "a".repeat(1601) }, "Descrição curta", "1.600");
    await recusar("chapas", { resumo: "a".repeat(301) }, "Apresentação curta", "300");
    await recusar("membros", { nomeExibicao: "a".repeat(181) }, "Nome de exibição", "180");
    await recusar("projetos", { texto: { a: 1 } }, "Descrição");
    await recusar("projetos", { categoria: ["Cultura"] }, "Categoria");
    await recusar("projetos", { ano: [ano] }, "Ano da publicação");
    await recusar("noticias", { data: `${hoje}x` });
    await recusar("noticias", { destaqueAte: `${hoje}x` });

    const texto = `${"a".repeat(11999)}${estrela}`;
    const { item } = await conteudo("noticias", {
      ...formularios.noticias,
      conteudo: texto,
    });
    assert.equal(salvo(item.id).conteudo, texto, "o emoji do limite fica inteiro");
  });
});

test("o endereço inválido é recusado com o nome do campo", async () => {
  await comPortal(async ({ conteudo, salvo }) => {
    const campos = [
      ["noticias", "link", "Fonte ou publicação relacionada"],
      ["noticias", "imagemUrl", "Imagem da notícia"],
      ["noticias", "botaoExternoUrl", "Endereço do outro site"],
      ["cardapios", "imagemUrl", "Foto"],
      ["eventos", "linkInscricao", "Link de inscrição"],
      ["projetos", "link", "Link para mais informações"],
      ["membros", "fotoUrl", "Foto"],
      ["chapas", "logoUrl", "Logo da chapa"],
      ["chapas", "planoAcaoUrl", "Plano de ação proposto na eleição"],
      ["documentos", "link", "Arquivo ou link"],
      ["canais", "link", "Endereço de destino"],
      ["movimentos", "comprovanteUrl", "Comprovante"],
    ];
    for (const [tipo, campo, rotulo] of campos)
      for (const endereco of [
        "www.exemplo.com",
        "mailto:a@exemplo.org",
        "//exemplo.com/a",
        "/\\exemplo.com",
      ]) {
        const { erro } = await conteudo(
          tipo,
          { ...formularios[tipo], [campo]: endereco },
          { esperado: 400 },
        );
        assert.ok(erro.includes(rotulo) && erro.includes("https://"), `${tipo}.${campo}: ${erro}`);
      }

    for (const endereco of [
      "",
      "/projetos",
      "/noticias/12#topo",
      "http://exemplo.org/a?b=1",
      "https://wa.me/5541999999999",
      "https://www.instagram.com/exemplo/",
    ]) {
      const { item } = await conteudo("projetos", {
        ...formularios.projetos,
        link: endereco,
      });
      assert.equal(salvo(item.id).link, endereco);
    }
    // o campo escondido por uma caixa desmarcada não impede o salvamento
    const { item } = await conteudo("noticias", {
      ...formularios.noticias,
      botaoExternoAtivo: false,
      botaoExternoUrl: "www.exemplo.com",
    });
    assert.equal(salvo(item.id).botaoExternoUrl, "");
  });
});

test("o registro antigo fora das regras abre, edita os outros campos e é arquivado", async () => {
  await comPortal(async ({ chamar, enviar, editar, guardar, salvo }) => {
    const longo = "a".repeat(13000);
    const antigos = {
      noticias: {
        titulo: "t".repeat(200),
        conteudo: longo,
        link: "www.antigo.com",
      },
      projetos: {
        titulo: "p".repeat(200),
        texto: longo,
        link: "mailto:a@exemplo.org",
      },
      agenda: { descricao: "b".repeat(1700) },
      cardapios: { descricao: longo, imagemUrl: "//antigo.com/foto.png" },
      eventos: { descricao: longo, linkInscricao: "www.antigo.com" },
      membros: {
        nomeExibicao: "n".repeat(190),
        cargoExibicao: "c".repeat(130),
        fotoUrl: "antiga.png",
      },
      chapas: {
        nome: "c".repeat(130),
        resumo: "r".repeat(310),
        logoUrl: "logo.png",
        fotos: [{ url: "antiga.png", descricao: "d".repeat(210) }],
        links: [{ url: "www.antigo.com", titulo: "t".repeat(110) }],
      },
      documentos: { texto: longo, link: "www.antigo.com/ata.pdf" },
      canais: { descricao: longo, link: "mailto:a@exemplo.org" },
      movimentos: {
        categoria: longo,
        valor: 10.005,
        comprovanteUrl: "recibo.pdf",
      },
    };
    const outroCampo = {
      noticias: "categoria",
      projetos: "categoria",
      agenda: "titulo",
      cardapios: "titulo",
      eventos: "local",
      membros: "biografia",
      chapas: "descricao",
      documentos: "categoria",
      canais: "titulo",
      movimentos: "descricao",
    };
    for (const [tipo, mudanca] of Object.entries(antigos)) {
      const cargo = tipo === "membros" ? { cargo: "Presidente", vaga: "titular" } : {};
      const dados = JSON.parse(JSON.stringify({ ...formularios[tipo], ...cargo, ...mudanca }));
      const id = guardar(
        tipo,
        String(dados.titulo ?? dados.nome ?? dados.descricao).slice(0, 180),
        dados,
      );
      const lista = await (
        await chamar(`/api/conteudo?tipo=${tipo}&todos=1${tipo === "canais" ? "" : `&ano=${ano}`}`)
      ).json();
      const aberto = lista.itens.find((item) => item.id === id)?.dados;
      for (const [campo, valor] of Object.entries(mudanca)) assert.deepEqual(aberto[campo], valor);

      const novo = `${"Novo texto"} ${tipo}`;
      await editar(id, tipo, { ...aberto, [outroCampo[tipo]]: novo });
      const gravado = salvo(id);
      assert.equal(gravado[outroCampo[tipo]], novo);
      for (const [campo, valor] of Object.entries(mudanca))
        assert.deepEqual(gravado[campo], valor, `${tipo}.${campo} ficou como estava`);

      // a regra vale quando a pessoa muda o próprio campo
      for (const [campo, valor] of Object.entries(mudanca)) {
        const mudado =
          typeof valor === "string"
            ? `${valor}z`
            : typeof valor === "number"
              ? valor + 1
              : valor.map((item) => ({ ...item, url: `${item.url}z` }));
        await editar(id, tipo, { ...gravado, [campo]: mudado }, 400);
      }
      assert.deepEqual(salvo(id), gravado);
      await enviar("/api/conteudo", { id, acao: "arquivar" }, { method: "PUT", esperado: 200 });
    }
  });
});

test("os valores são conferidos ao salvar e somados em centavos na página", async () => {
  await comPortal(async ({ chamar, conteudo, guardar, salvo }) => {
    const texto = async () =>
      (await (await chamar("/transparencia")).text())
        .replace(/<!-- -->/g, "")
        .replace(/\u00a0|&nbsp;/g, " ");
    for (const valor of ["1e3", 1.005, -1, 10_000_000.01, [5], true, "abc", { a: 1 }]) {
      const { erro } = await conteudo(
        "movimentos",
        { ...formularios.movimentos, valor },
        { esperado: 400 },
      );
      assert.ok(erro.includes("Valor em reais"), erro);
    }
    for (const valor of [0.1, 0.2]) {
      const { item } = await conteudo("movimentos", {
        ...formularios.movimentos,
        valor,
      });
      assert.strictEqual(salvo(item.id).valor, valor);
    }
    assert.match(await texto(), /Total de entradas<\/small><strong[^>]*>R\$ 0,30</);

    // textos com número eram emendados e um valor ilegível derrubava os totais
    guardar("movimentos", "Texto", {
      ...formularios.movimentos,
      valor: "5.25",
    });
    guardar("movimentos", "Casas", { ...formularios.movimentos, valor: 1.005 });
    for (const valor of ["abc", null, "", false, -4, { a: 1 }])
      guardar("movimentos", "Ilegível", { ...formularios.movimentos, valor });
    const pagina = await texto();
    assert.match(pagina, /Total de entradas<\/small><strong[^>]*>R\$ 6,56</);
    assert.doesNotMatch(pagina, /NaN/);
    assert.equal(pagina.match(/>Valor a conferir</g)?.length, 6);
    assert.match(pagina, /6 lançamentos com valor a conferir/);
  });
});

test("a lista pública entrega só os campos usados pelas páginas", async () => {
  await comPortal(async ({ chamar, guardar }) => {
    const retirados = ["observacaoInterna", "areaResponsavel", "jaPublicada", "arquivada"];
    for (const [tipo, formulario] of Object.entries(formularios)) {
      const completo = {
        ...formulario,
        ...(tipo === "membros" && {
          cargo: "Presidente",
          vaga: "titular",
          enquadramentoFoto: { x: 50, y: 50, zoom: 1 },
          contato: "https://exemplo.org/antigo",
        }),
        ...(tipo === "noticias" && { jaPublicada: true, arquivada: false }),
        observacaoInterna: "anotação reservada",
      };
      const id = guardar(tipo, "Registro completo", completo);
      const ler = async (extra) =>
        (
          await (
            await chamar(
              `/api/conteudo?tipo=${tipo}${tipo === "canais" ? "" : `&ano=${ano}`}${extra}`,
            )
          ).json()
        ).itens.find((item) => item.id === id);
      const publico = await ler("");
      const esperado = Object.fromEntries(
        Object.entries(JSON.parse(JSON.stringify(completo))).filter(
          ([campo]) => !retirados.includes(campo),
        ),
      );
      assert.deepEqual(publico.dados, esperado, tipo);
      const painel = await ler("&todos=1");
      assert.equal(painel.dados.observacaoInterna, "anotação reservada");
      assert.equal(painel.dados.areaResponsavel, "geral");
    }
  });
});

test("as mensagens recusam o que era cortado e guardam o envio comum", async () => {
  await comPortal(async ({ enviar, sqlite }) => {
    const comum = {
      anonimo: false,
      nome: "Estudante de Teste",
      turma: "3J",
      assunto: "Sugestão",
      titulo: "Biblioteca",
      mensagem: "Primeira linha\nSegunda linha com detalhes",
      tipoContato: "email",
      contato: "estudante@exemplo.org",
      site: "",
    };
    const ultima = () => sqlite.prepare("SELECT * FROM mensagens ORDER BY id DESC LIMIT 1").get();
    await enviar("/api/mensagens", comum);
    const linha = ultima();
    for (const [coluna, valor] of Object.entries({
      ...comum,
      tipo_contato: "email",
      anonimo: 0,
    }))
      if (coluna in linha) assert.equal(linha[coluna], valor, coluna);

    const limites = {
      nome: 100,
      turma: 60,
      titulo: 160,
      mensagem: 5000,
      contato: 200,
    };
    const rotulos = {
      nome: "Nome",
      turma: "Turma",
      titulo: "Título",
      mensagem: "Mensagem",
      contato: "Contato",
    };
    for (const [campo, limite] of Object.entries(limites)) {
      for (const valor of ["a".repeat(limite + 1), { a: 1 }, ["texto da mensagem enviada"]]) {
        const { erro } = await enviar(
          "/api/mensagens",
          { ...comum, [campo]: valor },
          { esperado: 400 },
        );
        assert.match(erro, new RegExp(rotulos[campo], "i"));
      }
    }
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM mensagens").get().total, 1);

    // o anônimo continua sem conferir nem guardar dados pessoais
    await enviar("/api/mensagens", {
      ...comum,
      anonimo: true,
      nome: "a".repeat(300),
      contato: "x".repeat(900),
      mensagem: `Texto com\0 caractere nulo ${estrela}`,
    });
    const anonima = ultima();
    assert.equal(anonima.nome, "");
    assert.equal(anonima.contato, null);
    assert.equal(anonima.mensagem, `Texto com caractere nulo ${estrela}`);

    const mudar = (id, esperado) =>
      enviar("/api/mensagens", { id, status: "em_analise" }, { method: "PUT", esperado });
    await mudar(linha.id, 200);
    for (const id of [[linha.id], { id: linha.id }, true, "1e0", 1.5]) await mudar(id, 400);
  });
});

const sala = {
  nome: "Sala de artes",
  numero: "12",
  nomeAlternativo: "",
  tipo: "sala-de-aula",
  ala: "Par",
  andar: "Térreo",
  bloco: "",
  setor: "",
  corredor: "",
  referencia: "",
  descricao: "Linha um\nLinha dois",
  instrucoes: "",
  observacoes: "",
  acessibilidade: "",
  horario: "",
  imagemUrl: "",
  ordem: 0,
  ativo: true,
  publicado: true,
};
const turma = {
  ano,
  nivelEnsino: "medio",
  nome: "3ZZ",
  aliases: "",
  turno: "manha",
  turnoParcial: false,
  horarioInicial: "",
  horarioFinal: "",
  tipo: "turma",
  serie: "3º ano",
  turma: "ZZ",
  curso: "",
  ativo: true,
  publicado: true,
};

test("o mapa recusa listas, objetos e textos cortados e aceita a própria cópia", async () => {
  await comPortal(async ({ chamar, enviar, sqlite }) => {
    const mapa = (corpo, opcoes) => enviar("/api/mapa", corpo, opcoes);
    const categorias = sqlite
      .prepare("SELECT grupo, slug FROM categorias_mapa WHERE ativo = 1")
      .all();
    const tipoDe = (grupo, preferido) =>
      categorias.find((item) => item.grupo === grupo && item.slug === preferido)?.slug ??
      categorias.find((item) => item.grupo === grupo).slug;
    const local = { ...sala, tipo: tipoDe("local", sala.tipo) };
    const atividade = { ...turma, tipo: tipoDe("atividade", turma.tipo) };
    const { item } = await mapa({ entidade: "locais", dados: local });
    for (const [campo, valor] of Object.entries(local)) assert.deepEqual(item[campo], valor, campo);
    const { item: classe } = await mapa({
      entidade: "turmas",
      dados: atividade,
    });
    const novo = (dados) => mapa({ entidade: "locais", dados }, { esperado: 400 });
    const put = (corpo, esperado) => mapa(corpo, { method: "PUT", esperado });

    for (const ordem of [[2], { a: 1 }, true]) await novo({ ...local, ordem });
    for (const id of [[item.id], { id: item.id }, "1e0", true])
      await put({ entidade: "locais", id, dados: { nome: "Outro" } }, 400);
    for (const salaId of [[item.id], { a: 1 }, true])
      await put({ entidade: "turmas", id: classe.id, dados: { salaId } }, 400);
    for (const turmaId of [[classe.id], { a: 1 }, true])
      await put({ entidade: "locais", id: item.id, dados: { turmaId } }, 400);
    for (const valor of [[ano], { a: 1 }, true])
      await mapa({ entidade: "turmas", dados: { ...atividade, ano: valor } }, { esperado: 400 });
    await mapa(
      {
        entidade: "ensalamentos",
        dados: {
          turmaAtividadeId: [classe.id],
          localId: item.id,
          turno: "manha",
          tipo: "turma",
        },
      },
      { esperado: 400 },
    );
    assert.match((await novo({ ...local, nome: "a".repeat(161) })).erro, /Nome.*160/);
    assert.match((await novo({ ...local, descricao: "a".repeat(4001) })).erro, /Descrição.*4\.000/);
    assert.match((await novo({ ...local, imagemUrl: "www.exemplo.com" })).erro, /https:\/\//);
    await mapa(
      {
        entidade: "turmas",
        dados: {
          ...atividade,
          ano: undefined,
          inicioValidade: `${hoje}x`,
          fimValidade: "",
        },
      },
      { esperado: 400 },
    );
    assert.equal(
      sqlite.prepare("SELECT nome FROM locais_colegio WHERE id = ?").get(item.id).nome,
      sala.nome,
    );

    // um registro antigo mais longo continua editável e volta pela cópia
    const longo = "d".repeat(4100);
    sqlite.prepare("UPDATE locais_colegio SET descricao = ? WHERE id = ?").run(longo, item.id);
    const { item: editado } = await put(
      {
        entidade: "locais",
        id: item.id,
        dados: { ...local, descricao: longo, andar: "1º andar" },
      },
      200,
    );
    assert.equal(editado.andar, "1º andar");
    assert.equal(editado.descricao, longo);
    await put({ entidade: "locais", id: item.id, dados: { descricao: `${longo}d` } }, 400);

    const copia = await (await chamar("/api/mapa?todos=1&exportar=1")).json();
    assert.ok(copia.locais.some(({ id }) => id === item.id));
    const importar = (dados, esperado) =>
      mapa({ acao: "importar", confirmar: true, dados }, { esperado });
    await importar(copia, 200);
    assert.equal(
      sqlite.prepare("SELECT descricao FROM locais_colegio WHERE id = ?").get(item.id).descricao,
      longo,
    );
    await importar(
      {
        ...copia,
        locais: copia.locais.map((valor) => ({ ...valor, id: [valor.id] })),
      },
      400,
    );
  });
});

test("eventos, campeonatos, representantes e reuniões seguem as mesmas regras", async () => {
  await comPortal(async ({ enviar, sqlite }) => {
    const criar = async (caminho, dados) => (await enviar(caminho, { dados })).item;
    const recusar = async (caminho, dados, ...trechos) => {
      const { erro } = await enviar(caminho, { dados }, { esperado: 400 });
      for (const trecho of trechos) assert.ok(erro.includes(trecho), erro);
    };
    const evento = {
      areaResponsavel: "geral",
      titulo: "Feira cultural",
      subtitulo: "Subtítulo",
      slug: "",
      descricaoCurta: "Curta",
      descricao: "Linha um\nLinha dois",
      categoria: "Cultura",
      imagemCapaUrl: "",
      dataInicial: hoje,
      dataFinal: "",
      horarioInicial: "08:00",
      horarioFinal: "10:00",
      diaTodo: false,
      local: "Pátio",
      turno: "",
      publicoDestinado: "Estudantes",
      organizacao: "Grêmio",
      programacao: "Abertura",
      orientacoes: "",
      linkExterno: "https://exemplo.org/feira",
      documentos: [],
      imagens: [],
      observacoesPublicas: "",
      observacoesInternas: "",
      situacao: "proximo",
      publicado: false,
      arquivado: false,
    };
    const item = await criar("/api/eventos", evento);
    for (const [campo, valor] of Object.entries(evento))
      if (!["slug", "arquivado"].includes(campo)) assert.deepEqual(item[campo], valor, campo);
    await recusar("/api/eventos", { ...evento, titulo: "a".repeat(181) }, "Título", "180");
    await recusar("/api/eventos", { ...evento, descricao: "a".repeat(30001) }, "30.000");
    await recusar("/api/eventos", { ...evento, dataInicial: `${hoje}x` });
    await recusar("/api/eventos", { ...evento, horarioInicial: "08:00x" });
    await recusar("/api/eventos", { ...evento, local: { a: 1 } }, "Local");
    await recusar("/api/eventos", { ...evento, linkExterno: "www.exemplo.com" }, "https://");

    const campeonato = {
      slug: "",
      nome: "Interclasse de teste",
      edicao: "1ª",
      ano,
      modalidade: "Futsal",
      categoria: "",
      turno: "",
      descricao: "",
      premiacao: "",
      regulamento: "Regras",
      organizacao: "",
      locais: "Quadra",
      observacoesPublicas: "",
      observacoesInternas: "",
      formato: "mata_mata",
      situacao: "proximo",
      faseAtual: "",
      dataInicial: "",
      dataFinal: "",
      imagemCapaUrl: "",
      chavePublicada: true,
      publicado: false,
      ativo: true,
      diferencaMaximaAnos: null,
    };
    const jogos = await criar("/api/interclasses", campeonato);
    for (const [campo, valor] of Object.entries(campeonato))
      if (campo !== "slug") assert.deepEqual(jogos[campo], valor, campo);
    await recusar(
      "/api/interclasses",
      { ...campeonato, premiacao: "a".repeat(5001) },
      "Premiação",
      "5.000",
    );
    await recusar("/api/interclasses", { ...campeonato, ano: [ano] });
    const { erro: motivo } = await enviar(
      "/api/interclasses",
      {
        acao: "registrar_resultado",
        campeonatoId: jogos.id,
        partidaId: 1,
        motivo: "a".repeat(1001),
        dados: {},
      },
      { method: "PUT", esperado: 400 },
    );
    assert.match(motivo, /Motivo da correção.*1\.000/);

    const representante = {
      ano,
      turmaAtividadeId: null,
      nome: "Pessoa de Teste",
      nomeExibicao: "Pessoa",
      nivelEnsino: "medio",
      serie: "3º ano",
      turma: "3ZZ",
      turno: "manha",
      funcao: "titular",
      inicioMandato: "",
      fimMandato: "",
      ativo: false,
      ordem: 0,
      observacaoPublica: "",
      observacaoInterna: "Anotação",
      contatos: [{ tipo: "email", valor: "pessoa@exemplo.org" }],
      contatosPublicos: false,
      destituidoEm: "",
    };
    // o cadastro da turma aceita 160 caracteres e a ficha guarda o nome inteiro
    const tipoTurma = sqlite
      .prepare("SELECT slug FROM categorias_mapa WHERE grupo = 'atividade' AND ativo = 1 LIMIT 1")
      .get().slug;
    const nomeTurma = `Turma ${"z".repeat(150)}`;
    const { item: classe } = await enviar("/api/mapa", {
      entidade: "turmas",
      dados: { ...turma, nome: nomeTurma, tipo: tipoTurma },
    });
    Object.assign(representante, { turmaAtividadeId: classe.id, turma: nomeTurma });
    const pessoa = await criar("/api/representantes", representante);
    for (const campo of ["nome", "nomeExibicao", "turma", "serie", "observacaoInterna", "contatos"])
      assert.deepEqual(pessoa[campo], representante[campo], campo);
    await recusar(
      "/api/representantes",
      { ...representante, nome: "a".repeat(181) },
      "Nome",
      "180",
    );
    await recusar("/api/representantes", {
      ...representante,
      inicioMandato: `${hoje}x`,
    });
    const reuniao = {
      areaResponsavel: "geral",
      titulo: "Reunião de teste",
      slug: "",
      tipo: "representantes",
      data: hoje,
      horarioInicial: "10:00",
      horarioFinal: "",
      local: "Sala 1",
      descricaoCurta: "",
      responsaveis: "Grêmio",
      pauta: "Pauta",
      pautaInterna: "",
      discussoes: "",
      resumo: "",
      decisoes: "",
      propostas: "",
      encaminhamentos: "",
      ata: "",
      transcricao: "",
      observacoesPublicas: "",
      observacoesInternas: "",
      situacao: "agendada",
      turno: "",
      niveisEnsino: ["medio"],
      publicado: false,
      quantidadeParticipantesPublicada: false,
      arquivado: false,
      membrosGecepPresentes: [],
    };
    const encontro = await criar("/api/reunioes", reuniao);
    for (const campo of ["titulo", "data", "horarioInicial", "local", "pauta", "niveisEnsino"])
      assert.deepEqual(encontro[campo], reuniao[campo], campo);
    await recusar("/api/reunioes", { ...reuniao, ata: "a".repeat(60001) }, "Ata", "60.000");
    const parte = (entidade, dados, esperado) =>
      enviar("/api/reunioes", { entidade, reuniaoId: encontro.id, dados }, { esperado });
    const votacao = {
      titulo: "Votação",
      pergunta: "Aprova?",
      contexto: "",
      opcoes: ["Sim", "Não"].map((texto, indice) => ({
        texto,
        quantidadeVotos: 0,
        ordem: indice + 1,
        ativo: true,
      })),
      abstencoes: 0,
      resultado: "",
      decisaoFinal: "",
      observacaoPublica: "",
      observacaoInterna: "",
      ordem: 0,
      publicado: false,
    };
    const { item: votada } = await parte("votacoes", votacao, 201);
    const { erro } = await parte(
      "votacoes",
      {
        ...votacao,
        opcoes: [votacao.opcoes[0], { texto: "a".repeat(301), ordem: 2 }],
      },
      400,
    );
    assert.match(erro, /Opção 2.*300/);
    await parte("itens", { tipo: "tarefa", titulo: "a".repeat(181), conteudo: "x" }, 400);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM votacoes_reuniao").get().total, 1);

    // o registro antigo mais longo aceita mudar os outros campos
    const longo = "a".repeat(70000);
    const salvar = (caminho, corpo, esperado = 200) =>
      enviar(caminho, corpo, { method: "PUT", esperado });
    const antigos = [
      [
        "eventos_internos",
        "descricao",
        item.id,
        "/api/eventos",
        "descricao",
        { local: "Sala 9" },
        {},
      ],
      [
        "campeonatos",
        "regulamento",
        jogos.id,
        "/api/interclasses",
        "regulamento",
        { edicao: "2ª" },
        {},
      ],
      [
        "representantes",
        "observacao_interna",
        pessoa.id,
        "/api/representantes",
        "observacaoInterna",
        { observacaoPublica: "Aviso" },
        {},
      ],
      ["reunioes", "ata", encontro.id, "/api/reunioes", "ata", { local: "Sala 9" }, {}],
      [
        "votacoes_reuniao",
        "contexto",
        votada.id,
        "/api/reunioes",
        "contexto",
        { resultado: "Aprovada" },
        { entidade: "votacoes", reuniaoId: encontro.id },
      ],
    ];
    for (const [tabela, coluna, id, caminho, campo, mudanca, extra] of antigos) {
      sqlite.prepare(`UPDATE ${tabela} SET ${coluna} = ? WHERE id = ?`).run(longo, id);
      const { item: editado } = await salvar(caminho, {
        ...extra,
        id,
        dados: { ...mudanca, [campo]: longo },
      });
      const [[outro, valor]] = Object.entries(mudanca);
      assert.equal(editado[outro], valor, tabela);
      assert.equal(editado[campo], longo, tabela);
      await salvar(caminho, { ...extra, id, dados: { [campo]: `${longo}b` } }, 400);
    }

    // publicar sem mudar o campo longo e editar uma opção sem esbarrar na outra
    const { item: publicado } = await salvar("/api/eventos", {
      id: item.id,
      dados: { publicado: true },
    });
    assert.equal(publicado.publicado, true);
    assert.equal(publicado.descricao, longo);
    const opcaoLonga = "o".repeat(400);
    const [primeira, segunda] = votada.opcoes;
    sqlite.prepare("UPDATE opcoes_votacao_reuniao SET texto = ? WHERE id = ?").run(opcaoLonga, primeira.id);
    const votar = (opcoes, esperado) =>
      salvar(
        "/api/reunioes",
        { entidade: "votacoes", reuniaoId: encontro.id, id: votada.id, dados: { opcoes } },
        esperado,
      );
    const { item: conferida } = await votar([
      { ...segunda, texto: "Talvez" },
      { ...primeira, texto: opcaoLonga },
    ]);
    assert.deepEqual(conferida.opcoes.map((opcao) => opcao.texto).sort(), ["Talvez", opcaoLonga]);
    await votar([primeira, { ...segunda, texto: opcaoLonga }], 400);
    // a exceção não vale para tipo errado nem para situação fora da lista
    await salvar("/api/eventos", { id: item.id, dados: { descricao: [longo] } }, 400);
    await salvar("/api/eventos", { id: item.id, dados: { situacao: "inventada" } }, 400);
  });
});

test("o tipo errado já salvo continua recusado e sem o registro tudo é conferido como novo", async () => {
  await comPortal(async ({ editar, guardar }) => {
    for (const valor of [false, "abc", -4, { a: 1 }]) {
      const dados = { ...formularios.movimentos, valor };
      await editar(guardar("movimentos", "Ilegível", dados), "movimentos", dados, 400);
    }
    const projeto = { ...formularios.projetos, texto: true };
    await editar(guardar("projetos", "Projeto", projeto), "projetos", projeto, 400);
  });
  const { validarEventoInterno, validarRepresentante } = await usar("eventos/validacao");
  const evento = { titulo: "t".repeat(200), linkExterno: "www.antigo.com" };
  const contato = { tipo: "telefone", valor: `(41) 3333-3333${" ".repeat(300)}-` };
  const pessoa = { nome: "Pessoa", turma: "3J", turno: "manha", funcao: "titular" };
  const ficha = { ...pessoa, nivelEnsino: "medio", serie: "3", contatos: [contato] };
  assert.throws(() => validarEventoInterno(evento), /180/);
  assert.equal(validarEventoInterno(evento, "", evento).linkExterno, evento.linkExterno);
  assert.throws(() => validarRepresentante(ficha), /Contato.*254/);
  assert.deepEqual(validarRepresentante(ficha, ficha).contatos, [contato]);
});
