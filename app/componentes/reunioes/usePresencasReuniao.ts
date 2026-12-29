import { useMemo, useState, type FormEvent } from "react";
import { ErroRequisicao, requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarNoPainel, confirmarPublicacao } from "../confirmacao-painel";
import {
  confirmarSaida,
  corpoJson,
  normalizarBusca,
  type Identificador,
} from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import {
  presencaManualVazia,
  situacoesPresenca,
  type EdicaoComplemento,
  type PresencaManual,
} from "./formularios";

// cuida da lista de presença, da seleção e do registro manual
export function usePresencasReuniao({
  tipo,
  idEditando,
  detalhes,
  recarregarDetalhes,
  mudou,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
}: EdicaoComplemento & { mudou: boolean; tipo?: string }) {
  const mostrarResultado = useResultadoPublicacao();
  const [presencaManual, setPresencaManual] = useState<PresencaManual | null>(null);
  const [buscaPresenca, setBuscaPresenca] = useState("");
  const [filtroPresenca, setFiltroPresenca] = useState("");
  const [filtroTurnoPresenca, setFiltroTurnoPresenca] = useState("");
  const [filtroNivelPresenca, setFiltroNivelPresenca] = useState("");
  const [selecionadas, setSelecionadas] = useState<Set<Identificador>>(new Set());
  const [filtrosGeracao, setFiltrosGeracao] = useState({
    nivelEnsino: "",
    turno: "",
    serie: "",
    turma: "",
  });

  const presencasFiltradas = useMemo(() => {
    const termo = normalizarBusca(buscaPresenca);
    return (detalhes?.presencas ?? []).filter(
      (item) =>
        (!termo || normalizarBusca(`${item.nome} ${item.turma}`).includes(termo)) &&
        (!filtroPresenca || item.situacao === filtroPresenca) &&
        (!filtroTurnoPresenca || item.turno === filtroTurnoPresenca) &&
        (!filtroNivelPresenca || item.nivelEnsino === filtroNivelPresenca),
    );
  }, [
    buscaPresenca,
    detalhes?.presencas,
    filtroNivelPresenca,
    filtroPresenca,
    filtroTurnoPresenca,
  ]);

  // mostra a lista atual quando outra pessoa mudou alguma presença
  async function avisarFalhaNasPresencas(falha: unknown, padrao: string) {
    const aviso = textoDoErro(falha, padrao);
    setErro(aviso);
    if (!(falha instanceof ErroRequisicao) || ![400, 409].includes(falha.status)) return;
    const atual = await recarregarDetalhes(
      `${aviso} Não foi possível atualizar a lista. Reabra a reunião para conferir.`,
    );
    if (!atual) return;
    setErro(`${aviso} A lista já mostra a situação atual.`);
    const naLista = new Set(atual.presencas.map((item) => item.id));
    setSelecionadas((atuais) => new Set([...atuais].filter((id) => naLista.has(id))));
  }

  async function gerarPresencas(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!idEditando) return;
    if (
      !(await confirmarNoPainel(
        "Gerar lista de presença?",
        "Gerar a lista a partir dos representantes ativos? Os nomes e turmas serão preservados como retrato histórico desta reunião.",
        "Gerar lista",
        "Voltar",
      ))
    )
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/reunioes", {
        method: "PUT",
        ...corpoJson({ acao: "gerar_presencas", id: idEditando, filtros: filtrosGeracao }),
        precisa: "presencas",
      });
      setSucesso("Lista inicial de presença gerada. Agora revise e marque as situações.");
      await recarregarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível gerar a lista de presença."));
    } finally {
      setSalvando(false);
    }
  }

  async function salvarPresencaManual(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!presencaManual || !idEditando || tipo !== "interna_gecep") return;
    if (!presencaManual.nome.trim()) {
      setErro("Informe o nome do membro presente na reunião.");
      return;
    }
    const vaiPublicar = presencaManual.publicado && detalhes?.publicado;
    if (
      vaiPublicar &&
      !(await confirmarPublicacao(`Presença de ${presencaManual.nome.trim()}`, {
        detalhe: "Nome, função, turma e situação poderão aparecer na lista pública.",
      }))
    )
      return;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      await requisitar("/api/reunioes", {
        method: "POST",
        ...corpoJson({ entidade: "presencas", reuniaoId: idEditando, dados: presencaManual }),
        precisa: "item",
      });
      setPresencaManual(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(`Presença de ${presencaManual.nome}`);
      else setSucesso("Membro adicionado à lista histórica de presença.");
      await recarregarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível adicionar o membro à presença."));
    } finally {
      setSalvando(false);
    }
  }

  async function aplicarStatus(situacao: string, todasFiltradas = false) {
    if (!idEditando) return;
    const ids = todasFiltradas ? presencasFiltradas.map((item) => item.id) : [...selecionadas];
    if (!ids.length) {
      setErro(
        "Selecione pelo menos uma pessoa ou use a opção de aplicar a todos os resultados filtrados.",
      );
      return;
    }
    const nome = situacoesPresenca.find(([valor]) => valor === situacao)?.[1] ?? situacao;
    const detalhe = `${ids.length} registro(s) serão marcados como “${nome}”.`;
    const titulo = `Presenças de ${detalhes?.titulo}`;
    const vaiPublicar =
      detalhes?.publicado &&
      (detalhes.quantidadeParticipantesPublicada ||
        detalhes.presencas.some((item) => item.publicado && ids.includes(item.id)));
    const confirmou = vaiPublicar
      ? await confirmarPublicacao(titulo, { detalhe })
      : await confirmarNoPainel("Alterar presenças?", detalhe, "Confirmar alteração", "Voltar");
    if (!confirmou) return;
    // o servidor não conhece a busca nem a situação e, com elas, recebe a lista de pessoas
    const porFiltro = todasFiltradas && !normalizarBusca(buscaPresenca) && !filtroPresenca;
    const unica =
      ids.length === 1 ? detalhes?.presencas.find((item) => item.id === ids[0]) : undefined;
    const alvo = porFiltro
      ? {
          todas: true,
          filtros: { turno: filtroTurnoPresenca, nivelEnsino: filtroNivelPresenca },
        }
      : { ids, ...(unica ? { original: { situacao: unica.situacao } } : {}) };
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      await requisitar("/api/reunioes", {
        method: "PUT",
        ...corpoJson({ acao: "status_presencas", id: idEditando, situacao, ...alvo }),
        precisa: "atualizadas",
      });
      setSelecionadas(new Set());
      setSucesso("Situações de presença atualizadas com sucesso.");
      if (vaiPublicar) mostrarResultado(titulo);
      await recarregarDetalhes();
    } catch (falha) {
      await avisarFalhaNasPresencas(falha, "Não foi possível atualizar as presenças.");
    } finally {
      setSalvando(false);
    }
  }

  async function alterarPublicacaoPresencas(publicado: boolean) {
    if (!idEditando) return;
    const ids = [...selecionadas];
    if (!ids.length) {
      setErro("Selecione as presenças que deseja publicar ou ocultar.");
      return;
    }
    const vaiPublicar = publicado && detalhes?.publicado;
    const nome = `Lista de presença de ${detalhes?.titulo || "reunião"}`;
    const confirmado = vaiPublicar
      ? await confirmarPublicacao(nome, {
          detalhe: `A seleção inclui ${ids.length} registro(s). Nome, turma, turno, nível, função e situação poderão aparecer no portal.`,
        })
      : await confirmarNoPainel(
          "Alterar visibilidade das presenças?",
          publicado
            ? "As presenças selecionadas poderão aparecer quando a reunião for publicada."
            : "As presenças selecionadas ficarão apenas no painel.",
          "Salvar",
          "Voltar",
        );
    if (!confirmado) return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/reunioes", {
        method: "PUT",
        ...corpoJson({ acao: "publicacao_presencas", id: idEditando, ids, publicado }),
        precisa: "atualizadas",
      });
      setSelecionadas(new Set());
      if (vaiPublicar) mostrarResultado(nome);
      else setSucesso("Visibilidade das presenças atualizada.");
      await recarregarDetalhes();
    } catch (falha) {
      await avisarFalhaNasPresencas(falha, "Não foi possível alterar a publicação das presenças.");
    } finally {
      setSalvando(false);
    }
  }

  function alternarSelecionada(id: Identificador) {
    setSelecionadas((atuais) => {
      const proximas = new Set(atuais);
      if (proximas.has(id)) proximas.delete(id);
      else proximas.add(id);
      return proximas;
    });
  }

  function selecionarFiltradas() {
    const todasSelecionadas =
      presencasFiltradas.length > 0 &&
      presencasFiltradas.every((item) => selecionadas.has(item.id));
    setSelecionadas((atuais) => {
      const proximas = new Set(atuais);
      for (const item of presencasFiltradas) {
        if (todasSelecionadas) proximas.delete(item.id);
        else proximas.add(item.id);
      }
      return proximas;
    });
  }

  function abrirPresencaManual() {
    setPresencaManual({ ...presencaManualVazia });
    setMudou(false);
    setErro("");
    setSucesso("");
  }

  function mudarPresencaManual(valor: PresencaManual) {
    setPresencaManual(valor);
    setMudou(true);
    setSucesso("");
  }

  async function fecharPresencaManual() {
    if (!(await confirmarSaida(mudou))) return;
    setPresencaManual(null);
    setMudou(false);
  }

  return {
    presencaManual,
    setPresencaManual,
    mudarPresencaManual,
    abrirPresencaManual,
    fecharPresencaManual,
    salvarPresencaManual,
    filtrosGeracao,
    setFiltrosGeracao,
    gerarPresencas,
    buscaPresenca,
    setBuscaPresenca,
    filtroPresenca,
    setFiltroPresenca,
    filtroTurnoPresenca,
    setFiltroTurnoPresenca,
    filtroNivelPresenca,
    setFiltroNivelPresenca,
    presencasFiltradas,
    selecionadas,
    setSelecionadas,
    alternarSelecionada,
    selecionarFiltradas,
    aplicarStatus,
    alterarPublicacaoPresencas,
  };
}
