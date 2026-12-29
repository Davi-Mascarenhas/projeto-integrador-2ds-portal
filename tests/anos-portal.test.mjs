// testa a passagem de gestão com um banco descartável e anos independentes da série
import test from "node:test";
import assert from "node:assert/strict";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { comRelogio } from "./apoio/relogio.mjs";
import * as periodos from "../app/conteudo/periodos.ts";
import { arquivarCiclosEscolares } from "../db/ciclos-anuais.ts";
import { calendarioInicial2026 } from "../app/servicos/calendarios-2026.ts";
import {
  calendarioVazio,
  calcularFaltas,
  preverAusencias,
  validarCalendario,
} from "../app/servicos/calendario.ts";

const { anoDoPortal, dataDoPortal } = periodos;
const dezembro = "2026-12-27T12:00:00-03:00";
const fimDoAno = "2026-12-31T23:59:00-03:00";
const anoNovo = "2027-01-01T00:01:00-03:00";
const janeiro = "2027-01-02T12:00:00-03:00";
const marco = "2027-03-15T12:00:00-03:00";

test("turmas de outros anos não ocupam salas e arquivar encerra os representantes ligados", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite } = portal;
  const ano = anoDoPortal();
  try {
    const sala = (
      await (
        await chamar("/api/mapa", {
          method: "POST",
          corpo: {
            entidade: "locais",
            dados: {
              nome: "Sala anual fictícia",
              tipo: "sala_aula",
              ala: "Par",
              ativo: true,
              publicado: true,
            },
          },
          esperado: 201,
        })
      ).json()
    ).item;
    const dados = {
      nome: "3I fictícia",
      ano,
      serie: "3",
      turma: "I",
      nivelEnsino: "medio",
      tipo: "aula_regular",
      turno: "manha",
      ativo: true,
      publicado: true,
      salaId: sala.id,
    };
    const turma = (
      await (
        await chamar("/api/mapa", {
          method: "POST",
          corpo: { entidade: "turmas", dados },
          esperado: 201,
        })
      ).json()
    ).item;
    const futura = (
      await (
        await chamar("/api/mapa", {
          method: "POST",
          corpo: { entidade: "turmas", dados: { ...dados, ano: ano + 1 } },
          esperado: 201,
        })
      ).json()
    ).item;
    assert.equal(futura.ativo, false);
    assert.equal(futura.publicado, false);
    assert.equal(futura.ano, ano + 1);
    const membro = {
      nome: "Pessoa fictícia",
      turmaAtividadeId: turma.id,
      turma: turma.nome,
      nivelEnsino: "medio",
      serie: "3",
      turno: "manha",
      funcao: "titular",
      ativo: true,
      publicado: true,
    };
    const representante = (
      await (
        await chamar("/api/representantes", {
          method: "POST",
          corpo: { dados: membro },
          esperado: 201,
        })
      ).json()
    ).item;
    assert.equal(representante.ano, ano);
    await chamar("/api/representantes", {
      method: "POST",
      corpo: { dados: { ...membro, turmaAtividadeId: futura.id } },
      esperado: 400,
    });
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "turmas", id: turma.id, dados: { ativo: false } },
    });
    const arquivado = (
      await (await chamar(`/api/representantes/${representante.id}?todos=1`)).json()
    ).item;
    assert.equal(arquivado.ativo, false);
    assert.equal(arquivado.publicado, false);
    assert.equal(arquivado.ano, ano);
    assert.ok(arquivado.arquivadoEm);
    assert.equal(
      sqlite
        .prepare("SELECT COUNT(*) total FROM ensalamentos WHERE local_id=? AND ativo=1")
        .get(sala.id).total,
      0,
    );
    await chamar("/api/representantes", {
      method: "PUT",
      corpo: { id: representante.id, dados: { observacaoPublica: "Histórico preservado" } },
    });
    const arquivo = (
      await (await chamar(`/api/representantes?todos=1&arquivado=1&ano=${ano}`)).json()
    ).itens;
    assert.equal(
      arquivo.some((item) => item.id === representante.id),
      true,
    );
  } finally {
    await portal.fechar();
  }
});

test("a virada para o próximo ano arquiva turmas e mantém salas e retratos antigos", async () => {
  const portal = await abrirPortalMemoria();
  const { sqlite } = portal;
  const ano = anoDoPortal();
  try {
    const cadastrarTurma = (anoTurma) =>
      sqlite
        .prepare(
          "INSERT INTO turmas_atividades (ano,nome,nome_normalizado,turno,tipo,ativo,publicado) VALUES (?,'Turma fictícia','turma ficticia','manha','aula_regular',1,1) RETURNING id",
        )
        .get(anoTurma).id;
    const turmasAtivas = (anoTurma) =>
      sqlite
        .prepare("SELECT COUNT(*) total FROM turmas_atividades WHERE ano=? AND ativo=1")
        .get(anoTurma).total;
    const preparar = (sql, valores = []) => ({
      bind: (...dados) => preparar(sql, dados),
      first: async () => sqlite.prepare(sql).get(...valores) ?? null,
      executar: () => {
        const retorno = sqlite.prepare(sql).run(...valores);
        return { success: true, meta: { changes: Number(retorno.changes) } };
      },
    });
    const d1 = {
      prepare: preparar,
      batch: async (comandos) => comandos.map((item) => item.executar()),
    };
    const salas = sqlite.prepare("SELECT COUNT(*) total FROM locais_colegio").get().total;
    let encerrada = cadastrarTurma(ano);
    // a turma nova de uma virada é a que será arquivada na seguinte
    for (const proximo of [ano + 1, ano + 2]) {
      const nova = cadastrarTurma(proximo);
      assert.ok(turmasAtivas(proximo - 1) > 0);
      await arquivarCiclosEscolares(proximo, d1, `${proximo}-01-01`);
      assert.equal(turmasAtivas(proximo - 1), 0);
      assert.equal(turmasAtivas(proximo), 1);
      assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM locais_colegio").get().total, salas);
      assert.deepEqual(
        {
          ...sqlite
            .prepare("SELECT ano, ativo, publicado FROM turmas_atividades WHERE id=?")
            .get(encerrada),
        },
        { ano: proximo - 1, ativo: 0, publicado: 0 },
      );
      encerrada = nova;
    }
    assert.equal(anoDoPortal(new Date("2027-01-01T02:59:59Z")), 2026);
    assert.equal(anoDoPortal(new Date("2027-01-01T03:00:00Z")), 2027);
    assert.equal(dataDoPortal(new Date("2027-01-01T02:59:59Z")), "2026-12-31");
  } finally {
    await portal.fechar();
  }
});

// confere os dois lados da meia-noite do paraná em duas viradas seguidas
test("a turma fica no mapa às 23:59 de 31/12 e sai às 00:01 do ano novo", async () => {
  for (const ano of [2026, 2027]) {
    const portal = await comRelogio(`${ano}-12-31T23:59:00-03:00`, () => abrirPortalMemoria());
    const visitar = async (caminho) => (await portal.chamar(caminho, { jar: new Map() })).json();
    try {
      const turma = await comRelogio(`${ano}-12-31T23:59:00-03:00`, async () => {
        assert.equal(anoDoPortal(), ano);
        assert.equal(dataDoPortal(), `${ano}-12-31`);
        const resposta = await portal.chamar("/api/mapa", {
          method: "POST",
          corpo: {
            entidade: "turmas",
            dados: {
              nome: "3V fictícia",
              ano,
              serie: "3",
              turma: "V",
              nivelEnsino: "medio",
              tipo: "aula_regular",
              turno: "manha",
              ativo: true,
              publicado: true,
            },
          },
          esperado: 201,
        });
        const { item } = await resposta.json();
        const { turmas } = await visitar("/api/mapa");
        assert.ok(turmas.some(({ id }) => id === item.id));
        return item;
      });
      await comRelogio(`${ano + 1}-01-01T00:01:00-03:00`, async () => {
        assert.equal(anoDoPortal(), ano + 1);
        assert.equal(dataDoPortal(), `${ano + 1}-01-01`);
        const { turmas } = await visitar("/api/mapa");
        assert.ok(!turmas.some(({ id }) => id === turma.id));
        const guardada = portal.sqlite
          .prepare("SELECT ano, ativo, publicado FROM turmas_atividades WHERE id = ?")
          .get(turma.id);
        assert.deepEqual({ ...guardada }, { ano, ativo: 0, publicado: 0 });
      });
    } finally {
      await portal.fechar();
    }
  }
});

