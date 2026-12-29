// cobre os vínculos e o encerramento anual com as rotas reais do portal
import test from "node:test";
import assert from "node:assert/strict";
import { abrirPortalMemoria, migrar } from "./apoio/portal-memoria.mjs";
import { anoDoPortal, dataDoPortal } from "../app/conteudo/periodos.ts";

const json = async (resposta) => (await resposta).json();

function criarNoMapa(chamar, entidade, dados) {
  return json(
    chamar("/api/mapa", { method: "POST", corpo: { entidade, dados }, esperado: 201 }),
  ).then(({ item }) => item);
}

function sala(chamar, nome) {
  return criarNoMapa(chamar, "locais", { nome, tipo: "sala_aula", ala: "Par", publicado: true });
}

const turmaBase = {
  nivelEnsino: "medio",
  serie: "2",
  tipo: "idiomas",
  turno: "manha",
  ativo: true,
  publicado: true,
};

// permite dias diferentes e horários consecutivos e conserva os vínculos anteriores
test("turnos parciais compartilham a sala sem sobreposição de dias e horários", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  try {
    const idiomas = await sala(chamar, "Sala fictícia de idiomas");
    const outra = await sala(chamar, "Outra sala fictícia");
    const parcial = { ...turmaBase, salaId: idiomas.id, turnoParcial: true };
    const horario = { horarioInicial: "08:00", horarioFinal: "10:00" };
    const alemao = await criarNoMapa(chamar, "turmas", {
      ...parcial,
      ...horario,
      nome: "2A Alemão",
      diasSemana: ["quarta", "segunda"],
    });
    const japones = await criarNoMapa(chamar, "turmas", {
      ...parcial,
      nome: "1B Japonês",
      horarioInicial: "10:00",
      horarioFinal: "11:40",
      diasSemana: ["segunda"],
    });
    const italiano = await criarNoMapa(chamar, "turmas", {
      ...parcial,
      ...horario,
      nome: "1C Italiano",
      diasSemana: ["terca"],
    });
    const mapa = await json(chamar("/api/mapa", { jar: new Map() }));
    assert.equal(mapa.ensalamentos.filter((item) => item.localId === idiomas.id).length, 3);
    assert.deepEqual(mapa.turmas.find((item) => item.id === alemao.id).diasSemana, [
      "segunda",
      "quarta",
    ]);
    assert.deepEqual(mapa.turmas.find((item) => item.id === italiano.id).diasSemana, ["terca"]);
    for (const [dados, quantidade] of [
      [
        {
          ...parcial,
          nome: "Choque entre horários",
          horarioInicial: "09:50",
          horarioFinal: "10:15",
          diasSemana: ["segunda"],
        },
        2,
      ],
      [{ ...turmaBase, nome: "Turno inteiro", salaId: idiomas.id }, 3],
    ]) {
      const conflito = await json(
        chamar("/api/mapa", {
          method: "POST",
          corpo: { entidade: "turmas", dados },
          esperado: 409,
        }),
      );
      assert.equal(conflito.conflitos.length, quantidade);
    }
    for (const diasSemana of [[], ["feriado"], "segunda"]) {
      await chamar("/api/mapa", {
        method: "POST",
        corpo: {
          entidade: "turmas",
          dados: { ...parcial, ...horario, nome: "Dias inválidos", diasSemana },
        },
        esperado: 400,
      });
    }
    await chamar("/api/mapa", {
      method: "POST",
      corpo: {
        entidade: "turmas",
        dados: {
          ...parcial,
          nome: "Horário inválido",
          horarioInicial: "11:40",
          horarioFinal: "10:00",
        },
      },
      esperado: 400,
    });
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "turmas", id: japones.id, dados: { horarioInicial: "09:59" } },
      esperado: 409,
    });
    const choqueDeDias = await json(
      chamar("/api/mapa", {
        method: "PUT",
        corpo: { entidade: "turmas", id: italiano.id, dados: { diasSemana: ["quarta"] } },
        esperado: 409,
      }),
    );
    assert.equal(choqueDeDias.conflitos.length, 1);
    assert.match(choqueDeDias.conflitos[0].nome, /Alemão \(Seg, Qua · 08:00/);
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "locais", id: idiomas.id, dados: { turmaId: japones.id } },
    });
    // confere a proteção do banco pela rota que grava o vínculo diretamente
    const teatro = await criarNoMapa(chamar, "turmas", {
      ...turmaBase,
      ...horario,
      nome: "Teatro",
      turnoParcial: true,
      diasSemana: ["quarta"],
    });
    await chamar("/api/mapa", {
      method: "POST",
      corpo: {
        entidade: "ensalamentos",
        dados: {
          turmaAtividadeId: teatro.id,
          localId: idiomas.id,
          turno: "manha",
          tipo: "idiomas",
          publicado: true,
        },
      },
      esperado: 409,
    });
    const vinculo = (await json(chamar("/api/mapa"))).ensalamentos.find(
      (item) => item.turmaAtividadeId === alemao.id,
    );
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "ensalamentos", id: vinculo.id, dados: { ...vinculo, localId: outra.id } },
    });
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "turmas", id: alemao.id, dados: { ativo: false } },
    });
    const historico = await json(chamar(`/api/mapa?historico=${alemao.id}`));
    assert.deepEqual(historico.turma.diasSemana, ["segunda", "quarta"]);
    assert.deepEqual(
      new Set(historico.salas.map((item) => item.sala)),
      new Set([idiomas.nome, outra.nome]),
    );
    assert.ok(historico.salas.every((item) => item.encerradoEm));
    await chamar(`/api/mapa?historico=${alemao.id}`, { jar: new Map(), esperado: 401 });
  } finally {
    await portal.fechar();
  }
});

