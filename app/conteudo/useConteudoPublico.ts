"use client";

import { useCallback, useEffect, useState } from "react";
import { tiposComAno } from "./ciclos";
import { ordenarConteudosMaisRecentes } from "./ordenacao";
import type { DadosPorTipo, TipoConteudo } from "./tipos";

const avisoFalha = "Não foi possível atualizar os dados. Tente novamente em alguns instantes.";

// começa com a lista do servidor e, quando ela não traz tudo, completa pela api
export function useConteudoPublico<T extends TipoConteudo>(
  tipo: T,
  iniciais: DadosPorTipo[T][] | null,
  completar = true,
) {
  // sem a lista do servidor a página já abre com o aviso
  const [dados, setDados] = useState<DadosPorTipo[T][]>(iniciais ?? []);
  const [carregando, setCarregando] = useState(iniciais !== null && completar);
  const [erro, setErro] = useState(iniciais ? "" : avisoFalha);
  const [consulta, setConsulta] = useState(iniciais && completar ? 1 : 0);

  const recarregar = useCallback(() => {
    setCarregando(true);
    setConsulta((numero) => numero + 1);
  }, []);

  useEffect(() => {
    if (!consulta) return;
    // permite cancelar a busca ao desmontar o componente
    const controle = new AbortController();

    // consulta os conteúdos públicos da api
    fetch(`/api/conteudo?tipo=${tipo}${tiposComAno.includes(tipo) ? "&ano=todos" : ""}`, {
      signal: controle.signal,
      cache: "no-store",
    })
      .then(async (resposta) => {
        if (!resposta.ok) throw new Error("Conteúdo temporariamente indisponível.");
        // define o formato esperado da resposta
        return resposta.json() as Promise<{
          itens: Array<{
            id: number;
            dados: DadosPorTipo[T];
            publicado: boolean;
            agendado?: boolean;
            arquivadoAno?: boolean;
            criadoEm?: string;
          }>;
        }>;
      })
      .then((resultado) => {
        // junta os dados do item com os campos do registro
        setDados(
          ordenarConteudosMaisRecentes(
            resultado.itens.map((item) => ({
              ...item.dados,
              id: item.id,
              publicado: item.publicado,
              agendado: item.agendado,
              arquivadoAno: item.arquivadoAno,
              criadoEm: item.criadoEm,
            })),
          ),
        );
        setErro("");
        setCarregando(false);
      })
      .catch((falha) => {
        if (falha instanceof Error && falha.name === "AbortError") return;
        setErro(avisoFalha);
        setCarregando(false);
      });

    // cancela a busca pendente ao sair
    return () => controle.abort();
  }, [tipo, consulta]);

  // devolve os dados e o estado da busca
  return { dados, carregando, erro, recarregar };
}
