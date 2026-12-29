"use client";

import ChaveInterativa, { type PosicaoChave } from "../ChaveInterativa";
import type { FasePainel as Fase, PartidaPainel as Partida } from "../../eventos/respostas-painel";

export default function PreviaChave({
  fases,
  partidas,
  abrirResultado,
  trocar,
  salvando,
  erro,
  sucesso,
}: {
  erro?: string;
  sucesso?: string;
  fases: Fase[];
  partidas: Partida[];
  abrirResultado?: (jogo: Partida) => void;
  trocar?: (origem: PosicaoChave, destino: PosicaoChave) => void;
  salvando?: boolean;
}) {
  const podeTrocar =
    trocar &&
    !partidas.some(
      (jogo) =>
        jogo.situacao === "em_andamento" ||
        jogo.placarA !== null ||
        jogo.placarB !== null ||
        (jogo.vencedorId !== null && jogo.formaVitoria !== "bye"),
    );
  return (
    <ChaveInterativa
      erro={erro}
      sucesso={sucesso}
      fases={fases.map((fase) => ({ ...fase, id: Number(fase.id) }))}
      partidas={partidas.map((jogo) => ({
        ...jogo,
        id: Number(jogo.id),
        faseId: Number(jogo.faseId),
        participanteAId: jogo.participanteAId === null ? null : Number(jogo.participanteAId),
        participanteBId: jogo.participanteBId === null ? null : Number(jogo.participanteBId),
        vencedorId: jogo.vencedorId === null ? null : Number(jogo.vencedorId),
        proximaPartidaId: jogo.proximaPartidaId === null ? null : Number(jogo.proximaPartidaId),
        placarPublicado: true,
      }))}
      abrirJogo={
        abrirResultado
          ? (jogo) => {
              const original = partidas.find((item) => String(item.id) === String(jogo.id));
              if (original) abrirResultado(original);
            }
          : undefined
      }
      trocar={podeTrocar ? trocar : undefined}
      desabilitado={salvando}
    />
  );
}
