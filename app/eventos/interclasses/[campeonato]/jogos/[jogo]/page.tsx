import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { DetalheJogo } from "../../../../../componentes/InterclassesPublicos";
import { metadadosDetalhe, metadadosNaoEncontrado } from "../../../../../lib/endereco-portal";
import { obterPartida } from "../../../../banco";
import { carregarPublicacao } from "../../../../pagina-publica";

export const dynamic = "force-dynamic";

// evita repetir a busca entre o título da aba e o corpo da página
const buscarPartida = cache(async (campeonato: string, jogo: string) => {
  if (!/^[1-9]\d{0,14}$/.test(jogo)) return null;
  return carregarPublicacao(() => obterPartida(campeonato, jogo));
});

function tituloPartida(partida: NonNullable<Awaited<ReturnType<typeof buscarPartida>>>) {
  const confronto = `${partida.participanteANome || "Participante a definir"} × ${partida.participanteBNome || "Participante a definir"}`;
  return partida.campeonatoNome
    ? `${confronto} — ${partida.campeonatoNome} | GECEP`
    : `${confronto} | GECEP`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ campeonato: string; jogo: string }>;
}): Promise<Metadata> {
  const { campeonato, jogo } = await params;
  const partida = await buscarPartida(campeonato, jogo);
  if (!partida) return metadadosNaoEncontrado;
  return metadadosDetalhe({
    titulo: tituloPartida(partida),
    descricao:
      [partida.campeonatoNome, partida.faseNome, partida.rodada ? `Rodada ${partida.rodada}` : ""]
        .filter(Boolean)
        .join(" · ") || "Participantes, programação, placar e informações públicas da partida.",
    caminho: `/eventos/interclasses/${encodeURIComponent(partida.campeonatoSlug || campeonato)}/jogos/${partida.id}`,
  });
}

export default async function PaginaJogo({
  params,
}: {
  params: Promise<{ campeonato: string; jogo: string }>;
}) {
  const { campeonato, jogo } = await params;
  if (!(await buscarPartida(campeonato, jogo))) notFound();
  return <DetalheJogo campeonato={campeonato} jogo={jogo} />;
}
