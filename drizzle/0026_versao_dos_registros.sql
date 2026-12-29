ALTER TABLE `eventos_internos` ADD `versao` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `partidas` ADD `versao` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `reunioes` ADD `versao` integer DEFAULT 1 NOT NULL;