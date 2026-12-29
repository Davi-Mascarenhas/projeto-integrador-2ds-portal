"use client";

import { useState, type FormEvent } from "react";
import {
  lerDetalheReuniao,
  lerReuniaoSalva,
  type ReuniaoPainel as Reuniao,
} from "../eventos/respostas-painel";
import { areaRestrita } from "../lib/cargos";
import { requisitar, textoDoErro } from "../lib/requisicao";
import ArquivoPublicacao from "./ArquivoPublicacao";
import { useErro } from "./AvisoErro";
import { confirmarNoPainel, confirmarPublicacao } from "./confirmacao-painel";
import {
  CabecalhoPainel,
  MensagensPainel,
  confirmarSaida,
  confirmarVersaoAtual,
  corpoJson,
  criarSlug,
  edicaoAberta,
  houveConflito,
  textoNoFormulario,
  useAvisoMudancas,
  useUltimaAbertura,
  type AoMudarEstadoSujo,
  type Identificador,
  type RegistroAberto,
} from "./painel-eventos-comum";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import {
  formularioVazio,
  type AbaReuniao,
  type ComplementoRemovivel,
  type FormularioReuniao,
} from "./reunioes/formularios";
import FormularioInformacoes from "./reunioes/FormularioInformacoes";
import ListaReunioes from "./reunioes/ListaReunioes";
import PainelDocumentos from "./reunioes/PainelDocumentos";
import PainelItens from "./reunioes/PainelItens";
import PainelPresencas from "./reunioes/PainelPresencas";
import PainelVotacoes from "./reunioes/PainelVotacoes";
import { useAnexosReuniao } from "./reunioes/useAnexosReuniao";
import { useListaReunioes } from "./reunioes/useListaReunioes";
import { usePautaReuniao } from "./reunioes/usePautaReuniao";
import { usePresencasReuniao } from "./reunioes/usePresencasReuniao";
import { useVotacoesReuniao } from "./reunioes/useVotacoesReuniao";

