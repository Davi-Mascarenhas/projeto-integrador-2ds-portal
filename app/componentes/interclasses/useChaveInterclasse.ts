import { useState, type FormEvent } from "react";
import {
  lerDetalheCampeonato,
  type ParticipantePainel as Participante,
} from "../../eventos/respostas-painel";
import { requisitar, textoDoErro } from "../../lib/requisicao";
import type { PosicaoChave } from "../ChaveInterativa";
import { confirmarNoPainel, confirmarPublicacao } from "../confirmacao-painel";
import {
  confirmarSaida,
  corpoJson,
  type EstadoEnvio,
  type Identificador,
} from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import type { FormularioFase, FormularioPartida } from "./formularios";
import type { CampeonatoAberto } from "./useCampeonatoAberto";

// monta as fases, os jogos e o sorteio da chave
export function useChaveInterclasse({
  setFormulario,
  detalhes,
  setDetalhes,
  idEditando,
  chavePublica,
  fasePublica,
  atualizarDetalhes,
  salvando,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
  mudou,
  participantes,
  jogoAberto,
  salvarCampeonato,
  abrirEtapaChave,
}: Pick<
  CampeonatoAberto,
  | "setFormulario"
  | "detalhes"
  | "setDetalhes"
  | "idEditando"
  | "chavePublica"
  | "fasePublica"
  | "atualizarDetalhes"
> &
  Pick<EstadoEnvio, "salvando" | "setSalvando" | "setErro" | "setSucesso" | "setMudou"> & {
    mudou: boolean;
    participantes: Participante[];
    jogoAberto: boolean;
    salvarCampeonato: (publicar: boolean, gerandoChave: boolean) => Promise<Identificador | null>;
    abrirEtapaChave: () => void;
  }) {
  const mostrarResultado = useResultadoPublicacao();
  const [fase, setFase] = useState<FormularioFase | null>(null);
  const [partida, setPartida] = useState<FormularioPartida | null>(null);

  async function definirFase(valor: FormularioFase | null) {
    if (valor && !fase && mudou) {
      setErro("Salve o campeonato antes de adicionar uma fase.");
      return;
    }
    if (!valor && mudou && !(await confirmarSaida(true))) return;
    setFase(valor);
    setMudou(Boolean(valor && fase));
  }

  async function definirPartida(valor: FormularioPartida | null) {
    if (valor && !partida && mudou) {
      setErro("Salve o campeonato antes de adicionar um jogo.");
      return;
    }
    if (!valor && mudou && !(await confirmarSaida(true))) return;
    setPartida(valor);
    setMudou(Boolean(valor && partida));
  }

  async function trocarTurmas(origem: PosicaoChave, destino: PosicaoChave) {
    if (idEditando === null || salvando) return;
    if (jogoAberto || partida || fase) {
      setErro("Salve ou feche o editor do jogo antes de trocar posições.");
      return;
    }
    const nomeChave = `Chave de ${detalhes?.item.nome}`;
    if (
      chavePublica &&
      !(await confirmarPublicacao(nomeChave, {
        detalhe: "As duas turmas trocarão de posição nos confrontos.",
      }))
    )
      return;
    setSalvando(true);
    setErro("");
    try {
      const completo = await requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({ acao: "trocar_turmas", id: idEditando, origem, destino }),
        ler: lerDetalheCampeonato,
      });
      setDetalhes(completo);
      setSucesso("Posições trocadas. As folgas e os avanços foram atualizados.");
      if (chavePublica) mostrarResultado(nomeChave);
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível trocar as posições."));
    } finally {
      setSalvando(false);
    }
  }

  async function gerarChave() {
    if (participantes.filter((item) => item.ativo).length < 2) {
      setErro("Adicione pelo menos duas turmas antes de gerar a chave.");
      return;
    }
    const substituir = Boolean(detalhes?.fases.length || detalhes?.partidas.length);
    if (
      substituir &&
      !(await confirmarNoPainel(
        "Sortear novamente?",
        "A chave anterior e seus resultados serão arquivados. A nova chave precisará ser publicada novamente.",
        "Sortear novamente",
        "Cancelar",
      ))
    )
      return;
    const id = idEditando !== null && !mudou ? idEditando : await salvarCampeonato(false, true);
    if (id === null) return;
    setSalvando(true);
    setErro("");
    try {
      const completo = await requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({ acao: "gerar_chave", id, confirmar: substituir }),
        ler: lerDetalheCampeonato,
      });
      setDetalhes(completo);
      setFormulario((atual) =>
        atual ? { ...atual, chavePublicada: true, faseAtual: completo.item.faseAtual } : atual,
      );
      setSucesso(
        "Chave gerada. Arraste as turmas para ajustar os confrontos e toque em um jogo para editar os detalhes.",
      );
      abrirEtapaChave();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível gerar a chave."));
    } finally {
      setSalvando(false);
    }
  }

  async function salvarFase(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!fase || idEditando === null) return;
    const vaiPublicar = chavePublica && fase.publicado && fase.ativo;
    if (vaiPublicar && !(await confirmarPublicacao(fase.nome))) return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/interclasses", {
        method: fase.id === undefined ? "POST" : "PUT",
        ...corpoJson({
          entidade: "fases",
          campeonatoId: idEditando,
          ...(fase.id === undefined ? {} : { id: fase.id }),
          dados: fase,
        }),
        precisa: "item",
      });
      setFase(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(fase.nome);
      else setSucesso(fase.id === undefined ? "Fase adicionada." : "Fase atualizada.");
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível adicionar a fase."));
    } finally {
      setSalvando(false);
    }
  }

  async function salvarPartida(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!partida || idEditando === null) return;
    if (
      partida.participanteAId &&
      partida.participanteBId &&
      String(partida.participanteAId) === String(partida.participanteBId)
    ) {
      setErro("Uma equipe não pode jogar contra ela mesma.");
      return;
    }
    const vaiPublicar = partida.publicado && fasePublica(partida.faseId);
    if (vaiPublicar && !(await confirmarPublicacao(partida.rodada || "Novo jogo"))) return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/interclasses", {
        method: "POST",
        ...corpoJson({ entidade: "partidas", campeonatoId: idEditando, dados: partida }),
        precisa: "item",
      });
      setPartida(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(partida.rodada || "Jogo do interclasse");
      else setSucesso("Jogo adicionado à chave.");
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível adicionar o jogo."));
    } finally {
      setSalvando(false);
    }
  }

  function fecharChave() {
    setFase(null);
    setPartida(null);
  }

  return {
    fase,
    definirFase,
    salvarFase,
    partida,
    definirPartida,
    salvarPartida,
    trocarTurmas,
    gerarChave,
    fecharChave,
  };
}
