// recusa no banco o que as telas já não deixam passar, sem gravar nada
const colunasJson = {
  conteudos: ["dados_json"],
  modulos_portal: ["dados_json"],
  calendarios_escolares: ["dados_json"],
  historico_resultados_partida: [
    "resultado_anterior_json",
    "resultado_novo_json",
    "impacto_json",
  ],
  representantes: ["contatos_json"],
  reunioes: ["membros_gecep_json"],
  pedidos_senha: ["votos_json"],
  permissoes_cargos: ["editar_json", "consultar_json"],
};

const marcasDasMensagens = {
  status: "NEW.status NOT IN ('nova', 'em_analise', 'respondida', 'arquivada')",
  anonimo: "NEW.anonimo NOT IN (0, 1)",
};

const outroCampeonato = (tabela: string, coluna: string) =>
  `EXISTS (SELECT 1 FROM ${tabela} v WHERE v.id = NEW.${coluna} AND v.campeonato_id <> NEW.campeonato_id)`;
const vinculosDaPartida = {
  fase_id: outroCampeonato("fases_campeonato", "fase_id"),
  participante_a_id: outroCampeonato("participantes_campeonato", "participante_a_id"),
  participante_b_id: outroCampeonato("participantes_campeonato", "participante_b_id"),
  vencedor_id: outroCampeonato("participantes_campeonato", "vencedor_id"),
  proxima_partida_id: outroCampeonato("partidas", "proxima_partida_id"),
};
const vinculoDoCampeao = {
  participante_id: outroCampeonato("participantes_campeonato", "participante_id"),
};

// na edição só confere o valor que mudou, para uma linha antiga continuar editável
function recusar(
  nome: string,
  tabela: string,
  codigo: string,
  regras: Record<string, string>,
  dono?: string,
) {
  const mudou = (coluna: string) =>
    [coluna, ...(dono ? [dono] : [])]
      .map((campo) => `NEW.${campo} IS NOT OLD.${campo}`)
      .join(" OR ");
  const condicoes = Object.entries(regras);
  const colunas = [...condicoes.map(([coluna]) => coluna), ...(dono ? [dono] : [])];
  return [
    `CREATE TRIGGER IF NOT EXISTS ${nome}_insert BEFORE INSERT ON ${tabela}
  WHEN ${condicoes.map(([, invalida]) => invalida).join("\n    OR ")}
  BEGIN SELECT RAISE(ABORT, '${codigo}'); END`,
    `CREATE TRIGGER IF NOT EXISTS ${nome}_update BEFORE UPDATE OF ${colunas.join(", ")} ON ${tabela}
  WHEN ${condicoes.map(([coluna, invalida]) => `((${mudou(coluna)}) AND ${invalida})`).join("\n    OR ")}
  BEGIN SELECT RAISE(ABORT, '${codigo}'); END`,
  ];
}

export const comandosRegrasBanco = [
  ...Object.entries(colunasJson).flatMap(([tabela, colunas]) =>
    recusar(
      `${tabela}_json`,
      tabela,
      "json_quebrado",
      Object.fromEntries(colunas.map((coluna) => [coluna, `json_valid(NEW.${coluna}) = 0`])),
    ),
  ),
  ...recusar("mensagens_marcas", "mensagens", "mensagem_fora_da_regra", marcasDasMensagens),
  ...recusar(
    "partidas_mesmo_campeonato",
    "partidas",
    "outro_campeonato",
    vinculosDaPartida,
    "campeonato_id",
  ),
  ...recusar(
    "campeoes_mesmo_campeonato",
    "campeoes_campeonato",
    "outro_campeonato",
    vinculoDoCampeao,
    "campeonato_id",
  ),
  // mudar o dono de um registro em uso também separaria o vínculo
  `CREATE TRIGGER IF NOT EXISTS fases_mesmo_campeonato_update BEFORE UPDATE OF campeonato_id ON fases_campeonato
  WHEN NEW.campeonato_id IS NOT OLD.campeonato_id
    AND EXISTS (SELECT 1 FROM partidas p WHERE p.fase_id = OLD.id AND p.campeonato_id <> NEW.campeonato_id)
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END`,
  `CREATE TRIGGER IF NOT EXISTS proxima_partida_mesmo_campeonato_update BEFORE UPDATE OF campeonato_id ON partidas
  WHEN NEW.campeonato_id IS NOT OLD.campeonato_id
    AND EXISTS (SELECT 1 FROM partidas p WHERE p.proxima_partida_id = OLD.id AND p.campeonato_id <> NEW.campeonato_id)
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END`,
  `CREATE TRIGGER IF NOT EXISTS participantes_mesmo_campeonato_update BEFORE UPDATE OF campeonato_id ON participantes_campeonato
  WHEN NEW.campeonato_id IS NOT OLD.campeonato_id
    AND (EXISTS (SELECT 1 FROM partidas p WHERE OLD.id IN (p.participante_a_id, p.participante_b_id, p.vencedor_id) AND p.campeonato_id <> NEW.campeonato_id)
      OR EXISTS (SELECT 1 FROM campeoes_campeonato c WHERE c.participante_id = OLD.id AND c.campeonato_id <> NEW.campeonato_id))
  BEGIN SELECT RAISE(ABORT, 'outro_campeonato'); END`,
];