export default function PainelReunioes({
  cargo = "geral",
  aoMudarEstadoSujo,
}: { cargo?: string; aoMudarEstadoSujo?: AoMudarEstadoSujo } = {}) {
  const [formulario, setFormulario] = useState<FormularioReuniao | null>(null);
  const [idEditando, setIdEditando] = useState<Identificador | null>(null);
  const [detalhes, setDetalhes] = useState<Reuniao | null>(null);
  // os complementos recarregam os detalhes sem renovar o texto do formulário
  const [aberto, setAberto] = useState<RegistroAberto | null>(null);
  const [conflito, setConflito] = useState(false);
  const [aba, setAba] = useState<AbaReuniao>("informacoes");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useErro();
  const [sucesso, setSucesso] = useState("");
  const mostrarResultado = useResultadoPublicacao();
  const [mudou, setMudou] = useState(false);

  useAvisoMudancas(mudou, aoMudarEstadoSujo);
  const iniciarAbertura = useUltimaAbertura();
  const lista = useListaReunioes();
  const { carregando, carregar } = lista;
  // cada aba grava o seu complemento na reunião aberta
  const edicao = {
    idEditando,
    detalhes,
    recarregarDetalhes,
    mudou,
    setSalvando,
    setErro,
    setSucesso,
    setMudou,
  };
  const pauta = usePautaReuniao(edicao);
  const votacoes = useVotacoesReuniao(edicao);
  const anexos = useAnexosReuniao(edicao);
  const presencas = usePresencasReuniao({ ...edicao, tipo: formulario?.tipo });

  function mudar<K extends keyof FormularioReuniao>(chave: K, valor: FormularioReuniao[K]) {
    setFormulario((atual) => (atual ? { ...atual, [chave]: valor } : atual));
    setMudou(true);
    setSucesso("");
  }

  async function novo() {
    if (!(await confirmarSaida(mudou))) return;
    iniciarAbertura();
    setFormulario({ ...formularioVazio, areaResponsavel: areaRestrita(cargo) || "geral" });
    setIdEditando(null);
    anexos.setDocumentosNovos([]);
    setDetalhes(null);
    setAba("informacoes");
    setMudou(false);
    setErro("");
    setSucesso("");
  }

  async function editar(item: Reuniao, abaInicial: AbaReuniao = "informacoes") {
    if (!(await confirmarSaida(mudou))) return false;
    return abrir(item, abaInicial);
  }

  // troca o formulário pelo que está salvo agora
  async function carregarAtual() {
    if (detalhes && (await confirmarVersaoAtual())) await abrir(detalhes, aba);
  }

  async function abrir(item: Reuniao, abaInicial: AbaReuniao) {
    const continuaAberta = iniciarAbertura();
    lista.setCarregando(true);
    setErro("");
    try {
      const completo = await requisitar(
        `/api/reunioes/${encodeURIComponent(String(item.id))}?todos=1`,
        { ler: lerDetalheReuniao },
      );
      if (!continuaAberta()) return false;
      const {
        id: _id,
        documentos: _documentos,
        votacoes: _votacoes,
        presencas: _presencas,
        itens: _itens,
        atualizadoEm: _atualizadoEm,
        versao,
        salvo,
        ...dados
      } = completo;
      void _id;
      void _documentos;
      void _votacoes;
      void _presencas;
      void _itens;
      void _atualizadoEm;
      setDetalhes(completo);
      setAberto({ versao, salvo });
      setConflito(false);
      anexos.setDocumentosNovos([]);
      setFormulario(dados);
      setIdEditando(item.id);
      setAba(abaInicial);
      setMudou(false);
      presencas.setSelecionadas(new Set());
      window.scrollTo({ top: 0, behavior: "smooth" });
      return true;
    } catch (falha) {
      if (continuaAberta()) setErro(textoDoErro(falha, "Não foi possível abrir a reunião."));
    } finally {
      lista.setCarregando(false);
    }
  }

  async function fechar() {
    if (!(await confirmarSaida(mudou))) return;
    iniciarAbertura();
    setErro("");
    setConflito(false);
    setFormulario(null);
    setIdEditando(null);
    setDetalhes(null);
    anexos.setDocumento(null);
    anexos.setDocumentosNovos([]);
    votacoes.setVotacao(null);
    pauta.setItemReuniao(null);
    presencas.setPresencaManual(null);
    setMudou(false);
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!formulario || salvando) return;
    if (formulario.publicado && !(await confirmarPublicacao(formulario.titulo))) return;
    setSalvando(true);
    setConflito(false);
    setErro("");
    setSucesso("");
    try {
      const dados = {
        ...formulario,
        slug: formulario.slug || criarSlug(formulario.titulo),
        ...(formulario.publicado ? { ativo: true, arquivado: false } : {}),
        membrosGecepPresentes: formulario.membrosGecepPresentes.map(
          ({ membroId, cargoChave, vaga }) => ({ membroId, cargoChave, vaga }),
        ),
        documentosNovos: anexos.documentosNovos,
      };
      const item = await requisitar("/api/reunioes", {
        method: idEditando === null ? "POST" : "PUT",
        ...corpoJson(
          idEditando === null
            ? { dados }
            : { id: idEditando, dados, ...(aberto && edicaoAberta(aberto, dados)) },
        ),
        ler: lerReuniaoSalva,
      });
      setMudou(false);
      anexos.setDocumentosNovos([]);
      if (item.publicado || idEditando === null || item.arquivado) {
        setFormulario(null);
        setDetalhes(null);
        setIdEditando(null);
      } else {
        setAberto({ versao: item.versao, salvo: dados });
        await recarregarDetalhes();
      }
      if (item.publicado) mostrarResultado(item.titulo);
      else
        setSucesso(
          item.jaPublicado ? "Reunião guardada no arquivo." : "Rascunho da reunião salvo.",
        );
      await carregar();
    } catch (falha) {
      setConflito(houveConflito(falha));
      setErro(textoNoFormulario(falha, "Não foi possível salvar a reunião."));
    } finally {
      setSalvando(false);
    }
  }

  async function executarAcao(item: Reuniao, acao: "arquivar" | "cancelar" | "excluir") {
    const nomes = {
      arquivar: "Arquivar",
      cancelar: "Cancelar reunião",
      excluir: "Excluir rascunho",
    };
    const perguntas = {
      excluir: `Excluir “${item.titulo}” definitivamente?`,
      arquivar: `Arquivar “${item.titulo}”? A ata e o histórico de presenças serão preservados.`,
      cancelar: `Cancelar “${item.titulo}”? A situação ficará visível se a reunião estiver publicada.`,
    };
    const vaiPublicar = acao === "cancelar" && item.publicado && !item.arquivado;
    const confirmou = vaiPublicar
      ? await confirmarPublicacao(item.titulo, {
          detalhe: "A reunião aparecerá como cancelada no portal.",
        })
      : await confirmarNoPainel(`${nomes[acao]}?`, perguntas[acao], nomes[acao], "Voltar");
    if (!confirmou) return;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      const dados = { situacao: "cancelada" };
      if (acao === "cancelar")
        await requisitar("/api/reunioes", {
          method: "PUT",
          ...corpoJson({ id: item.id, dados, ...edicaoAberta(item, dados) }),
          precisa: "item",
        });
      else
        await requisitar(`/api/reunioes?id=${encodeURIComponent(String(item.id))}&acao=${acao}`, {
          method: "DELETE",
          precisa: acao === "excluir" ? "excluido" : "arquivado",
        });
      setSucesso(
        acao === "arquivar"
          ? "Reunião arquivada."
          : acao === "excluir"
            ? "Rascunho excluído."
            : "Reunião cancelada.",
      );
      if (vaiPublicar) mostrarResultado(item.titulo);
      await carregar();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível concluir a ação."));
      if (houveConflito(falha)) await carregar();
    } finally {
      setSalvando(false);
    }
  }

  // retira um complemento público ou apaga um complemento que ficou privado
  async function removerComplemento(entidade: string, item: ComplementoRemovivel) {
    if (item.id === undefined || salvando) return;
    const acao = item.jaPublicado ? "arquivar" : "excluir";
    const botao = item.jaPublicado ? "Arquivar" : "Excluir rascunho";
    if (
      !(await confirmarNoPainel(
        `${botao}?`,
        `“${item.titulo || item.nome || "Registro da reunião"}”`,
        botao,
        "Cancelar",
      ))
    )
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar(
        `/api/reunioes?entidade=${entidade}&id=${encodeURIComponent(String(item.id))}&acao=${acao}`,
        { method: "DELETE", precisa: acao === "excluir" ? "excluido" : "arquivado" },
      );
      setSucesso(item.jaPublicado ? "Registro arquivado." : "Rascunho excluído.");
      await recarregarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o registro."));
    } finally {
      setSalvando(false);
    }
  }

  async function recarregarDetalhes(
    avisoDaFalha = "A alteração foi salva, mas não foi possível atualizar a tela. Reabra a reunião para conferir.",
  ) {
    if (!detalhes) return;
    const atual = await requisitar(
      `/api/reunioes/${encodeURIComponent(String(detalhes.id))}?todos=1`,
      { ler: lerDetalheReuniao },
    ).catch(() => null);
    if (!atual) {
      setErro(avisoDaFalha);
      return;
    }
    setDetalhes(atual);
    return atual;
  }

  // confirma antes de trocar a etapa e recarrega apenas o que foi descartado
  async function trocarAba(nome: AbaReuniao) {
    if (nome === aba) return;
    if (mudou && detalhes && !(await editar(detalhes, nome))) return;
    anexos.setDocumento(null);
    votacoes.setVotacao(null);
    pauta.setItemReuniao(null);
    presencas.setPresencaManual(null);
    setMudou(false);
    setAba(nome);
  }

  return (
    <section
      className="pev-painel"
      onChangeCapture={(evento) => {
        if (evento.target instanceof Element && evento.target.closest("form.pev-formulario"))
          setMudou(true);
      }}
      aria-labelledby="titulo-painel-reunioes"
    >
      <CabecalhoPainel
        rotulo="GESTÃO E MEMÓRIA"
        titulo="Reuniões, atas e presenças"
        descricao="Organize reuniões de representantes ou internas, publique resumos e preserve listas históricas de presença."
        acao={formulario ? undefined : novo}
        nomeAcao="+ Nova reunião"
      />
      <MensagensPainel
        erro={erro}
        sucesso={sucesso}
        erroLista={formulario ? "" : lista.erroLista}
        tentarNovamente={() => void carregar()}
        carregando={carregando}
        carregarAtual={formulario && conflito ? () => void carregarAtual() : undefined}
      />
      {formulario && idEditando !== null && (
        <ArquivoPublicacao area="reunioes" id={idEditando} cadastro={detalhes} />
      )}

      {formulario ? (
        <div className="pev-editor-completo">
          {idEditando !== null && (
            <nav className="pev-abas" aria-label="Etapas da reunião">
              {(
                ["informacoes", "itens", "votacoes", "documentos", "presencas"] as AbaReuniao[]
              ).map((nome) => (
                <button
                  type="button"
                  className={aba === nome ? "ativo" : ""}
                  aria-current={aba === nome ? "page" : undefined}
                  onClick={() => trocarAba(nome)}
                  key={nome}
                >
                  {
                    (
                      {
                        informacoes: "Resumo e informações",
                        itens: "Tarefas e encaminhamentos",
                        votacoes: "Votações",
                        documentos: "Ata e documentos",
                        presencas: "Lista de presença",
                      } as Record<AbaReuniao, string>
                    )[nome]
                  }
                </button>
              ))}
            </nav>
          )}
          {aba === "informacoes" && (
            <FormularioInformacoes
              cargo={cargo}
              formulario={formulario}
              idEditando={idEditando}
              mudou={mudou}
              salvando={salvando}
              mudar={mudar}
              salvar={salvar}
              fechar={fechar}
              documentosNovos={anexos.documentosNovos}
              mudarDocumentosNovos={anexos.mudarDocumentosNovos}
              enviarDocumentosNovos={anexos.enviarDocumentosNovos}
              enviando={anexos.enviando}
            />
          )}
          {aba === "itens" && idEditando !== null && detalhes && (
            <PainelItens
              detalhes={detalhes}
              remover={(item) => void removerComplemento("itens", item)}
              item={pauta.itemReuniao}
              setItem={pauta.definirItemReuniao}
              salvar={pauta.salvarItemReuniao}
              salvando={salvando}
            />
          )}
          {aba === "votacoes" && idEditando !== null && detalhes && (
            <PainelVotacoes
              detalhes={detalhes}
              remover={(item) => void removerComplemento("votacoes", item)}
              votacao={votacoes.votacao}
              setVotacao={votacoes.definirVotacao}
              salvar={votacoes.salvarVotacao}
              salvando={salvando}
            />
          )}
          {aba === "documentos" && idEditando !== null && detalhes && (
            <PainelDocumentos
              detalhes={detalhes}
              remover={(item) => void removerComplemento("documentos", item)}
              documento={anexos.documento}
              setDocumento={anexos.definirDocumento}
              salvar={anexos.salvarDocumento}
              enviar={anexos.enviarDocumento}
              salvando={salvando}
              enviando={anexos.enviando}
            />
          )}
          {aba === "presencas" && idEditando !== null && detalhes && (
            <PainelPresencas
              detalhes={detalhes}
              remover={(item) => void removerComplemento("presencas", item)}
              presencaManual={presencas.presencaManual}
              mudarPresencaManual={presencas.mudarPresencaManual}
              abrirPresencaManual={presencas.abrirPresencaManual}
              fecharPresencaManual={presencas.fecharPresencaManual}
              salvarPresencaManual={presencas.salvarPresencaManual}
              filtrosGeracao={presencas.filtrosGeracao}
              setFiltrosGeracao={presencas.setFiltrosGeracao}
              gerar={presencas.gerarPresencas}
              busca={presencas.buscaPresenca}
              setBusca={presencas.setBuscaPresenca}
              filtroSituacao={presencas.filtroPresenca}
              setFiltroSituacao={presencas.setFiltroPresenca}
              filtroTurno={presencas.filtroTurnoPresenca}
              setFiltroTurno={presencas.setFiltroTurnoPresenca}
              filtroNivel={presencas.filtroNivelPresenca}
              setFiltroNivel={presencas.setFiltroNivelPresenca}
              filtradas={presencas.presencasFiltradas}
              selecionadas={presencas.selecionadas}
              alternar={presencas.alternarSelecionada}
              selecionarFiltradas={presencas.selecionarFiltradas}
              aplicar={presencas.aplicarStatus}
              alterarPublicacao={presencas.alterarPublicacaoPresencas}
              salvando={salvando}
            />
          )}
        </div>
      ) : (
        <ListaReunioes lista={lista} salvando={salvando} editar={editar} executar={executarAcao} />
      )}
    </section>
  );
}
