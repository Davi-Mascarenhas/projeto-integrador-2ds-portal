import assert from "node:assert/strict";
import "../scripts/registrar-typescript-testes.mjs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { getPlatformProxy } from "wrangler";
import { bancoDaPrevia } from "./apoio/banco-previa.mjs";
import { gatilhosEsperados } from "./apoio/gatilhos-esperados.mjs";
import { abrirPortalMemoria, migrar } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";
import { lerEstrutura } from "../scripts/lib/compatibilidade-migracoes.mjs";
import { copiarBanco } from "../scripts/copiar-banco.mjs";
import { lerCopia, ordenarCopia } from "../scripts/lib/ordenar-copia.mjs";

async function bancoMigrado(ate) {
  const banco = new DatabaseSync(":memory:");
  await migrar(banco, ate);
  return banco;
}

// a prévia recebe um banco que parou em uma versão antiga e completa o que falta
async function bancoAtualizado(ate) {
  const banco = await bancoMigrado(ate);
  banco.exec(`DROP TABLE d1_migrations;
    INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) VALUES ('Teste', '2DS', 'Teste', 'Antiga', 'Texto')`);
  return bancoDaPrevia(banco);
}

const porNome = (a, b) => a.nome.localeCompare(b.nome);

// inclui o que a leitura do migrador resume, como a numeração e as chaves sem nome próprio
function retrato(banco) {
  return lerEstrutura(banco).map((tabela) => {
    const { sql } = banco
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tabela.nome);
    return {
      ...tabela,
      // uma coluna acrescentada depois fica no fim e isso não muda o uso
      colunas: tabela.colunas.toSorted(porNome),
      numeracao: /\bAUTOINCREMENT\b/i.test(sql),
      unicos: banco
        .prepare(`PRAGMA index_list("${tabela.nome}")`)
        .all()
        .map((indice) => ({
          origem: indice.origin,
          unico: indice.unique,
          parcial: indice.partial,
          colunas: banco
            .prepare(`PRAGMA index_xinfo("${indice.name}")`)
            .all()
            .filter((coluna) => coluna.key)
            .map((coluna) => [coluna.name, coluna.desc, coluna.coll]),
        }))
        .map((indice) => JSON.stringify(indice))
        .sort(),
    };
  });
}

const nomesDosGatilhos = (banco) =>
  banco
    .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name")
    .all()
    .map(({ name }) => name);

function conferirInventario(banco, origem) {
  const atuais = nomesDosGatilhos(banco);
  const faltam = gatilhosEsperados.filter((nome) => !atuais.includes(nome));
  const sobram = atuais.filter((nome) => !gatilhosEsperados.includes(nome));
  assert.deepEqual({ faltam, sobram }, { faltam: [], sobram: [] }, origem);
}

test("as migrações, a prévia e um banco antigo atualizado têm a mesma estrutura", async () => {
  const migrado = await bancoMigrado();
  const esperado = retrato(migrado);
  const bases = {
    prévia: await bancoDaPrevia(),
    "antigo 0004": await bancoAtualizado("0004"),
    "antigo 0017": await bancoAtualizado("0017"),
    "antigo 0030": await bancoAtualizado("0030"),
  };
  try {
    for (const [origem, banco] of Object.entries(bases)) {
      const atual = retrato(banco);
      assert.deepEqual(
        atual.map(({ nome }) => nome),
        esperado.map(({ nome }) => nome),
        origem,
      );
      for (const [indice, tabela] of esperado.entries())
        assert.deepEqual(atual[indice], tabela, `${origem}: ${tabela.nome}`);
    }
  } finally {
    for (const banco of [migrado, ...Object.values(bases)]) banco.close();
  }
});

