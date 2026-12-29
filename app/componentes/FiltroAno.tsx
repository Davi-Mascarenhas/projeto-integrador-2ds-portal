"use client";

import { anoDoPortal, anoEmDiante, anosDisponiveis, situacoesFuturas } from "../conteudo/periodos";
import type { RespostaLista } from "../eventos/modelo-publico";
import { useConsultaPublica } from "../eventos/useConsultaPublica";

// oferece os próximos anos só quando já existe algo publicado para eles
export default function FiltroAno({
  recurso,
  situacao,
  ano,
  alterar,
}: {
  recurso: "eventos" | "reunioes" | "interclasses";
  situacao: string;
  ano: string;
  alterar: (ano: string) => void;
}) {
  const atual = anoDoPortal();
  const futura = situacoesFuturas.includes(situacao);
  const { dados } = useConsultaPublica<RespostaLista<unknown>>(
    `/api/${recurso}?situacao=${situacao}&ano=seguintes&limite=1`,
    futura,
  );
  return (
    <label>
      <span>Ano</span>
      {futura && dados?.paginacao?.total ? (
        <select value={ano} onChange={(evento) => alterar(evento.target.value)}>
          <option value={anoEmDiante}>{atual} em diante</option>
          <option value="">Todos</option>
          {anosDisponiveis([], ano).map((valor) => (
            <option key={valor}>{valor}</option>
          ))}
        </select>
      ) : (
        <input
          type="number"
          inputMode="numeric"
          min="2000"
          max="2200"
          value={ano === anoEmDiante ? atual : ano}
          onChange={(evento) => alterar(evento.target.value)}
          placeholder="Todos"
        />
      )}
    </label>
  );
}
