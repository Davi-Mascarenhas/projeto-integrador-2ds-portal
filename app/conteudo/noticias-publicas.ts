// reúne as escolhas de notícias usadas pelo servidor e pelo navegador
import { anoDoPortal, destaqueValido, pertenceAoAno } from "./periodos";
import type { NoticiaGecep } from "./tipos";

// quantidade que a página de notícias já traz pronta
export const noticiasNaAbertura = 12;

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
