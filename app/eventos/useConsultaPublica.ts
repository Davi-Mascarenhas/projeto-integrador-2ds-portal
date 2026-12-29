"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { foiCancelada, requisitar, textoDoErro } from "../lib/requisicao";

type EstadoConsulta<T> = {
  dados: T | null;
  carregando: boolean;
  erro: string;
  recarregar: () => void;
};

const avisoFalha = "Não foi possível carregar as informações.";

// ao voltar o navegador reabre a página com a resposta guardada e estas não valem mais
const leiturasUsadas = new Set<string>();

// consulta os dados públicos sem mostrar uma resposta antiga durante a busca
// os iniciais vêm do servidor e null avisa que a leitura de lá falhou
export function useConsultaPublica<T>(
  url: string,
  habilitada = true,
  iniciais?: T | null,
  marca = "",
): EstadoConsulta<T> {
  const [tentativa, setTentativa] = useState(0);
  const chave = `${url}\u0000${tentativa}`;
  const veioPronta = iniciais !== undefined && !leiturasUsadas.has(marca);
  const [resultado, setResultado] = useState<{ chave: string; dados: T | null; erro: string }>({
    chave: veioPronta ? chave : "",
    dados: iniciais ?? null,
    erro: iniciais === null ? avisoFalha : "",
  });
  // a consulta que veio com a página só é refeita depois de uma troca
  const pronta = useRef(veioPronta ? chave : "");

  const recarregar = useCallback(() => setTentativa((valor) => valor + 1), []);

  useEffect(() => {
    if (marca) leiturasUsadas.add(marca);
  }, [marca]);

  useEffect(() => {
    if (!habilitada || pronta.current === chave) return;
    pronta.current = "";
    const controle = new AbortController();

    requisitar<T>(url, { signal: controle.signal, cache: "no-store" })
      .then((dados) => setResultado({ chave, dados, erro: "" }))
      .catch((motivo: unknown) => {
        if (foiCancelada(motivo)) return;
        setResultado({
          chave,
          dados: null,
          erro: textoDoErro(motivo, avisoFalha),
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
