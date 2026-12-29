import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { DetalheEventoInterno } from "../../../componentes/EventosInternosPublicos";
import { metadadosDetalhe, metadadosNaoEncontrado } from "../../../lib/endereco-portal";
import { obterEvento } from "../../banco";
import { carregarPublicacao } from "../../pagina-publica";

export const dynamic = "force-dynamic";

// evita repetir a busca entre o título da aba e o corpo da página
const buscarEvento = cache((slug: string) => carregarPublicacao(() => obterEvento(slug)));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const evento = await buscarEvento((await params).slug);
  if (!evento) return metadadosNaoEncontrado;
  return metadadosDetalhe({
    titulo: `${evento.titulo} | GECEP`,
    descricao:
      evento.descricaoCurta || evento.subtitulo || "Informações públicas de um evento interno.",
    caminho: `/eventos/internos/${encodeURIComponent(evento.slug)}`,
    imagemUrl: evento.imagemCapaUrl,
    imagemAlt: evento.titulo,
  });
}

export default async function PaginaEventoInterno({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!(await buscarEvento(slug))) notFound();
  return <DetalheEventoInterno slug={slug} />;
}