test("os gatilhos são exatamente os do inventário e a falta de um aparece pelo nome", async () => {
  for (const [origem, banco] of [
    ["migrações", await bancoMigrado()],
    ["prévia", await bancoDaPrevia()],
    ["antigo 0017", await bancoAtualizado("0017")],
  ]) {
    try {
      conferirInventario(banco, origem);
      // cada gatilho retirado em um ensaio precisa ser percebido
      for (const nome of gatilhosEsperados) {
        banco.exec(`SAVEPOINT ensaio; DROP TRIGGER ${nome}`);
        assert.throws(
          () => conferirInventario(banco, origem),
          (erro) => erro.message.includes(nome) || erro.actual?.faltam.includes(nome),
        );
        banco.exec("ROLLBACK TO ensaio; RELEASE ensaio");
      }
      // recriar uma tabela leva os gatilhos dela embora
      banco.exec(`PRAGMA foreign_keys = OFF; CREATE TABLE nova AS SELECT * FROM mensagens;
        DROP TABLE mensagens; ALTER TABLE nova RENAME TO mensagens`);
      assert.throws(
        () => conferirInventario(banco, origem),
        (erro) => erro.actual.faltam.join() === "mensagens_marcas_insert,mensagens_marcas_update",
      );
    } finally {
      banco.close();
    }
  }
});

// dois campeonatos completos para trocar os vínculos entre eles
const doisCampeonatos = `
  INSERT INTO campeonatos (id, slug, nome, modalidade) VALUES (1, 'a', 'A', 'Futsal'), (2, 'b', 'B', 'Vôlei');
  INSERT INTO fases_campeonato (id, campeonato_id, nome, ordem) VALUES (1, 1, 'Final', 1), (2, 2, 'Final', 1), (3, 1, 'Vazia', 2);
  INSERT INTO participantes_campeonato (id, campeonato_id, nome, nome_normalizado) VALUES
    (1, 1, '1A', '1a'), (2, 1, '1B', '1b'), (3, 2, '1A', '1a'), (4, 1, '1C', '1c');
  INSERT INTO partidas (id, campeonato_id, fase_id, ordem, participante_a_id, participante_b_id) VALUES
    (1, 1, 1, 1, 1, 2), (2, 1, 1, 2, NULL, NULL), (3, 2, 2, 1, 3, NULL);
  INSERT INTO campeoes_campeonato (campeonato_id, participante_id, nome) VALUES (1, 1, '1A');`;

// uma linha válida de cada tabela com texto json e as colunas que guardam esse texto
const tabelasComJson = {
  conteudos: [{ id: 900, tipo: "noticias", titulo: "Teste", dados_json: "{}" }, ["dados_json"]],
  modulos_portal: [{ chave: "teste", dados_json: "{}" }, ["dados_json"]],
  calendarios_escolares: [{ ano: 2040, modalidade: "anual", dados_json: "{}" }, ["dados_json"]],
  historico_resultados_partida: [
    { id: 900, partida_id: 1, resultado_anterior_json: "{}", resultado_novo_json: "{}", impacto_json: "[]" },
    ["resultado_anterior_json", "resultado_novo_json", "impacto_json"],
  ],
  representantes: [
    {
      id: 900,
      nome: "Teste",
      nome_normalizado: "teste",
      nivel_ensino: "medio",
      serie: "2",
      turma: "2A",
      turma_normalizada: "2a",
      turno: "manha",
      funcao: "titular",
      contatos_json: "[]",
    },
    ["contatos_json"],
  ],
  reunioes: [
    { id: 900, slug: "teste", titulo: "Teste", tipo: "representantes", membros_gecep_json: "[]" },
    ["membros_gecep_json"],
  ],
  pedidos_senha: [
    {
      id: "teste",
      autor_id: 1,
      autor_versao: 1,
      autor_nome: "Teste",
      metodo: "aprovacao",
      cargo: "geral",
      alvo_id: 0,
      alvo_versao: 0,
      nome: "Teste",
      login: "teste",
      votos_json: "{}",
      criado_em: 1,
      expira_em: 2,
      estado: "concluido",
    },
    ["votos_json"],
  ],
  permissoes_cargos: [
    { cargo: "teste", editar_json: "[]", consultar_json: "[]" },
    ["editar_json", "consultar_json"],
  ],
};

const inserir = (banco, tabela, linha) =>
  banco
    .prepare(
      `INSERT INTO ${tabela} (${Object.keys(linha).join(", ")}) VALUES (${Object.keys(linha).map(() => "?").join(", ")})`,
    )
    .run(...Object.values(linha));

