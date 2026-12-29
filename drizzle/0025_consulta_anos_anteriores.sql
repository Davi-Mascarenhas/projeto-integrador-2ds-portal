-- abre os anos anteriores só com o que estava publicado quando a virada arquivou
ALTER TABLE `ensalamentos` ADD `visivel_no_historico` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `representantes` ADD `visivel_no_historico` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `turmas_atividades` ADD `visivel_no_historico` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE turmas_atividades SET visivel_no_historico = 1
WHERE ja_publicado = 1 AND ativo = 0 AND publicado = 0
  AND CAST(strftime('%Y', atualizado_em, '-3 hours') AS INTEGER) > ano
  AND NOT EXISTS (
    SELECT 1 FROM acoes_painel a WHERE a.recurso = 'mapa'
      AND datetime(a.criado_em) BETWEEN datetime(turmas_atividades.atualizado_em) AND datetime(turmas_atividades.atualizado_em, '+1 minute')
      AND (instr(a.resumo, '“' || turmas_atividades.nome || '”') > 0
        OR a.resumo LIKE 'Dados do mapa%' OR a.resumo LIKE 'Categoria do mapa%')
  )
  AND COALESCE((
    SELECT a.resumo FROM acoes_painel a WHERE a.recurso = 'mapa'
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
      SELECT 1 FROM acoes_painel a WHERE a.recurso = 'mapa'
        AND CAST(strftime('%Y', a.criado_em, '-3 hours') AS INTEGER) = turmas_atividades.ano
        AND a.resumo IN (
          'Turma “' || turmas_atividades.nome || '” arquivada',
          'Turma “' || turmas_atividades.nome || '” restaurada',
          'Turma “' || turmas_atividades.nome || '” retirada do público'
        )
    )
  );--> statement-breakpoint
UPDATE ensalamentos SET visivel_no_historico = 1
WHERE ativo = 0 AND publicado = 0 AND EXISTS (
  SELECT 1 FROM turmas_atividades t WHERE t.id = ensalamentos.turma_atividade_id
    AND t.visivel_no_historico = 1
    AND abs(strftime('%s', t.atualizado_em) - strftime('%s', ensalamentos.atualizado_em)) <= 60
);--> statement-breakpoint
UPDATE representantes SET visivel_no_historico = 1
WHERE ja_publicado = 1 AND ativo = 0 AND publicado = 0 AND destituido_em IS NULL
  AND CAST(strftime('%Y', arquivado_em, '-3 hours') AS INTEGER) > ano;
