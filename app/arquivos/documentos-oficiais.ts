import { getD1 } from "../../db";
import { garantirBanco } from "../../db/inicializar";

export type DocumentoOficial = {
  chave: "estatuto" | "regimento";
  titulo: string;
  arquivoUrl: string;
  versao: string;
  atualizadoEm: string;
  anteriores?: { id: number; versao: string; arquivoUrl: string; arquivadoEm: string }[];
};

// consulta a versão usada por todas as páginas do portal
export async function listarDocumentosOficiais(comHistorico = false) {
  await garantirBanco();
  const resultado = await getD1()
    .prepare(
      `SELECT chave, titulo, arquivo_url AS arquivoUrl, versao, atualizado_em AS atualizadoEm FROM documentos_oficiais ORDER BY chave`,
    )
    .all<DocumentoOficial>();
  if (!comHistorico) return resultado.results;
  const anteriores = await getD1()
    .prepare(
      "SELECT id, chave, versao, arquivo_url AS arquivoUrl, arquivado_em AS arquivadoEm FROM versoes_documentos_oficiais ORDER BY id DESC",
    )
    .all<NonNullable<DocumentoOficial["anteriores"]>[number] & { chave: string }>();
  return resultado.results.map((item) => ({
    ...item,
    anteriores: anteriores.results.filter((versao) => versao.chave === item.chave),
  }));
}

// confere se a permissão de consultar as normas dá acesso a este pdf antigo
export async function versaoOficialArquivada(chave: string) {
  return Boolean(
    await getD1()
      .prepare("SELECT 1 FROM versoes_documentos_oficiais WHERE arquivo_url = ? LIMIT 1")
      .bind(`/api/arquivos/${encodeURIComponent(chave)}`)
      .first(),
  );
}
