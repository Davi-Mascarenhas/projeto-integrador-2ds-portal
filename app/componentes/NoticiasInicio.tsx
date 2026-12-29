"use client";

import Link from "next/link";
import { useConteudoPublico } from "../conteudo/useConteudoPublico";
import CartaoNoticia from "./CartaoNoticia";
import { EstadoAnoNovo, EstadoCarregando, EstadoErro } from "./EstadoConsultaPublica";
import { escolherDestaques } from "../conteudo/noticias-publicas";
import { anoAnteriorPublicado, anoDoPortal } from "../conteudo/periodos";
import type { NoticiaGecep } from "../conteudo/tipos";

// mostra as notícias na tela inicial
export default function NoticiasInicio({
  iniciais,
  ultimoAno = null,
}: {
  iniciais: NoticiaGecep[] | null;
  ultimoAno?: number | null;
}) {
  // só busca de novo depois de uma falha
  const { dados, carregando, erro, recarregar } = useConteudoPublico("noticias", iniciais, false);
  // o servidor já escolheu os destaques que vieram com a página
  const exibidas = dados === iniciais ? dados : escolherDestaques(dados);
  const anterior = anoAnteriorPublicado(
    dados.map((noticia) => Number(noticia.data.slice(0, 4))),
    ultimoAno,
  );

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
      {erro &&
        (carregando ? (
          <EstadoCarregando />
        ) : (
          <EstadoErro mensagem={erro} tentarNovamente={recarregar} />
        ))}
      {/* cartões das notícias em destaque */}
      {exibidas.length ? (
        <div className="grade-noticias">
          {exibidas.map((noticia) => (
            <CartaoNoticia noticia={noticia} key={`${noticia.id ?? "noticia"}-${noticia.titulo}`} />
          ))}
        </div>
      ) : (
        !erro &&
        (anterior ? (
          <EstadoAnoNovo
            titulo={`As notícias de ${anoDoPortal()} ainda não foram publicadas`}
            botao={`Ver notícias de ${anterior}`}
            destino={`/noticias?ano=${anterior}`}
          />
        ) : (
          <p className="sem-resultados">Nenhuma notícia em destaque no momento.</p>
        ))
      )}
    </section>
  );
}