test("projetos começam no ano atual e o arquivo continua consultável", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  const ano = anoDoPortal();
  try {
    const projeto = {
      titulo: "Projeto fictício anual",
      categoria: "Teste",
      estado: "Planejado",
      texto: "Descrição fictícia",
      ano: ano - 1,
    };
    const antigo = (
      await (
        await chamar("/api/conteudo", {
          method: "POST",
          corpo: { tipo: "projetos", dados: projeto, publicado: true },
          esperado: 201,
        })
      ).json()
    ).item;
    assert.equal(antigo.arquivadoAno, true);
    assert.equal(
      (await (await chamar("/api/conteudo?tipo=projetos", { jar: new Map() })).json()).itens.some(
        (item) => item.id === antigo.id,
      ),
      false,
    );
    assert.equal(
      (
        await (
          await chamar(`/api/conteudo?tipo=projetos&ano=${ano - 1}`, { jar: new Map() })
        ).json()
      ).itens.some((item) => item.id === antigo.id),
      true,
    );
    assert.equal(
      (await (await chamar("/api/conteudo?tipo=projetos&todos=1")).json()).itens.some(
        (item) => item.id === antigo.id,
      ),
      true,
    );
  } finally {
    await portal.fechar();
  }
});

// mantém vagas e edições anteriores acessíveis sem preencher as listas de uma nova gestão
test("equipe eventos campeonatos e reuniões separam o ano atual do histórico", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite } = portal;
  const ano = anoDoPortal();
  try {
    for (const periodo of [ano - 1, ano]) {
      sqlite
        .prepare(
          "INSERT INTO conteudos (tipo,titulo,dados_json,publicado) VALUES ('membros',?,?,1)",
        )
        .run(
          `Pessoa fictícia ${periodo}`,
          JSON.stringify({
            nome: `Pessoa fictícia ${periodo}`,
            ano: periodo,
            cargoChave: "esportes",
            vaga: "diretor-1",
            diretoria: "Gestão fictícia",
            turno: "manha",
          }),
        );
      sqlite
        .prepare(
          "INSERT INTO eventos_internos (slug,titulo,data_inicial,publicado) VALUES (?,?,?,1)",
        )
        .run(`evento-${periodo}`, `Evento fictício ${periodo}`, `${periodo}-11-10`);
      sqlite
        .prepare(
          "INSERT INTO campeonatos (slug,nome,modalidade,ano,publicado) VALUES (?,?,'futsal',?,1)",
        )
        .run(`copa-${periodo}`, `Copa fictícia ${periodo}`, periodo);
      sqlite
        .prepare(
          "INSERT INTO reunioes (slug,titulo,tipo,data,publicado) VALUES (?,?,'interna_gecep',?,1)",
        )
        .run(`reuniao-${periodo}`, `Reunião fictícia ${periodo}`, `${periodo}-11-10`);
    }
    const equipe = (await (await chamar("/api/equipe-presencas")).json()).itens;
    assert.deepEqual(
      equipe.map((item) => item.nome),
      [`Pessoa fictícia ${ano}`],
    );
    const antiga = (
      await (await chamar(`/api/conteudo?tipo=membros&ano=${ano - 1}`, { jar: new Map() })).json()
    ).itens;
    assert.ok(antiga.some((item) => item.dados.nome === `Pessoa fictícia ${ano - 1}`));
    for (const recurso of ["eventos", "interclasses", "reunioes"]) {
      const atuais = (await (await chamar(`/api/${recurso}`, { jar: new Map() })).json()).itens;
      assert.equal(atuais.length, 1);
      assert.match(atuais[0].titulo || atuais[0].nome, new RegExp(String(ano)));
      const arquivo = (
        await (
          await chamar(`/api/${recurso}?ano=${ano - 1}&situacao=arquivado`, { jar: new Map() })
        ).json()
      ).itens;
      assert.equal(arquivo.length, 1);
      assert.match(arquivo[0].titulo || arquivo[0].nome, new RegExp(String(ano - 1)));
      const privado = (
        await (await chamar(`/api/${recurso}?todos=1&ano=${ano - 1}&situacao=arquivado`)).json()
      ).itens;
      assert.equal(privado.length, 1);
    }
  } finally {
    await portal.fechar();
  }
});

test("o seletor mantém só atalhos e pagina as notícias dentro do grupo", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite } = portal;
  const ano = anoDoPortal();
  try {
    const inserir = sqlite.prepare(
      "INSERT INTO conteudos (tipo,titulo,dados_json,publicado) VALUES ('noticias',?,?,1)",
    );
    for (let indice = 0; indice < 65; indice += 1)
      inserir.run(
        `Busca fictícia ${indice}`,
        JSON.stringify({
          data: `${ano}-11-10`,
          titulo: `Busca fictícia ${indice}`,
          resumo: "Texto fictício",
        }),
      );
    const raiz = await (await chamar("/api/paginas")).json();
    assert.ok(raiz.itens.length < 30);
    assert.equal(
      raiz.itens.some((item) => /^\/noticias\/\d/.test(item.url)),
      false,
    );
    const primeira = await (
      await chamar(`/api/paginas?grupo=noticias&ano=${ano}&busca=Busca%20fictícia`)
    ).json();
    const segunda = await (
      await chamar(`/api/paginas?grupo=noticias&ano=${ano}&busca=Busca%20fictícia&pagina=2`)
    ).json();
    assert.equal(primeira.itens.length, 20);
    assert.equal(primeira.total, 65);
    assert.notEqual(primeira.itens[0].url, segunda.itens[0].url);
    const busca = await (
      await chamar(`/api/paginas?grupo=noticias&ano=${ano}&busca=Busca%20fictícia%2064`)
    ).json();
    assert.equal(busca.total, 1);
    await chamar("/api/paginas?grupo=inventado", { esperado: 400 });
  } finally {
    await portal.fechar();
  }
});

test("a margem vira dias completos e aulas parciais seguindo apenas dias letivos", () => {
  const calendario = calendarioInicial2026("anual");
  const resultado = preverAusencias(calendario, 50, "2026-01-01", "2026-12-31", 6, "2026-11-10");
  assert.equal(resultado.dias, 8);
  assert.equal(resultado.ate, "2026-11-19");
  assert.equal(resultado.proximoDia, "2026-11-23");
  assert.equal(resultado.aulasParciais, 2);
  assert.equal(preverAusencias(calendario, 0, "2026-01-01", "2026-12-31", 6, "2026-11-10").dias, 0);
  const novo = calendarioVazio(2027, "anual");
  novo.dias.find((dia) => dia.data === "2027-03-06").letivo = true;
  novo.dias.find((dia) => dia.data === "2027-03-06").tipo = "letivo";
  assert.equal(calcularFaltas(validarCalendario(novo), "2027-03-06", "2027-03-06").aulas, 6);
  novo.inicioTerceiroTrimestre = "2027-01-01";
  assert.throws(() => validarCalendario(novo), /trimestre/);
});