// não bloqueia dois períodos cujo único dia comum não tem aula
test("a sala confere se o dia de aula está dentro da validade comum", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  try {
    const local = await sala(chamar, "Sala de cursos com datas limitadas");
    const primeiroDia = new Date(Date.UTC(anoDoPortal(), 0, 1)).getUTCDay();
    const segunda = 1 + ((8 - primeiroDia) % 7);
    const dia = (deslocamento) =>
      new Date(Date.UTC(anoDoPortal(), 0, segunda + deslocamento)).toISOString().slice(0, 10);
    const base = {
      ...turmaBase,
      salaId: local.id,
      turnoParcial: true,
      horarioInicial: "08:00",
      horarioFinal: "10:00",
      diasSemana: ["segunda"],
    };
    const primeiro = await criarNoMapa(chamar, "turmas", {
      ...base,
      nome: "Primeiro período",
      inicioValidade: dia(0),
      fimValidade: dia(2),
    });
    await criarNoMapa(chamar, "turmas", {
      ...base,
      nome: "Segundo período",
      inicioValidade: dia(2),
      fimValidade: dia(7),
    });
    const edicao = await json(
      chamar("/api/mapa", {
        method: "PUT",
        corpo: { entidade: "turmas", id: primeiro.id, dados: { diasSemana: ["segunda", "sexta"] } },
      }),
    );
    assert.equal(edicao.item.fimValidade, dia(2));
    await chamar("/api/mapa", {
      method: "POST",
      corpo: {
        entidade: "turmas",
        dados: {
          ...base,
          nome: "Período coincidente",
          inicioValidade: dia(6),
          fimValidade: dia(8),
        },
      },
      esperado: 409,
    });
  } finally {
    await portal.fechar();
  }
});

// preserva o primeiro titular na reunião e permite preencher a vaga com outro cadastro
test("destituição fecha a vaga anterior e mantém o histórico da turma", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  try {
    const turma = await criarNoMapa(chamar, "turmas", {
      ...turmaBase,
      nome: "Turma fictícia de representação",
    });
    const ano = anoDoPortal();
    const hoje = dataDoPortal();
    const inicio = `${ano}-01-01`;
    const contatos = [
      { tipo: "email", valor: "representacao@example.test" },
      { tipo: "telefone", valor: "(41) 90000-0000" },
    ];
    const dados = {
      nome: "Primeira titular fictícia",
      turmaAtividadeId: turma.id,
      turma: turma.nome,
      nivelEnsino: "medio",
      serie: "2",
      turno: "manha",
      funcao: "titular",
      inicioMandato: inicio,
      fimMandato: `${ano}-12-31`,
      contatos,
      observacaoInterna: "anotação interna fictícia",
      ativo: true,
    };
    const criar = (campos, esperado = 201) =>
      json(
        chamar("/api/representantes", {
          method: "POST",
          corpo: { dados: { ...dados, ...campos } },
          esperado,
        }),
      );
    await criar({ contatos: [...contatos, { tipo: "whatsapp", valor: "(41) 90000-0001" }] }, 400);
    await criar({ contatos: [{ tipo: "email", valor: "inválido" }] }, 400);
    const { item: primeira } = await criar({ publicado: false });
    assert.equal(primeira.publicado, true);
    const rota = `/api/representantes/${primeira.id}`;
    const publico = { jar: new Map() };
    const detalhePublico = (await json(chamar(rota, publico))).item;
    assert.deepEqual(detalhePublico.contatos, []);
    assert.equal(detalhePublico.observacaoInterna, undefined);
    assert.match(
      (await json(chamar(rota, publico))).item.mapaUrl,
      new RegExp(`turmaId=${turma.id}#`),
    );
    await criar({ nome: "Vaga ocupada" }, 409);
    const editar = (campos, esperado = 200) =>
      chamar("/api/representantes", {
        method: "PUT",
        corpo: { id: primeira.id, dados: campos },
        esperado,
      });
    await editar({ turmaAtividadeId: turma.id + 1 }, 400);
    await editar({ funcao: "vice" }, 400);
    await editar({ nome: "Outra pessoa" }, 400);
    await editar({ contatosPublicos: true, publicado: false });
    assert.deepEqual((await json(chamar(rota, publico))).item.contatos, contatos);
    const lista = await json(chamar(`/api/representantes?turmaId=${turma.id}`, publico));
    assert.equal(lista.itens[0].contatos, undefined);
    const { item: reuniao } = await json(
      chamar("/api/reunioes", {
        method: "POST",
        corpo: {
          dados: {
            titulo: "Reunião fictícia de representantes",
            tipo: "representantes",
            data: hoje,
          },
        },
        esperado: 201,
      }),
    );
    const presencas = await json(
      chamar("/api/reunioes", {
        method: "PUT",
        corpo: { acao: "gerar_presencas", id: reuniao.id, filtros: { turma: turma.nome } },
      }),
    );
    assert.equal(presencas.presencas[0].nome, dados.nome);
    const encerramento = {
      acao: "destituir",
      id: primeira.id,
      confirmado: true,
      dados: { inicioMandato: inicio, fimMandato: hoje },
    };
    await chamar("/api/representantes", {
      method: "PUT",
      corpo: { ...encerramento, confirmado: false },
      esperado: 400,
    });
    await chamar("/api/representantes", {
      method: "PUT",
      corpo: { ...encerramento, dados: { inicioMandato: inicio, fimMandato: `${ano + 1}-01-01` } },
      esperado: 400,
    });
    const encerrado = (
      await json(chamar("/api/representantes", { method: "PUT", corpo: encerramento }))
    ).item;
    assert.equal(encerrado.fimMandato, hoje);
    assert.ok(encerrado.destituidoEm);
    await chamar(rota, { ...publico, esperado: 404 });
    await editar({ ativo: true }, 409);
    const nova = (
      await criar({ nome: "Titular sucessora fictícia", inicioMandato: hoje, contatos: [] })
    ).item;
    assert.deepEqual(
      (await json(chamar(`/api/representantes?turmaId=${turma.id}`, publico))).itens.map(
        (item) => item.id,
      ),
      [nova.id],
    );
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "turmas", id: turma.id, dados: { ativo: false } },
    });
    const historico = await json(chamar(`/api/mapa?historico=${turma.id}`));
    assert.deepEqual(
      historico.representantes.map((item) => item.nome),
      [dados.nome, nova.nome],
    );
    assert.equal(historico.representantes[0].fimMandato, hoje);
    assert.equal(historico.representantes[0].contatos, undefined);
    assert.equal(
      (await json(chamar(`/api/reunioes/${reuniao.id}?todos=1`))).presencas[0].nome,
      dados.nome,
    );
  } finally {
    await portal.fechar();
  }
});

