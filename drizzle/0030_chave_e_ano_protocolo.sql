-- guarda chave por envio e o ano do protocolo preservando os protocolos já emitidos
ALTER TABLE `mensagens` ADD `chave_envio` text;--> statement-breakpoint
ALTER TABLE `mensagens` ADD `ano_protocolo` integer;--> statement-breakpoint
-- mensagens antigas mantêm o ano extraído de criado_em para nenhum protocolo mudar, inclusive na virada
UPDATE `mensagens` SET `ano_protocolo` = CAST(substr(`criado_em`, 1, 4) AS INTEGER) WHERE `ano_protocolo` IS NULL AND length(`criado_em`) >= 4;--> statement-breakpoint
CREATE UNIQUE INDEX `mensagens_chave_envio_uq` ON `mensagens` (`chave_envio`) WHERE `chave_envio` IS NOT NULL AND `chave_envio` <> '';
