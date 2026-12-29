// as ações que já existiam foram gravadas depois de concluídas
const definicaoSituacao =
  "TEXT NOT NULL DEFAULT 'concluida' CHECK (situacao IN ('pendente', 'concluida'))";

// guarda as entradas e suas ações sem apagar o histórico ao trocar uma senha
export const comandosEstruturaHistorico = [
  `CREATE TABLE IF NOT EXISTS entradas_painel (
    id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    acesso_id INTEGER NOT NULL, nome TEXT NOT NULL, cargo TEXT NOT NULL,
    entrada_em TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL, encerrada_em TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS entradas_painel_data_idx ON entradas_painel (entrada_em, id)",
  `CREATE TABLE IF NOT EXISTS acoes_painel (
    id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    entrada_id INTEGER NOT NULL, resumo TEXT NOT NULL, recurso TEXT NOT NULL,
    criado_em TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
    situacao ${definicaoSituacao},
    FOREIGN KEY (entrada_id) REFERENCES entradas_painel(id) ON UPDATE NO ACTION ON DELETE RESTRICT
  )`,
  "CREATE INDEX IF NOT EXISTS acoes_painel_entrada_idx ON acoes_painel (entrada_id, id)",
];

// preserva as linhas antigas ao começar a registrar as saídas e as ações sem confirmação
export async function prepararHistorico(d1: D1Database) {
  for (const [tabela, coluna, definicao] of [
    ["entradas_painel", "encerrada_em", "TEXT"],
    ["acoes_painel", "situacao", definicaoSituacao],
  ]) {
    const colunas = await d1.prepare(`PRAGMA table_info(${tabela})`).all<{ name: string }>();
    if (colunas.results.some(({ name }) => name === coluna)) continue;
    try {
      await d1.prepare(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`).run();
    } catch (erro) {
      if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
    }
  }
}
