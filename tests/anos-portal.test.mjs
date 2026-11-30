// testa a passagem de gestão com um banco descartável e anos independentes da série
import test from "node:test";
import assert from "node:assert/strict";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoDoPortal, dataDoPortal } from "../app/conteudo/periodos.ts";
import { arquivarCiclosEscolares } from "../db/ciclos-anuais.ts";
import { membroAntecipado2027, prepararEquipe2027 } from "../db/equipe-2027.ts";
import { calendarioInicial2026 } from "../app/servicos/calendarios-2026.ts";
import {
  calendarioVazio,
  calcularFaltas,
  preverAusencias,
  validarCalendario,
} from "../app/servicos/calendario.ts";

// a exceção depende do cadastro original e termina junto com o ano da gestão
test("só a equipe autorizada de 2027 pode antecipar a publicação e depois entra no histórico", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-31T02:00:00Z") });
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite, d1 } = portal;
  const dados = {
    nome: "Integrante da futura gestão",
    ano: 2026,
    fotoUrl: "/foto-do-integrante.jpg",
    cargoChave: "social",
    vaga: "diretor-2",
    cargo: "Diretoria Social",
    biografia: "Apresentação preservada",
    contatos: [{ tipo: "email", valor: "equipe@example.org" }],
    enquadramentoFoto: { x: 40, y: 65, zoom: 1.5 },
  };
  const inserir = sqlite.prepare(
    "INSERT INTO conteudos (id,tipo,titulo,dados_json,publicado,criado_em) VALUES (?,'membros',?,?,?,?)",
  );
  const listar = async (parametros = "", privado = false) =>
    (
      await (
        await chamar("/api/conteudo?tipo=membros" + parametros, privado ? {} : { jar: new Map() })
      ).json()
    ).itens;
  try {
    inserir.run(139, dados.nome, JSON.stringify(dados), 1, "2026-11-25 13:16:30");
    inserir.run(
      140,
      "Outro cadastro",
      JSON.stringify({ ...dados, nome: "Outro cadastro", cargoChave: "apoio", vaga: "apoio" }),
      1,
      "2026-12-01 10:00:00",
    );
    inserir.run(
      141,
      "Sem foto",
      JSON.stringify({ ...dados, nome: "Sem foto", fotoUrl: "" }),
      1,
      "2026-11-25 13:22:37",
    );
    inserir.run(
      142,
      "Rascunho",
      JSON.stringify({ ...dados, nome: "Rascunho" }),
      0,
      "2026-11-25 13:26:01",
    );
    sqlite
      .prepare("DELETE FROM cargas_iniciais WHERE chave = 'equipe-2027-publicacao-antecipada-v1'")
      .run();
    await prepararEquipe2027(d1);
    const salvo = JSON.parse(
      sqlite.prepare("SELECT dados_json FROM conteudos WHERE id = 139").get().dados_json,
    );
    assert.deepEqual(salvo, { ...dados, ano: 2027 });
    for (const id of [140, 141, 142]) {
      assert.equal(
        JSON.parse(
          sqlite.prepare("SELECT dados_json FROM conteudos WHERE id = ?").get(id).dados_json,
        ).ano,
        2026,
      );
    }
    assert.equal(
      sqlite.prepare("SELECT publicado FROM conteudos WHERE id = 139").get().publicado,
      1,
    );
    await prepararEquipe2027(d1);
    const antecipado = (await listar()).find((item) => item.id === 139);
    assert.ok(antecipado);
    assert.equal(antecipado.ano, 2027);
    assert.equal(antecipado.antecipado, true);
    assert.equal(antecipado.arquivadoAno, false);
    assert.ok((await listar("&ano=2027")).some((item) => item.id === 139));
    assert.ok(
      (await (await chamar("/api/equipe-presencas")).json()).itens.some((item) => item.id === 139),
    );

    // copiar a resposta ou enviar uma marca pela api não libera outro cadastro
    const criar = await chamar("/api/conteudo", {
      method: "POST",
      esperado: 201,
      corpo: {
        id: 139,
        tipo: "membros",
        antecipado: true,
        publicado: true,
        dados: {
          ...salvo,
          id: 139,
          cargoChave: "apoio",
          vaga: "apoio",
          antecipado: true,
          arquivadoAno: false,
          criado_em: "2026-11-25 13:16:30",
        },
      },
    });
    const forjado = (await criar.json()).item;
    assert.equal(forjado.antecipado, false);
    assert.equal(forjado.arquivadoAno, true);
    assert.equal(forjado.dados.antecipado, undefined);
    assert.equal(forjado.dados.arquivadoAno, undefined);
    assert.equal(
      (await listar("&ano=2027")).some((item) => item.id === forjado.id),
      false,
    );
    const editar = await chamar("/api/conteudo", {
      method: "PUT",
      corpo: {
        id: forjado.id,
        tipo: "membros",
        publicado: true,
        dados: { ...forjado.dados, antecipado: true, arquivadoAno: false },
      },
    });
    assert.equal((await editar.json()).item.arquivadoAno, true);
    assert.equal(
      (await listar("&todos=1", true)).find((item) => item.id === 139).arquivadoAno,
      false,
    );

    t.mock.timers.setTime(new Date("2027-01-01T03:00:00Z").getTime());
    const vigente = (await listar()).find((item) => item.id === 139);
    assert.equal(vigente.antecipado, false);
    assert.equal(vigente.arquivadoAno, false);
    assert.equal(
      (await listar()).some((item) => item.id === 140),
      false,
    );
    assert.ok((await listar("&ano=2026")).find((item) => item.id === 140).arquivadoAno);
    t.mock.timers.setTime(new Date("2028-01-01T03:00:00Z").getTime());
    assert.equal(
      (await listar()).some((item) => item.id === 139),
      false,
    );
    const historico = (await listar("&ano=2027")).find((item) => item.id === 139);
    assert.equal(historico.arquivadoAno, true);
    assert.equal(historico.antecipado, false);
    assert.deepEqual(historico.dados, { ...dados, ano: 2027 });
    assert.equal(
      sqlite.prepare("SELECT publicado FROM conteudos WHERE id = 139").get().publicado,
      1,
    );
  } finally {
    await portal.fechar();
  }
});