// confere a virada uma vez por dia mesmo quando duas páginas abrem juntas
test("a consulta diária preserva mandatos encerrados e atualiza o arquivo à meia-noite do paraná", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-31T02:59:00Z") });
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { d1, chamar, sqlite } = portal;
  const turma = sqlite
    .prepare(
      "SELECT id, nome, turno FROM turmas_atividades WHERE publicado = 1 AND ativo = 1 AND ano = 2026 LIMIT 1",
    )
    .get();
  const criar = async (inicioMandato, fimMandato) => {
    const resposta = await chamar("/api/representantes", {
      method: "POST",
      esperado: 201,
      corpo: {
        dados: {
          nome: "Titular de teste",
          turmaAtividadeId: turma.id,
          turma: turma.nome,
          turno: turma.turno,
          nivelEnsino: "medio",
          serie: "3",
          funcao: "titular",
          ativo: true,
          inicioMandato,
          fimMandato,
        },
      },
    });
    return (await resposta.json()).item.id;
  };
  const anterior = await criar("2026-01-01", "2026-12-29");
  const atual = await criar("2026-12-30", "2026-12-30");
  const ler = (id) =>
    sqlite
      .prepare(
        "SELECT ativo, publicado, ja_publicado, arquivado_em FROM representantes WHERE id = ?",
      )
      .get(id);
  assert.ok(ler(anterior).arquivado_em);
  assert.equal(ler(anterior).ja_publicado, 1);
  assert.equal(ler(atual).ativo, 1);

  const preparar = t.mock.method(d1, "prepare");
  const conferir = () => chamar("/api/limites?acao=login", { jar: new Map() });
  const revisoes = () =>
    preparar.mock.calls.filter(({ arguments: [sql] }) =>
      sql.includes("UPDATE representantes SET ativo = 0"),
    ).length;
  await chamar("/api/acessos");
  await conferir();
  assert.equal(revisoes(), 0);
  t.mock.timers.setTime(Date.parse("2026-12-31T03:00:00Z"));
  await Promise.all([conferir(), conferir()]);
  assert.ok(ler(atual).arquivado_em);
  assert.equal(ler(atual).publicado, 0);
  assert.equal(revisoes(), 1);
  t.mock.timers.setTime(Date.parse("2027-01-01T03:00:00Z"));
  await conferir();
  assert.equal(revisoes(), 2);
  assert.equal(
    sqlite.prepare("SELECT ativo FROM turmas_atividades WHERE id = ?").get(turma.id).ativo,
    0,
  );
});

// consulta como visitante e publica como gestão no mesmo banco
async function abrirVirada(t) {
  const portal = await comRelogio(dezembro, () => abrirPortalMemoria());
  t.after(() => portal.fechar());
  const { chamar, senhaAdmin } = portal;
  const visitante = () => ({ jar: new Map() });
  return {
    ...portal,
    // a sessão de dezembro já terminou quando o relógio avança
    entrar: () =>
      chamar("/api/login", {
        method: "POST",
        esperado: 303,
        formulario: { login: "admin", senha: senhaAdmin, geral: "1" },
      }),
    html: async (caminho) => (await chamar(caminho, visitante())).text(),
    json: async (caminho) => (await chamar(caminho, visitante())).json(),
    titulos: async (caminho) =>
      (await (await chamar(caminho, visitante())).json()).itens.map(
        (item) => item.titulo || item.nome,
      ),
    async criar(caminho, corpo) {
      const resposta = await chamar(caminho, { method: "POST", esperado: 201, corpo });
      return (await resposta.json()).item;
    },
    integrante: (nome, ano, publicado = true) => ({
      tipo: "membros",
      publicado,
      senhaProximaGestao: senhaAdmin,
      dados: { nome, ano, cargoChave: "apoio", vaga: "apoio" },
    }),
  };
}

const projetoDe = (titulo, ano, publicado = true) => ({
  tipo: "projetos",
  publicado,
  dados: { titulo, ano, categoria: "Teste", estado: "Planejado", texto: "Descrição fictícia" },
});
const noticiaDe = (titulo, data, publicado = true) => ({
  tipo: "noticias",
  publicado,
  dados: { titulo, data, categoria: "Comunicado", resumo: "Resumo fictício" },
});

test("só o ano que já passou conta como arquivado", () => {
  const { situacaoDoAno, situacaoDoPeriodo } = periodos;
  assert.equal(situacaoDoAno(2025, 2026), "arquivado");
  assert.equal(situacaoDoAno(2026, 2026), "atual");
  assert.equal(situacaoDoAno(2027, 2026), "futuro");
  // o que atravessa a virada continua atual nos dois anos
  assert.equal(situacaoDoPeriodo("2026-12-28", "2027-01-05", 2026), "atual");
  assert.equal(situacaoDoPeriodo("2026-12-28", "2027-01-05", 2027), "atual");
  assert.equal(situacaoDoPeriodo("2026-12-28", "2027-01-05", 2028), "arquivado");
  assert.equal(situacaoDoPeriodo("2027-02-10", "", 2026), "futuro");
  assert.equal(situacaoDoPeriodo("", "", 2026), "atual");
  const { anoAnteriorPublicado } = periodos;
  assert.equal(anoAnteriorPublicado([2024, 2026, 2028], null, 2027), 2026);
  assert.equal(anoAnteriorPublicado([2026, 2027], 2026, 2027), null);
  assert.equal(anoAnteriorPublicado([], 2025, 2027), 2025);
  assert.equal(anoAnteriorPublicado([], null, 2027), null);
});

test("o filtro público só segue pelos próximos anos quando a pessoa não escolhe um", async () => {
  const { anoDaConsulta, anoDaSituacao, anoEmDiante } = periodos;
  await comRelogio(dezembro, async () => {
    for (const situacao of ["proximo", "agendada"]) {
      assert.equal(anoDaSituacao(situacao, "2026"), anoEmDiante);
      for (const ano of ["2025", "2027", ""]) assert.equal(anoDaSituacao(situacao, ano), ano);
      // trocar de situação desfaz a escolha automática
      assert.equal(anoDaSituacao("encerrado", anoEmDiante, situacao), "2026");
    }
    assert.equal(anoDaSituacao("arquivado", "2026"), "");
    assert.equal(anoDaSituacao("arquivado", anoEmDiante, "proximo"), "");
    assert.equal(anoDaSituacao("arquivado", "2025"), "2025");
    assert.equal(anoDaSituacao("encerrado", "", "arquivado"), "2026");
    assert.equal(anoDaSituacao("proximo", "", "arquivado"), anoEmDiante);
    assert.equal(anoDaConsulta(anoEmDiante), "");
    assert.equal(anoDaConsulta("2026"), "2026");
    assert.equal(anoDaConsulta(""), "todos");
  });
});

test("o selo dos próximos anos mostra para quando está agendado", async () => {
  const { seloAgendado } = periodos;
  await comRelogio(dezembro, async () => {
    assert.equal(seloAgendado("proximo", "2027-02-10"), "Agendado para 2027");
    assert.equal(seloAgendado("agendada", "2027-03-05"), "Agendado para 2027");
    assert.equal(seloAgendado("proximo", 2027), "Agendado para 2027");
    for (const [situacao, data] of [
      ["proximo", "2026-12-30"],
      ["cancelado", "2027-02-10"],
      ["proximo", ""],
      ["proximo", null],
    ])
      assert.equal(seloAgendado(situacao, data), "");
  });
});

test("a central trata o interclasse do próximo ano como o do ano atual", async (t) => {
  const { criar, json, chamar } = await abrirVirada(t);
  await comRelogio(dezembro, async () => {
    const itens = {};
    for (const ano of [2026, 2027])
      itens[ano] = await criar("/api/interclasses", {
        dados: { nome: `Copa de ${ano}`, ano, modalidade: "Futsal", publicado: true, ativo: true },
      });
    for (const situacao of ["proximo", "em_andamento", "adiado", "encerrado", "cancelado"]) {
      for (const { id } of Object.values(itens))
        await chamar("/api/interclasses", { method: "PUT", corpo: { id, dados: { situacao } } });
      const central = await json("/api/eventos?central=1");
      const nomes = central.interclassesEmAndamento.map((item) => item.nome).sort();
      const esperado = situacao === "em_andamento" ? ["Copa de 2026", "Copa de 2027"] : [];
      assert.deepEqual(nomes, esperado, situacao);
    }
  });
});