// troca o relógio do portal e confere as permissões depois da virada
test("lançamentos e comprovantes de exercícios encerrados seguem abertos só para consulta", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, senhaAdmin } = portal;
  const DataOriginal = globalThis.Date;
  try {
    const ano = anoDoPortal();
    const upload = new FormData();
    upload.set(
      "arquivo",
      new File(["Comprovante fictício de teste"], "comprovante-teste.txt", { type: "text/plain" }),
    );
    const arquivo = await json(
      chamar("/api/arquivos", { method: "POST", arquivo: upload, esperado: 201 }),
    );
    const dados = {
      descricao: "Lançamento fictício",
      data: `${ano}-03-02`,
      categoria: "Teste",
      tipo: "entrada",
      valor: 12,
      comprovanteUrl: arquivo.url,
    };
    const criar = (data, esperado) =>
      json(
        chamar("/api/conteudo", {
          method: "POST",
          corpo: { tipo: "movimentos", dados: { ...dados, data }, publicado: true },
          esperado,
        }),
      );
    await criar(`${ano - 1}-03-02`, 400);
    await criar(`${ano + 1}-03-02`, 400);
    const { item } = await criar(dados.data, 201);
    const publico = { jar: new Map() };
    await chamar(arquivo.url, publico);
    assert.ok(
      (await json(chamar("/api/conteudo?tipo=movimentos", publico))).itens.some(
        (registro) => registro.id === item.id,
      ),
    );
    const instante = `${ano + 1}-01-01T03:01:00Z`;
    globalThis.Date = class extends DataOriginal {
      constructor(...argumentos) {
        super(...(argumentos.length ? argumentos : [instante]));
      }
      static now() {
        return DataOriginal.parse(instante);
      }
    };
    const rota = "/api/conteudo?tipo=movimentos";
    for (const [consulta, aparece] of [
      [rota, false],
      [`${rota}&ano=todos`, false],
      [`${rota}&ano=${ano}`, true],
    ]) {
      assert.equal(
        (await json(chamar(consulta, publico))).itens.some((registro) => registro.id === item.id),
        aparece,
        consulta,
      );
    }
    await chamar(arquivo.url, publico);
    await chamar(`${rota}&todos=1&ano=${ano}`, { ...publico, esperado: 401 });
    const jar = new Map();
    await chamar("/api/login", {
      jar,
      method: "POST",
      formulario: { login: "admin", senha: senhaAdmin, geral: "1" },
      esperado: 303,
    });
    const arquivoAnual = (await json(chamar(`${rota}&todos=1&ano=${ano}`, { jar }))).itens;
    assert.equal(arquivoAnual.find((registro) => registro.id === item.id).arquivadoAno, true);
    for (const consulta of ["1", "1800", "2300"]) {
      assert.deepEqual((await json(chamar(`${rota}&todos=1&ano=${consulta}`, { jar }))).itens, []);
    }
    assert.equal(
      (await json(chamar(`${rota}&todos=1`, { jar }))).itens.some(
        (registro) => registro.id === item.id,
      ),
      false,
    );
    await chamar("/api/conteudo", {
      jar,
      method: "PUT",
      corpo: { id: item.id, tipo: "movimentos", dados: { ...dados, data: `${ano + 1}-01-01` } },
      esperado: 409,
    });
    await chamar(`/api/conteudo?id=${item.id}`, { jar, method: "DELETE", esperado: 409 });
    await chamar(arquivo.url, { jar });
    await chamar(arquivo.url, { jar, method: "DELETE", esperado: 409 });
  } finally {
    globalThis.Date = DataOriginal;
    await portal.fechar();
  }
});

// simula a falha do banco só em uma parte do histórico
function falharAcoes(t, sqlite, comando) {
  sqlite.exec(`CREATE TRIGGER acoes_fora BEFORE ${comando} ON acoes_painel
    BEGIN SELECT RAISE(ABORT, 'D1_ERROR: fora do ar: SQLITE_BUSY'); END`);
  const aviso = t.mock.method(console, "error", () => {});
  return () => {
    sqlite.exec("DROP TRIGGER acoes_fora");
    aviso.mock.restore();
  };
}

// acompanha cada consulta e permite segurar ou recusar uma delas
function acompanharBanco(d1, regra) {
  const original = d1.prepare;
  const envolver = (comando, sql) => ({
    ...comando,
    bind: (...valores) => envolver(comando.bind(...valores), sql),
    ...Object.fromEntries(
      ["first", "all", "run"].map((nome) => [
        nome,
        async (...argumentos) => {
          await regra(sql);
          return comando[nome](...argumentos);
        },
      ]),
    ),
  });
  d1.prepare = (sql) => envolver(original(sql), sql);
  return () => {
    d1.prepare = original;
  };
}

const projeto = (titulo, texto = "Projeto fictício.") => ({
  tipo: "projetos",
  publicado: false,
  dados: { titulo, ano: anoDoPortal(), categoria: "Teste", estado: "Planejado", texto },
});

async function abrirHistorico(t, variaveis) {
  const portal = await abrirPortalMemoria({ variaveis });
  t.after(() => portal.fechar());
  const { sqlite, chamar } = portal;
  const entrada = sqlite.prepare("SELECT MAX(id) AS id FROM entradas_painel").get().id;
  const { iniciais } = sqlite.prepare("SELECT MAX(id) AS iniciais FROM conteudos").get();
  return {
    ...portal,
    entrada,
    linhas: () =>
      sqlite
        .prepare("SELECT id, resumo, recurso, situacao FROM acoes_painel ORDER BY id")
        .all()
        .map((linha) => ({ ...linha })),
    projetos: () =>
      sqlite
        .prepare("SELECT titulo FROM conteudos WHERE id > ? ORDER BY id")
        .all(iniciais)
        .map(({ titulo }) => titulo),
    criar: (titulo, esperado = 201) =>
      chamar("/api/conteudo", { method: "POST", corpo: projeto(titulo), esperado }),
    abrirLista: () => json(chamar(`/api/historico-acessos?id=${entrada}`)),
    // passa do prazo em que um pedido ainda pode estar em andamento
    envelhecer: () =>
      sqlite.exec("UPDATE acoes_painel SET criado_em = datetime('now', '-5 minutes')"),
  };
}

