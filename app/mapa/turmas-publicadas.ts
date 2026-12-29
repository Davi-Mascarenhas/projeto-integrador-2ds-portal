import { anoDoPortal, dataSqlDoPortal } from "../conteudo/periodos";
import { condicaoMandatoVigente } from "../eventos/mandato";

// usa a mesma regra de turma disponível no mapa e nos representantes
export function condicaoTurmaPublicada(alias = "t") {
  return `${alias}.ano = ${anoDoPortal()} AND ${alias}.ativo = 1 AND ${alias}.publicado = 1
    AND (${alias}.inicio_validade = '' OR ${alias}.inicio_validade <= ${dataSqlDoPortal()})
    AND (${alias}.fim_validade = '' OR ${alias}.fim_validade >= ${dataSqlDoPortal()})
    AND EXISTS (SELECT 1 FROM categorias_mapa c WHERE c.grupo = 'atividade'
      AND c.slug = ${alias}.tipo AND c.ativo = 1)`;
}

// mostra a turma de outro ano que estava no ar na virada e não foi retirada depois
export function condicaoTurmaAnterior(alias = "t") {
  return `${alias}.ano BETWEEN 1900 AND ${anoDoPortal() - 1} AND ${alias}.visivel_no_historico = 1
    AND EXISTS (SELECT 1 FROM categorias_mapa c WHERE c.grupo = 'atividade'
      AND c.slug = ${alias}.tipo AND c.ativo = 1)`;
}

// só mostra o mandato vigente de uma turma que o público também encontra
export function condicaoRepresentantePublicado(alias = "r") {
  return `${alias}.publicado = 1 AND ${alias}.ativo = 1 AND ${alias}.arquivado_em IS NULL
    AND ${condicaoMandatoVigente(alias)}
    AND EXISTS (SELECT 1 FROM turmas_atividades t WHERE t.id = ${alias}.turma_atividade_id
      AND ${condicaoTurmaPublicada()})`;
}

// o mandato antigo só aparece junto com a turma do mesmo ano
export function condicaoRepresentanteAnterior(alias = "r") {
  return `${alias}.visivel_no_historico = 1 AND ${alias}.destituido_em IS NULL
    AND EXISTS (SELECT 1 FROM turmas_atividades t WHERE t.id = ${alias}.turma_atividade_id
      AND t.ano = ${alias}.ano AND ${condicaoTurmaAnterior()})`;
}
