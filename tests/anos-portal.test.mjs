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
      for (const ano of ["", "abc", "99999", "2026&ano=2027"])
        assert.ok(atual.test(await html(`/noticias?ano=${ano}`)), ano);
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
