import { useState } from "react";
import {
  lerDetalheCampeonato,
  type DetalhesCampeonatoPainel as DetalhesCampeonato,
} from "../../eventos/respostas-painel";
import { requisitar } from "../../lib/requisicao";
import type { Identificador } from "../painel-eventos-comum";
import type { FormularioCampeonato } from "./formularios";

export async function carregarDetalhes(id: Identificador) {
  return requisitar(`/api/interclasses/${encodeURIComponent(String(id))}?todos=1`, {
    ler: lerDetalheCampeonato,
  });
}

// guarda o cadastro aberto no editor e o que já está salvo dele
export function useCampeonatoAberto(setErro: (texto: string) => void) {
  const [formulario, setFormulario] = useState<FormularioCampeonato | null>(null);
  const [detalhes, setDetalhes] = useState<DetalhesCampeonato | null>(null);
  const [idEditando, setIdEditando] = useState<Identificador | null>(null);

  const campeonatoPublico = Boolean(detalhes?.item.publicado && detalhes.item.ativo);
  const chavePublica = campeonatoPublico && Boolean(detalhes?.item.chavePublicada);
  function fasePublica(id: Identificador | string) {
    return (
      chavePublica &&
      detalhes?.fases.some((fase) => String(fase.id) === String(id) && fase.ativo && fase.publicado)
    );
  }

  async function atualizarDetalhes() {
    if (idEditando === null) return null;
    const completo = await carregarDetalhes(idEditando).catch(() => null);
    if (completo) setDetalhes(completo);
    else
      setErro(
        "A alteração foi salva, mas não foi possível atualizar a tela. Reabra o campeonato para conferir.",
      );
    return completo;
  }

  return {
    formulario,
    setFormulario,
    detalhes,
    setDetalhes,
    idEditando,
    setIdEditando,
    campeonatoPublico,
    chavePublica,
    fasePublica,
    atualizarDetalhes,
  };
}

export type CampeonatoAberto = ReturnType<typeof useCampeonatoAberto>;
