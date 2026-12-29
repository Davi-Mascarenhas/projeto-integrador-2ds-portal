import ImagemPortal from "../../componentes/ImagemPortal";
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getD1 } from "../../../db";
import { garantirBanco } from "../../../db/inicializar";
import type { NoticiaGecep } from "../../conteudo/tipos";
import { destinoDaCentralRemovida } from "../../conteudo/paginas";
import CabecalhoPagina from "../../componentes/CabecalhoPagina";
import BotoesNoticia from "../../componentes/BotoesNoticia";
import { metadadosDetalhe, metadadosNaoEncontrado } from "../../lib/endereco-portal";

// evita usar uma notícia antiga em cache
export const dynamic = "force-dynamic";

// descreve uma notícia salva no banco
type Linha = { id: number; dados_json: string; publicado: number };

// cria os dados da página com a notícia encontrada
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  // busca a notícia pelo endereço
  const noticia = await buscarNoticia((await params).id);
  // usa título de página não encontrada quando o registro não está disponível
  return noticia
    ? metadadosDetalhe({
        titulo: `${noticia.titulo} | GECEP`,
        descricao: noticia.resumo || "Notícia publicada no portal do GECEP.",
        caminho: `/noticias/${noticia.id}`,
        tipo: "article",
        imagemUrl: noticia.imagemUrl,
        imagemAlt: noticia.imagemAlt || noticia.titulo,
        publicadoEm: noticia.data,
      })
    : metadadosNaoEncontrado;
}

// monta a página completa da notícia
export default async function PaginaNoticia({ params }: { params: Promise<{ id: string }> }) {
  // busca a notícia pelo endereço
  const noticia = await buscarNoticia((await params).id);
  // mostra a página de erro quando necessário
  if (!noticia) notFound();

  return (
    <main id="conteudo">
      {/* cabeçalho da notícia */}
      <CabecalhoPagina
        titulo={noticia.titulo}
        resumo={noticia.resumo}
        caminho={`Notícias / ${noticia.categoria}`}
      />
      {/* texto e dados da notícia */}
      <article className="limite pagina-conteudo noticia-completa">
        {/* organiza a data no formato usado no brasil */}
        <div className="metadados-noticia">
          <span>{noticia.categoria}</span>
          <time dateTime={noticia.data}>{noticia.data.split("-").reverse().join("/")}</time>
        </div>
        {/* foto com descrição e crédito para acompanhar o texto */}
        {noticia.imagemUrl && (
          <figure className="foto-noticia">
            <ImagemPortal
              src={noticia.imagemUrl}
              alt={noticia.imagemAlt || ""}
              loading="eager"
              fetchPriority="high"
            />
            <figcaption>{noticia.creditoImagem}</figcaption>
          </figure>
        )}
        {/* separa o conteúdo em parágrafos */}
        {noticia.conteudo ? (
          noticia.conteudo
            .split("\n")
            .filter(Boolean)
            .map((paragrafo) => <p key={paragrafo}>{paragrafo}</p>)
        ) : (
          <p>{noticia.resumo}</p>
        )}
        {/* botões opcionais para páginas do portal e outros sites */}
        <BotoesNoticia noticia={noticia} />
        <Link prefetch={false} className="link-seta" href="/noticias">
          ‹ Voltar para notícias
        </Link>
      </article>
    </main>
  );
}

// busca uma notícia pública no banco sem repetir a consulta no mesmo pedido
const buscarNoticia = cache(async (idTexto: string) => {
  // transforma o código do endereço em número
  const id = Number(idTexto);
  // rejeita códigos inválidos
  if (!Number.isInteger(id) || id <= 0) return null;
  // prepara as tabelas antes da consulta
  await garantirBanco();
  // procura somente uma notícia publicada
  const linha = await getD1()
    .prepare(
      "SELECT id, dados_json, publicado FROM conteudos WHERE id = ? AND tipo = 'noticias' AND publicado = 1",
    )
    .bind(id)
    .first<Linha>();
  // encerra quando a notícia não existe
  if (!linha) return null;
  // junta o código com os dados salvos
  const noticia = JSON.parse(linha.dados_json) as NoticiaGecep;
  if (destinoDaCentralRemovida(noticia.botaoInternoUrl)) {
    noticia.botaoInternoAtivo = false;
    noticia.botaoInternoUrl = "";
  }
  return { ...noticia, id: linha.id };
});