test("o banco recusa texto json inválido em todas as colunas _json", async () => {
  const banco = await bancoMigrado();
  try {
    banco.exec(doisCampeonatos);
    // uma coluna nova terminada em _json precisa entrar na regra
    const colunas = lerEstrutura(banco).flatMap(({ nome, colunas }) =>
      colunas.filter((coluna) => coluna.nome.endsWith("_json")).map((coluna) => `${nome}.${coluna.nome}`),
    );
    assert.deepEqual(
      Object.entries(tabelasComJson)
        .flatMap(([tabela, [, nomes]]) => nomes.map((nome) => `${tabela}.${nome}`))
        .sort(),
      colunas.sort(),
    );
    for (const [tabela, [linha, nomes]] of Object.entries(tabelasComJson)) {
      for (const coluna of nomes)
        for (const invalido of ["{", "", "texto solto", "{'a': 1}"])
          assert.throws(
            () => inserir(banco, tabela, { ...linha, [coluna]: invalido }),
            /^Error: json_quebrado$/,
            `${tabela}.${coluna}`,
          );
      assert.equal(inserir(banco, tabela, linha).changes, 1);
      for (const coluna of nomes) {
        const gravar = banco.prepare(`UPDATE ${tabela} SET ${coluna} = ?`);
        assert.throws(() => gravar.run("{"), /^Error: json_quebrado$/, `${tabela}.${coluna}`);
        assert.ok(gravar.run('{"a": [1, null, "á"]}').changes >= 1);
        // a falta do valor continua com a regra da própria coluna
        assert.throws(() => gravar.run(null), /NOT NULL constraint failed/);
      }
    }
  } finally {
    banco.close();
  }
});

test("o banco recusa situação desconhecida e marca diferente de 0 e 1 nas mensagens", async () => {
  const banco = await bancoMigrado();
  try {
    const mensagem = { nome: "", turma: "", assunto: "Teste", titulo: "Teste", mensagem: "Texto" };
    for (const invalida of [{ status: "lida" }, { status: "" }, { status: "Nova" }, { anonimo: 4 }, { anonimo: -1 }, { anonimo: "sim" }])
      assert.throws(
        () => inserir(banco, "mensagens", { ...mensagem, ...invalida }),
        /^Error: mensagem_fora_da_regra$/,
        JSON.stringify(invalida),
      );
    // sem informar os campos valem os padrões e o contato continua podendo faltar
    assert.equal(inserir(banco, "mensagens", { ...mensagem, contato: null, tipo_contato: null }).changes, 1);
    for (const status of ["em_analise", "respondida", "arquivada", "nova"])
      assert.equal(banco.prepare("UPDATE mensagens SET status = ?").run(status).changes, 1);
    for (const anonimo of [1, 0])
      assert.equal(banco.prepare("UPDATE mensagens SET anonimo = ?").run(anonimo).changes, 1);
    assert.throws(() => banco.exec("UPDATE mensagens SET status = 'lida'"), /^Error: mensagem_fora_da_regra$/);
    assert.throws(() => banco.exec("UPDATE mensagens SET anonimo = 2"), /^Error: mensagem_fora_da_regra$/);
  } finally {
    banco.close();
  }
});

