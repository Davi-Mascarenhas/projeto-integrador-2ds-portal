import { getD1 } from "../../db";
import { idPositivo } from "./validacao";

type Area = "eventos" | "reunioes" | "interclasses";
export type RegistroArquivado = {
  tipo: string;
  titulo: string;
  resumo: string;
  link: string;
  data: string;
};

// lê o arquivo de cada cadastro sem misturar esses itens com a lista pública
export async function lerArquivoPublicacao(area: Area, id: string) {
  const documento = (tabela: string, chave: string) =>
    `SELECT 'Documento' tipo, titulo, descricao resumo, COALESCE(NULLIF(arquivo_url, ''), link_externo) link, atualizado_em data
     FROM ${tabela} WHERE ${chave} = ?1 AND ativo = 0`;
  const consultas = {
    eventos: [documento("documentos_eventos", "evento_id")],
    reunioes: [
      documento("documentos_reuniao", "reuniao_id"),
      "SELECT 'Item da reunião', titulo, conteudo, '', atualizado_em FROM itens_reuniao WHERE reuniao_id = ?1 AND ativo = 0",
      "SELECT 'Votação', titulo, trim(pergunta || ' ' || resultado || ' ' || decisao_final), '', atualizado_em FROM votacoes_reuniao WHERE reuniao_id = ?1 AND ativo = 0",
      "SELECT 'Presença', nome_snapshot, turma_snapshot || ' · ' || situacao, '', atualizado_em FROM presencas_reuniao WHERE reuniao_id = ?1 AND ativo = 0",
    ],
    interclasses: [
      documento("documentos_campeonato", "campeonato_id"),
      "SELECT 'Atualização', titulo, texto, '', atualizado_em FROM atualizacoes_campeonato WHERE campeonato_id = ?1 AND ativo = 0",
      "SELECT 'Participante', COALESCE(NULLIF(nome_exibicao, ''), nome), nome, '', atualizado_em FROM participantes_campeonato WHERE campeonato_id = ?1 AND ativo = 0",
      "SELECT 'Fase', nome, '', '', atualizado_em FROM fases_campeonato WHERE campeonato_id = ?1 AND ativo = 0",
      `SELECT 'Jogo', COALESCE(NULLIF(rodada, ''), 'Jogo ' || ordem), participante_a_nome || ' × ' || participante_b_nome ||
       CASE WHEN placar_a IS NOT NULL AND placar_b IS NOT NULL THEN ' · ' || placar_a || ' × ' || placar_b ELSE '' END,
       '', atualizado_em FROM partidas WHERE campeonato_id = ?1 AND ativo = 0`,
    ],
  };
  const resultado = await getD1()
    .prepare(consultas[area].join(" UNION ALL ") + " ORDER BY data DESC, tipo, titulo")
    .bind(idPositivo(id, "registro"))
    .all<RegistroArquivado>();
  return Response.json(
    { itens: resultado.results },
    { headers: { "cache-control": "private, no-store" } },
  );
}
