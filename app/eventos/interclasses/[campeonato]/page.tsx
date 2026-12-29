import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { DetalheInterclasse } from "../../../componentes/InterclassesPublicos";
import { metadadosDetalhe, metadadosNaoEncontrado } from "../../../lib/endereco-portal";
import { obterCampeonato } from "../../banco";
import type { DetalheCampeonato } from "../../tipos";
import { carregarPublicacao, marcarLeitura } from "../../pagina-publica";

export const dynamic = "force-dynamic";

// evita repetir a busca entre o título da aba e o corpo da página
const buscarCampeonato = cache((campeonato: string) =>
  carregarPublicacao(() => obterCampeonato(campeonato) as Promise<DetalheCampeonato>),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ campeonato: string }>;
}): Promise<Metadata> {
  const detalhe = await buscarCampeonato((await params).campeonato);
  if (!detalhe) return metadadosNaoEncontrado;
  return metadadosDetalhe({
    titulo: `${detalhe.item.nome} | GECEP`,
    descricao:
      detalhe.item.descricao ||
      "Página pública de campeonato com chave, partidas, classificação e documentos.",
    caminho: `/eventos/interclasses/${encodeURIComponent(detalhe.item.slug)}`,
    imagemUrl: detalhe.item.imagemCapaUrl,
    imagemAlt: detalhe.item.nome,
  });
}

type Busca = Record<string, string | string[] | undefined>;
function primeiro(valor: string | string[] | undefined) {
  return Array.isArray(valor) ? valor[0] || "" : valor || "";
}

export default async function PaginaInterclasse({
  params,
  searchParams,
}: {
  params: Promise<{ campeonato: string }>;
  searchParams: Promise<Busca>;
}) {
  const { campeonato } = await params;
  const detalhe = await buscarCampeonato(campeonato);
  if (!detalhe) notFound();
  return (
    <DetalheInterclasse
      slug={campeonato}
      guiaInicial={primeiro((await searchParams).guia)}
      iniciais={marcarLeitura(detalhe)}
    />
  );
}
