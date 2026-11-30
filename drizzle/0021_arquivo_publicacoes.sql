CREATE TABLE IF NOT EXISTS `versoes_documentos_oficiais` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`chave` text NOT NULL,
	`versao` text NOT NULL,
	`arquivo_url` text NOT NULL,
	`arquivado_em` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`chave`) REFERENCES `documentos_oficiais`(`chave`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
-- preserva os integrantes que já fizeram parte da equipe pública
CREATE TRIGGER IF NOT EXISTS conteudos_preserva_publicados BEFORE DELETE ON conteudos
WHEN OLD.ja_publicado = 1 AND OLD.tipo NOT IN ('cardapios', 'canais')
BEGIN SELECT RAISE(ABORT, 'registro_ja_publicado'); END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS conteudos_protege_publicacao;
