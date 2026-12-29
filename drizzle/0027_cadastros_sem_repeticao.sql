-- retira as turmas repetidas e mantém a que tem mais jogos em uso, a que já jogou ou a mais antiga
-- os jogos continuam ligados ao registro retirado, com o mesmo nome e resultado
UPDATE `participantes_campeonato`
SET `ativo` = 0, `arquivado_em` = COALESCE(`arquivado_em`, CURRENT_TIMESTAMP), `atualizado_em` = CURRENT_TIMESTAMP
WHERE `id` IN (
  SELECT `id` FROM (
    SELECT `id`, ROW_NUMBER() OVER (
      PARTITION BY `campeonato_id`, `nome_normalizado` ORDER BY `em_uso` DESC, `jogos` DESC, `id`
    ) AS `lugar`
    FROM (
      SELECT t.`id`, t.`campeonato_id`, t.`nome_normalizado`, COUNT(p.`id`) AS `jogos`,
        COALESCE(SUM(p.`ativo`), 0) AS `em_uso`
      FROM `participantes_campeonato` t
      LEFT JOIN `partidas` p ON t.`id` IN (p.`participante_a_id`, p.`participante_b_id`, p.`vencedor_id`)
      WHERE t.`ativo` = 1 GROUP BY t.`id`
    )
  ) WHERE `lugar` > 1
);--> statement-breakpoint
-- deixa um jogo por posição: o que já classificou a turma atual ou o mais antigo
-- o outro jogo só perde o vínculo de avanço
UPDATE `partidas`
SET `proxima_partida_id` = NULL, `proxima_posicao` = '', `versao` = `versao` + 1
WHERE `id` IN (
  SELECT `id` FROM (
    SELECT o.`id`, ROW_NUMBER() OVER (
      PARTITION BY o.`proxima_partida_id`, o.`proxima_posicao`
      ORDER BY COALESCE(o.`vencedor_id` = CASE o.`proxima_posicao`
        WHEN 'a' THEN d.`participante_a_id` ELSE d.`participante_b_id` END, 0) DESC, o.`id`
    ) AS `lugar`
    FROM `partidas` o INNER JOIN `partidas` d ON d.`id` = o.`proxima_partida_id`
    WHERE o.`ativo` = 1 AND o.`proxima_posicao` <> ''
  ) WHERE `lugar` > 1
);--> statement-breakpoint
CREATE UNIQUE INDEX `participantes_campeonato_turma_uq` ON `participantes_campeonato` (`campeonato_id`,`nome_normalizado`) WHERE `ativo` = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `partidas_origem_uq` ON `partidas` (`proxima_partida_id`,`proxima_posicao`) WHERE `ativo` = 1 AND `proxima_posicao` <> '';