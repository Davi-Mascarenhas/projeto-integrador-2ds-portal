"use client";

import { useEffect, useState } from "react";
import type { RegistroArquivado } from "../eventos/arquivo-publicacao";
import { dataLegivel, type Identificador } from "./painel-eventos-comum";
import { AvisoLista } from "./AvisoErro";
import { lerRegistroArquivado } from "../eventos/respostas-painel";
import { lerLista } from "../lib/formatos-api";
import { requisitar, textoDoErro } from "../lib/requisicao";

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
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    if (!aberto) return;
    const controle = new AbortController();
    requisitar(`/api/${area}/${id}?todos=1&arquivo=1`, {
      signal: controle.signal,
      ler: (resposta) => lerLista(resposta, lerRegistroArquivado),
    })
      .then((recebidos) => {
        if (!controle.signal.aborted) {
          setItens(recebidos);
          setErro("");
        }
      })
      .catch((falha) => {
        if (!controle.signal.aborted)
          setErro(textoDoErro(falha, "Não foi possível consultar os itens arquivados."));
      });
    return () => controle.abort();
  }, [aberto, area, id, cadastro, tentativa]);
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
          <AvisoLista
            texto={erro}
            tentarNovamente={() => {
              setErro("");
              setTentativa((valor) => valor + 1);
            }}
          />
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
