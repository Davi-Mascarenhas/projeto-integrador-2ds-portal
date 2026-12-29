import { getD1 } from "../../db";
import { obterAmbiente } from "../../worker/ambiente";
import { anoDoPortal } from "../conteudo/periodos";
import { enderecoPortal } from "../lib/endereco-portal";

// procura um uso público real sem confiar na opção enviada durante o upload
export function consultaReferenciaPublica(
  chave: string,
  recebido = `/api/arquivos/${encodeURIComponent(chave)}`,
) {
  const endereco = `/api/arquivos/${encodeURIComponent(chave)}`;
  return getD1()
    .prepare(
      `WITH alvo(chave, endereco, recebido) AS (VALUES (?, ?, ?))
    SELECT 1 AS publica FROM alvo a WHERE EXISTS (
      SELECT 1 FROM documentos_oficiais d WHERE d.arquivo_url IN (a.endereco, a.recebido)
    ) OR EXISTS (
      SELECT l.id FROM locais_colegio l WHERE l.ativo = 1 AND l.publicado = 1 AND l.imagem_url IN (a.endereco, a.recebido)
    ) OR EXISTS (
      SELECT e.id FROM eventos_internos e
        WHERE e.publicado = 1 AND e.ativo = 1 AND e.arquivado_em IS NULL AND e.imagem_capa_url IN (a.endereco, a.recebido)
    ) OR EXISTS (
      SELECT d.id FROM documentos_eventos d INNER JOIN eventos_internos e ON e.id = d.evento_id
        WHERE e.publicado = 1 AND e.ativo = 1 AND e.arquivado_em IS NULL AND d.publicado = 1 AND d.ativo = 1
          AND (d.arquivo_chave = a.chave OR d.arquivo_url IN (a.endereco, a.recebido))
    ) OR EXISTS (
      SELECT c.id FROM campeonatos c
        WHERE c.publicado = 1 AND c.ativo = 1 AND c.arquivado_em IS NULL AND c.imagem_capa_url IN (a.endereco, a.recebido)
    ) OR EXISTS (
      SELECT d.id FROM documentos_campeonato d INNER JOIN campeonatos c ON c.id = d.campeonato_id
        WHERE c.publicado = 1 AND c.ativo = 1 AND c.arquivado_em IS NULL AND d.publicado = 1 AND d.ativo = 1
          AND (d.arquivo_chave = a.chave OR d.arquivo_url IN (a.endereco, a.recebido))
    ) OR EXISTS (
      SELECT d.id FROM documentos_reuniao d INNER JOIN reunioes r ON r.id = d.reuniao_id
        WHERE r.publicado = 1 AND r.ativo = 1 AND r.arquivado_em IS NULL AND d.publicado = 1 AND d.ativo = 1
          AND (d.arquivo_chave = a.chave OR d.arquivo_url IN (a.endereco, a.recebido))
    ) OR EXISTS (
      SELECT c.id FROM conteudos c, json_each(c.dados_json) j
        WHERE c.publicado = 1
          AND (c.tipo <> 'movimentos' OR substr(json_extract(c.dados_json, '$.data'), 1, 4) BETWEEN '1900' AND ?)
          AND c.tipo <> 'oportunidades'
          AND (c.tipo <> 'cardapios' OR (COALESCE(json_extract((SELECT dados_json FROM modulos_portal WHERE chave = 'paginas'), '$.cantina'), 1) = 1
            AND COALESCE(json_extract((SELECT dados_json FROM modulos_portal WHERE chave = 'paginas'), '$.' || json_extract(c.dados_json, '$.categoria')), 1) = 1))
          AND (a.recebido <> a.endereco OR instr(c.dados_json, a.endereco) > 0
            OR instr(c.dados_json, '\\/') > 0 OR instr(c.dados_json, '\\u') > 0)
          AND ((j.key IN ('imagemUrl', 'fotoUrl', 'comprovanteUrl', 'link', 'arquivoUrl', 'logoUrl', 'planoAcaoUrl') AND j.value IN (a.endereco, a.recebido))
            OR (c.tipo = 'chapas' AND j.key = 'fotos' AND EXISTS (
              SELECT 1 FROM json_each(c.dados_json, '$.fotos') f WHERE json_extract(f.value, '$.url') IN (a.endereco, a.recebido)
            )))
    ) LIMIT 1`,
    )
    .bind(chave, endereco, recebido, String(anoDoPortal()));
}

// usa a mesma regra no download e nos painéis
export async function possuiReferenciaPublica(chave: string, recebido?: string) {
  return Boolean(await consultaReferenciaPublica(chave, recebido).first());
}

