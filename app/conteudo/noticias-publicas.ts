// reúne as escolhas de notícias usadas pelo servidor e pelo navegador
import { anoDoPortal, destaqueValido, pertenceAoAno } from "./periodos";
import type { NoticiaGecep } from "./tipos";

// quantidade de cada parte do arquivo de notícias
export const noticiasPorPagina = 12;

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
