// reúne as escolhas de notícias usadas pelo servidor e pelo navegador
import { anoDoPortal, destaqueValido, pertenceAoAno } from "./periodos";
import type { NoticiaGecep } from "./tipos";

// quantidade de cada parte do arquivo de notícias
export const noticiasPorPagina = 12;
// limite de páginas carregadas de uma vez a partir do endereço
export const maxPaginasNoticias = 10;

// lê sempre o primeiro valor quando um parâmetro vem repetido no endereço
export function primeiroParametro(valor?: string | string[] | null) {
  if (Array.isArray(valor)) return valor[0] ?? "";
  return valor ?? "";
}

// aceita apenas inteiros positivos até o limite seguro; inválidos voltam ao padrão
export function paginasNoticiasValidas(valor?: string | string[] | null) {
  const texto = primeiroParametro(valor).trim();
  if (!/^\d+$/.test(texto)) return 1;
  const numero = Number(texto);
  if (!Number.isSafeInteger(numero) || numero < 1) return 1;
  return Math.min(maxPaginasNoticias, numero);
}

// monta o endereço público de notícias omitindo os valores padrão
export function enderecoNoticias({
  busca,
  ano,
  paginas = 1,
  anoPadrao = String(anoDoPortal()),
}: {
  busca: string;
  ano: string;
  paginas?: number;
  anoPadrao?: string;
}) {
  const parametros = new URLSearchParams();
  const termo = busca.trim();
  if (termo) parametros.set("busca", termo);
  if (ano && ano !== anoPadrao) parametros.set("ano", ano);
  const abertas = Math.min(maxPaginasNoticias, Math.max(1, Math.floor(paginas) || 1));
  if (abertas > 1) parametros.set("pagina", String(abertas));
  const consulta = parametros.toString();
  return consulta ? `/noticias?${consulta}` : "/noticias";
}

export type PaginaNoticias = {
  itens: NoticiaGecep[];
  // resultados em todo o acervo e não só nesta página
  total: number;
  pagina: number;
  porPagina: number;
  // ponto de onde a próxima página continua
  proximo: string | null;
  anos?: number[];
};

// mantém apenas os destaques do ano que ainda estão no prazo
export function escolherDestaques(noticias: NoticiaGecep[]) {
  const ano = String(anoDoPortal());
  return noticias
    .filter((noticia) => pertenceAoAno(noticia.data, ano) && destaqueValido(noticia))
    .slice(0, 3);
}

// filtra as notícias pelo ano e pelo texto digitado
export function filtrarNoticias(noticias: NoticiaGecep[], ano: string, busca: string) {
  const termo = busca.trim().toLowerCase();
  return noticias.filter((noticia) => {
    const texto = `${noticia.titulo} ${noticia.resumo} ${noticia.categoria}`.toLowerCase();
    return pertenceAoAno(noticia.data, ano) && texto.includes(termo);
  });
}
