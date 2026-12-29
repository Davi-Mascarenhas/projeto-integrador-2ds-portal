import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { DetalheReuniaoPublica } from "../../../componentes/ReunioesPublicas";
import { metadadosDetalhe, metadadosNaoEncontrado } from "../../../lib/endereco-portal";
import { obterReuniao } from "../../banco";
import { carregarPublicacao } from "../../pagina-publica";

export const dynamic = "force-dynamic";

// evita repetir a busca entre o título da aba e o corpo da página
const buscarReuniao = cache((slug: string) => carregarPublicacao(() => obterReuniao(slug)));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const reuniao = await buscarReuniao((await params).slug);
  if (!reuniao) return metadadosNaoEncontrado;
  return metadadosDetalhe({
    titulo: `${reuniao.item.titulo} | GECEP`,
    descricao: reuniao.item.resumo || "Resumo, presenças, ata e documentos públicos da reunião.",
    caminho: `/eventos/reunioes/${encodeURIComponent(reuniao.item.slug)}`,
  });
}

type Busca = Record<string, string | string[] | undefined>;
function primeiro(valor: string | string[] | undefined) {
  return Array.isArray(valor) ? valor[0] || "" : valor || "";
}

export default async function PaginaReuniao({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Busca>;
}) {
  const { slug } = await params;
  if (!(await buscarReuniao(slug))) notFound();
  return <DetalheReuniaoPublica slug={slug} guiaInicial={primeiro((await searchParams).guia)} />;
}
