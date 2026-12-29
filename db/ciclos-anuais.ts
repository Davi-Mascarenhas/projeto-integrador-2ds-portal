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
  await d1.batch([
    d1
      .prepare(
        `UPDATE turmas_atividades SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP WHERE ano <> ? AND (ativo = 1 OR publicado = 1) AND ${viradaPendente}`,
      )
      .bind(ano, hoje),
    d1
      .prepare(
        `UPDATE ensalamentos SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP WHERE (ativo = 1 OR publicado = 1) AND turma_atividade_id IN (SELECT id FROM turmas_atividades WHERE ativo = 0) AND ${viradaPendente}`,
      )
      .bind(hoje),
    d1
      .prepare(
        `UPDATE representantes SET ativo = 0, publicado = 0, arquivado_em = COALESCE(arquivado_em, CURRENT_TIMESTAMP), atualizado_em = CURRENT_TIMESTAMP
      WHERE (ativo = 1 OR publicado = 1) AND (ano <> ? OR (fim_mandato <> '' AND fim_mandato < ?)
      OR EXISTS (SELECT 1 FROM turmas_atividades t WHERE t.id = turma_atividade_id AND (t.ativo = 0 OR t.ano <> representantes.ano)))
      AND ${viradaPendente}`,
      )
      .bind(ano, hoje, hoje),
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
