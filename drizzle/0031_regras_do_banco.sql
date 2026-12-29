-- encontra as ocupações de uma sala sem percorrer as outras
CREATE INDEX `ensalamentos_ocupacao_idx` ON `ensalamentos` (`local_id`,`turno`,`ativo`,`publicado`);--> statement-breakpoint
-- recusa valores fora da regra sem alterar o que já está salvo
CREATE TRIGGER conteudos_json_insert BEFORE INSERT ON conteudos
  WHEN json_valid(NEW.dados_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER conteudos_json_update BEFORE UPDATE OF dados_json ON conteudos
  WHEN ((NEW.dados_json IS NOT OLD.dados_json) AND json_valid(NEW.dados_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER modulos_portal_json_insert BEFORE INSERT ON modulos_portal
  WHEN json_valid(NEW.dados_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER modulos_portal_json_update BEFORE UPDATE OF dados_json ON modulos_portal
  WHEN ((NEW.dados_json IS NOT OLD.dados_json) AND json_valid(NEW.dados_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER calendarios_escolares_json_insert BEFORE INSERT ON calendarios_escolares
  WHEN json_valid(NEW.dados_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER calendarios_escolares_json_update BEFORE UPDATE OF dados_json ON calendarios_escolares
  WHEN ((NEW.dados_json IS NOT OLD.dados_json) AND json_valid(NEW.dados_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER historico_resultados_partida_json_insert BEFORE INSERT ON historico_resultados_partida
  WHEN json_valid(NEW.resultado_anterior_json) = 0
    OR json_valid(NEW.resultado_novo_json) = 0
    OR json_valid(NEW.impacto_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER historico_resultados_partida_json_update BEFORE UPDATE OF resultado_anterior_json, resultado_novo_json, impacto_json ON historico_resultados_partida
  WHEN ((NEW.resultado_anterior_json IS NOT OLD.resultado_anterior_json) AND json_valid(NEW.resultado_anterior_json) = 0)
    OR ((NEW.resultado_novo_json IS NOT OLD.resultado_novo_json) AND json_valid(NEW.resultado_novo_json) = 0)
    OR ((NEW.impacto_json IS NOT OLD.impacto_json) AND json_valid(NEW.impacto_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER representantes_json_insert BEFORE INSERT ON representantes
  WHEN json_valid(NEW.contatos_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER representantes_json_update BEFORE UPDATE OF contatos_json ON representantes
  WHEN ((NEW.contatos_json IS NOT OLD.contatos_json) AND json_valid(NEW.contatos_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER reunioes_json_insert BEFORE INSERT ON reunioes
  WHEN json_valid(NEW.membros_gecep_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER reunioes_json_update BEFORE UPDATE OF membros_gecep_json ON reunioes
  WHEN ((NEW.membros_gecep_json IS NOT OLD.membros_gecep_json) AND json_valid(NEW.membros_gecep_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER pedidos_senha_json_insert BEFORE INSERT ON pedidos_senha
  WHEN json_valid(NEW.votos_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER pedidos_senha_json_update BEFORE UPDATE OF votos_json ON pedidos_senha
  WHEN ((NEW.votos_json IS NOT OLD.votos_json) AND json_valid(NEW.votos_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER permissoes_cargos_json_insert BEFORE INSERT ON permissoes_cargos
  WHEN json_valid(NEW.editar_json) = 0
    OR json_valid(NEW.consultar_json) = 0
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER permissoes_cargos_json_update BEFORE UPDATE OF editar_json, consultar_json ON permissoes_cargos
  WHEN ((NEW.editar_json IS NOT OLD.editar_json) AND json_valid(NEW.editar_json) = 0)
    OR ((NEW.consultar_json IS NOT OLD.consultar_json) AND json_valid(NEW.consultar_json) = 0)
  BEGIN SELECT RAISE(ABORT, 'json_quebrado'); END;--> statement-breakpoint
CREATE TRIGGER mensagens_marcas_insert BEFORE INSERT ON mensagens
  WHEN NEW.status NOT IN ('nova', 'em_analise', 'respondida', 'arquivada')
    OR NEW.anonimo NOT IN (0, 1)
  BEGIN SELECT RAISE(ABORT, 'mensagem_fora_da_regra'); END;--> statement-breakpoint
CREATE TRIGGER mensagens_marcas_update BEFORE UPDATE OF status, anonimo ON mensagens
  WHEN ((NEW.status IS NOT OLD.status) AND NEW.status NOT IN ('nova', 'em_analise', 'respondida', 'arquivada'))
    OR ((NEW.anonimo IS NOT OLD.anonimo) AND NEW.anonimo NOT IN (0, 1))
  BEGIN SELECT RAISE(ABORT, 'mensagem_fora_da_regra'); END;--> statement-breakpoint
CREATE TRIGGER partidas_mesmo_campeonato_insert BEFORE INSERT ON partidas
  WHEN EXISTS (SELECT 1 FROM fases_campeonato v WHERE v.id = NEW.fase_id AND v.campeonato_id <> NEW.campeonato_id)
    OR EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.participante_a_id AND v.campeonato_id <> NEW.campeonato_id)
    OR EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.participante_b_id AND v.campeonato_id <> NEW.campeonato_id)
    OR EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.vencedor_id AND v.campeonato_id <> NEW.campeonato_id)
    OR EXISTS (SELECT 1 FROM partidas v WHERE v.id = NEW.proxima_partida_id AND v.campeonato_id <> NEW.campeonato_id)
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END;--> statement-breakpoint
CREATE TRIGGER partidas_mesmo_campeonato_update BEFORE UPDATE OF fase_id, participante_a_id, participante_b_id, vencedor_id, proxima_partida_id, campeonato_id ON partidas
  WHEN ((NEW.fase_id IS NOT OLD.fase_id OR NEW.campeonato_id IS NOT OLD.campeonato_id) AND EXISTS (SELECT 1 FROM fases_campeonato v WHERE v.id = NEW.fase_id AND v.campeonato_id <> NEW.campeonato_id))
    OR ((NEW.participante_a_id IS NOT OLD.participante_a_id OR NEW.campeonato_id IS NOT OLD.campeonato_id) AND EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.participante_a_id AND v.campeonato_id <> NEW.campeonato_id))
    OR ((NEW.participante_b_id IS NOT OLD.participante_b_id OR NEW.campeonato_id IS NOT OLD.campeonato_id) AND EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.participante_b_id AND v.campeonato_id <> NEW.campeonato_id))
    OR ((NEW.vencedor_id IS NOT OLD.vencedor_id OR NEW.campeonato_id IS NOT OLD.campeonato_id) AND EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.vencedor_id AND v.campeonato_id <> NEW.campeonato_id))
    OR ((NEW.proxima_partida_id IS NOT OLD.proxima_partida_id OR NEW.campeonato_id IS NOT OLD.campeonato_id) AND EXISTS (SELECT 1 FROM partidas v WHERE v.id = NEW.proxima_partida_id AND v.campeonato_id <> NEW.campeonato_id))
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END;--> statement-breakpoint
CREATE TRIGGER campeoes_mesmo_campeonato_insert BEFORE INSERT ON campeoes_campeonato
  WHEN EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.participante_id AND v.campeonato_id <> NEW.campeonato_id)
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END;--> statement-breakpoint
CREATE TRIGGER campeoes_mesmo_campeonato_update BEFORE UPDATE OF participante_id, campeonato_id ON campeoes_campeonato
  WHEN ((NEW.participante_id IS NOT OLD.participante_id OR NEW.campeonato_id IS NOT OLD.campeonato_id) AND EXISTS (SELECT 1 FROM participantes_campeonato v WHERE v.id = NEW.participante_id AND v.campeonato_id <> NEW.campeonato_id))
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END;--> statement-breakpoint
CREATE TRIGGER fases_mesmo_campeonato_update BEFORE UPDATE OF campeonato_id ON fases_campeonato
  WHEN NEW.campeonato_id IS NOT OLD.campeonato_id
    AND EXISTS (SELECT 1 FROM partidas p WHERE p.fase_id = OLD.id AND p.campeonato_id <> NEW.campeonato_id)
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END;--> statement-breakpoint
CREATE TRIGGER proxima_partida_mesmo_campeonato_update BEFORE UPDATE OF campeonato_id ON partidas
  WHEN NEW.campeonato_id IS NOT OLD.campeonato_id
    AND EXISTS (SELECT 1 FROM partidas p WHERE p.proxima_partida_id = OLD.id AND p.campeonato_id <> NEW.campeonato_id)
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END;--> statement-breakpoint
CREATE TRIGGER participantes_mesmo_campeonato_update BEFORE UPDATE OF campeonato_id ON participantes_campeonato
  WHEN NEW.campeonato_id IS NOT OLD.campeonato_id
    AND (EXISTS (SELECT 1 FROM partidas p WHERE OLD.id IN (p.participante_a_id, p.participante_b_id, p.vencedor_id) AND p.campeonato_id <> NEW.campeonato_id)
      OR EXISTS (SELECT 1 FROM campeoes_campeonato c WHERE c.participante_id = OLD.id AND c.campeonato_id <> NEW.campeonato_id))
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END;
