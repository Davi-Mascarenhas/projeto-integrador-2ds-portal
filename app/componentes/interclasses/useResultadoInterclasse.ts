import { useState, type FormEvent } from "react";
import type { PartidaPainel as Partida } from "../../eventos/respostas-painel";
import {
  analisarResultado,
  dadosDoJogo,
  dadosDoResultado,
  impactoDoResultado,
  resultadoDoJogo,
  type ResultadoPartida,
} from "../../eventos/resultado-interclasse";
import { ErroRequisicao, requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarNoPainel, confirmarPublicacao } from "../confirmacao-painel";
import {
  confirmarSaida,
  confirmarVersaoAtual,
  corpoJson,
  houveConflito,
  statusLegivel,
  textoNoFormulario,
  type EstadoEnvio,
} from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import { carregarDetalhes, type CampeonatoAberto } from "./useCampeonatoAberto";

// abre, corrige e grava o resultado de um jogo
export function useResultadoInterclasse({
  formulario,
  setFormulario,
  setDetalhes,
  idEditando,
  fasePublica,
  atualizarDetalhes,
  salvando,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
  mudou,
  atualizandoJogos,
  carregar,
  voltarVisaoGeral,
}: Pick<
  CampeonatoAberto,
  | "formulario"
  | "setFormulario"
  | "setDetalhes"
  | "idEditando"
  | "fasePublica"
  | "atualizarDetalhes"
> &
  EstadoEnvio & {
    mudou: boolean;
    atualizandoJogos: boolean;
    carregar: () => Promise<void>;
    voltarVisaoGeral: () => void;
  }) {
  const mostrarResultado = useResultadoPublicacao();
  const [conflito, setConflito] = useState(false);
  const [partidaResultado, setPartidaResultado] = useState<Partida | null>(null);
  const [resultado, setResultado] = useState<ResultadoPartida | null>(null);

  function abrirResultado(jogo: Partida) {
    if (mudou) {
      setErro("Salve as alterações do campeonato antes de abrir um jogo.");
      return;
    }
    setErro("");
    setSucesso("");
    preencherResultado(jogo);
  }

  function preencherResultado(jogo: Partida) {
    setConflito(false);
    setPartidaResultado(jogo);
    setResultado(resultadoDoJogo(jogo));
    setMudou(false);
  }

  // troca o que foi digitado pelo jogo que está salvo agora
  async function carregarJogoAtual() {
    if (!partidaResultado || idEditando === null || !(await confirmarVersaoAtual())) return;
    setSalvando(true);
    try {
      const completo = await carregarDetalhes(idEditando);
      setDetalhes(completo);
      const jogo = completo.partidas.find(
        (item) => String(item.id) === String(partidaResultado.id),
      );
      if (jogo) {
        setErro("");
        preencherResultado(jogo);
        return;
      }
      setPartidaResultado(null);
      setResultado(null);
      setMudou(false);
      setErro("Este jogo não faz mais parte da chave.");
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível carregar o jogo."));
    } finally {
      setSalvando(false);
    }
  }

  // evita fechar o jogo enquanto o envio está em andamento
  async function fecharResultado() {
    if (salvando || !(await confirmarSaida(mudou))) return;
    setResultado(null);
    setPartidaResultado(null);
    setMudou(false);
    setErro("");
  }

  async function registrarResultado(evento: FormEvent<HTMLFormElement>, confirmarImpacto = false) {
    evento.preventDefault();
    if (!partidaResultado || !resultado || idEditando === null) return;
    if (salvando && !confirmarImpacto) return;
    const analise = analisarResultado({
      jogo: partidaResultado,
      resultado,
      modalidade: formulario?.modalidade ?? "",
      rapida: atualizandoJogos,
    });
    if (analise.erro) {
      setErro(analise.erro);
      return;
    }
    const edicao = { versao: partidaResultado.versao, original: partidaResultado };
    const nomeJogo = resultado.rodada || partidaResultado.rodada || "Jogo do interclasse";
    const vaiPublicar = resultado.publicado && fasePublica(resultado.faseId);
    if (!confirmarImpacto && vaiPublicar && !(await confirmarPublicacao(nomeJogo))) return;
    setSalvando(true);
    setConflito(false);
    setErro("");
    try {
      if (!atualizandoJogos && !analise.final && !analise.corrigindo) {
        await requisitar("/api/interclasses", {
          method: "PUT",
          ...corpoJson({
            entidade: "partidas",
            campeonatoId: idEditando,
            id: partidaResultado.id,
            ...edicao,
            dados: dadosDoJogo(resultado),
          }),
          precisa: "item",
        });
        setPartidaResultado(null);
        setResultado(null);
        setMudou(false);
        if (vaiPublicar) mostrarResultado(nomeJogo);
        else setSucesso(`Jogo marcado como ${statusLegivel(resultado.situacao).toLowerCase()}.`);
        await atualizarDetalhes();
        return;
      }
      try {
        await requisitar("/api/interclasses", {
          method: "PUT",
          ...corpoJson({
            acao: atualizandoJogos ? "atualizar_jogo" : "registrar_resultado",
            id: idEditando,
            partidaId: partidaResultado.id,
            ...edicao,
            confirmarImpacto,
            motivo: resultado.motivo,
            dados: dadosDoResultado(resultado, analise),
          }),
          precisa: "item",
        });
      } catch (falha) {
        // a correção que muda outros jogos precisa ser confirmada
        const impacto = impactoDoResultado(
          falha instanceof ErroRequisicao && falha.codigo === "servidor" ? falha : null,
        );
        if (!impacto || confirmarImpacto || houveConflito(falha)) throw falha;
        const confirmar = await confirmarNoPainel(
          "Revisar jogos seguintes?",
          impacto,
          "Confirmar correção",
          "Voltar",
        );
        if (confirmar) {
          setSalvando(false);
          await registrarResultado(evento, true);
        }
        return;
      }
      // mostra a confirmação somente depois que o servidor salvar
      if (atualizandoJogos) {
        await carregar();
        voltarVisaoGeral();
        setSucesso("");
        mostrarResultado({
          tipo: vaiPublicar ? "atualizado" : "rascunho",
          titulo: vaiPublicar ? "Atualização publicada!" : "Jogo salvo",
          mensagem: vaiPublicar
            ? "Os dados do jogo foram publicados no portal. A chave já está atualizada."
            : "Os dados foram guardados no painel. Este jogo está fora da chave pública.",
        });
        return;
      }
      setPartidaResultado(null);
      setResultado(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(nomeJogo);
      else
        setSucesso(
          analise.corrigindo
            ? "Resultado corrigido. Revise os jogos seguintes indicados pela chave."
            : "Resultado registrado e vencedor encaminhado à fase seguinte.",
        );
      const completo = await atualizarDetalhes();
      if (completo)
        setFormulario((atual) =>
          atual ? { ...atual, faseAtual: completo.item.faseAtual } : atual,
        );
    } catch (falha) {
      setConflito(houveConflito(falha));
      setErro(textoNoFormulario(falha, "Não foi possível registrar o resultado."));
    } finally {
      setSalvando(false);
    }
  }

  function mudarResultado(valor: ResultadoPartida) {
    setResultado(valor);
    setMudou(true);
  }

  // tira o jogo da tela sem perguntar
  function descartarResultado() {
    setResultado(null);
    setPartidaResultado(null);
  }

  return {
    conflito,
    partidaResultado,
    resultado,
    mudarResultado,
    abrirResultado,
    carregarJogoAtual,
    fecharResultado,
    registrarResultado,
    descartarResultado,
  };
}