test("a antecipação usa a identidade do banco e vale apenas antes de 2027", () => {
  const linha = { id: 139, tipo: "membros", criado_em: "2026-11-25 13:16:30" };
  assert.equal(membroAntecipado2027(linha, { ano: 2027 }, 2026), true);
  for (const ano of [2025, 2027, 2028])
    assert.equal(membroAntecipado2027(linha, { ano: 2027 }, ano), false);
  assert.equal(
    membroAntecipado2027({ ...linha, criado_em: "2026-12-01 10:00:00" }, { ano: 2027 }, 2026),
    false,
  );
  assert.equal(membroAntecipado2027({ ...linha, tipo: "projetos" }, { ano: 2027 }, 2026), false);
  assert.equal(membroAntecipado2027(linha, { ano: 2028, antecipado: true }, 2026), false);
});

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
    sqlite
      .prepare(
        "INSERT INTO turmas_atividades (ano,nome,nome_normalizado,turno,tipo,ativo,publicado) VALUES (?,'Turma futura','turma futura','manha','aula_regular',1,1)",
      )
      .run(ano + 1);
    const preparar = (sql, valores = []) => ({
      bind: (...dados) => preparar(sql, dados),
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
    await arquivarCiclosEscolares(ano + 1, d1);
    assert.equal(
      sqlite
        .prepare("SELECT COUNT(*) total FROM turmas_atividades WHERE ano=? AND ativo=1")
        .get(ano).total,
      0,
    );
    assert.equal(
      sqlite
        .prepare("SELECT COUNT(*) total FROM turmas_atividades WHERE ano=? AND ativo=1")
        .get(ano + 1).total,
      1,
    );
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM locais_colegio").get().total, salas);
    assert.ok(
      sqlite.prepare("SELECT COUNT(*) total FROM turmas_atividades WHERE ano=?").get(ano).total > 0,
    );
    assert.equal(anoDoPortal(new Date("2027-01-01T02:59:59Z")), 2026);
    assert.equal(anoDoPortal(new Date("2027-01-01T03:00:00Z")), 2027);
    assert.equal(dataDoPortal(new Date("2027-01-01T02:59:59Z")), "2026-12-31");
  } finally {
    await portal.fechar();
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
      await chamar("/api/conteudo", {
        method: "POST",
        corpo: {
          tipo: "membros",
          publicado: true,
          dados: {
            nome: `Pessoa fictícia ${periodo}`,
            ano: periodo,
            cargoChave: "esportes",
            vaga: "diretor-1",
            diretoria: "Gestão fictícia",
            turno: "manha",
          },
        },
        esperado: 201,
      });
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