test("registros sem data ou sem ano continuam no arquivo do painel", async (t) => {
  const { criar, chamar, titulos } = await abrirVirada(t);
  const { arquivadoNoPainel } = periodos;
  await comRelogio(dezembro, async () => {
    assert.equal(arquivadoNoPainel(""), true);
    assert.equal(arquivadoNoPainel(null), true);
    assert.equal(arquivadoNoPainel(2025), true);
    assert.equal(arquivadoNoPainel("2026-12-28", "2027-01-05"), false);
    assert.equal(arquivadoNoPainel("2027-02-10"), false);
    const comum = { titulo: "Sem data", publicado: true, ativo: true };
    await criar("/api/eventos", { dados: comum });
    await criar("/api/reunioes", { dados: { ...comum, tipo: "interna_gecep" } });
    for (const recurso of ["eventos", "reunioes"]) {
      const painel = await (await chamar(`/api/${recurso}?todos=1&situacao=arquivado`)).json();
      assert.equal(painel.itens.length, 1, recurso);
      assert.deepEqual(await titulos(`/api/${recurso}?situacao=arquivado&ano=todos`), ["Sem data"]);
      assert.deepEqual(await titulos(`/api/${recurso}`), []);
    }
  });
});

test("o que é publicado em dezembro para o ano seguinte aparece em próximos", async (t) => {
  const { criar, chamar, json, titulos } = await abrirVirada(t);
  await comRelogio(dezembro, async () => {
    const futuro = { publicado: true, ativo: true };
    await criar("/api/eventos", {
      dados: { ...futuro, titulo: "Volta às aulas", dataInicial: "2027-02-10" },
    });
    await criar("/api/eventos", {
      dados: { titulo: "Evento em rascunho", dataInicial: "2027-02-11" },
    });
    await criar("/api/reunioes", {
      dados: {
        ...futuro,
        titulo: "Primeira reunião",
        tipo: "interna_gecep",
        data: "2027-03-05",
        situacao: "agendada",
      },
    });
    await criar("/api/interclasses", {
      dados: { ...futuro, nome: "Copa de verão", modalidade: "Futsal", ano: 2027 },
    });
    const central = await json("/api/eventos?central=1");
    assert.deepEqual(
      central.proximosEventos.map((item) => item.titulo),
      ["Volta às aulas"],
    );
    for (const [recurso, situacao, titulo] of [
      ["eventos", "proximo", "Volta às aulas"],
      ["reunioes", "agendada", "Primeira reunião"],
      ["interclasses", "proximo", "Copa de verão"],
    ]) {
      assert.deepEqual(await titulos(`/api/${recurso}`), [titulo]);
      assert.deepEqual(await titulos(`/api/${recurso}?situacao=${situacao}`), [titulo]);
      assert.deepEqual(await titulos(`/api/${recurso}?ano=2026`), []);
      assert.deepEqual(await titulos(`/api/${recurso}?situacao=${situacao}&ano=2026`), []);
      assert.deepEqual(await titulos(`/api/${recurso}?ano=2027`), [titulo]);
      assert.deepEqual(await titulos(`/api/${recurso}?ano=seguintes`), [titulo]);
      assert.deepEqual(await titulos(`/api/${recurso}?situacao=arquivado`), []);
      const arquivo = await chamar(`/api/${recurso}?todos=1&situacao=arquivado`);
      assert.deepEqual((await arquivo.json()).itens, [], recurso);
    }
    const projeto = await criar("/api/conteudo", projetoDe("Projeto de 2027", 2027));
    assert.equal(projeto.arquivadoAno, false);
  });
});

test("o arquivo sem ano reúne os anos anteriores e deixa de fora o que saiu do ar", async (t) => {
  const { criar, chamar, entrar, titulos } = await abrirVirada(t);
  const recursos = [
    ["eventos", (titulo) => ({ titulo, dataInicial: "2026-10-10" })],
    ["reunioes", (titulo) => ({ titulo, tipo: "interna_gecep", data: "2026-10-10" })],
    ["interclasses", (nome) => ({ nome, modalidade: "Futsal", ano: 2026 })],
  ];
  await comRelogio(dezembro, async () => {
    for (const [recurso, dados] of recursos) {
      for (const titulo of ["Continua no ar", "Saiu do ar"]) {
        const item = await criar(`/api/${recurso}`, {
          dados: { ...dados(titulo), publicado: true, ativo: true },
        });
        if (titulo === "Saiu do ar")
          await chamar(`/api/${recurso}?id=${item.id}&acao=arquivar`, { method: "DELETE" });
      }
      assert.deepEqual(await titulos(`/api/${recurso}?situacao=arquivado`), []);
    }
  });
  for (const instante of [anoNovo, janeiro, marco])
    await comRelogio(instante, async () => {
      await entrar();
      for (const [recurso] of recursos) {
        assert.deepEqual(await titulos(`/api/${recurso}`), [], recurso);
        for (const filtro of ["", "&ano=2026", "&ano=todos"])
          assert.deepEqual(
            await titulos(`/api/${recurso}?situacao=arquivado${filtro}`),
            ["Continua no ar"],
            `${recurso} ${filtro}`,
          );
        for (const ano of ["2025", "2027", "2028", "abcd", "0000"])
          assert.deepEqual(await titulos(`/api/${recurso}?situacao=arquivado&ano=${ano}`), []);
        const painel = await (await chamar(`/api/${recurso}?todos=1&situacao=arquivado`)).json();
        assert.equal(painel.itens.length, 2, recurso);
      }
    });
});

test("o evento que atravessa a virada só vai para o arquivo no ano seguinte ao término", async (t) => {
  const { criar, json, titulos } = await abrirVirada(t);
  await comRelogio(dezembro, () =>
    criar("/api/eventos", {
      dados: {
        titulo: "Acampamento de férias",
        dataInicial: "2026-12-28",
        dataFinal: "2027-01-05",
        situacao: "em_andamento",
        publicado: true,
        ativo: true,
      },
    }),
  );
  const titulo = ["Acampamento de férias"];
  for (const instante of [dezembro, fimDoAno, anoNovo, janeiro, marco])
    await comRelogio(instante, async () => {
      const { acontecendoAgora } = await json("/api/eventos?central=1");
      assert.deepEqual(
        acontecendoAgora.map((item) => item.titulo),
        titulo,
        instante,
      );
      for (const ano of [2026, 2027])
        assert.deepEqual(await titulos(`/api/eventos?ano=${ano}`), titulo);
      assert.deepEqual(await titulos("/api/eventos?situacao=arquivado"), []);
    });
  await comRelogio("2028-01-01T00:01:00-03:00", async () => {
    assert.deepEqual(await titulos("/api/eventos"), []);
    assert.deepEqual(await titulos("/api/eventos?situacao=arquivado"), titulo);
  });
});

