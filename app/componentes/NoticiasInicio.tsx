"use client";

import Link from "next/link";
import { noticias } from "../dados";
import { useConteudoPublico } from "../conteudo/useConteudoPublico";
import CartaoNoticia from "./CartaoNoticia";
// escolhe as notícias do ano em andamento
import { anoDoPortal, pertenceAoAno, destaqueValido } from "../conteudo/periodos";

// mostra as notícias na tela inicial
export default function NoticiasInicio() {
  // busca as notícias publicadas
  const { dados } = useConteudoPublico("noticias", noticias);
  // separa as notícias em destaque
  const desteAno = dados.filter((noticia) => pertenceAoAno(noticia.data, String(anoDoPortal())));
  const destaques = desteAno.filter((noticia) => destaqueValido(noticia)).slice(0, 3);
  // mantém apenas os destaques que ainda estão no prazo
  const exibidas = destaques;

  return (
    <section className="limite secao-inicial-noticias">
      {/* título e botão de todas as notícias */}
      <div className="cabecalho-secao">
        <div>
          <span className="rotulo-secao">ACONTECEU NO GECEP</span>
          <h2>Notícias em destaque</h2>
        </div>
        <Link prefetch={false} href="/noticias">Ver todas as notícias ››</Link>
      </div>
      {/* cartões das notícias em destaque */}
      {exibidas.length ? (
        <div className="grade-noticias">
          {exibidas.map((noticia) => (
            <CartaoNoticia noticia={noticia} key={`${noticia.id ?? "noticia"}-${noticia.titulo}`} />
          ))}
        </div>
      ) : (
        <p className="sem-resultados">Nenhuma notícia em destaque no momento.</p>
      )}
    </section>
  );
}