test("o banco recusa vínculo com registro de outro campeonato", async () => {
  const banco = await bancoMigrado();
  try {
    banco.exec(doisCampeonatos);
    const recusa = /^Error: outro_campeonato$/;
    const jogo = { campeonato_id: 1, fase_id: 1, ordem: 9 };
    for (const vinculo of [
      { fase_id: 2 },
      { participante_a_id: 3 },
      { participante_b_id: 3 },
      { vencedor_id: 3 },
      { proxima_partida_id: 3 },
    ]) {
      assert.throws(() => inserir(banco, "partidas", { ...jogo, ...vinculo }), recusa);
      const [[coluna, valor]] = Object.entries(vinculo);
      assert.throws(
        () => banco.prepare(`UPDATE partidas SET ${coluna} = ? WHERE id = 1`).run(valor),
        recusa,
        coluna,
      );
    }
    assert.throws(() => banco.exec("UPDATE campeoes_campeonato SET participante_id = 3"), recusa);
    assert.throws(
      () => inserir(banco, "campeoes_campeonato", { campeonato_id: 2, participante_id: 1, nome: "1A" }),
      recusa,
    );
    // mudar o dono de uma fase, turma ou jogo em uso também separaria o vínculo
    banco.exec("UPDATE partidas SET proxima_partida_id = 2, proxima_posicao = 'a' WHERE id = 1");
    for (const comando of [
      "UPDATE fases_campeonato SET campeonato_id = 2, ordem = 8 WHERE id = 1",
      "UPDATE participantes_campeonato SET campeonato_id = 2, nome_normalizado = 'z' WHERE id = 2",
      "UPDATE participantes_campeonato SET campeonato_id = 2, nome_normalizado = 'z' WHERE id = 1",
      "UPDATE partidas SET campeonato_id = 2 WHERE id = 1",
      "UPDATE partidas SET campeonato_id = 2, fase_id = 2 WHERE id = 2",
    ])
      assert.throws(() => banco.exec(comando), recusa, comando);

    // os vínculos vazios, os do mesmo campeonato e os registros sem uso continuam livres
    for (const comando of [
      "UPDATE partidas SET participante_a_id = NULL, participante_b_id = NULL, vencedor_id = NULL, proxima_partida_id = NULL WHERE id = 1",
      "UPDATE partidas SET participante_a_id = 2, participante_b_id = 1, vencedor_id = 1, fase_id = 3 WHERE id = 1",
      "UPDATE campeoes_campeonato SET participante_id = NULL",
      "UPDATE campeoes_campeonato SET participante_id = 2",
      "UPDATE participantes_campeonato SET campeonato_id = 2, nome_normalizado = '1c' WHERE id = 4",
    ])
      assert.equal(banco.prepare(comando).run().changes, 1, comando);
    // um número que não existe continua com o aviso da chave
    assert.throws(() => banco.exec("UPDATE partidas SET vencedor_id = 77 WHERE id = 1"), /FOREIGN KEY constraint failed/);
  } finally {
    banco.close();
  }
});

// linhas que uma versão anterior aceitava
const foraDaRegra = `${doisCampeonatos}
  INSERT INTO conteudos (id, tipo, titulo, dados_json, publicado) VALUES
    (801, 'documentos', 'Documento quebrado', '{', 1), (802, 'noticias', 'Notícia quebrada', 'texto', 1),
    (803, 'eventos', 'Evento quebrado', '', 0);
  INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem, status, anonimo) VALUES (801, 'A', 'B', 'C', 'D', 'E', 'lida', 4);
  UPDATE partidas SET fase_id = 2, ordem = 5, vencedor_id = 3 WHERE id = 1;
  UPDATE campeoes_campeonato SET participante_id = 3;
  INSERT INTO reunioes (id, slug, titulo, tipo, membros_gecep_json) VALUES (801, 'r', 'R', 'representantes', '[');`;

const linhasAntigas = (banco) => ({
  conteudos: banco.prepare("SELECT id, dados_json FROM conteudos WHERE id BETWEEN 801 AND 803 ORDER BY id").all(),
  mensagens: banco.prepare("SELECT status, anonimo FROM mensagens WHERE id = 801").all(),
  partidas: banco.prepare("SELECT fase_id, vencedor_id FROM partidas WHERE id = 1").all(),
  campeoes: banco.prepare("SELECT participante_id FROM campeoes_campeonato").all(),
  reunioes: banco.prepare("SELECT membros_gecep_json FROM reunioes WHERE id = 801").all(),
});