// guarda os comprovantes que ainda fazem parte do histórico financeiro
export async function possuiComprovanteArquivado(chave: string) {
  const endereco = `/api/arquivos/${encodeURIComponent(chave)}`;
  const linha = await getD1()
    .prepare(
      `SELECT 1 FROM conteudos WHERE tipo = 'movimentos'
    AND substr(json_extract(dados_json, '$.data'), 1, 4) <> ?
    AND json_extract(dados_json, '$.comprovanteUrl') = ? LIMIT 1`,
    )
    .bind(String(anoDoPortal()), endereco)
    .first();
  return Boolean(linha);
}

export type UsoArquivo = { tipo: string; id: number; titulo: string; publicado: boolean };
type UsoComArea = UsoArquivo & { recurso: string; area: string };

const visivel = (registro: string) =>
  `${registro}.publicado = 1 AND ${registro}.ativo = 1 AND ${registro}.arquivado_em IS NULL`;
const anexos = (tipo: string, tabela: string, pai: string, ligacao: string, recurso: string) =>
  `SELECT '${tipo}' tipo, d.id, d.titulo, d.publicado = 1 AND d.ativo = 1 AND ${visivel("p")} publicado,
    '${recurso}' recurso, ${recurso === "interclasses" ? "''" : "p.area_responsavel"} area,
    d.arquivo_chave || ' ' || d.arquivo_url || ' ' || d.link_externo texto
  FROM ${tabela} d INNER JOIN ${pai} p ON p.id = d.${ligacao}`;

// reúne todos os lugares que guardam o endereço de um arquivo, publicados ou não
const consultasDeUso = [
  `SELECT tipo, id, titulo, publicado, 'conteudo' recurso,
    COALESCE(json_extract(dados_json, '$.areaResponsavel'), 'geral') area, dados_json texto FROM conteudos`,
  `SELECT 'evento' tipo, p.id, p.titulo, ${visivel("p")} publicado, 'eventos' recurso,
    p.area_responsavel area, p.imagem_capa_url || ' ' || p.link_externo texto FROM eventos_internos p`,
  anexos("documento-evento", "documentos_eventos", "eventos_internos", "evento_id", "eventos"),
  `SELECT 'campeonato' tipo, p.id, p.nome titulo, ${visivel("p")} publicado, 'interclasses' recurso,
    '' area, p.imagem_capa_url texto FROM campeonatos p`,
  anexos(
    "documento-campeonato",
    "documentos_campeonato",
    "campeonatos",
    "campeonato_id",
    "interclasses",
  ),
  anexos("documento-reuniao", "documentos_reuniao", "reunioes", "reuniao_id", "reunioes"),
  `SELECT 'local' tipo, id, nome titulo, ativo = 1 AND publicado = 1 publicado, 'mapa' recurso,
    '' area, imagem_url texto FROM locais_colegio`,
  `SELECT 'documento-oficial' tipo, rowid id, titulo, 1 publicado, 'oficiais' recurso, '' area,
    arquivo_url texto FROM documentos_oficiais`,
  `SELECT 'versao-oficial' tipo, id, chave || ' ' || versao titulo, 0 publicado, 'oficiais' recurso,
    '' area, arquivo_url texto FROM versoes_documentos_oficiais`,
  `SELECT 'modulo' tipo, rowid id, chave titulo, 0 publicado, 'paginas' recurso, '' area,
    dados_json texto FROM modulos_portal`,
  `SELECT 'calendario' tipo, rowid id, 'Calendário ' || ano titulo, publicado, 'calendario' recurso,
    '' area, dados_json texto FROM calendarios_escolares`,
];

