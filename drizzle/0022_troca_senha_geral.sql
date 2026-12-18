-- a primeira senha dos três titulares serve para criar uma senha pessoal
ALTER TABLE acessos_painel ADD COLUMN provisoria INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
-- cada pedido guarda quem deve aprovar e nunca recebe a nova senha
CREATE TABLE IF NOT EXISTS pedidos_senha (
  id TEXT PRIMARY KEY NOT NULL,
  autor_id INTEGER NOT NULL,
  autor_versao INTEGER NOT NULL,
  autor_nome TEXT NOT NULL,
  metodo TEXT NOT NULL,
  cargo TEXT NOT NULL,
  alvo_id INTEGER NOT NULL,
  alvo_versao INTEGER NOT NULL,
  nome TEXT NOT NULL,
  login TEXT NOT NULL,
  votos_json TEXT NOT NULL,
  criado_em INTEGER NOT NULL,
  expira_em INTEGER NOT NULL,
  estado TEXT NOT NULL DEFAULT 'aberto'
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS pedidos_senha_aberto_uq ON pedidos_senha (estado) WHERE estado = 'aberto';
