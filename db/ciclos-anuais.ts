// arquiva mandatos e libera salas quando o ano escolar termina sem apagar o histórico
import { getD1 } from ".";
import { anoDoPortal, dataDoPortal } from "../app/conteudo/periodos";

export async function prepararAnosEscolares(d1 = getD1()) {
  for (const tabela of ["turmas_atividades", "representantes"]) {
    const colunas = await d1.prepare(`PRAGMA table_info(${tabela})`).all<{ name: string }>();
    if (!colunas.results.some((coluna) => coluna.name === "ano")) {
      try {
        await d1
          .prepare(`ALTER TABLE ${tabela} ADD COLUMN ano INTEGER NOT NULL DEFAULT 2026`)
          .run();
      } catch (erro) {
        if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
      }
      // reconhece as datas antigas antes de trocar a forma de cadastrar os anos
      if (tabela === "turmas_atividades")
        await d1
          .prepare(
            "UPDATE turmas_atividades SET ano = CAST(COALESCE(NULLIF(substr(inicio_validade, 1, 4), ''), substr(criado_em, 1, 4), '2026') AS INTEGER)",
          )
          .run();
      else
        await d1
          .prepare(
            "UPDATE representantes SET ano = COALESCE((SELECT ano FROM turmas_atividades t WHERE t.id = representantes.turma_atividade_id), CAST(COALESCE(NULLIF(substr(inicio_mandato, 1, 4), ''), substr(criado_em, 1, 4), '2026') AS INTEGER))",
          )
          .run();
    }
  }
  await d1
    .prepare(
      "UPDATE campeonatos SET ano = CAST(COALESCE(NULLIF(substr(data_inicial, 1, 4), ''), substr(criado_em, 1, 4)) AS INTEGER) WHERE ano IS NULL",
    )
    .run();
}

// adiciona os horários e os dados de mandato nos bancos já usados pelo portal
export async function prepararDetalhesEscolares(d1 = getD1()) {
  const tabelas = {
    turmas_atividades: {
      horario_inicial: "TEXT NOT NULL DEFAULT ''",
      horario_final: "TEXT NOT NULL DEFAULT ''",
      dias_semana: "INTEGER NOT NULL DEFAULT 127",
    },
    representantes: {
      contatos_json: "TEXT NOT NULL DEFAULT '[]'",
      contatos_publicos: "INTEGER NOT NULL DEFAULT 0",
      destituido_em: "TEXT",
    },
  };
  for (const [tabela, campos] of Object.entries(tabelas)) {
    const colunas = await d1.prepare(`PRAGMA table_info(${tabela})`).all<{ name: string }>();
    for (const [nome, definicao] of Object.entries(campos)) {
      if (colunas.results.some((coluna) => coluna.name === nome)) continue;
      const comandos = [`ALTER TABLE ${tabela} ADD COLUMN ${nome} ${definicao}`];
      // publica os mandatos antigos uma única vez como a migração 0019
      if (nome === "dias_semana")
        comandos.push(
          "UPDATE representantes SET publicado = 1 WHERE ativo = 1 AND arquivado_em IS NULL AND publicado = 0",
        );
      try {
        await d1.batch(comandos.map((comando) => d1.prepare(comando)));
      } catch (erro) {
        if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
      }
    }
  }
}

// recupera só o que estava no ar e foi encerrado pela virada do ano seguinte
// o painel guarda só o nome e por isso a dúvida entre turmas iguais deixa todas fora
const comandosConsultaAnual = [
  `UPDATE turmas_atividades SET visivel_no_historico = 1
  WHERE ja_publicado = 1 AND ativo = 0 AND publicado = 0
    AND CAST(strftime('%Y', atualizado_em, '-3 hours') AS INTEGER) > ano
    AND NOT EXISTS (
      SELECT 1 FROM acoes_painel a WHERE a.recurso = 'mapa' AND a.situacao = 'concluida'
        AND datetime(a.criado_em) BETWEEN datetime(turmas_atividades.atualizado_em) AND datetime(turmas_atividades.atualizado_em, '+1 minute')
        AND (instr(a.resumo, '“' || turmas_atividades.nome || '”') > 0
          OR a.resumo LIKE 'Dados do mapa%' OR a.resumo LIKE 'Categoria do mapa%')
    )
    AND COALESCE((
      SELECT a.resumo FROM acoes_painel a WHERE a.recurso = 'mapa' AND a.situacao = 'concluida'
        AND CAST(strftime('%Y', a.criado_em, '-3 hours') AS INTEGER) = turmas_atividades.ano
        AND a.resumo IN (
          'Turma “' || turmas_atividades.nome || '” publicada',
          'Turma “' || turmas_atividades.nome || '” arquivada',
          'Turma “' || turmas_atividades.nome || '” restaurada',
          'Turma “' || turmas_atividades.nome || '” retirada do público'
        )
      ORDER BY a.id DESC LIMIT 1
    ), 'publicada') LIKE '%publicada'
    AND NOT (
      EXISTS (
        SELECT 1 FROM turmas_atividades o WHERE o.id <> turmas_atividades.id
          AND o.ano = turmas_atividades.ano AND o.nome = turmas_atividades.nome
      ) AND EXISTS (
        SELECT 1 FROM acoes_painel a WHERE a.recurso = 'mapa' AND a.situacao = 'concluida'
          AND CAST(strftime('%Y', a.criado_em, '-3 hours') AS INTEGER) = turmas_atividades.ano
          AND a.resumo IN (
            'Turma “' || turmas_atividades.nome || '” arquivada',
            'Turma “' || turmas_atividades.nome || '” restaurada',
            'Turma “' || turmas_atividades.nome || '” retirada do público'
          )
      )
    )`,
  `UPDATE ensalamentos SET visivel_no_historico = 1
  WHERE ativo = 0 AND publicado = 0 AND EXISTS (
    SELECT 1 FROM turmas_atividades t WHERE t.id = ensalamentos.turma_atividade_id
      AND t.visivel_no_historico = 1
      AND abs(strftime('%s', t.atualizado_em) - strftime('%s', ensalamentos.atualizado_em)) <= 60
  )`,
  `UPDATE representantes SET visivel_no_historico = 1
  WHERE ja_publicado = 1 AND ativo = 0 AND publicado = 0 AND destituido_em IS NULL
    AND CAST(strftime('%Y', arquivado_em, '-3 hours') AS INTEGER) > ano`,
];

