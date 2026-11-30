"use client";

import { useEffect, useState } from "react";
import type { RegistroArquivado } from "../eventos/arquivo-publicacao";
import { dataLegivel, requisitarPainel, type Identificador } from "./painel-eventos-comum";

// busca os itens arquivados quando a pessoa abre o histórico
export default function ArquivoPublicacao({
  area,
  id,
  cadastro,
}: {
  cadastro?: object | null;
  area: "eventos" | "reunioes" | "interclasses";
  id: Identificador;
}) {
  const [aberto, setAberto] = useState(false);
  const [itens, setItens] = useState<RegistroArquivado[] | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    if (!aberto) return;
    const controle = new AbortController();
    requisitarPainel<{ itens: RegistroArquivado[] }>(`/api/${area}/${id}?todos=1&arquivo=1`, {
      signal: controle.signal,
    })
      .then((dados) => {
        if (!controle.signal.aborted) {
          setItens(dados.itens);
          setErro("");
        }
      })
      .catch((falha) => {
        if (!controle.signal.aborted) setErro(falha.message);
      });
    return () => controle.abort();
  }, [aberto, area, id, cadastro]);
  return (
    <details
      className="arquivo-publicacao"
      onToggle={(evento) => {
        setAberto(evento.currentTarget.open);
        if (!evento.currentTarget.open) {
          setItens(null);
          setErro("");
        }
      }}
    >
      <summary>Consultar itens arquivados</summary>
      {aberto &&
        (erro ? (
          <p role="alert">{erro}</p>
        ) : !itens ? (
          <p role="status">Carregando…</p>
        ) : !itens.length ? (
          <p>Nenhum item arquivado neste cadastro.</p>
        ) : (
          <ul>
            {itens.map((item, indice) => (
              <li key={indice}>
                <small>
                  {item.tipo} · {dataLegivel(item.data)}
                </small>
                <strong>{item.titulo || item.tipo}</strong>
                {item.resumo && <p>{item.resumo}</p>}
                {item.link && (
                  <a href={item.link} target="_blank" rel="noreferrer">
                    Abrir arquivo ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        ))}
    </details>
  );
}
