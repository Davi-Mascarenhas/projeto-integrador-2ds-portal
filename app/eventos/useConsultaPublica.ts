"use client";

import { useCallback, useEffect, useState } from "react";
import { foiCancelada, requisitar, textoDoErro } from "../lib/requisicao";

type EstadoConsulta<T> = {
  dados: T | null;
  carregando: boolean;
  erro: string;
  recarregar: () => void;
};

// consulta os dados públicos sem mostrar uma resposta antiga durante a busca
export function useConsultaPublica<T>(url: string, habilitada = true): EstadoConsulta<T> {
  const [tentativa, setTentativa] = useState(0);
  const chave = `${url}\u0000${tentativa}`;
  const [resultado, setResultado] = useState<{ chave: string; dados: T | null; erro: string }>({
    chave: "",
    dados: null,
    erro: "",
  });

  const recarregar = useCallback(() => setTentativa((valor) => valor + 1), []);

  useEffect(() => {
    if (!habilitada) return;
    const controle = new AbortController();

    requisitar<T>(url, { signal: controle.signal, cache: "no-store" })
      .then((dados) => setResultado({ chave, dados, erro: "" }))
      .catch((motivo: unknown) => {
        if (foiCancelada(motivo)) return;
        setResultado({
          chave,
          dados: null,
          erro: textoDoErro(motivo, "Não foi possível carregar as informações."),
        });
      });

    return () => controle.abort();
  }, [chave, url, habilitada]);

  const carregando = habilitada && resultado.chave !== chave;
  return {
    dados: !habilitada || carregando ? null : resultado.dados,
    carregando,
    erro: !habilitada || carregando ? "" : resultado.erro,
    recarregar,
  };
}