test("sem conteúdo do ano novo as páginas avisam e levam ao último ano publicado", async (t) => {
  const { criar, html, json, chamar, entrar, integrante, sqlite } = await abrirVirada(t);
  await comRelogio(dezembro, async () => {
    await criar("/api/conteudo", integrante("Pessoa de 2026", 2026));
    await criar("/api/conteudo", projetoDe("Projeto de 2026", 2026));
    await criar("/api/conteudo", noticiaDe("Notícia de 2026", "2026-12-20"));
    // nada disso pode chegar ao público antes de ser publicado
    await criar("/api/conteudo", integrante("Rascunho da gestão", 2027, false));
    await criar("/api/conteudo", projetoDe("Rascunho de projeto", 2027, false));
    await criar("/api/conteudo", noticiaDe("Rascunho de notícia", "2027-01-01", false));
  });
  const avisos = [
    ["/gestao", "A gestão de 2027 ainda não foi publicada", "Ver gestão de 2026"],
    ["/projetos", "Os projetos de 2027 ainda não foram publicados", "Ver projetos de 2026"],
    ["/noticias", "As notícias de 2027 ainda não foram publicadas", "Ver notícias de 2026"],
    ["/", "As notícias de 2027 ainda não foram publicadas", "Ver notícias de 2026"],
  ];
  for (const instante of [dezembro, fimDoAno])
    await comRelogio(instante, async () => {
      for (const [rota] of avisos)
        assert.doesNotMatch(await html(rota), /ainda não f(oi|oram) publicad|Rascunho d/, rota);
      assert.match(await html("/gestao"), /Pessoa de 2026/);
    });
  for (const instante of [anoNovo, janeiro, marco])
    await comRelogio(instante, async () => {
      for (const [rota, aviso, botao] of avisos) {
        const pagina = await html(rota);
        assert.ok(pagina.includes(aviso), `${rota} em ${instante}`);
        assert.ok(pagina.includes(botao), `${rota} em ${instante}`);
        // o ano anterior só aparece depois da escolha
        assert.doesNotMatch(pagina, /(Pessoa|Projeto|Notícia) de 2026|Rascunho d/, rota);
      }
      const { itens } = await json("/api/conteudo?tipo=membros&ano=todos");
      assert.deepEqual(
        itens.map((item) => item.titulo),
        ["Pessoa de 2026"],
      );
      assert.equal(itens[0].arquivadoAno, true);
      assert.match(await html("/"), /href="\/noticias\?ano=2026"/);
    });
  await comRelogio(janeiro, async () => {
    await entrar();
    // publicar o que estava guardado tira o aviso na visita seguinte
    for (const titulo of ["Rascunho da gestão", "Rascunho de projeto", "Rascunho de notícia"]) {
      const linha = sqlite.prepare("SELECT * FROM conteudos WHERE titulo = ?").get(titulo);
      const dados = JSON.parse(linha.dados_json);
      delete dados.anoGestaoAutorizado;
      await chamar("/api/conteudo", {
        method: "PUT",
        corpo: { id: linha.id, tipo: linha.tipo, publicado: true, dados },
      });
    }
    for (const [rota] of avisos)
      assert.doesNotMatch(await html(rota), /ainda não f(oi|oram) publicad/, rota);
    assert.match(await html("/gestao"), /Rascunho da gestão/);
    assert.doesNotMatch(await html("/gestao"), /Pessoa de 2026/);
    // sem destaque a tela inicial volta ao texto de sempre
    assert.match(await html("/"), /Nenhuma notícia em destaque no momento/);
    const { itens } = await json("/api/conteudo?tipo=membros&ano=2026");
    assert.ok(itens.some((item) => item.titulo === "Pessoa de 2026"));
  });
});

test("o ano escolhido no endereço das notícias continua abrindo", async (t) => {
  const { criar, html } = await abrirVirada(t);
  await comRelogio(dezembro, async () => {
    await criar("/api/conteudo", noticiaDe("Notícia de 2026", "2026-12-20"));
    await criar("/api/conteudo", noticiaDe("Rascunho de notícia", "2027-01-01", false));
  });
  for (const instante of [dezembro, janeiro, marco])
    await comRelogio(instante, async () => {
      assert.match(await html("/noticias?ano=2026"), /Notícia de 2026/);
      assert.match(await html("/noticias?ano=todos"), /Notícia de 2026/);
      for (const ano of ["2019", "2027", "2028"])
        assert.ok(!/(Notícia|Rascunho) de /.test(await html(`/noticias?ano=${ano}`)), ano);
      // um ano inválido abre o atual
      const atual = new RegExp(`Ano: <strong>${anoDoPortal()}<`);
      for (const ano of ["", "abc", "99999"])
        assert.ok(atual.test(await html(`/noticias?ano=${ano}`)), ano);
      // ano repetido abre com o primeiro valor informado
      assert.match(await html("/noticias?ano=2026&ano=2027"), /Ano: <strong>2026</);
    });
});

test("a virada não apaga registros e guarda turmas e representantes no painel", async (t) => {
  const { criar, chamar, entrar, json, sqlite } = await abrirVirada(t);
  const turma = await comRelogio(dezembro, async () => {
    const item = await criar("/api/mapa", {
      entidade: "turmas",
      dados: {
        nome: "3Z fictícia",
        ano: 2026,
        serie: "3",
        turma: "Z",
        nivelEnsino: "medio",
        tipo: "aula_regular",
        turno: "manha",
        ativo: true,
        publicado: true,
      },
    });
    await criar("/api/representantes", {
      dados: {
        nome: "Pessoa fictícia",
        turmaAtividadeId: item.id,
        turma: item.nome,
        nivelEnsino: "medio",
        serie: "3",
        turno: "manha",
        funcao: "titular",
        ativo: true,
        publicado: true,
      },
    });
    return item;
  });
  const tabelas = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map(({ name }) => name);
  const contar = () =>
    Object.fromEntries(
      tabelas.map((nome) => [
        nome,
        sqlite.prepare(`SELECT COUNT(*) total FROM "${nome}"`).get().total,
      ]),
    );
  await comRelogio(fimDoAno, () => json("/api/mapa"));
  const antes = contar();
  for (const instante of [anoNovo, janeiro, marco])
    await comRelogio(instante, async () => {
      const { turmas } = await json("/api/mapa");
      assert.ok(!turmas.some((item) => item.id === turma.id));
      assert.deepEqual(contar(), antes);
    });
  await comRelogio(marco, async () => {
    await entrar();
    const painel = await (await chamar("/api/mapa?todos=1&secao=turmas&ano=2026")).json();
    assert.ok(painel.turmas.some((item) => item.id === turma.id));
    const mandatos = await chamar("/api/representantes?todos=1&arquivado=1&ano=2026");
    assert.ok((await mandatos.json()).itens.some((item) => item.turmaAtividadeId === turma.id));
  });
});

const turmaDe = (nome, outros = {}) => ({
  entidade: "turmas",
  dados: {
    nome,
    ano: 2026,
    serie: "3",
    turma: "Z",
    nivelEnsino: "medio",
    tipo: "aula_regular",
    turno: "manha",
    ativo: true,
    publicado: true,
    ...outros,
  },
});
const salaDe = (nome) => ({
  entidade: "locais",
  dados: { nome, tipo: "sala_aula", ala: "Par", ativo: true, publicado: true },
});
const mandatoDe = (nome, turma, outros = {}) => ({
  dados: {
    nome,
    turmaAtividadeId: turma.id,
    turma: turma.nome,
    turno: turma.turno,
    nivelEnsino: "medio",
    serie: "3",
    funcao: "titular",
    ativo: true,
    contatos: [{ tipo: "email", valor: "contato.ficticio@example.com" }],
    contatosPublicos: true,
    observacaoInterna: "Anotação reservada",
    ...outros,
  },
});
const lancamentoDe = (descricao, data, valor, tipo = "entrada", comprovanteUrl = "") => ({
  tipo: "movimentos",
  publicado: true,
  dados: { descricao, data, tipo, categoria: "Teste", valor, comprovanteUrl },
});
const anosDe = {
  movimentos: "/api/conteudo?tipo=movimentos&anos=1",
  turmas: "/api/mapa?anos=1",
  representantes: "/api/representantes?anos=1",
};

