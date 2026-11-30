import { anoDoPortal } from "../app/conteudo/periodos";

// libera só os oito cadastros já publicados da gestão de 2027
const cadastros2027 = [
  [139, "2026-11-25 13:16:30"],
  [140, "2026-11-25 13:20:57"],
  [141, "2026-11-25 13:22:37"],
  [142, "2026-11-25 13:26:01"],
  [143, "2026-11-25 13:27:10"],
  [144, "2026-11-25 13:29:14"],
  [145, "2026-11-25 13:30:08"],
  [146, "2026-11-25 13:31:04"],
] as const;
const chaveCarga = "equipe-2027-publicacao-antecipada-v1";

// confere dados do banco que não podem ser escolhidos pelo formulário
export function membroAntecipado2027(
  linha: { id: number; tipo: string; criado_em: string },
  dados: Record<string, unknown>,
  atual = anoDoPortal(),
) {
  return (
    atual === 2026 &&
    linha.tipo === "membros" &&
    Number(dados.ano) === 2027 &&
    cadastros2027.some(([id, criadoEm]) => id === linha.id && criadoEm === linha.criado_em)
  );
}

// corrige o ano uma única vez e conserva nomes fotos contatos e publicações
export async function prepararEquipe2027(d1: D1Database) {
  const carga = await d1
    .prepare("SELECT chave FROM cargas_iniciais WHERE chave = ?")
    .bind(chaveCarga)
    .first();
  if (carga) return;
  await d1.batch([
    ...cadastros2027.map(([id, criadoEm]) =>
      d1
        .prepare(
          `UPDATE conteudos SET dados_json = json_set(dados_json, '$.ano', 2027), atualizado_em = CURRENT_TIMESTAMP
       WHERE id = ? AND criado_em = ? AND tipo = 'membros' AND publicado = 1
       AND CAST(json_extract(dados_json, '$.ano') AS INTEGER) = 2026
       AND COALESCE(json_extract(dados_json, '$.nome'), '') <> ''
       AND COALESCE(json_extract(dados_json, '$.fotoUrl'), '') <> ''
       AND NOT EXISTS (SELECT 1 FROM cargas_iniciais WHERE chave = ?)`,
        )
        .bind(id, criadoEm, chaveCarga),
    ),
    d1.prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES (?)").bind(chaveCarga),
  ]);
}
