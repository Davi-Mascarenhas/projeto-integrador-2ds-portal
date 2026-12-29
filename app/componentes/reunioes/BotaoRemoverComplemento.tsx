"use client";

import type { ComplementoRemovivel, RemoverComplemento } from "./formularios";

// mostra a ação correspondente ao histórico de cada complemento
export default function BotaoRemoverComplemento({
  item,
  remover,
  salvando,
}: {
  item: ComplementoRemovivel;
  remover: RemoverComplemento;
  salvando: boolean;
}) {
  return (
    <button
      type="button"
      className="pev-botao pev-botao--perigoso"
      disabled={salvando}
      onClick={() => remover(item)}
    >
      {item.jaPublicado ? "Arquivar" : "Excluir rascunho"}
    </button>
  );
}