test("linhas antigas fora da regra não travam a migração, a abertura nem as outras edições", async () => {
  for (const atualizar of [migrar, bancoDaPrevia]) {
    const banco = await bancoMigrado("0030");
    try {
      banco.exec(foraDaRegra);
      const antes = linhasAntigas(banco);
      await atualizar(banco);
      conferirInventario(banco, atualizar.name);
      // a hospedagem repete a carga inicial depois de cada migração
      await bancoDaPrevia(banco);
      assert.deepEqual(linhasAntigas(banco), antes, atualizar.name);
      // a edição pode devolver o valor antigo junto com o campo que mudou
      for (const comando of [
        "UPDATE conteudos SET titulo = 'Novo', dados_json = dados_json WHERE id = 801",
        "UPDATE conteudos SET publicado = 0 WHERE id = 802",
        "UPDATE mensagens SET contato = 'x', status = status, anonimo = anonimo WHERE id = 801",
        "UPDATE partidas SET placar_a = 2, fase_id = fase_id, vencedor_id = vencedor_id WHERE id = 1",
        "UPDATE partidas SET participante_b_id = NULL WHERE id = 1",
        "UPDATE campeoes_campeonato SET nome = 'Outro', participante_id = participante_id",
        "UPDATE reunioes SET titulo = 'Novo', membros_gecep_json = membros_gecep_json WHERE id = 801",
      ])
        assert.equal(banco.prepare(comando).run().changes, 1, comando);
      assert.deepEqual(linhasAntigas(banco), antes, atualizar.name);
      // só um valor novo precisa obedecer à regra
      assert.throws(() => banco.exec("UPDATE conteudos SET dados_json = '[' WHERE id = 801"), /json_quebrado/);
      banco.exec(`UPDATE conteudos SET dados_json = '{}' WHERE id = 801;
        UPDATE mensagens SET status = 'arquivada' WHERE id = 801;
        UPDATE partidas SET fase_id = 1, vencedor_id = 1 WHERE id = 1`);
    } finally {
      banco.close();
    }
  }
});