test("sem o histórico a alteração não acontece e as outras respostas continuam iguais", async (t) => {
  const portal = await abrirHistorico(t);
  const { chamar, sqlite, linhas, projetos, criar, d1 } = portal;
  const pedir = (caminho, opcoes) => async () => {
    const resposta = await chamar(caminho, opcoes);
    return [resposta.status, await resposta.text()];
  };
  const quebrado = async () => {
    const resposta = await portal.responder(
      new Request("http://localhost/api/conteudo", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
          cookie: [...portal.cookies].map((par) => par.join("=")).join("; "),
        },
        body: "{",
      }),
    );
    return [resposta.status, await resposta.text()];
  };
  const provisoria = async () => {
    sqlite.exec("UPDATE acessos_painel SET provisoria = 1");
    try {
      return await pedir("/api/conteudo", {
        method: "POST",
        corpo: projeto("Senha provisória"),
        esperado: 403,
      })();
    } finally {
      sqlite.exec("UPDATE acessos_painel SET provisoria = 0");
    }
  };
  const iguais = [
    pedir("/api/conteudo", {
      jar: new Map(),
      method: "POST",
      corpo: projeto("Visitante"),
      esperado: 401,
    }),
    pedir("/api/conteudo", {
      jar: new Map([["gecep_sessao", "cargo:1:1:1:1.vencida"]]),
      method: "POST",
      corpo: projeto("Sessão vencida"),
      esperado: 401,
    }),
    quebrado,
    pedir("/api/conteudo", { method: "POST", corpo: ["lista"], esperado: 400 }),
    provisoria,
    pedir("/api/equipe/proximo-ano", { method: "POST", corpo: {}, esperado: 403 }),
    pedir("/api/conteudo?tipo=projetos&todos=1"),
  ];
  const antes = [];
  for (const chamada of iguais) antes.push(await chamada());

  const religar = falharAcoes(t, sqlite, "INSERT");
  const resposta = await criar("Sem histórico", 503);
  const texto = await resposta.text();
  assert.match(JSON.parse(texto).erro, /histórico.*Nada foi alterado/);
  assert.doesNotMatch(texto, /D1|SQLITE|acoes_painel|fora do ar/);
  const depois = [];
  for (const chamada of iguais) depois.push(await chamada());
  assert.deepEqual(depois, antes);
  religar();
  assert.deepEqual(projetos(), []);
  assert.deepEqual(linhas(), []);

  // sem ler o registro anterior também não dá para descrever a ação
  const { item } = await json(criar("Projeto existente"));
  const aviso = t.mock.method(console, "error", () => {});
  let leituras = 0;
  const soltar = acompanharBanco(d1, (sql) => {
    if (sql === "SELECT * FROM conteudos WHERE id = ?" && ++leituras === 1)
      throw new Error("D1_ERROR: fora do ar: SQLITE_BUSY");
  });
  const recusada = await chamar(`/api/conteudo?id=${item.id}`, { method: "DELETE", esperado: 503 });
  assert.doesNotMatch(await recusada.text(), /D1|SQLITE/);
  soltar();
  aviso.mock.restore();
  assert.deepEqual(projetos(), ["Projeto existente"]);
  assert.deepEqual(
    linhas().map(({ resumo, situacao }) => [resumo, situacao]),
    [["Projeto “Projeto existente” criado", "concluida"]],
  );
});

test("a falha ao concluir mantém a alteração e deixa a ação em conferência", async (t) => {
  const { chamar, sqlite, linhas, projetos, criar, abrirLista, envelhecer, entrada } =
    await abrirHistorico(t);
  const religar = falharAcoes(t, sqlite, "UPDATE");
  const { item } = await json(criar("Título digitado"));
  assert.equal(item.dados?.titulo ?? item.titulo, "Título digitado");
  await chamar("/api/conteudo", {
    method: "PUT",
    corpo: { ...projeto("Título novo", "Texto reservado do formulário"), id: item.id },
  });
  religar();
  assert.deepEqual(projetos(), ["Título novo"]);
  assert.deepEqual(
    linhas().map(({ resumo, situacao }) => [resumo, situacao]),
    [
      ["Projeto: tentativa de cadastro", "pendente"],
      ["Projeto “Título digitado”: tentativa de edição", "pendente"],
    ],
  );

  // logo depois o pedido ainda pode estar terminando
  const situacoes = async () => (await abrirLista()).acoes.map((acao) => acao.situacao);
  assert.deepEqual(await situacoes(), ["andamento", "andamento"]);
  envelhecer();
  assert.deepEqual(await situacoes(), ["pendente", "pendente"]);
  const { itens } = await json(chamar("/api/historico-acessos"));
  assert.equal(itens.find(({ id }) => id === entrada).totalAcoes, 2);
  assert.equal((await abrirLista()).total, 2);

  await criar("Depois da falha");
  assert.deepEqual(await situacoes(), ["pendente", "pendente", "concluida"]);
});