// prepara a consulta dos anos anteriores uma única vez como a migração 0025
export async function prepararConsultaAnual(d1 = getD1()) {
  const tabelas = ["turmas_atividades", "ensalamentos", "representantes"];
  const colunas = await d1.batch<{ name: string }>(
    tabelas.map((tabela) => d1.prepare(`PRAGMA table_info(${tabela})`)),
  );
  const faltantes = tabelas.filter(
    (_, indice) => !colunas[indice].results.some(({ name }) => name === "visivel_no_historico"),
  );
  if (!faltantes.length) return;
  try {
    await d1.batch(
      [
        ...faltantes.map(
          (tabela) =>
            `ALTER TABLE ${tabela} ADD COLUMN visivel_no_historico INTEGER NOT NULL DEFAULT 0`,
        ),
        ...comandosConsultaAnual,
      ].map((sql) => d1.prepare(sql)),
    );
  } catch (erro) {
    if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
  }
}

// a data da última virada só avança mesmo quando uma instância está com o relógio atrasado
const viradaPendente = `NOT EXISTS (
  SELECT 1 FROM cargas_iniciais WHERE chave = 'virada-diaria' AND aplicado_em >= ?
)`;

// executa a virada no primeiro acesso do dia sem depender de um agendador
export async function arquivarCiclosEscolares(
  ano = anoDoPortal(),
  d1 = getD1(),
  hoje = dataDoPortal(),
  agora = Math.floor(Date.now() / 1000),
) {
  const pendente = await d1.prepare(`SELECT 1 AS pendente WHERE ${viradaPendente}`).bind(hoje).first();
  if (!pendente) return;
  // cada comando confere a data de novo porque outra instância pode ter terminado antes
  // a marca do histórico é gravada junto porque depois o registro já não está publicado
  await d1.batch([
    d1
      .prepare(
        `UPDATE turmas_atividades SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP,
        visivel_no_historico = (ativo = 1 AND publicado = 1 AND ano < ?)
      WHERE ano <> ? AND (ativo = 1 OR publicado = 1) AND ${viradaPendente}`,
      )
      .bind(ano, ano, hoje),
    d1
      .prepare(
        `UPDATE ensalamentos SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP,
        visivel_no_historico = (ativo = 1 AND publicado = 1 AND EXISTS (
          SELECT 1 FROM turmas_atividades t WHERE t.id = turma_atividade_id AND t.visivel_no_historico = 1))
      WHERE (ativo = 1 OR publicado = 1) AND turma_atividade_id IN (SELECT id FROM turmas_atividades WHERE ativo = 0) AND ${viradaPendente}`,
      )
      .bind(hoje),
    d1
      .prepare(
        `UPDATE representantes SET ativo = 0, publicado = 0, arquivado_em = COALESCE(arquivado_em, CURRENT_TIMESTAMP), atualizado_em = CURRENT_TIMESTAMP,
        visivel_no_historico = (ativo = 1 AND publicado = 1 AND destituido_em IS NULL AND ano <= ? AND EXISTS (
          SELECT 1 FROM turmas_atividades t WHERE t.id = turma_atividade_id AND t.ano = representantes.ano
            AND (t.ativo = 1 OR t.visivel_no_historico = 1)))
      WHERE (ativo = 1 OR publicado = 1) AND (ano <> ? OR (fim_mandato <> '' AND fim_mandato < ?)
      OR EXISTS (SELECT 1 FROM turmas_atividades t WHERE t.id = turma_atividade_id AND (t.ativo = 0 OR t.ano <> representantes.ano)))
      AND ${viradaPendente}`,
      )
      .bind(ano, ano, hoje, hoje),
    // os contadores de limite não precisam ficar guardados depois de vencidos
    d1
      .prepare(`DELETE FROM limites_navegador WHERE expira_em < ? AND ${viradaPendente}`)
      .bind(agora - 24 * 60 * 60, hoje),
    // guarda a data no mesmo lote para uma falha não pular a virada
    d1
      .prepare(
        `INSERT INTO cargas_iniciais (chave, aplicado_em) VALUES ('virada-diaria', ?)
      ON CONFLICT (chave) DO UPDATE SET aplicado_em = excluded.aplicado_em
      WHERE excluded.aplicado_em > cargas_iniciais.aplicado_em`,
      )
      .bind(hoje),
  ]);
}
