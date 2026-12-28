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
    FOREIGN KEY (entrada_id) REFERENCES entradas_painel(id) ON UPDATE NO ACTION ON DELETE RESTRICT
  )`,
  "CREATE INDEX IF NOT EXISTS acoes_painel_entrada_idx ON acoes_painel (entrada_id, id)",
];

// preserva as entradas antigas ao começar a registrar as saídas
export async function prepararSaidas(d1: D1Database) {
  const colunas = await d1.prepare("PRAGMA table_info(entradas_painel)").all<{ name: string }>();
  if (colunas.results.some(({ name }) => name === "encerrada_em")) return;
  try {
    await d1.prepare("ALTER TABLE entradas_painel ADD COLUMN encerrada_em TEXT").run();
  } catch (erro) {
    if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
  }
}