// a virada diária também encerra os mandatos que vencem no meio do ano
test("o histórico público guarda só o que estava no ar quando o ano terminou", async (t) => {
  const { criar, chamar, entrar, json, sqlite } = await abrirVirada(t);
  const nomes = async (ano) =>
    (await json(`/api/representantes?ano=${ano}`)).itens.map((item) => item.nomeExibicao).sort();
  const turmas = {};
  // o banco do teste abre em dezembro e aqui a história começa em agosto
  sqlite.exec("DELETE FROM cargas_iniciais WHERE chave = 'virada-diaria'");
  await comRelogio("2026-08-10T12:00:00-03:00", async () => {
    await entrar();
    const sala = await criar("/api/mapa", salaDe("Sala da virada"));
    turmas.publicada = await criar("/api/mapa", turmaDe("3Z", { salaId: sala.id }));
    turmas.rascunho = await criar("/api/mapa", turmaDe("3Y", { publicado: false }));
    turmas.encerrada = await criar("/api/mapa", turmaDe("3X", { salaId: sala.id, turno: "tarde" }));
    turmas.oculta = await criar("/api/mapa", turmaDe("3W"));
    await criar(
      "/api/representantes",
      mandatoDe("Vera Vencida Souza", turmas.publicada, {
        inicioMandato: "2026-02-01",
        fimMandato: "2026-08-20",
      }),
    );
    await criar(
      "/api/representantes",
      mandatoDe("Tito Teste", turmas.publicada, { funcao: "vice" }),
    );
    const destituido = await criar(
      "/api/representantes",
      mandatoDe("Dario Destituído", turmas.publicada, { funcao: "suplente" }),
    );
    await chamar("/api/representantes", {
      method: "PUT",
      corpo: {
        id: destituido.id,
        acao: "destituir",
        confirmado: true,
        dados: { inicioMandato: "2026-02-01", fimMandato: "2026-08-10" },
      },
    });
    const retirado = await criar(
      "/api/representantes",
      mandatoDe("Rute Retirada", turmas.publicada, { funcao: "outra" }),
    );
    await chamar(`/api/representantes?id=${retirado.id}`, { method: "DELETE" });
    await criar("/api/representantes", mandatoDe("Alba Arquivada", turmas.encerrada));
    await criar(
      "/api/representantes",
      mandatoDe("Vito Vencido", turmas.encerrada, {
        funcao: "vice",
        inicioMandato: "2026-02-01",
        fimMandato: "2026-08-20",
      }),
    );
    await criar("/api/representantes", mandatoDe("Olga Oculta", turmas.oculta));
  });
  await comRelogio("2026-08-25T12:00:00-03:00", async () => {
    await entrar();
    // o mandato vencido sai da consulta atual e ainda não é de um ano anterior
    assert.deepEqual(await nomes(2026), ["Alba A.", "Olga O.", "Tito T."]);
    for (const [turma, dados] of [
      [turmas.encerrada, { ativo: false }],
      [turmas.oculta, { publicado: false }],
    ])
      await chamar("/api/mapa", {
        method: "PUT",
        corpo: { entidade: "turmas", id: turma.id, dados },
      });
  });
  for (const instante of [anoNovo, janeiro, marco])
    await comRelogio(instante, async () => {
      assert.deepEqual(await nomes(2026), ["Tito T.", "Vera S."], instante);
      assert.deepEqual(await nomes(2027), []);
      const mapa = await json("/api/mapa?ano=2026");
      const ficticias = mapa.turmas.filter((item) => /^3[W-Z]$/.test(item.nome));
      assert.deepEqual(
        ficticias.map((item) => item.nome),
        ["3Z"],
      );
    });
  // a situação de cada registro não muda com novas visitas
  const marcas = sqlite
    .prepare("SELECT nome, visivel_no_historico AS marca FROM representantes ORDER BY nome")
    .all()
    .map((item) => [item.nome, item.marca]);
  assert.deepEqual(marcas, [
    ["Alba Arquivada", 0],
    ["Dario Destituído", 0],
    ["Olga Oculta", 0],
    ["Rute Retirada", 0],
    ["Tito Teste", 1],
    ["Vera Vencida Souza", 1],
    ["Vito Vencido", 1],
  ]);
});

test("repetir a virada ou abrir duas instâncias juntas não apaga a marca do histórico", async (t) => {
  const { criar, d1, sqlite } = await abrirVirada(t);
  await comRelogio(dezembro, async () => {
    const sala = await criar("/api/mapa", salaDe("Sala da virada"));
    const turma = await criar("/api/mapa", turmaDe("3Z", { salaId: sala.id }));
    await criar("/api/representantes", mandatoDe("Tito Teste", turma));
  });
  const marcas = () =>
    ["turmas_atividades", "ensalamentos", "representantes"].map(
      (tabela) =>
        sqlite
          .prepare(
            `SELECT COUNT(*) total, SUM(visivel_no_historico) marcadas FROM ${tabela} WHERE ativo = 0`,
          )
          .get().marcadas,
    );
  const totais = ["turmas_atividades", "ensalamentos", "representantes"].map(
    (tabela) =>
      sqlite.prepare(`SELECT COUNT(*) total FROM ${tabela} WHERE publicado = 1`).get().total,
  );
  const virar = (dia) => arquivarCiclosEscolares(Number(dia.slice(0, 4)), d1, dia);
  await Promise.all([virar("2027-01-01"), virar("2027-01-01")]);
  assert.deepEqual(marcas(), totais);
  // uma instância atrasada e os dias seguintes encontram tudo pronto
  for (const dia of ["2026-12-31", "2027-01-01", "2027-01-02", "2028-01-01"]) {
    await virar(dia);
    assert.deepEqual(marcas(), totais, dia);
  }
});

test("a Transparência abre os anos anteriores com o total e os comprovantes publicados", async (t) => {
  const { criar, chamar, entrar, html, json } = await abrirVirada(t);
  const publico = () => ({ jar: new Map() });
  const enviar = async (nome) => {
    const formulario = new FormData();
    formulario.set("arquivo", new File(["Comprovante fictício"], nome, { type: "text/plain" }));
    const resposta = await chamar("/api/arquivos", {
      method: "POST",
      arquivo: formulario,
      esperado: 201,
    });
    return (await resposta.json()).url;
  };
  const urls = {};
  let publicado;
  await comRelogio(dezembro, async () => {
    urls.publicado = await enviar("publicado.txt");
    urls.oculto = await enviar("oculto.txt");
    urls.compartilhado = await enviar("compartilhado.txt");
    publicado = await criar(
      "/api/conteudo",
      lancamentoDe("Rifa fictícia", "2026-03-02", 120.5, "entrada", urls.publicado),
    );
    await criar(
      "/api/conteudo",
      lancamentoDe("Material fictício", "2026-05-02", 20.25, "saida", urls.compartilhado),
    );
    for (const url of [urls.oculto, urls.compartilhado])
      await criar("/api/conteudo", {
        ...lancamentoDe("Lançamento reservado", "2026-06-02", 999, "saida", url),
        publicado: false,
      });
    const retirado = await criar("/api/conteudo", lancamentoDe("Fora do ar", "2026-07-02", 50));
    await chamar("/api/conteudo", { method: "PUT", corpo: { id: retirado.id, acao: "arquivar" } });
    assert.deepEqual((await json(anosDe.movimentos)).anos, [2026]);
  });
  for (const instante of [anoNovo, janeiro, marco])
    await comRelogio(instante, async () => {
      const rota = "/api/conteudo?tipo=movimentos";
      assert.deepEqual((await json(anosDe.movimentos)).anos, [2026]);
      const { itens } = await json(`${rota}&ano=2026`);
      assert.deepEqual(itens.map((item) => item.titulo).sort(), [
        "Material fictício",
        "Rifa fictícia",
      ]);
      const total = (tipo) =>
        itens
          .filter(({ dados }) => dados.tipo === tipo)
          .reduce((soma, { dados }) => soma + dados.valor, 0);
      assert.deepEqual([total("entrada"), total("saida")], [120.5, 20.25]);
      // sem escolher o ano a página continua no exercício atual
      for (const consulta of [rota, `${rota}&ano=todos`, `${rota}&ano=2027`, `${rota}&ano=2025`])
        assert.deepEqual((await json(consulta)).itens, [], consulta);
      await chamar(urls.publicado, publico());
      await chamar(urls.compartilhado, publico());
      await chamar(urls.oculto, { ...publico(), esperado: 401 });
      assert.match(await html("/transparencia"), /Ano: <strong>2027</);
    });
  await comRelogio(janeiro, async () => {
    await entrar();
    const alterado = { ...lancamentoDe("Rifa alterada", "2027-01-02", 1), id: publicado.id };
    await chamar("/api/conteudo", { method: "PUT", corpo: alterado, esperado: 409 });
    await chamar("/api/conteudo", {
      method: "PUT",
      corpo: { id: publicado.id, acao: "arquivar" },
      esperado: 409,
    });
    await chamar(`/api/conteudo?id=${publicado.id}`, { method: "DELETE", esperado: 409 });
    for (const url of Object.values(urls)) {
      const recusa = await chamar(url, { method: "DELETE", esperado: 409 });
      assert.match((await recusa.json()).erro, /histórico da Transparência/);
    }
  });
});