test("pedido recusado não deixa linha e a confirmação deixa uma só", async (t) => {
  const { chamar, linhas } = await abrirHistorico(t);
  const enviar = (conteudo, nome, tipo, esperado) => {
    const arquivo = new FormData();
    arquivo.set("arquivo", new File([conteudo], nome, { type: tipo }));
    return chamar("/api/arquivos", { method: "POST", arquivo, esperado });
  };
  await enviar("", "vazio.txt", "text/plain", 400);
  await enviar("<script>", "pagina.html", "text/html", 400);
  await chamar("/api/conteudo", { method: "POST", corpo: projeto(""), esperado: 400 });
  await chamar("/api/conteudo", {
    method: "PUT",
    corpo: { ...projeto("Ausente"), id: 999999 },
    esperado: 404,
  });
  await chamar("/api/mensagens?id=1", { method: "DELETE", esperado: 405 });
  // um número malformado continua sendo erro de quem enviou
  await chamar("/api/mapa", {
    method: "PUT",
    corpo: { entidade: "locais", id: { toString: "1" }, dados: {} },
    esperado: 400,
  });
  assert.deepEqual(linhas(), []);
  await enviar("Texto fictício", "aceito.txt", "text/plain", 201);

  // a primeira resposta só pergunta e a segunda faz a troca
  const local = await sala(chamar, "Sala disputada");
  await criarNoMapa(chamar, "turmas", { ...turmaBase, nome: "Ocupante", salaId: local.id });
  const corpo = { entidade: "turmas", dados: { ...turmaBase, nome: "Nova", salaId: local.id } };
  const { conflitos } = await json(
    chamar("/api/mapa", { method: "POST", corpo, esperado: 409 }),
  );
  corpo.dados.substituirOcupacoes = conflitos.map(({ id }) => id);
  await chamar("/api/mapa", { method: "POST", corpo, esperado: 201 });
  assert.deepEqual(
    linhas().map(({ resumo, situacao }) => [resumo, situacao]),
    [
      ["Arquivo “aceito.txt” enviado à biblioteca", "concluida"],
      ["Sala ou local “Sala disputada” cadastrada", "concluida"],
      ["Turma “Ocupante” cadastrada", "concluida"],
      ["Turma “Nova” cadastrada", "concluida"],
    ],
  );
});

test("a falha no meio da rota deixa a ação em conferência", async (t) => {
  const { chamar, sqlite, linhas, criar, d1 } = await abrirHistorico(t);
  const aviso = t.mock.method(console, "error", () => {});
  // a rota responde 500
  sqlite.exec(`CREATE TRIGGER conteudos_fora BEFORE INSERT ON conteudos
    BEGIN SELECT RAISE(ABORT, 'D1_ERROR: fora do ar: SQLITE_BUSY'); END`);
  await criar("Interrompido", 500);
  sqlite.exec("DROP TRIGGER conteudos_fora");

  // a exceção escapa da rota
  const caminho = `/api/calendario?ano=${anoDoPortal()}&modalidade=anual`;
  let soltar = acompanharBanco(d1, (sql) => {
    if (sql.startsWith("DELETE FROM calendarios_escolares")) throw new Error("queda no meio");
  });
  await chamar(caminho, { method: "DELETE", esperado: 500 }).catch((erro) => {
    if (erro.message !== "queda no meio") throw erro;
  });
  soltar();

  // sem a resposta do banco não dá para dizer que a gravação foi recusada
  const { modulos } = await json(chamar("/api/modulos"));
  soltar = acompanharBanco(d1, (sql) => {
    if (sql.startsWith("INSERT INTO modulos_portal") && sql.includes("DO UPDATE"))
      throw new Error("D1_ERROR: tempo esgotado");
  });
  const incerta = await chamar("/api/modulos", {
    method: "PUT",
    corpo: { modulos },
    esperado: 503,
  });
  soltar();
  assert.doesNotMatch(await incerta.text(), /D1_ERROR/);
  await chamar("/api/modulos", { method: "PUT", corpo: { modulos: {} }, esperado: 400 });
  const { itens } = await json(chamar("/api/calendario?todos=1"));
  soltar = acompanharBanco(d1, (sql) => {
    if (sql.startsWith("INSERT INTO calendarios_escolares") && sql.includes("RETURNING"))
      throw new Error("D1_ERROR: tempo esgotado");
  });
  await chamar("/api/calendario", { method: "PUT", corpo: { calendario: itens[0] }, esperado: 503 });
  soltar();
  await chamar("/api/calendario", { method: "PUT", corpo: { calendario: {} }, esperado: 400 });
  aviso.mock.restore();
  assert.deepEqual(
    linhas().map(({ resumo, situacao }) => [resumo, situacao]),
    [
      ["Projeto: tentativa de cadastro", "pendente"],
      ["Calendário escolar: tentativa de exclusão", "pendente"],
      ["Páginas e módulos: tentativa de atualização", "pendente"],
      ["Calendário escolar: tentativa de atualização", "pendente"],
    ],
  );
});

test("a importação do mapa que parou no meio não é tratada como recusa", async (t) => {
  const { chamar, sqlite, linhas } = await abrirHistorico(t);
  const mapa = await json(chamar("/api/mapa?todos=1"));
  const importar = (confirmar, esperado) =>
    chamar("/api/mapa", {
      method: "POST",
      corpo: {
        acao: "importar",
        confirmar,
        dados: {
          categorias: [{ ...mapa.categorias[0], nome: "Categoria importada" }],
          locais: [mapa.locais[0]],
        },
      },
      esperado,
    });
  await importar(false, 400);
  assert.deepEqual(linhas(), []);
  // o primeiro grupo é salvo e o segundo é recusado pelo banco
  sqlite.exec(`CREATE TRIGGER locais_fora BEFORE UPDATE ON locais_colegio
    BEGIN SELECT RAISE(ABORT, 'sala_ocupada'); END`);
  await importar(true, 409);
  sqlite.exec("DROP TRIGGER locais_fora");
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) AS total FROM categorias_mapa WHERE nome = 'Categoria importada'").get()
      .total,
    1,
  );
  assert.deepEqual(
    linhas().map(({ resumo, situacao }) => [resumo, situacao]),
    [["Mapa: tentativa de importação", "pendente"]],
  );
});

