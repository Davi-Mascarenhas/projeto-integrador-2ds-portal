import type { RefObject } from "react";
import { anoDoPortal } from "../../conteudo/periodos";
import type { TipoConteudo } from "../../conteudo/tipos";
import { confirmarSaida } from "../painel-eventos-comum";
import type { FormularioRegistroAberto } from "./useFormularioRegistro";
import type { RegistrosPainel } from "./useRegistrosPainel";
import type { SecaoEventosPainel, SecoesPainel } from "./useSecoesPainel";

// troca de seção sem perder o que ainda não foi salvo
export function useNavegacaoPainel({
  secoes,
  conteudoPainel,
  salvando,
  estadoSujo,
  setErro,
  setConteudoSujo,
  setPainelFilhoSujo,
  arquivoMovimentos,
  setArquivoMovimentos,
  setCarregando,
  setErroLista,
  setAvisoAcao,
  setAnoConteudo,
  setArquivoConteudo,
  setFormulario,
  setIdEditando,
  setSenhaProximaGestao,
}: {
  secoes: SecoesPainel;
  conteudoPainel: RefObject<HTMLDivElement | null>;
  salvando: boolean;
  estadoSujo: boolean;
  setErro: (texto: string) => void;
  setConteudoSujo: (sujo: boolean) => void;
  setPainelFilhoSujo: (sujo: boolean) => void;
  arquivoMovimentos: boolean;
  setArquivoMovimentos: (aberto: boolean) => void;
} & Pick<
  RegistrosPainel,
  "setCarregando" | "setErroLista" | "setAvisoAcao" | "setAnoConteudo" | "setArquivoConteudo"
> &
  Pick<FormularioRegistroAberto, "setFormulario" | "setIdEditando" | "setSenhaProximaGestao">) {
  const {
    tipo,
    setTipo,
    cargosAbertos,
    setCargosAbertos,
    secaoServico,
    setSecaoServico,
    secaoSenhas,
    setSecaoSenhas,
    historicoAberto,
    setHistoricoAberto,
    mensagensAbertas,
    setMensagensAbertas,
    mapaAberto,
    setMapaAberto,
    secaoEventos,
    setSecaoEventos,
  } = secoes;
  const senhasAbertas = Boolean(secaoSenhas);

  // no celular o conteúdo fica abaixo do menu; leva a tela até o título sem alterar o foco
  function rolarParaSecaoNoCelular() {
    if (typeof window === "undefined" || !window.matchMedia("(max-width: 780px)").matches) return;
    requestAnimationFrame(() => {
      const titulo = conteudoPainel.current?.querySelector<HTMLElement>("h1, h2");
      const destino = titulo?.closest("header") ?? titulo ?? conteudoPainel.current;
      destino?.scrollIntoView({ block: "start" });
    });
  }

  // centraliza a confirmação antes de desmontar qualquer editor do painel
  async function prepararTroca() {
    if (salvando) return false;
    if (!(await confirmarSaida(estadoSujo))) return false;
    setErro("");
    setAvisoAcao(null);
    setConteudoSujo(false);
    setPainelFilhoSujo(false);
    setSenhaProximaGestao("");
    setCargosAbertos(false);
    setSecaoSenhas(null);
    setHistoricoAberto(false);
    setArquivoMovimentos(false);
    setSecaoServico(null);
    return true;
  }

  // troca a seção de conteúdo
  async function trocarTipo(novoTipo: TipoConteudo, rolarNoCelular = true) {
    if (
      !cargosAbertos &&
      !senhasAbertas &&
      !historicoAberto &&
      !mensagensAbertas &&
      !mapaAberto &&
      !secaoEventos &&
      !secaoServico &&
      tipo === novoTipo
    ) {
      if (arquivoMovimentos) setArquivoMovimentos(false);
      if (rolarNoCelular) rolarParaSecaoNoCelular();
      return;
    }
    if (!(await prepararTroca())) return;
    setCarregando(true);
    setErro("");
    setErroLista("");
    setMensagensAbertas(false);
    setMapaAberto(false);
    setSecaoEventos(null);
    setTipo(novoTipo);
    setAnoConteudo(String(anoDoPortal()));
    setArquivoConteudo(false);
    setFormulario(null);
    setSenhaProximaGestao("");
    setIdEditando(null);
    if (rolarNoCelular) rolarParaSecaoNoCelular();
  }

  // abre a seção de mensagens
  async function abrirMensagens() {
    if (mensagensAbertas) {
      rolarParaSecaoNoCelular();
      return;
    }
    if (!(await prepararTroca())) return;
    setMensagensAbertas(true);
    setMapaAberto(false);
    setSecaoEventos(null);
    setErro("");
    setFormulario(null);
    setIdEditando(null);
    rolarParaSecaoNoCelular();
  }

  // abre a seção do mapa
  async function abrirMapa() {
    if (mapaAberto) {
      rolarParaSecaoNoCelular();
      return;
    }
    if (!(await prepararTroca())) return;
    setMapaAberto(true);
    setMensagensAbertas(false);
    setSecaoEventos(null);
    setErro("");
    setFormulario(null);
    setIdEditando(null);
    rolarParaSecaoNoCelular();
  }

  // abre uma área administrativa especializada
  async function abrirSecaoEventos(secao: SecaoEventosPainel) {
    if (secaoEventos === secao) {
      rolarParaSecaoNoCelular();
      return;
    }
    if (!(await prepararTroca())) return;
    setSecaoEventos(secao);
    setMapaAberto(false);
    setMensagensAbertas(false);
    setErro("");
    setFormulario(null);
    setIdEditando(null);
    rolarParaSecaoNoCelular();
  }

  // usa o mesmo caminho pelo menu e pelo aviso de aprovação
  async function abrirSenhas(secao: "registro" | "troca") {
    if (!(await prepararTroca())) return;
    setFormulario(null);
    setSecaoEventos(null);
    setMapaAberto(false);
    setMensagensAbertas(false);
    setSecaoSenhas(secao);
    // no celular vai ao título; no computador mantém a rolagem original até o conteúdo
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 780px)").matches) {
      rolarParaSecaoNoCelular();
    } else {
      requestAnimationFrame(() => conteudoPainel.current?.scrollIntoView({ block: "start" }));
    }
  }

  // confirma os editores abertos antes de mostrar os serviços especializados
  async function abrirServico(secao: "calendario-escolar" | "paginas", rolarNoCelular = true) {
    if (secaoServico === secao) {
      if (rolarNoCelular) rolarParaSecaoNoCelular();
      return;
    }
    if (!(await prepararTroca())) return;
    setFormulario(null);
    setSecaoEventos(null);
    setMapaAberto(false);
    setMensagensAbertas(false);
    setErro("");
    setSecaoServico(secao);
    if (secao === "calendario-escolar") setTipo("agenda");
    if (rolarNoCelular) rolarParaSecaoNoCelular();
  }

  // abre o gerenciamento de cargos
  async function abrirCargos() {
    if (cargosAbertos) {
      rolarParaSecaoNoCelular();
      return;
    }
    if (!(await prepararTroca())) return;
    setFormulario(null);
    setSecaoEventos(null);
    setMapaAberto(false);
    setMensagensAbertas(false);
    setCargosAbertos(true);
    rolarParaSecaoNoCelular();
  }

  // abre o histórico de acessos
  async function abrirHistorico() {
    if (historicoAberto) {
      rolarParaSecaoNoCelular();
      return;
    }
    if (!(await prepararTroca())) return;
    setFormulario(null);
    setSecaoEventos(null);
    setMapaAberto(false);
    setMensagensAbertas(false);
    setHistoricoAberto(true);
    rolarParaSecaoNoCelular();
  }

  return {
    prepararTroca,
    trocarTipo,
    abrirMensagens,
    abrirMapa,
    abrirSecaoEventos,
    abrirSenhas,
    abrirServico,
    abrirCargos,
    abrirHistorico,
  };
}