// reconhece também o endereço com outra escrita, parâmetros ou o domínio do portal
// e desfaz os códigos que o json aceita no lugar das letras
function citaArquivo(escrito: string, chave: string) {
  const texto = escrito
    .replace(/\\u([\da-f]{4})/gi, (_, codigo) => String.fromCharCode(parseInt(codigo, 16)))
    .replaceAll("\\/", "/");
  if (texto.includes(chave)) return true;
  return [...texto.matchAll(/\/api\/arquivos\/([^/?#"'\s\\<>]+)/g)].some(([, recebida]) => {
    try {
      return decodeURIComponent(recebida).startsWith(chave);
    } catch {
      return false;
    }
  });
}

export async function listarUsos(chave: string): Promise<UsoComArea[]> {
  const banco = getD1();
  const resultados = await banco.batch<
    Omit<UsoComArea, "publicado"> & { publicado: number; texto: string }
  >(
    consultasDeUso.map((consulta) =>
      banco
        .prepare(
          `SELECT * FROM (${consulta}) WHERE instr(texto, ?1) > 0
          OR (instr(texto, '/api/arquivos/') > 0 AND instr(texto, '%') > 0) OR instr(texto, '\\u') > 0`,
        )
        .bind(chave),
    ),
  );
  return resultados
    .flatMap(({ results }) => results)
    .filter(({ texto }) => citaArquivo(texto, chave))
    .map(({ tipo, id, titulo, publicado, recurso, area }) => ({
      tipo,
      id,
      titulo,
      publicado: Boolean(publicado),
      recurso,
      area,
    }));
}

export async function usosDoArquivo(chave: string): Promise<UsoArquivo[]> {
  return (await listarUsos(chave)).map(({ tipo, id, titulo, publicado }) => ({
    tipo,
    id,
    titulo,
    publicado,
  }));
}

const marcaPublicado = "arquivo-publicado:";

const anexoGuardado = {
  usos: `json_array(CASE WHEN r.arquivo_chave <> '' THEN '/api/arquivos/' || r.arquivo_chave END,
    r.arquivo_url, r.link_externo)`,
  publicado: "r.ja_publicado = 1",
};
const registrosComArquivo = {
  conteudos: { usos: "r.dados_json", publicado: "r.ja_publicado = 1" },
  eventos_internos: {
    usos: "json_array(r.imagem_capa_url, r.link_externo)",
    publicado: "r.ja_publicado = 1",
  },
  campeonatos: { usos: "json_array(r.imagem_capa_url)", publicado: "r.ja_publicado = 1" },
  documentos_eventos: anexoGuardado,
  documentos_campeonato: anexoGuardado,
  documentos_reuniao: anexoGuardado,
  // a sala não guarda se já foi pública e por isso vale o que está no ar agora
  locais_colegio: {
    usos: "json_array(r.imagem_url)",
    publicado: "r.ativo = 1 AND r.publicado = 1",
  },
};

// reúne os começos de endereço que abrem um arquivo deste portal
function origensDoPortal() {
  const pedido = obterAmbiente().ENDERECO_PEDIDO;
  const dominios = new Set([pedido && new URL(pedido).host, enderecoPortal()?.host]);
  const completos = [...dominios].flatMap((dominio) =>
    dominio ? [`http://${dominio}`, `https://${dominio}`, `//${dominio}`] : [],
  );
  // o endereço curto não tem domínio
  return JSON.stringify(["", ...completos]);
}

// guarda no mesmo lote da gravação os arquivos publicados que o registro deixa de usar
// precisa vir antes da mudança para ler o que está valendo naquele instante
export function marcarRetirados(
  tabela: keyof typeof registrosComArquivo,
  id: number,
  continuam: unknown,
) {
  return marcarRetiradosDaLista(tabela, JSON.stringify([[id, continuam]]));
}

// recebe em json uma lista de pares com o registro e o que continua nele
export function marcarRetiradosDaLista(tabela: keyof typeof registrosComArquivo, lista: string) {
  const { usos, publicado } = registrosComArquivo[tabela];
  return getD1()
    .prepare(
      `INSERT OR IGNORE INTO cargas_iniciais (chave) SELECT '${marcaPublicado}' || u.atom
      FROM json_each(?) m CROSS JOIN ${tabela} r CROSS JOIN json_tree(${usos}) u
      WHERE r.id = json_extract(m.value, '$[0]') AND ${publicado} AND u.type = 'text'
        AND length(u.atom) <= 3000 AND instr(trim(u.atom), ' ') = 0
        AND EXISTS (SELECT 1 FROM json_each(?) o
          WHERE lower(substr(trim(u.atom), 1, length(o.value))) = o.value
            AND substr(trim(u.atom), length(o.value) + 1, 14) = '/api/arquivos/')
        AND u.atom NOT IN (SELECT atom FROM json_tree(m.value, '$[1]') WHERE type = 'text')`,
    )
    .bind(lista, origensDoPortal());
}

export async function jaFoiPublicado(chave: string) {
  const { results } = await getD1()
    .prepare(
      `SELECT chave FROM cargas_iniciais WHERE chave >= '${marcaPublicado}' AND chave < 'arquivo-publicado;'
      AND (instr(chave, ?) > 0 OR instr(chave, '%') > 0)`,
    )
    .bind(chave)
    .all<{ chave: string }>();
  return results.some((marca) => citaArquivo(marca.chave, chave));
}
