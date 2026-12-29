import { useState, type FormEvent } from "react";
import type { VotacaoPainel as VotacaoReuniao } from "../../eventos/respostas-painel";
import { requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarPublicacao } from "../confirmacao-painel";
import { confirmarSaida, corpoJson } from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import type { EdicaoComplemento } from "./formularios";

// cuida das votações e dos totais de votos
export function useVotacoesReuniao({
  idEditando,
  detalhes,
  recarregarDetalhes,
  mudou,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
}: EdicaoComplemento & { mudou: boolean }) {
  const mostrarResultado = useResultadoPublicacao();
  const [votacao, setVotacao] = useState<VotacaoReuniao | null>(null);

  async function definirVotacao(valor: VotacaoReuniao | null) {
    if (valor === null && votacao && mudou && !(await confirmarSaida(true))) return;
    setVotacao(valor);
    setMudou(Boolean(valor && votacao));
  }

  async function salvarVotacao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!votacao || !idEditando) return;
    if (votacao.opcoes.filter((item) => item.texto.trim()).length < 2) {
      setErro("Informe pelo menos duas opções para a votação.");
      return;
    }
    const vaiPublicar = votacao.publicado && detalhes?.publicado;
    if (vaiPublicar && !(await confirmarPublicacao(votacao.titulo))) return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/reunioes", {
        method: votacao.id ? "PUT" : "POST",
        ...corpoJson({
          entidade: "votacoes",
          reuniaoId: idEditando,
          ...(votacao.id ? { id: votacao.id } : {}),
          dados: {
            ...votacao,
            interno: !votacao.publicado,
            opcoes: votacao.opcoes
              .filter((item) => item.texto.trim())
              .map((item, indice) => ({
                ...item,
                ordem: item.ordem ?? indice + 1,
                ativo: item.ativo ?? true,
              })),
          },
        }),
        precisa: "item",
      });
      setVotacao(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(votacao.titulo);
      else setSucesso("Votação salva com sucesso.");
      await recarregarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar a votação."));
    } finally {
      setSalvando(false);
    }
  }

  return { votacao, setVotacao, definirVotacao, salvarVotacao };
}