test("a cópia e a restauração levam os gatilhos e as linhas antigas fora da regra", async () => {
  const banco = await bancoMigrado("0030");
  try {
    banco.exec(foraDaRegra);
    await migrar(banco);
    // o programa oficial grava os dados e os gatilhos na ordem em que foram criados
    const linhas = [];
    for (const { type, name, sql } of banco
      .prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type <> 'trigger', rowid")
      .all()) {
      linhas.push(sql);
      if (type !== "table") continue;
      for (const linha of banco.prepare(`SELECT * FROM "${name}"`).all())
        linhas.push(
          `INSERT INTO "${name}" VALUES(${Object.values(linha)
            .map((valor) => (valor === null ? "NULL" : typeof valor === "number" ? valor : `'${valor.replaceAll("'", "''")}'`))
            .join(",")})`,
        );
    }
    const texto = `${linhas.join(";\n")};\n`;
    const copia = await copiarBanco(
      { exportar: async () => texto, consultar: async (sql) => banco.prepare(sql).all() },
      assert.fail,
    );
    const restaurado = new DatabaseSync(":memory:");
    try {
      restaurado.exec(lerCopia(copia));
      conferirInventario(restaurado, "restaurado");
      assert.deepEqual(linhasAntigas(restaurado), linhasAntigas(banco));
      assert.equal(ordenarCopia(texto), lerCopia(copia));
    } finally {
      restaurado.close();
    }
  } finally {
    banco.close();
  }
});

test("os gatilhos não mudam as contagens que o código lê depois de gravar", async () => {
  const banco = await bancoMigrado();
  try {
    banco.exec(doisCampeonatos);
    const mudancas = () => banco.prepare("SELECT changes() AS total").get().total;
    const inserida = banco.prepare(
      "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem) SELECT 'A', 'B', 'C', 'D', 'E' WHERE ? RETURNING id",
    );
    assert.equal(inserida.all(1).length, 1);
    assert.equal(mudancas(), 1);
    assert.equal(inserida.all(0).length, 0);
    assert.equal(mudancas(), 0);
    banco.exec("UPDATE partidas SET fase_id = 1, vencedor_id = NULL WHERE campeonato_id = 1");
    assert.equal(mudancas(), 2);
    const total = () => banco.prepare("SELECT total_changes() AS total").get().total;
    const antes = total();
    banco.exec("UPDATE reunioes SET membros_gecep_json = '[]'; UPDATE mensagens SET status = 'nova'");
    assert.equal(total() - antes, 1);
  } finally {
    banco.close();
  }
});

// o mesmo portal atende com o banco em memória ou com o d1 local, que escreve os erros de outro jeito
async function abrirPortalD1(t) {
  const { env, dispose } = await getPlatformProxy({
    configPath: "wrangler.jsonc",
    persist: false,
    remoteBindings: false,
  });
  t.after(() => dispose());
  // a troca vem antes da entrada para o portal preparar este banco sozinho
  const portal = await abrirPortalMemoria({ entrar: false });
  portal.d1.prepare = (sql) => env.DB.prepare(sql);
  portal.d1.batch = (comandos) => env.DB.batch(comandos);
  await portal.chamar("/api/login", {
    method: "POST",
    formulario: { login: "admin", senha: portal.senhaAdmin, geral: "1", returnTo: "/painel" },
    esperado: 303,
  });
  return portal;
}

for (const [banco, abrir] of [
  ["em memória", () => abrirPortalMemoria()],
  ["d1 local", abrirPortalD1],
])
  test(`a recusa do banco nunca vira queda nem mostra texto técnico: ${banco}`, async (t) => {
    const portal = await abrir(t);
    t.after(() => portal.fechar());
    const { chamar, d1 } = portal;
    const registros = [];
    t.mock.method(console, "error", (texto) => registros.push(String(texto)));
    const { prepare, batch } = d1;
    const json = async (...pedido) => (await chamar(...pedido)).json();
    const { modulos } = await json("/api/modulos");
    const [calendario] = (await json("/api/calendario?todos=1")).itens;
    const mapa = (entidade, dados) =>
      json("/api/mapa", { method: "POST", corpo: { entidade, dados }, esperado: 201 });
    const turma = (nome) => ({ nome, ano: anoVigente(), turno: "manha", tipo: "aula_regular", publicado: true });
    await mapa("turmas", { ...turma("3Z"), serie: "3ª série", turma: "Z" });
    const { item: campeonato } = await json("/api/interclasses", {
      method: "POST",
      corpo: { dados: { nome: "Copa", modalidade: "Futsal" } },
      esperado: 201,
    });
    await batch(
      [
        "INSERT INTO campeonatos (id, slug, nome, modalidade) VALUES (77, 'outro', 'Outro', 'Vôlei')",
        `INSERT INTO fases_campeonato (id, campeonato_id, nome, ordem)
          VALUES (77, 77, 'Final', 1), (78, ${campeonato.id}, 'Final', 1)`,
      ].map((sql) => prepare(sql)),
    );

    // confere o texto que cada forma de gravar recebe do banco
    const { ehIndisponibilidadeServico } = await import("../app/lib/erros-api.ts");
    for (const [codigo, sql] of [
      ["json_quebrado", "INSERT INTO conteudos (tipo, titulo, dados_json) VALUES ('noticias', 'T', '{')"],
      ["mensagem_fora_da_regra", "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem, status) VALUES ('', '', '', '', '', 'x')"],
      ["outro_campeonato", `INSERT INTO partidas (campeonato_id, fase_id) VALUES (${campeonato.id}, 77)`],
    ])
      for (const gravar of [
        () => prepare(sql).run(),
        () => prepare(sql).all(),
        () => batch([prepare(sql)]),
      ])
        await assert.rejects(gravar, (erro) => {
          assert.match(
            erro.message,
            abrir === abrirPortalD1 ? new RegExp(`^D1_ERROR: ${codigo}: SQLITE_CONSTRAINT`) : new RegExp(`^${codigo}$`),
          );
          return !ehIndisponibilidadeServico(erro);
        });

    // estraga o valor só na gravação porque a tela nunca envia um texto assim
    const quebrarJson = (valores) =>
      valores.map((valor) => (typeof valor === "string" && /^[[{]/.test(valor) ? "{" : valor));
    const conteudo = { titulo: "Teste", categoria: "Teste", estado: "Em andamento", texto: "Teste" };
    for (const [trecho, trocar, caminho, method, corpo] of [
      ["INSERT INTO conteudos", quebrarJson, "/api/conteudo", "POST", { tipo: "projetos", dados: conteudo }],
      ["INSERT INTO modulos_portal", quebrarJson, "/api/modulos", "PUT", { modulos }],
      ["INSERT INTO calendarios_escolares", quebrarJson, "/api/calendario", "PUT", { calendario }],
      [
        "INSERT INTO permissoes_cargos",
        quebrarJson,
        "/api/cargos",
        "PUT",
        { cargo: "apoio", editar: [], consultar: [], senhaAtual: portal.senhaAdmin, confirmado: true },
      ],
      [
        "INSERT INTO representantes",
        quebrarJson,
        "/api/representantes",
        "POST",
        {
          dados: {
            nome: "Pessoa fictícia",
            nivelEnsino: "Ensino Médio",
            serie: "3ª série",
            turma: "3º Z",
            turno: "manha",
            funcao: "titular",
            inicioMandato: "2000-01-01",
            fimMandato: "2199-12-31",
            publicado: false,
          },
        },
      ],
      [
        "INSERT INTO reunioes",
        quebrarJson,
        "/api/reunioes",
        "POST",
        { dados: { titulo: "Reunião", tipo: "representantes" } },
      ],
      [
        "INSERT INTO mensagens",
        (valores) => valores.with(7, 4),
        "/api/mensagens",
        "POST",
        { nome: "Teste", turma: "2DS", assunto: "Sugestão", titulo: "Teste", mensagem: "Texto de teste" },
      ],
      [
        "INSERT INTO partidas (\n",
        (valores) => valores.with(1, 77),
        "/api/interclasses",
        "POST",
        { entidade: "partidas", campeonatoId: campeonato.id, dados: { faseId: 78, ordem: 1 } },
      ],
    ]) {
      let estragados = 0;
      d1.prepare = (sql) => {
        const comando = prepare(sql);
        if (!sql.includes(trecho)) return comando;
        return {
          bind(...valores) {
            const trocados = trocar(valores);
            estragados += Number(trocados.some((valor, indice) => valor !== valores[indice]));
            return comando.bind(...trocados);
          },
        };
      };
      registros.length = 0;
      const resposta = await chamar(caminho, { method, corpo, esperado: 500 });
      d1.prepare = prepare;
      assert.equal(estragados, 1, caminho);
      assert.equal(resposta.headers.get("retry-after"), null, caminho);
      const texto = await resposta.text();
      assert.match(JSON.parse(texto).erro, /^Não foi possível/, caminho);
      const tecnico = /json_quebrado|fora_da_regra|outro_campeonato|SQLITE|D1_ERROR|RAISE/;
      assert.doesNotMatch(texto + registros.join(), tecnico, caminho);
      assert.deepEqual(registros.map((linha) => JSON.parse(linha).evento), ["falha_interna"], caminho);
      // sem o valor estragado o mesmo pedido é aceito
      const aceito = method === "PUT" ? 200 : 201;
      await chamar(caminho, { method, corpo, esperado: aceito });
    }

    // a sala ocupada no meio da importação continua com o próprio aviso
    const { item: sala } = await mapa("locais", { nome: "Sala", tipo: "sala_aula", ala: "Par", publicado: true });
    const { item: primeira } = await mapa("turmas", turma("T1"));
    const { item: segunda } = await mapa("turmas", turma("T2"));
    let pronta = false;
    d1.prepare = (sql) => {
      pronta ||= sql.includes("INTO ensalamentos (id");
      return prepare(sql);
    };
    d1.batch = async (comandos) => {
      if (pronta) {
        d1.batch = batch;
        await prepare(
          `INSERT INTO ensalamentos (turma_atividade_id, local_id, turno, tipo, ativo, publicado)
            VALUES (${segunda.id}, ${sala.id}, 'manha', 'aula_regular', 1, 1)`,
        ).run();
      }
      return batch(comandos);
    };
    const ensalamento = { id: 9000, turmaAtividadeId: primeira.id, localId: sala.id, turno: "manha", tipo: "aula_regular", publicado: true };
    const { erro } = await json("/api/mapa", {
      method: "POST",
      corpo: { acao: "importar", confirmar: true, dados: { ensalamentos: [ensalamento] } },
      esperado: 409,
    });
    assert.ok(pronta);
    assert.match(erro, /^A ocupação da sala mudou/);
  });