test("o mapa mostra as turmas e as salas do ano escolhido sem ocupar as salas atuais", async (t) => {
  const { criar, chamar, entrar, json, html } = await abrirVirada(t);
  let sala, reservada, antiga;
  await comRelogio(dezembro, async () => {
    sala = await criar("/api/mapa", salaDe("Sala compartilhada"));
    reservada = await criar("/api/mapa", salaDe("Sala reservada"));
    antiga = await criar("/api/mapa", turmaDe("3Z", { salaId: sala.id }));
    await criar("/api/mapa", turmaDe("3V", { salaId: reservada.id }));
    // o mapa atual continua igual sem o ano e com o ano em andamento
    const atual = await json("/api/mapa");
    assert.ok(atual.turmas.some((item) => item.id === antiga.id));
    assert.deepEqual(await json("/api/mapa?ano=2026"), atual);
    assert.deepEqual((await json(anosDe.turmas)).anos, [2026]);
  });
  await comRelogio(janeiro, async () => {
    await entrar();
    assert.deepEqual((await json(anosDe.turmas)).anos, [2026]);
    const nova = await criar("/api/mapa", turmaDe("3Z", { ano: 2027, salaId: sala.id }));
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "locais", id: reservada.id, dados: { publicado: false } },
    });
    assert.deepEqual((await json(anosDe.turmas)).anos, [2027, 2026]);
    const atual = await json("/api/mapa");
    assert.deepEqual(
      atual.ensalamentos
        .filter((item) => item.localId === sala.id)
        .map((item) => item.turmaAtividadeId),
      [nova.id],
    );
    const resposta = await chamar("/api/mapa?ano=2026", { jar: new Map() });
    assert.match(resposta.headers.get("cache-control"), /no-store/);
    const anterior = await resposta.json();
    assert.ok(anterior.turmas.every((item) => item.ano === 2026));
    assert.deepEqual(
      anterior.ensalamentos
        .filter((item) => item.turmaAtividadeId === antiga.id)
        .map((item) => item.localId),
      [sala.id],
    );
    // a sala que saiu do público não volta pela consulta antiga
    assert.ok(anterior.turmas.some((item) => item.nome === "3V"));
    assert.doesNotMatch(JSON.stringify(anterior), /Sala reservada/);
    assert.ok(!anterior.ensalamentos.some((item) => item.localId === reservada.id));
    for (const item of [...anterior.turmas, ...anterior.ensalamentos])
      for (const campo of ["ativo", "publicado", "jaPublicado", "visivelNoHistorico", "criadoEm"])
        assert.equal(campo in item, false, campo);
    assert.match(await html("/mapa-do-colegio"), /<main/);
  });
});

test("o ano pedido é conferido no servidor e não revela rascunhos", async (t) => {
  const { criar, chamar, json } = await abrirVirada(t);
  await comRelogio(dezembro, async () => {
    await criar("/api/mapa", turmaDe("Turma do futuro", { ano: 2027 }));
    await criar("/api/mapa", turmaDe("Turma em rascunho", { publicado: false }));
    await criar("/api/conteudo", {
      ...lancamentoDe("Lançamento em rascunho", "2026-03-02", 10),
      publicado: false,
    });
    assert.deepEqual((await json(anosDe.movimentos)).anos, []);
    assert.deepEqual((await json(anosDe.representantes)).anos, []);
    assert.deepEqual((await json(anosDe.turmas)).anos, [2026]);
  });
  for (const instante of [dezembro, janeiro])
    await comRelogio(instante, async () => {
      const atual = anoDoPortal();
      for (const ano of ["1999", "2025", String(atual + 1), "2199"]) {
        const mapa = await json(`/api/mapa?ano=${ano}`);
        assert.deepEqual([mapa.turmas, mapa.ensalamentos, mapa.locais], [[], [], []], ano);
        assert.deepEqual((await json(`/api/representantes?ano=${ano}`)).itens, []);
        assert.deepEqual((await json(`/api/conteudo?tipo=movimentos&ano=${ano}`)).itens, []);
      }
      for (const ano of ["abc", "20266", "-1", "2026.5", "todos", "2026%27%20OR%201=1"]) {
        const recusa = await chamar(`/api/mapa?ano=${ano}`, { jar: new Map(), esperado: 400 });
        assert.deepEqual(await recusa.json(), { erro: "Informe um ano válido." });
        assert.deepEqual((await json(`/api/representantes?ano=${ano}`)).itens, [], ano);
      }
      // repetir o parâmetro usa o primeiro como nas outras consultas
      assert.deepEqual((await json("/api/mapa?ano=2025&ano=2026")).turmas, []);
      assert.deepEqual((await json("/api/representantes?ano=2025&ano=2026")).itens, []);
      for (const rota of [
        ...Object.values(anosDe),
        "/api/mapa?ano=2026",
        "/api/representantes?ano=2026",
        "/api/conteudo?tipo=movimentos&ano=2026",
      ])
        assert.doesNotMatch(JSON.stringify(await json(rota)), /rascunho|futuro/, rota);
    });
});

test("só a Administração geral retira um registro antigo da consulta e o devolve", async (t) => {
  const { criar, chamar, entrar, json, sqlite, senhaAdmin } = await abrirVirada(t);
  let turma, mandato, destituido;
  await comRelogio(dezembro, async () => {
    const sala = await criar("/api/mapa", salaDe("Sala da consulta"));
    turma = await criar("/api/mapa", turmaDe("3Z", { salaId: sala.id }));
    mandato = await criar("/api/representantes", mandatoDe("Tito Teste", turma));
    destituido = await criar(
      "/api/representantes",
      mandatoDe("Dario Destituído", turma, { funcao: "vice" }),
    );
    await chamar("/api/representantes", {
      method: "PUT",
      corpo: {
        id: destituido.id,
        acao: "destituir",
        confirmado: true,
        dados: { inicioMandato: "2026-02-01", fimMandato: "2026-12-20" },
      },
    });
    // o ano em andamento continua com as opções de sempre
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { acao: "consulta_publica", id: turma.id, visivel: false },
      esperado: 409,
    });
  });
  await comRelogio(janeiro, async () => {
    await entrar();
    const mudar = (recurso, id, visivel, esperado = 200, jar = undefined) =>
      chamar(`/api/${recurso}`, {
        method: "PUT",
        corpo: { acao: "consulta_publica", id, visivel },
        esperado,
        ...(jar && { jar }),
      });
    const publicos = async () => {
      const { turmas, ensalamentos } = await json("/api/mapa?ano=2026");
      return {
        turma: turmas.some((item) => item.id === turma.id),
        sala: ensalamentos.some((item) => item.turmaAtividadeId === turma.id),
        mandatos: (await json("/api/representantes?ano=2026")).itens.length,
      };
    };
    const total = () =>
      ["turmas_atividades", "ensalamentos", "representantes"].map(
        (tabela) => sqlite.prepare(`SELECT COUNT(*) total FROM ${tabela}`).get().total,
      );
    const antes = total();
    assert.deepEqual(await publicos(), { turma: true, sala: true, mandatos: 1 });

    // quem cuida das turmas e dos representantes não muda a consulta antiga
    const acesso = await chamar("/api/acessos", {
      method: "POST",
      corpo: {
        cargo: "primeiro-secretario",
        nome: "Secretaria fictícia",
        login: "secretaria",
        senhaAtual: senhaAdmin,
        confirmado: true,
      },
      esperado: 201,
    });
    const { senha } = await acesso.json();
    sqlite.prepare("UPDATE acessos_painel SET provisoria = 0 WHERE login = 'secretaria'").run();
    const secretaria = new Map();
    await chamar("/api/login", {
      jar: secretaria,
      method: "POST",
      esperado: 303,
      formulario: { login: "secretaria", senha },
    });
    for (const [recurso, id] of [
      ["mapa", turma.id],
      ["representantes", mandato.id],
    ]) {
      await mudar(recurso, id, false, 403, secretaria);
      await mudar(recurso, id, false, 401, new Map());
      await mudar(recurso, id, "false", 400);
      await mudar(recurso, 999999, false, 404);
    }

    await mudar("representantes", mandato.id, false);
    assert.deepEqual(await publicos(), { turma: true, sala: true, mandatos: 0 });
    await mudar("representantes", mandato.id, true);
    await mudar("mapa", turma.id, false);
    assert.deepEqual(await publicos(), { turma: false, sala: false, mandatos: 0 });
    // o mandato só volta depois da turma
    await mudar("representantes", mandato.id, true, 409);
    await mudar("mapa", turma.id, true);
    assert.deepEqual(await publicos(), { turma: true, sala: true, mandatos: 1 });
    await mudar("representantes", destituido.id, true, 409);
    assert.deepEqual(total(), antes);

    const resumos = sqlite
      .prepare("SELECT resumo FROM acoes_painel ORDER BY id")
      .all()
      .map((item) => item.resumo)
      .filter((resumo) => resumo.includes("consulta pública"));
    assert.deepEqual(resumos, [
      "Representante “Tito Teste” de 2026 retirado da consulta pública",
      "Representante “Tito Teste” de 2026 devolvido à consulta pública",
      "Turma “3Z” de 2026 retirada da consulta pública",
      "Turma “3Z” de 2026 devolvida à consulta pública",
    ]);
  });
});