test("o histórico lê o corpo sem tipo e mantém a ação parcial", async (t) => {
  const portal = await abrirHistorico(t);
  const { chamar, responder, cookies, sqlite, linhas } = portal;
  const mapa = await json(chamar("/api/mapa?todos=1"));
  sqlite.exec(`CREATE TRIGGER locais_fora BEFORE UPDATE ON locais_colegio
    BEGIN SELECT RAISE(ABORT, 'sala_ocupada'); END`);
  const resposta = await responder(
    new Request("http://localhost/api/mapa", {
      method: "POST",
      headers: {
        origin: "http://localhost",
        cookie: [...cookies].map(([chave, valor]) => `${chave}=${valor}`).join("; "),
      },
      body: JSON.stringify({
        acao: "importar",
        confirmar: true,
        dados: {
          categorias: [{ ...mapa.categorias[0], nome: "Categoria sem tipo" }],
          locais: [mapa.locais[0]],
        },
      }),
    }),
  );
  assert.equal(resposta.status, 409);
  sqlite.exec("DROP TRIGGER locais_fora");
  assert.deepEqual(linhas().map(({ resumo, situacao }) => [resumo, situacao]), [
    ["Mapa: tentativa de importação", "pendente"],
  ]);
  sqlite.exec(`INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem)
    VALUES (77, 'Estudante fictício', '2DS', 'Assunto', 'Título', 'Texto')`);
  const sessao = [...cookies].map(([chave, valor]) => `${chave}=${valor}`).join("; ");
  await responder(new Request("http://localhost/api/mensagens", {
    method: "PUT",
    headers: { origin: "http://localhost", cookie: sessao },
    body: JSON.stringify({ id: 77, status: "em_analise" }),
  }));
  assert.match(linhas().at(-1).resumo, /mensagem #77/i);
  assert.doesNotMatch(linhas().at(-1).resumo, /mensagem #0/i);
  sqlite.exec(`INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem)
    VALUES (78, 'Estudante fictício', '2DS', 'Assunto', 'Título', 'Texto')`);
  await responder(new Request("http://localhost/api/mensagens", {
    method: "PUT",
    headers: {
      origin: "http://localhost",
      cookie: sessao,
      "content-type": "multipart/form-data; boundary=teste",
    },
    body: JSON.stringify({ id: 78, status: "em_analise" }),
  }));
  assert.match(linhas().at(-1).resumo, /mensagem #78/i);
});

test("a exclusão registra o ID da rota e repetição sem remoção não conclui", async (t) => {
  const { chamar, linhas, criar } = await abrirHistorico(t);
  const a = (await json(criar("Rascunho A"))).item;
  const b = (await json(criar("Rascunho B"))).item;
  await chamar(`/api/conteudo?id=${a.id}`, { method: "DELETE", corpo: { id: b.id } });
  assert.match(linhas().at(-1).resumo, /Rascunho A/);
  const total = linhas().length;
  await chamar(`/api/conteudo?id=${a.id}`, { method: "DELETE" });
  assert.equal(linhas().length, total);
  assert.match(linhas().at(-1).resumo, /Rascunho A/);
});

test("revogar acesso usa o ID do corpo mesmo quando o endereço aponta para outro", async (t) => {
  const { chamar, linhas, senhaAdmin } = await abrirHistorico(t);
  const acesso = await json(
    chamar("/api/acessos", {
      method: "POST",
      corpo: {
        cargo: "apoio",
        login: "apoiohistorico",
        nome: "Acesso de teste",
        senhaAtual: senhaAdmin,
        confirmado: true,
      },
      esperado: 201,
    }),
  );
  await chamar("/api/acessos?id=1", {
    method: "DELETE",
    corpo: {
      id: acesso.id,
      acao: "solicitar",
      senhaAtual: senhaAdmin,
      confirmado: true,
    },
  });
  assert.equal(linhas().at(-1).resumo, "Acesso “Acesso de teste” revogado");
});

test("corpo quebrado, lista e vazio não impedem o histórico de exclusão", async (t) => {
  const { responder, cookies, linhas, criar, sqlite } = await abrirHistorico(t);
  const sessao = [...cookies].map(([chave, valor]) => `${chave}=${valor}`).join("; ");
  for (const corpo of ["abc", "[]", ""]) {
    const titulo = `Rascunho ${corpo || "vazio"}`;
    const item = (await json(criar(titulo))).item;
    const resposta = await responder(new Request(
      `http://localhost/api/conteudo?id=${item.id}`, {
        method: "DELETE",
        headers: {
          origin: "http://localhost",
          cookie: sessao,
          "content-type": "application/json",
        },
        body: corpo || undefined,
      },
    ));
    assert.equal(resposta.status, 200);
    assert.equal(
      sqlite.prepare("SELECT id FROM conteudos WHERE id = ?").get(item.id),
      undefined,
    );
    assert.ok(linhas().at(-1).resumo.includes(titulo));
  }
});

test("o mapa registra exclusões pelo endereço e pelo corpo", async (t) => {
  const { chamar, linhas } = await abrirHistorico(t);
  const endereco = await sala(chamar, "Local excluído pelo endereço");
  await chamar(`/api/mapa?entidade=locais&id=${endereco.id}`, { method: "DELETE" });
  assert.match(linhas().at(-1).resumo, /Local excluído pelo endereço/);
  const corpo = await sala(chamar, "Local excluído pelo corpo");
  await chamar("/api/mapa?id=", {
    method: "DELETE",
    corpo: { entidade: "locais", id: corpo.id },
  });
  assert.match(linhas().at(-1).resumo, /Local excluído pelo corpo/);
});

test("interclasses usa endereço e distingue exclusão de arquivamento", async (t) => {
  const { chamar, linhas } = await abrirHistorico(t);
  const criar = (nome) =>
    chamar("/api/interclasses", {
      method: "POST",
      corpo: {
        dados: {
          nome,
          ano: anoDoPortal(),
          modalidade: "Futsal",
          participantes: [{ nome: "1A" }, { nome: "1B" }],
        },
      },
      esperado: 201,
    });
  const excluido = (await json(await criar("Campeonato excluído"))).item;
  await chamar(`/api/interclasses?id=${excluido.id}&acao=excluir`, {
    method: "DELETE",
    corpo: { entidade: "partidas" },
  });
  assert.match(linhas().at(-1).resumo, /Campeonato “Campeonato excluído” excluído/);
  const arquivado = (await json(await criar("Campeonato arquivado"))).item;
  await chamar(`/api/interclasses?id=${arquivado.id}`, {
    method: "DELETE",
    corpo: { entidade: "partidas" },
  });
  assert.match(linhas().at(-1).resumo, /Campeonato “Campeonato arquivado” arquivado/);
});

test("representantes e documentos distinguem exclusão de arquivamento", async (t) => {
  const { chamar, linhas, sqlite } = await abrirHistorico(t);
  let serie = 0;
  const representante = async (nome) => {
    const turmaNome = `2${String.fromCharCode(65 + serie++)}`;
    const turma = await criarNoMapa(chamar, "turmas", {
      ...turmaBase,
      nome: turmaNome,
      turma: turmaNome,
      ano: anoDoPortal(),
    });
    return chamar("/api/representantes", {
      method: "POST",
      corpo: {
        dados: {
          nome,
          turmaAtividadeId: turma.id,
          nivelEnsino: "medio",
          serie: "2",
          turma: turma.nome,
          turno: "manha",
          funcao: "titular",
          inicioMandato: `${anoDoPortal()}-01-01`,
          fimMandato: `${anoDoPortal()}-12-31`,
          publicado: false,
          ativo: true,
        },
      },
      esperado: 201,
    });
  };
  const excluido = (await json(await representante("Turma excluída"))).item;
  sqlite
    .prepare("UPDATE representantes SET publicado = 0, ja_publicado = 0 WHERE id = ?")
    .run(excluido.id);
  await chamar(`/api/representantes?id=${excluido.id}&acao=excluir`, { method: "DELETE" });
  assert.match(linhas().at(-1).resumo, /excluído/);
  const arquivado = (await json(await representante("Turma arquivada"))).item;
  await chamar(`/api/representantes?id=${arquivado.id}`, { method: "DELETE" });
  assert.match(linhas().at(-1).resumo, /arquivado/);

  const criarEvento = (titulo) =>
    chamar("/api/eventos", {
      method: "POST",
      corpo: { dados: { titulo, dataInicial: `${anoDoPortal()}-05-10` } },
      esperado: 201,
    });
  const eventoExcluido = (await json(await criarEvento("Evento para documento excluído"))).item;
  const documentoExcluido = (
    await json(
      await chamar("/api/eventos", {
        method: "POST",
        corpo: {
          entidade: "documentos",
          eventoId: eventoExcluido.id,
          dados: { titulo: "Documento excluído", linkExterno: "https://example.test/doc" },
        },
        esperado: 201,
      }),
    )
  ).item;
  await chamar(
    `/api/eventos?entidade=documentos&id=${documentoExcluido.id}&acao=excluir`,
    { method: "DELETE" },
  );
  assert.match(linhas().at(-1).resumo, /Documento de evento.*excluído/);
  const eventoArquivado = (await json(await criarEvento("Evento para documento arquivado"))).item;
  const documentoArquivado = (
    await json(
      await chamar("/api/eventos", {
        method: "POST",
        corpo: {
          entidade: "documentos",
          eventoId: eventoArquivado.id,
          dados: { titulo: "Documento arquivado", linkExterno: "https://example.test/doc" },
        },
        esperado: 201,
      }),
    )
  ).item;
  await chamar(`/api/eventos?entidade=documentos&id=${documentoArquivado.id}`, {
    method: "DELETE",
  });
  assert.match(linhas().at(-1).resumo, /Documento de evento.*arquivado/);
});

test("excluir rascunho fica como exclusão e arquivar fica como arquivamento", async (t) => {
  const { chamar, linhas, criar } = await abrirHistorico(t);
  const rascunho = (await json(criar("Rascunho para excluir"))).item;
  await chamar(`/api/conteudo?id=${rascunho.id}`, { method: "DELETE" });
  assert.match(linhas().at(-1).resumo, /excluído/);
  const evento = await json(
    chamar("/api/eventos", {
      method: "POST",
      corpo: {
        dados: { titulo: "Evento de teste", dataInicial: `${anoDoPortal()}-05-10` },
      },
      esperado: 201,
    }),
  );
  await chamar(`/api/eventos?id=${evento.item.id}&acao=excluir`, { method: "DELETE" });
  assert.match(linhas().at(-1).resumo, /excluído/);
  const reuniao = await json(
    chamar("/api/reunioes", {
      method: "POST",
      corpo: {
        dados: {
          titulo: "Reunião de teste",
          tipo: "representantes",
          data: `${anoDoPortal()}-05-10`,
        },
      },
      esperado: 201,
    }),
  );
  await chamar(`/api/reunioes?id=${reuniao.item.id}`, { method: "DELETE" });
  assert.match(linhas().at(-1).resumo, /arquivada/);
});

test("conflito de visibilidade e falha incerta de envio orientam a conferir", async (t) => {
  const { chamar, bucket, objetos, linhas } = await abrirHistorico(t);
  const arquivo = new FormData();
  arquivo.set("arquivo", new File(["texto fictício"], "texto.txt", { type: "text/plain" }));
  const putOriginal = bucket.put;
  bucket.put = async (...args) => {
    await putOriginal(...args);
    throw new Error("confirmação incerta");
  };
  const falha = await chamar("/api/arquivos", { method: "POST", arquivo, esperado: 503 });
  assert.match((await falha.json()).erro, /não deu para confirmar.*biblioteca.*enviar de novo/i);
  bucket.put = putOriginal;
  assert.equal(objetos.size, 1);
  assert.equal(linhas().at(-1).situacao, "pendente");

  const [chave] = objetos.keys();
  bucket.put = async () => null;
  const conflito = await chamar(`/api/arquivos/${encodeURIComponent(chave)}`, {
    method: "PUT", corpo: { visibilidade: "privada" }, esperado: 409,
  });
  assert.match((await conflito.json()).erro, /arquivo mudou.*biblioteca.*repetir/i);
  bucket.put = putOriginal;
});

test("duas ações ao mesmo tempo na mesma entrada não mexem uma na outra", async (t) => {
  const { sqlite, linhas, criar, d1, chamar } = await abrirHistorico(t);
  // a primeira grava devagar enquanto as outras começam e terminam
  let liberar;
  let chegou;
  const parada = new Promise((resolver) => (liberar = resolver));
  const naRota = new Promise((resolver) => (chegou = resolver));
  let gravacoes = 0;
  const soltar = acompanharBanco(d1, async (sql) => {
    if (!sql.startsWith("INSERT INTO conteudos") || ++gravacoes !== 1) return;
    chegou();
    await parada;
  });
  const primeira = criar("Demorada");
  await naRota;
  const [pendente] = linhas();
  assert.equal(pendente.situacao, "pendente");
  // o relógio da linha volta para mostrar que a conclusão grava a hora em que terminou
  sqlite.exec("UPDATE acoes_painel SET criado_em = '2020-01-01 00:00:00'");
  await criar("Rápida");
  await chamar("/api/conteudo", { method: "POST", corpo: projeto(""), esperado: 400 });
  assert.deepEqual(
    linhas().map(({ id, resumo, situacao }) => [id, resumo, situacao]),
    [
      [pendente.id, "Projeto: tentativa de cadastro", "pendente"],
      [pendente.id + 1, "Projeto “Rápida” criado", "concluida"],
    ],
  );
  liberar();
  await primeira;
  soltar();
  assert.deepEqual(
    linhas().map(({ id, resumo, situacao }) => [id, resumo, situacao]),
    [
      [pendente.id, "Projeto “Demorada” criado", "concluida"],
      [pendente.id + 1, "Projeto “Rápida” criado", "concluida"],
    ],
  );
  assert.equal(
    sqlite
      .prepare("SELECT COUNT(*) AS total FROM acoes_painel WHERE criado_em < datetime('now', '-1 hour')")
      .get().total,
    0,
  );
});

test("a alteração faz uma gravação a mais no histórico e a leitura nenhuma", async (t) => {
  const { chamar, criar, d1 } = await abrirHistorico(t);
  const consultas = [];
  acompanharBanco(d1, (sql) => {
    if (sql.includes("acoes_painel")) consultas.push(sql.split(" ")[0]);
  });
  const contar = async (acao) => {
    consultas.length = 0;
    await acao();
    return [...consultas];
  };
  assert.deepEqual(await contar(() => criar("Contado")), ["INSERT", "UPDATE"]);
  assert.deepEqual(
    await contar(() =>
      chamar("/api/conteudo", { method: "POST", corpo: projeto(""), esperado: 400 }),
    ),
    ["INSERT", "DELETE"],
  );
  assert.deepEqual(await contar(() => chamar("/api/conteudo?tipo=projetos&todos=1")), []);
  assert.deepEqual(await contar(() => chamar("/painel")), []);
});

test("a frase provisória não leva senha, contato nem texto de mensagem", async (t) => {
  const { chamar, sqlite, linhas, senhaAdmin } = await abrirHistorico(t);
  sqlite.exec(`INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem)
    VALUES (77, 'Estudante reservado', '2DS', 'Assunto', 'Título reservado', 'Texto reservado')`);
  const religar = falharAcoes(t, sqlite, "UPDATE");
  await chamar("/api/mensagens", { method: "PUT", corpo: { id: 77, status: "em_analise" } });
  await chamar("/api/acessos", {
    method: "POST",
    corpo: {
      cargo: "apoio",
      login: "loginreservado",
      nome: "Nome reservado",
      novaSenha: "senha.reservada.2026",
      senhaAtual: senhaAdmin,
      confirmado: true,
    },
    esperado: 201,
  });
  await chamar("/api/cargos", {
    method: "PUT",
    corpo: { cargo: "apoio", restaurar: true, senhaAtual: senhaAdmin, confirmado: true },
  });
  religar();
  const resumos = linhas().map(({ resumo }) => resumo);
  assert.deepEqual(resumos.slice(0, 2), [
    "Mensagem #77: tentativa de mudança de situação",
    "Acesso: tentativa de criação",
  ]);
  assert.match(resumos[2], /^Permissões do cargo “.+”: tentativa de mudança$/);
  assert.doesNotMatch(resumos.join(), /reservad|senha/i);
});

test("o histórico de antes da atualização continua aparecendo igual", async (t) => {
  const portal = await abrirPortalMemoria({ entrar: false });
  t.after(() => portal.fechar());
  const { chamar, sqlite, senhaAdmin } = portal;
  await migrar(sqlite, "0028");
  sqlite.exec(`INSERT INTO entradas_painel (id, acesso_id, nome, cargo) VALUES (50, 1, 'Gestão antiga', 'geral');
    INSERT INTO acoes_painel (id, entrada_id, resumo, recurso, criado_em) VALUES
      (4, 50, 'Notícia “Antiga” publicada', 'conteudo', '2025-03-04 12:00:00'),
      (9, 50, 'Turma “3A” arquivada', 'mapa', '2025-05-10 12:00:00')`);
  await migrar(sqlite);
  await chamar("/api/login", {
    method: "POST",
    formulario: { login: "admin", senha: senhaAdmin, geral: "1" },
    esperado: 303,
  });
  const { acoes, total } = await json(chamar("/api/historico-acessos?id=50"));
  assert.equal(total, 2);
  assert.deepEqual(acoes, [
    {
      id: 4,
      resumo: "Notícia “Antiga” publicada",
      criadoEm: "2025-03-04 12:00:00",
      situacao: "concluida",
    },
    {
      id: 9,
      resumo: "Turma “3A” arquivada",
      criadoEm: "2025-05-10 12:00:00",
      situacao: "concluida",
    },
  ]);
});

test("o cookie repetido não deixa uma alteração fora do histórico", async (t) => {
  const { responder, cookies, linhas, projetos } = await abrirHistorico(t);
  const sessao = cookies.get("gecep_sessao");
  const enviar = async (titulo, cookie) => {
    const resposta = await responder(
      new Request("http://localhost/api/conteudo", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json", cookie },
        body: JSON.stringify(projeto(titulo)),
      }),
    );
    return resposta.status;
  };
  assert.equal(await enviar("Válido depois", `gecep_sessao=x; gecep_sessao=${sessao}`), 201);
  assert.equal(await enviar("Quebrado depois", `gecep_sessao=${sessao}; gecep_sessao=%`), 201);
  assert.equal(await enviar("Inválido depois", `gecep_sessao=${sessao}; gecep_sessao=x`), 401);
  assert.deepEqual(projetos(), ["Válido depois", "Quebrado depois"]);
  assert.deepEqual(
    linhas().map(({ resumo }) => resumo),
    ["Projeto “Válido depois” criado", "Projeto “Quebrado depois” criado"],
  );
});