test("uma turma reaproveitada ou reaberta perde a marca do ano anterior", async (t) => {
  const { criar, chamar, entrar, json, sqlite } = await abrirVirada(t);
  const turma = await comRelogio(dezembro, () => criar("/api/mapa", turmaDe("3Z")));
  const alterar = (dados) =>
    chamar("/api/mapa", { method: "PUT", corpo: { entidade: "turmas", id: turma.id, dados } });
  await comRelogio(janeiro, async () => {
    await entrar();
    await alterar({ ano: 2027, ativo: true, publicado: true });
    await alterar({ ativo: false });
  });
  await comRelogio("2028-01-02T12:00:00-03:00", async () => {
    assert.ok(!(await json("/api/mapa?ano=2027")).turmas.some((item) => item.id === turma.id));
    const linha = sqlite
      .prepare("SELECT ano, visivel_no_historico FROM turmas_atividades WHERE id = ?")
      .get(turma.id);
    assert.deepEqual({ ...linha }, { ano: 2027, visivel_no_historico: 0 });
  });
});

test("a cópia do mapa e a edição tiram a marca antiga do que mudou e mantêm o resto", async (t) => {
  const { criar, chamar, entrar, json, sqlite } = await abrirVirada(t);
  const antigas = ["3P", "3Q", "3R", "3T", "3U", "3V", "3W", "3X", "3Y", "3Z"];
  const abertas = ["3L", "3M", "3N"];
  const turmas = {};
  let nova;
  await comRelogio(dezembro, async () => {
    nova = await criar("/api/mapa", salaDe("Sala nova"));
    for (const nome of antigas) {
      const sala = await criar("/api/mapa", salaDe(`Sala ${nome}`));
      turmas[nome] = await criar("/api/mapa", turmaDe(nome, { salaId: sala.id }));
      await criar("/api/representantes", mandatoDe(`Mandato ${nome}`, turmas[nome]));
    }
  });
  await comRelogio(janeiro, async () => {
    await entrar();
    for (const nome of abertas) {
      turmas[nome] = await criar("/api/mapa", turmaDe(nome, { ano: 2027 }));
      const periodo = { inicioMandato: "2027-01-01", fimMandato: "2027-01-05" };
      await criar("/api/representantes", mandatoDe(`Mandato ${nome}`, turmas[nome], periodo));
    }
  });
  const marcasDe = (nome) => {
    const maior = (tabela) =>
      sqlite
        .prepare(
          `SELECT MAX(visivel_no_historico) AS marca FROM ${tabela} WHERE turma_atividade_id = ?`,
        )
        .get(turmas[nome].id).marca;
    const { marca } = sqlite
      .prepare("SELECT visivel_no_historico AS marca FROM turmas_atividades WHERE id = ?")
      .get(turmas[nome].id);
    return [marca, maior("ensalamentos"), maior("representantes")];
  };
  const todasAsMarcas = () =>
    ["turmas_atividades", "ensalamentos", "representantes"].map((tabela) =>
      sqlite.prepare(`SELECT id, visivel_no_historico FROM ${tabela} ORDER BY id`).all(),
    );
  const importar = (dados) =>
    chamar("/api/mapa", { method: "POST", corpo: { acao: "importar", confirmar: true, dados } });
  const alterar = (nome, dados) =>
    chamar("/api/mapa", {
      method: "PUT",
      corpo: { entidade: "turmas", id: turmas[nome].id, dados },
    });
  await comRelogio("2027-01-10T12:00:00-03:00", async () => {
    await entrar();
    for (const nome of antigas) assert.deepEqual(marcasDe(nome), [1, 1, 1], nome);
    // o mandato vencido no começo do ano já tem a marca com a turma ainda aberta
    for (const nome of abertas) assert.deepEqual(marcasDe(nome), [0, null, 1], nome);
    await alterar("3M", { ativo: false });
    await alterar("3N", { ativo: false });

    const copia = await (await chamar("/api/mapa?exportar=1")).json();
    const antes = todasAsMarcas();
    await importar(copia);
    assert.deepEqual(todasAsMarcas(), antes);

    const turmaDaCopia = (nome) => copia.turmas.find((item) => item.id === turmas[nome].id);
    const vinculoDe = (nome) =>
      copia.ensalamentos.find((item) => item.turmaAtividadeId === turmas[nome].id);
    const semValidade = { inicioValidade: "", fimValidade: "" };
    vinculoDe("3Z").localId = nova.id;
    turmaDaCopia("3Y").turno = vinculoDe("3Y").turno = "tarde";
    turmaDaCopia("3X").tipo = vinculoDe("3X").tipo = "curso_tecnico";
    vinculoDe("3W").localId = null;
    const trocado = vinculoDe("3V");
    trocado.turmaAtividadeId = turmas["3U"].id;
    Object.assign(turmaDaCopia("3T"), { ano: 2025, ...semValidade });
    Object.assign(turmaDaCopia("3R"), { ano: 2027, ativo: true, publicado: true, ...semValidade });
    Object.assign(turmaDaCopia("3N"), { ativo: true });
    await importar(copia);
    for (const nome of ["3Z", "3Y", "3X", "3W"]) assert.deepEqual(marcasDe(nome), [1, 0, 1], nome);
    assert.equal(
      sqlite
        .prepare("SELECT visivel_no_historico AS marca FROM ensalamentos WHERE id = ?")
        .get(trocado.id).marca,
      0,
    );
    // mudar o ano ou reabrir pela cópia
    assert.deepEqual(marcasDe("3T"), [0, 0, 0]);
    assert.deepEqual(marcasDe("3R"), [0, 0, 0]);
    assert.deepEqual(marcasDe("3N"), [0, null, 0]);
    // mudar o ano ou reabrir pela edição
    await alterar("3Q", { ano: 2025 });
    await alterar("3P", { ano: 2027, ativo: true });
    await alterar("3M", { ativo: true });
    assert.deepEqual(marcasDe("3Q"), [0, 0, 0]);
    assert.deepEqual(marcasDe("3P"), [0, 0, 0]);
    assert.deepEqual(marcasDe("3M"), [0, null, 0]);
    // uma edição comum da turma aberta não mexe no mandato vencido
    await alterar("3L", { curso: "Curso fictício" });
    assert.deepEqual(marcasDe("3L"), [0, null, 1]);

    // a sala trocada pela cópia não aparece como a usada em 2026
    const mapa = await json("/api/mapa?ano=2026");
    assert.ok(!mapa.ensalamentos.some((item) => item.turmaAtividadeId === turmas["3Z"].id));
    assert.ok(!mapa.locais.some((item) => item.id === nova.id));
    // voltar ao ano antigo e devolver a turma não traz a sala nem o mandato
    await alterar("3Q", { ano: 2026 });
    await chamar("/api/mapa", {
      method: "PUT",
      corpo: { acao: "consulta_publica", id: turmas["3Q"].id, visivel: true },
    });
    assert.deepEqual(marcasDe("3Q"), [1, 0, 0]);
    const { itens } = await json("/api/representantes?ano=2026");
    assert.ok(!itens.some((item) => item.turma === "3Q"));
  });
});
