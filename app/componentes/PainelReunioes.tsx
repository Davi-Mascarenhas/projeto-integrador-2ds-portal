"use client";

import {
  anoDoPortal,
  anoEmDiante,
  arquivadoNoPainel,
  situacaoDoPeriodo,
} from "../conteudo/periodos";

// identifica a diretoria responsável por cada publicação
import AreaResponsavel from "./AreaResponsavel";
import { areaRestrita } from "../lib/cargos";

// explica as opções de marcar sem alterar seu funcionamento
import CheckboxComAjuda, { descricaoCheckbox } from "./CheckboxComAjuda";

// permite reutilizar arquivos já enviados ao painel
import EscolherArquivo from "./BibliotecaArquivos";
import MembrosPresentesReuniao, { type MembroPresenteGecep } from "./MembrosPresentesReuniao";
import ArquivoPublicacao from "./ArquivoPublicacao";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import { confirmarNoPainel, confirmarPublicacao } from "./confirmacao-painel";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  CabecalhoPainel,
  Campo,
  EstadoVazio,
  MensagensPainel,
  classeStatus,
  confirmarSaida,
  confirmarVersaoAtual,
  corpoJson,
  criarSlug,
  dataLegivel,
  edicaoAberta,
  enviarArquivoPainel,
  houveConflito,
  niveisPainel,
  normalizarBusca,
  obterBooleano,
  obterNumero,
  obterTexto,
  requisitarTodasPaginasPainel,
  statusLegivel,
  textoNoFormulario,
  turnosPainel,
  useAvisoMudancas,
  type AoMudarEstadoSujo,
  type Identificador,
  type RegistroAberto,
} from "./painel-eventos-comum";
import { useErro } from "./AvisoErro";
import { ErroRequisicao, requisitar, textoDoErro } from "../lib/requisicao";

type DocumentoReuniao = {
  jaPublicado?: boolean;
  id?: Identificador;
  titulo: string;
  tipo: string;
  descricao: string;
  arquivoUrl: string;
  linkExterno: string;
  data: string;
  ordem: number;
  publicado: boolean;
};

type VotacaoReuniao = {
  jaPublicado?: boolean;
  id?: Identificador;
  titulo: string;
  pergunta: string;
  contexto: string;
  opcoes: Array<{
    id?: Identificador;
    texto: string;
    quantidadeVotos: number;
    ordem?: number;
    ativo?: boolean;
  }>;
  abstencoes: number;
  resultado: string;
  decisaoFinal: string;
  observacaoPublica: string;
  observacaoInterna: string;
  ordem: number;
  publicado: boolean;
};

type PresencaReuniao = {
  jaPublicado?: boolean;
  id: Identificador;
  nome: string;
  turma: string;
  turno: string;
  nivelEnsino: string;
  serie: string;
  funcao: string;
  situacao: string;
  observacaoPublica: string;
  observacaoInterna: string;
  publicado: boolean;
};

type PresencaManual = Omit<PresencaReuniao, "id">;

type ItemReuniao = {
  jaPublicado?: boolean;
  id?: Identificador;
  tipo: string;
  titulo: string;
  conteudo: string;
  responsaveis: string;
  prazo: string;
  ordem: number;
  publicado: boolean;
  ativo: boolean;
};

type Reuniao = RegistroAberto & {
  areaResponsavel: string;
  id: Identificador;
  titulo: string;
  slug: string;
  tipo: string;
  data: string;
  horarioInicial: string;
  horarioFinal: string;
  local: string;
  descricaoCurta: string;
  responsaveis: string;
  pauta: string;
  pautaInterna: string;
  discussoes: string;
  resumo: string;
  decisoes: string;
  propostas: string;
  encaminhamentos: string;
  ata: string;
  transcricao: string;
  observacoesPublicas: string;
  observacoesInternas: string;
  situacao: string;
  turno: string;
  niveisEnsino: string[];
  publicado: boolean;
  quantidadeParticipantesPublicada: boolean;
  jaPublicado?: boolean;
  arquivado: boolean;
  membrosGecepPresentes: MembroPresenteGecep[];
  documentos: DocumentoReuniao[];
  votacoes: VotacaoReuniao[];
  presencas: PresencaReuniao[];
  itens: ItemReuniao[];
  atualizadoEm?: string;
};

type FormularioReuniao = Omit<
  Reuniao,
  "id" | "documentos" | "votacoes" | "presencas" | "itens" | "atualizadoEm" | keyof RegistroAberto
>;
type AbaReuniao = "informacoes" | "itens" | "votacoes" | "documentos" | "presencas";

const formularioVazio: FormularioReuniao = {
  areaResponsavel: "geral",
  titulo: "",
  slug: "",
  tipo: "representantes",
  data: "",
  horarioInicial: "",
  horarioFinal: "",
  local: "",
  descricaoCurta: "",
  responsaveis: "",
  pauta: "",
  pautaInterna: "",
  discussoes: "",
  resumo: "",
  decisoes: "",
  propostas: "",
  encaminhamentos: "",
  ata: "",
  transcricao: "",
  observacoesPublicas: "",
  observacoesInternas: "",
  situacao: "agendada",
  turno: "",
  niveisEnsino: [],
  publicado: false,
  quantidadeParticipantesPublicada: false,
  arquivado: false,
  membrosGecepPresentes: [],
};

const documentoVazio: DocumentoReuniao = {
  titulo: "",
  tipo: "ata",
  descricao: "",
  arquivoUrl: "",
  linkExterno: "",
  data: "",
  ordem: 0,
  publicado: false,
};
const votacaoVazia: VotacaoReuniao = {
  titulo: "",
  pergunta: "",
  contexto: "",
  opcoes: [
    { texto: "", quantidadeVotos: 0, ordem: 1, ativo: true },
    { texto: "", quantidadeVotos: 0, ordem: 2, ativo: true },
  ],
  abstencoes: 0,
  resultado: "",
  decisaoFinal: "",
  observacaoPublica: "",
  observacaoInterna: "",
  ordem: 0,
  publicado: false,
};
const itemVazio: ItemReuniao = {
  tipo: "tarefa",
  titulo: "",
  conteudo: "",
  responsaveis: "",
  prazo: "",
  ordem: 0,
  publicado: false,
  ativo: true,
};
const presencaManualVazia: PresencaManual = {
  nome: "",
  nivelEnsino: "",
  serie: "",
  turma: "",
  turno: "",
  funcao: "membro",
  situacao: "nao_informada",
  observacaoPublica: "",
  observacaoInterna: "",
  publicado: false,
};
const situacoesReuniao = [
  ["agendada", "Agendada"],
  ["em_andamento", "Em andamento"],
  ["encerrada", "Encerrada"],
  ["adiada", "Adiada"],
  ["cancelada", "Cancelada"],
] as const;
const situacoesPresenca = [
  ["nao_informada", "Não informada"],
  ["presente", "Presente"],
  ["ausente", "Ausente"],
  ["justificada", "Ausência justificada"],
  ["nao_se_aplica", "Não se aplica"],
] as const;

// o ano que já passou vai para o arquivo e o que ainda vem continua publicado
function publicacaoDaReuniao(item: Reuniao) {
  if (item.arquivado || arquivadoNoPainel(item.data))
    return { estado: "arquivado", rotulo: "Arquivada" };
  if (!item.publicado) return { estado: "rascunho", rotulo: "Rascunho" };
  const futuro = situacaoDoPeriodo(item.data) === "futuro";
  const rotulo = futuro ? `Agendada para ${item.data.slice(0, 4)}` : "Publicada";
  return { estado: "publicado", rotulo };
}

export default function PainelReunioes({
  cargo = "geral",
  aoMudarEstadoSujo,
}: { cargo?: string; aoMudarEstadoSujo?: AoMudarEstadoSujo } = {}) {
  const [itens, setItens] = useState<Reuniao[]>([]);
  const [formulario, setFormulario] = useState<FormularioReuniao | null>(null);
  const [idEditando, setIdEditando] = useState<Identificador | null>(null);
  const [detalhes, setDetalhes] = useState<Reuniao | null>(null);
  // os complementos recarregam os detalhes sem renovar o texto do formulário
  const [aberto, setAberto] = useState<RegistroAberto | null>(null);
  const [conflito, setConflito] = useState(false);
  const [aba, setAba] = useState<AbaReuniao>("informacoes");
  const [documento, setDocumento] = useState<DocumentoReuniao | null>(null);
  // guarda os anexos opcionais até salvar as informações da reunião
  const [documentosNovos, setDocumentosNovos] = useState<DocumentoReuniao[]>([]);
  const [votacao, setVotacao] = useState<VotacaoReuniao | null>(null);
  const [itemReuniao, setItemReuniao] = useState<ItemReuniao | null>(null);
  const [presencaManual, setPresencaManual] = useState<PresencaManual | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [sucesso, setSucesso] = useState("");
  const mostrarResultado = useResultadoPublicacao();
  const [mudou, setMudou] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroSituacao, setFiltroSituacao] = useState("");
  const [filtroAno, setFiltroAno] = useState(anoEmDiante);
  // deixa o histórico separado das reuniões atuais
  const [filtroArquivo, setFiltroArquivo] = useState("ativas");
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

  useAvisoMudancas(mudou, aoMudarEstadoSujo);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const itens = await requisitarTodasPaginasPainel<Record<string, unknown>>(
        "/api/reunioes?todos=1",
        ["reunioes"],
      );
      setItens(itens.map(normalizarReuniao));
      setErroLista("");
    } catch (falha) {
      setErroLista(textoDoErro(falha, "Não foi possível carregar as reuniões."));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const temporizador = window.setTimeout(() => void carregar(), 0);
    return () => window.clearTimeout(temporizador);
  }, [carregar]);

  const anos = useMemo(
    () =>
      Array.from(
        new Set([
          String(anoDoPortal()),
          ...itens.map((item) => item.data.slice(0, 4)).filter(Boolean),
        ]),
      )
        .sort()
        .reverse(),
    [itens],
  );
  const temProximoAno = Number(anos[0]) > anoDoPortal();
  const filtrados = useMemo(() => {
    const termo = normalizarBusca(busca);
    return itens.filter(
      (item) =>
        (!termo ||
          normalizarBusca(`${item.titulo} ${item.local} ${item.resumo}`).includes(termo)) &&
        (filtroArquivo === "todas" ||
          (publicacaoDaReuniao(item).estado === "arquivado") ===
            (filtroArquivo === "arquivadas")) &&
        (!filtroTipo || item.tipo === filtroTipo) &&
        (!filtroSituacao || item.situacao === filtroSituacao) &&
        (!filtroAno ||
          (filtroAno === anoEmDiante
            ? item.data.slice(0, 4) >= String(anoDoPortal())
            : item.data.startsWith(filtroAno))),
    );
  }, [busca, filtroAno, filtroSituacao, filtroTipo, filtroArquivo, itens]);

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

  function mudar<K extends keyof FormularioReuniao>(chave: K, valor: FormularioReuniao[K]) {
    setFormulario((atual) => (atual ? { ...atual, [chave]: valor } : atual));
    setMudou(true);
    setSucesso("");
  }

  async function novo() {
    if (!(await confirmarSaida(mudou))) return;
    setFormulario({ ...formularioVazio, areaResponsavel: areaRestrita(cargo) || "geral" });
    setIdEditando(null);
    setDocumentosNovos([]);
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
    setCarregando(true);
    setErro("");
    try {
      const resultado = await requisitar<unknown>(
        `/api/reunioes/${encodeURIComponent(String(item.id))}?todos=1`,
      );
      const objeto = montarDetalheReuniao(resultado, item as unknown as Record<string, unknown>);
      const completo = normalizarReuniao(objeto);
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
      setDocumentosNovos([]);
      setFormulario(dados);
      setIdEditando(item.id);
      setAba(abaInicial);
      setMudou(false);
      setSelecionadas(new Set());
      window.scrollTo({ top: 0, behavior: "smooth" });
      return true;
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível abrir a reunião."));
    } finally {
      setCarregando(false);
    }
  }

  async function fechar() {
    if (!(await confirmarSaida(mudou))) return;
    setErro("");
    setConflito(false);
    setFormulario(null);
    setIdEditando(null);
    setDetalhes(null);
    setDocumento(null);
    setDocumentosNovos([]);
    setVotacao(null);
    setItemReuniao(null);
    setPresencaManual(null);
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
        documentosNovos,
      };
      const { item } = await requisitar<{ item: Reuniao }>("/api/reunioes", {
        method: idEditando === null ? "POST" : "PUT",
        ...corpoJson(
          idEditando === null
            ? { dados }
            : { id: idEditando, dados, ...(aberto && edicaoAberta(aberto, dados)) },
        ),
        precisa: "item",
      });
      setMudou(false);
      setDocumentosNovos([]);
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
        });
      else
        await requisitar(`/api/reunioes?id=${encodeURIComponent(String(item.id))}&acao=${acao}`, {
          method: "DELETE",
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
        { method: "DELETE" },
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
    const resultado = await requisitar<unknown>(
      `/api/reunioes/${encodeURIComponent(String(detalhes.id))}?todos=1`,
    ).catch(() => null);
    if (!resultado) {
      setErro(avisoDaFalha);
      return;
    }
    const atual = normalizarReuniao(
      montarDetalheReuniao(resultado, detalhes as unknown as Record<string, unknown>),
    );
    setDetalhes(atual);
    return atual;
  }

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

  async function salvarDocumento(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!documento || !idEditando) return;
    if (!documento.arquivoUrl && !documento.linkExterno) {
      setErro("Envie um arquivo ou informe um link autorizado.");
      return;
    }
    const vaiPublicar = documento.publicado && detalhes?.publicado;
    if (vaiPublicar && !(await confirmarPublicacao(documento.titulo))) return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/reunioes", {
        method: documento.id ? "PUT" : "POST",
        ...corpoJson({
          entidade: "documentos",
          reuniaoId: idEditando,
          ...(documento.id ? { id: documento.id } : {}),
          dados: documento,
        }),
      });
      setDocumento(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(documento.titulo);
      else setSucesso("Documento salvo com sucesso.");
      await recarregarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar o documento."));
    } finally {
      setSalvando(false);
    }
  }

  async function enviarDocumento(arquivo?: File) {
    if (!arquivo || !documento) return;
    setEnviando(true);
    setErro("");
    try {
      const resultado = await enviarArquivoPainel(arquivo, "privada");
      setDocumento((atual) =>
        atual
          ? {
              ...atual,
              arquivoUrl: resultado.url,
              titulo: atual.titulo || resultado.nome || arquivo.name,
            }
          : atual,
      );
      setMudou(true);
      setSucesso(
        "Arquivo enviado como privado. Ao salvar, o servidor só liberará o acesso se a reunião e o documento estiverem autorizados para publicação.",
      );
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar o arquivo."));
    } finally {
      setEnviando(false);
    }
  }

  // envia anexos para a mesma biblioteca usada em todo o painel
  async function enviarDocumentosNovos(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    setEnviando(true);
    setErro("");
    try {
      for (const arquivo of Array.from(arquivos)) {
        const resultado = await enviarArquivoPainel(arquivo, "privada");
        setDocumentosNovos((atuais) => [
          ...atuais,
          {
            ...documentoVazio,
            titulo: resultado.nome || arquivo.name,
            tipo: "anexo",
            arquivoUrl: resultado.url,
            ordem: atuais.length + 1,
          },
        ]);
        setMudou(true);
      }
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar o anexo."));
    } finally {
      setEnviando(false);
    }
  }

  function mudarDocumentosNovos(valor: DocumentoReuniao[]) {
    setDocumentosNovos(valor);
    setMudou(true);
    setSucesso("");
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

  async function salvarItemReuniao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!itemReuniao || !idEditando) return;
    if (!itemReuniao.titulo.trim() && !itemReuniao.conteudo.trim()) {
      setErro("Informe o título ou o conteúdo do item.");
      return;
    }
    const vaiPublicar = itemReuniao.ativo && itemReuniao.publicado && detalhes?.publicado;
    if (vaiPublicar && !(await confirmarPublicacao(itemReuniao.titulo || "Item da reunião")))
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/reunioes", {
        method: itemReuniao.id ? "PUT" : "POST",
        ...corpoJson({
          entidade: "itens",
          reuniaoId: idEditando,
          ...(itemReuniao.id ? { id: itemReuniao.id } : {}),
          dados: itemReuniao,
        }),
      });
      setItemReuniao(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(itemReuniao.titulo || "Item da reunião");
      else setSucesso("Item da reunião salvo com sucesso.");
      await recarregarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar o item da reunião."));
    } finally {
      setSalvando(false);
    }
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
    if (!presencaManual || !idEditando || formulario?.tipo !== "interna_gecep") return;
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
      });
      setSelecionadas(new Set());
      if (vaiPublicar) mostrarResultado(nome);
      else setSucesso("Visibilidade das presenças atualizada.");
      await recarregarDetalhes();
    } catch (falha) {
      await avisarFalhaNasPresencas(
        falha,
        "Não foi possível alterar a publicação das presenças.",
      );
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

  // confirma antes de trocar a etapa e recarrega apenas o que foi descartado
  async function trocarAba(nome: AbaReuniao) {
    if (nome === aba) return;
    if (mudou && detalhes && !(await editar(detalhes, nome))) return;
    setDocumento(null);
    setVotacao(null);
    setItemReuniao(null);
    setPresencaManual(null);
    setMudou(false);
    setAba(nome);
  }

  async function definirDocumento(valor: DocumentoReuniao | null) {
    if (valor === null && documento && mudou && !(await confirmarSaida(true))) return;
    setDocumento(valor);
    setMudou(Boolean(valor && documento));
  }

  async function definirVotacao(valor: VotacaoReuniao | null) {
    if (valor === null && votacao && mudou && !(await confirmarSaida(true))) return;
    setVotacao(valor);
    setMudou(Boolean(valor && votacao));
  }

  async function definirItemReuniao(valor: ItemReuniao | null) {
    if (valor === null && itemReuniao && mudou && !(await confirmarSaida(true))) return;
    setItemReuniao(valor);
    setMudou(Boolean(valor && itemReuniao));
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
        erroLista={formulario ? "" : erroLista}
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
              documentosNovos={documentosNovos}
              mudarDocumentosNovos={mudarDocumentosNovos}
              enviarDocumentosNovos={enviarDocumentosNovos}
              enviando={enviando}
            />
          )}
          {aba === "itens" && idEditando !== null && detalhes && (
            <PainelItens
              detalhes={detalhes}
              remover={(item) => void removerComplemento("itens", item)}
              item={itemReuniao}
              setItem={definirItemReuniao}
              salvar={salvarItemReuniao}
              salvando={salvando}
            />
          )}
          {aba === "votacoes" && idEditando !== null && detalhes && (
            <PainelVotacoes
              detalhes={detalhes}
              remover={(item) => void removerComplemento("votacoes", item)}
              votacao={votacao}
              setVotacao={definirVotacao}
              salvar={salvarVotacao}
              salvando={salvando}
            />
          )}
          {aba === "documentos" && idEditando !== null && detalhes && (
            <PainelDocumentos
              detalhes={detalhes}
              remover={(item) => void removerComplemento("documentos", item)}
              documento={documento}
              setDocumento={definirDocumento}
              salvar={salvarDocumento}
              enviar={enviarDocumento}
              salvando={salvando}
              enviando={enviando}
            />
          )}
          {aba === "presencas" && idEditando !== null && detalhes && (
            <PainelPresencas
              detalhes={detalhes}
              remover={(item) => void removerComplemento("presencas", item)}
              presencaManual={presencaManual}
              mudarPresencaManual={mudarPresencaManual}
              abrirPresencaManual={abrirPresencaManual}
              fecharPresencaManual={fecharPresencaManual}
              salvarPresencaManual={salvarPresencaManual}
              filtrosGeracao={filtrosGeracao}
              setFiltrosGeracao={setFiltrosGeracao}
              gerar={gerarPresencas}
              busca={buscaPresenca}
              setBusca={setBuscaPresenca}
              filtroSituacao={filtroPresenca}
              setFiltroSituacao={setFiltroPresenca}
              filtroTurno={filtroTurnoPresenca}
              setFiltroTurno={setFiltroTurnoPresenca}
              filtroNivel={filtroNivelPresenca}
              setFiltroNivel={setFiltroNivelPresenca}
              filtradas={presencasFiltradas}
              selecionadas={selecionadas}
              alternar={alternarSelecionada}
              selecionarFiltradas={selecionarFiltradas}
              aplicar={aplicarStatus}
              alterarPublicacao={alterarPublicacaoPresencas}
              salvando={salvando}
            />
          )}
        </div>
      ) : (
        <>
          <div className="pev-filtros pev-filtros--reunioes">
            <label className="pev-filtro--busca">
              <span>Buscar reunião</span>
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Título, local ou conteúdo do resumo"
              />
            </label>
            <label>
              <span>Exibir</span>
              <select
                value={filtroArquivo}
                onChange={(evento) => {
                  setFiltroArquivo(evento.target.value);
                  setFiltroAno(evento.target.value === "arquivadas" ? "" : anoEmDiante);
                }}
              >
                <option value="ativas">Ativas</option>
                <option value="arquivadas">Arquivadas</option>
                <option value="todas">Todas</option>
              </select>
            </label>
            <label>
              <span>Tipo</span>
              <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
                <option value="">Todos</option>
                <option value="representantes">Representantes de turma</option>
                <option value="interna_gecep">Interna do GECEP</option>
              </select>
            </label>
            <label>
              <span>Situação</span>
              <select value={filtroSituacao} onChange={(e) => setFiltroSituacao(e.target.value)}>
                <option value="">Todas</option>
                {situacoesReuniao.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Ano</span>
              <select
                value={
                  filtroAno === anoEmDiante && !temProximoAno ? String(anoDoPortal()) : filtroAno
                }
                onChange={(e) => setFiltroAno(e.target.value)}
              >
                <option value="">Todos</option>
                {temProximoAno && <option value={anoEmDiante}>{anoDoPortal()} em diante</option>}
                {anos.map((ano) => (
                  <option key={ano}>{ano}</option>
                ))}
              </select>
            </label>
          </div>
          {carregando && (
            <EstadoVazio
              titulo="Carregando reuniões…"
              texto="Aguarde enquanto consultamos atas e listas de presença."
            />
          )}
          {!carregando && !erroLista && !filtrados.length && (
            <EstadoVazio
              titulo={itens.length ? "Nenhuma reunião encontrada" : "Nenhuma reunião cadastrada"}
              texto={
                itens.length
                  ? "Altere os filtros ou a busca."
                  : "Use “Nova reunião” para criar o primeiro rascunho."
              }
            />
          )}
          <div className="pev-lista">
            {filtrados.map((item) => (
              <article className="pev-cartao" key={item.id}>
                <div className="pev-cartao__estados">
                  <span className={classeStatus(publicacaoDaReuniao(item).estado)}>
                    {publicacaoDaReuniao(item).rotulo}
                  </span>
                  <span className={classeStatus(item.situacao)}>
                    {statusLegivel(item.situacao)}
                  </span>
                </div>
                <div className="pev-cartao__conteudo">
                  <h2>{item.titulo || "Reunião sem título"}</h2>
                  <p>
                    {item.tipo === "interna_gecep"
                      ? "Reunião interna do GECEP"
                      : "Reunião com representantes"}{" "}
                    · {dataLegivel(item.data)}
                    {item.local ? ` · ${item.local}` : ""}
                  </p>
                  <small>
                    {item.presencas.length
                      ? `${item.presencas.length} registros de presença`
                      : "Abra a reunião para consultar presenças"}
                  </small>
                </div>
                <div className="pev-cartao__acoes">
                  <button
                    type="button"
                    className="pev-botao"
                    disabled={salvando}
                    onClick={() => void editar(item)}
                  >
                    Editar
                  </button>
                  {!item.arquivado && item.situacao !== "cancelada" && (
                    <button
                      type="button"
                      className="pev-botao"
                      disabled={salvando}
                      onClick={() => void executarAcao(item, "cancelar")}
                    >
                      Cancelar reunião
                    </button>
                  )}
                  {item.jaPublicado || item.publicado
                    ? !item.arquivado && (
                        <button
                          type="button"
                          className="pev-botao pev-botao--perigoso"
                          disabled={salvando}
                          onClick={() => void executarAcao(item, "arquivar")}
                        >
                          Arquivar
                        </button>
                      )
                    : !item.arquivado && (
                        <button
                          type="button"
                          className="pev-botao pev-botao--perigoso"
                          disabled={salvando}
                          onClick={() => void executarAcao(item, "excluir")}
                        >
                          Excluir rascunho
                        </button>
                      )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function FormularioInformacoes({
  cargo,
  formulario,
  idEditando,
  mudou,
  salvando,
  mudar,
  salvar,
  fechar,
  documentosNovos,
  mudarDocumentosNovos,
  enviarDocumentosNovos,
  enviando,
}: {
  cargo: string;
  formulario: FormularioReuniao;
  idEditando: Identificador | null;
  mudou: boolean;
  salvando: boolean;
  mudar: <K extends keyof FormularioReuniao>(chave: K, valor: FormularioReuniao[K]) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  fechar: () => void;
  documentosNovos: DocumentoReuniao[];
  mudarDocumentosNovos: (valor: DocumentoReuniao[]) => void;
  enviarDocumentosNovos: (arquivos: FileList | null) => void;
  enviando: boolean;
}) {
  return (
    <form className="pev-formulario" onSubmit={salvar}>
      <div className="pev-formulario__topo">
        <div>
          <small>{idEditando === null ? "NOVA REUNIÃO" : "RESUMO E INFORMAÇÕES"}</small>
          <h2 id="titulo-painel-reunioes">
            {idEditando === null ? "Cadastrar reunião" : formulario.titulo}
          </h2>
        </div>
        <button
          type="button"
          className="pev-botao pev-botao--texto"
          onClick={fechar}
          disabled={salvando || enviando}
        >
          Fechar
        </button>
      </div>
      <fieldset className="pev-bloco">
        <legend>Identificação</legend>
        <div className="pev-grade-campos pev-grade-campos--tres">
          <AreaResponsavel
            cargo={cargo}
            valor={formulario.areaResponsavel}
            mudar={(valor) => mudar("areaResponsavel", valor)}
          />
          <Campo rotulo="Título">
            <input
              value={formulario.titulo}
              onChange={(e) => mudar("titulo", e.target.value)}
              required
            />
          </Campo>
          <Campo rotulo="Tipo">
            <select value={formulario.tipo} onChange={(e) => mudar("tipo", e.target.value)}>
              <option value="representantes">Com representantes de turma</option>
              <option value="interna_gecep">Interna do GECEP</option>
            </select>
          </Campo>
          <Campo rotulo="Situação">
            <select value={formulario.situacao} onChange={(e) => mudar("situacao", e.target.value)}>
              {situacoesReuniao.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Data">
            <input
              type="date"
              value={formulario.data}
              onChange={(e) => mudar("data", e.target.value)}
              required
            />
          </Campo>
          <Campo rotulo="Horário inicial">
            <input
              type="time"
              value={formulario.horarioInicial}
              onChange={(e) => mudar("horarioInicial", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Horário final">
            <input
              type="time"
              value={formulario.horarioFinal}
              onChange={(e) => mudar("horarioFinal", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Local">
            <input value={formulario.local} onChange={(e) => mudar("local", e.target.value)} />
          </Campo>
          <Campo rotulo="Turno">
            <select value={formulario.turno} onChange={(e) => mudar("turno", e.target.value)}>
              {turnosPainel.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <div className="pev-campo">
            <span>Níveis de ensino</span>
            <div className="pev-opcoes">
              <label>
                <CheckboxComAjuda
                  checked={formulario.niveisEnsino.includes("fundamental")}
                  onChange={(e) =>
                    mudar(
                      "niveisEnsino",
                      e.target.checked
                        ? [...formulario.niveisEnsino, "fundamental"]
                        : formulario.niveisEnsino.filter((nivel) => nivel !== "fundamental"),
                    )
                  }
                  explicacao={descricaoCheckbox("fundamental")}
                  aria-label={"Fundamental"}
                />{" "}
                Fundamental
              </label>
              <label>
                <CheckboxComAjuda
                  checked={formulario.niveisEnsino.includes("medio")}
                  onChange={(e) =>
                    mudar(
                      "niveisEnsino",
                      e.target.checked
                        ? [...formulario.niveisEnsino, "medio"]
                        : formulario.niveisEnsino.filter((nivel) => nivel !== "medio"),
                    )
                  }
                  explicacao={descricaoCheckbox("medio")}
                  aria-label={"Médio"}
                />{" "}
                Médio
              </label>
            </div>
          </div>
          <Campo rotulo="Responsáveis" largo>
            <input
              value={formulario.responsaveis}
              onChange={(e) => mudar("responsaveis", e.target.value)}
              placeholder="Nomes ou funções responsáveis"
            />
          </Campo>
          <Campo rotulo="Descrição curta" largo>
            <textarea
              rows={3}
              value={formulario.descricaoCurta}
              onChange={(e) => mudar("descricaoCurta", e.target.value)}
            />
          </Campo>
        </div>
      </fieldset>
      <MembrosPresentesReuniao
        valor={formulario.membrosGecepPresentes}
        mudar={(valor) => mudar("membrosGecepPresentes", valor)}
        desabilitado={salvando}
      />
      <fieldset className="pev-bloco">
        <legend>Resumo, decisões e ata</legend>
        <div className="pev-grade-campos">
          <Campo rotulo="Pauta pública" dica="Um item por linha.">
            <textarea
              rows={6}
              value={formulario.pauta}
              onChange={(e) => mudar("pauta", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Pauta interna" dica="Nunca aparece no portal.">
            <textarea
              rows={6}
              value={formulario.pautaInterna}
              onChange={(e) => mudar("pautaInterna", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Assuntos discutidos">
            <textarea
              rows={6}
              value={formulario.discussoes}
              onChange={(e) => mudar("discussoes", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Resumo público">
            <textarea
              rows={6}
              value={formulario.resumo}
              onChange={(e) => mudar("resumo", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Decisões tomadas">
            <textarea
              rows={5}
              value={formulario.decisoes}
              onChange={(e) => mudar("decisoes", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Propostas apresentadas">
            <textarea
              rows={5}
              value={formulario.propostas}
              onChange={(e) => mudar("propostas", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Encaminhamentos" largo>
            <textarea
              rows={5}
              value={formulario.encaminhamentos}
              onChange={(e) => mudar("encaminhamentos", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Ata completa escrita no sistema" largo>
            <textarea
              rows={9}
              value={formulario.ata}
              onChange={(e) => mudar("ata", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Transcrição" largo>
            <textarea
              rows={7}
              value={formulario.transcricao}
              onChange={(e) => mudar("transcricao", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Observações públicas">
            <textarea
              rows={4}
              value={formulario.observacoesPublicas}
              onChange={(e) => mudar("observacoesPublicas", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Observações internas" dica="Nunca aparecem na página pública.">
            <textarea
              rows={4}
              value={formulario.observacoesInternas}
              onChange={(e) => mudar("observacoesInternas", e.target.value)}
            />
          </Campo>
        </div>
      </fieldset>
      <AnexosNovosReuniao
        documentos={documentosNovos}
        mudar={mudarDocumentosNovos}
        enviar={enviarDocumentosNovos}
        enviando={enviando}
      />
      <div className="pev-publicacao">
        <label>
          <CheckboxComAjuda
            checked={formulario.publicado}
            onChange={(e) => mudar("publicado", e.target.checked)}
            explicacao={descricaoCheckbox("publicado")}
            aria-label={"Publicar reunião no portal"}
          />
          <span>Publicar reunião no portal</span>
        </label>
        <label>
          <CheckboxComAjuda
            checked={formulario.quantidadeParticipantesPublicada}
            onChange={(e) => mudar("quantidadeParticipantesPublicada", e.target.checked)}
            explicacao={descricaoCheckbox("quantidadeParticipantesPublicada")}
            aria-label={"Publicar a quantidade total de participantes"}
          />
          <span>Publicar a quantidade total de participantes</span>
        </label>
        <p>
          Somente conteúdo marcado como público será exibido. Observações internas permanecem
          protegidas.
        </p>
      </div>
      {mudou && <p className="pev-alteracoes">Há mudanças não salvas.</p>}
      <div className="pev-acoes-formulario">
        <button
          type="button"
          className="pev-botao"
          onClick={fechar}
          disabled={salvando || enviando}
        >
          Cancelar
        </button>
        <button
          type="submit"
          className="pev-botao pev-botao--primario"
          disabled={salvando || enviando}
        >
          {enviando
            ? "Enviando anexos…"
            : salvando
              ? "Salvando…"
              : formulario.publicado
                ? "Salvar e publicar reunião"
                : idEditando === null
                  ? "Criar rascunho"
                  : "Salvar reunião"}
        </button>
      </div>
    </form>
  );
}

// permite anexar arquivos novos ou da biblioteca sem sair do cadastro
function AnexosNovosReuniao({
  documentos,
  mudar,
  enviar,
  enviando,
}: {
  documentos: DocumentoReuniao[];
  mudar: (valor: DocumentoReuniao[]) => void;
  enviar: (arquivos: FileList | null) => void;
  enviando: boolean;
}) {
  function alterar(indice: number, dados: Partial<DocumentoReuniao>) {
    mudar(documentos.map((item, posicao) => (posicao === indice ? { ...item, ...dados } : item)));
  }
  return (
    <fieldset className="pev-bloco reuniao-anexos">
      <legend>
        Adicionar documentos <small>(opcional)</small>
      </legend>
      <p className="pev-introducao">
        Envie a ata, imagens, planilhas ou outros anexos. Os uploads também ficam na biblioteca de
        Documentos e começam privados.
      </p>
      <div className="pev-grade-campos">
        <Campo rotulo="Enviar arquivos">
          <input
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods,.odp"
            disabled={enviando}
            onChange={(evento) => {
              enviar(evento.target.files);
              evento.target.value = "";
            }}
          />
        </Campo>
        <div className="pev-campo">
          <span>Reutilizar um arquivo</span>
          <EscolherArquivo
            selecionar={(arquivo) =>
              mudar([
                ...documentos,
                {
                  ...documentoVazio,
                  titulo: arquivo.nome,
                  tipo: "anexo",
                  arquivoUrl: arquivo.url,
                  ordem: documentos.length + 1,
                },
              ])
            }
          />
        </div>
      </div>
      {enviando && <p role="status">Enviando anexos para a biblioteca…</p>}
      <div className="reuniao-anexos__lista">
        {documentos.map((item, indice) => (
          <div className="reuniao-anexos__item" key={`${item.arquivoUrl}-${indice}`}>
            <div className="pev-grade-campos">
              <Campo rotulo="Título do documento">
                <input
                  value={item.titulo}
                  onChange={(evento) => alterar(indice, { titulo: evento.target.value })}
                  required
                />
              </Campo>
              <Campo rotulo="Tipo de documento">
                <select
                  value={item.tipo}
                  onChange={(evento) => alterar(indice, { tipo: evento.target.value })}
                >
                  <option value="ata">Ata</option>
                  <option value="transcricao">Transcrição</option>
                  <option value="lista_presenca">Lista de presença</option>
                  <option value="pauta">Pauta</option>
                  <option value="apresentacao">Apresentação</option>
                  <option value="relatorio">Relatório</option>
                  <option value="anexo">Anexo</option>
                </select>
              </Campo>
            </div>
            <label>
              <CheckboxComAjuda
                checked={item.publicado}
                onChange={(evento) => alterar(indice, { publicado: evento.target.checked })}
                aria-label={`Publicar documento ${item.titulo}`}
                explicacao="Marcado: o documento poderá aparecer no portal quando a reunião estiver publicada. Desmarcado: o documento permanece privado para a gestão."
              />
              <span>Publicar este documento junto da reunião</span>
            </label>
            <div className="pev-cartao__acoes">
              <a href={item.arquivoUrl} target="_blank" rel="noreferrer" className="pev-botao">
                Abrir arquivo
              </a>
              <button
                type="button"
                className="pev-botao"
                onClick={() => mudar(documentos.filter((_, posicao) => posicao !== indice))}
              >
                Retirar anexo
              </button>
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

type ComplementoRemovivel = {
  id?: Identificador;
  jaPublicado?: boolean;
  titulo?: string;
  nome?: string;
};
type RemoverComplemento = (item: ComplementoRemovivel) => void;

// mostra a ação correspondente ao histórico de cada complemento
function BotaoRemoverComplemento({
  item,
  remover,
  salvando,
}: {
  item: ComplementoRemovivel;
  remover: RemoverComplemento;
  salvando: boolean;
}) {
  return (
    <button
      type="button"
      className="pev-botao pev-botao--perigoso"
      disabled={salvando}
      onClick={() => remover(item)}
    >
      {item.jaPublicado ? "Arquivar" : "Excluir rascunho"}
    </button>
  );
}

function PainelItens({
  detalhes,
  remover,
  item,
  setItem,
  salvar,
  salvando,
}: {
  detalhes: Reuniao;
  remover: RemoverComplemento;
  item: ItemReuniao | null;
  setItem: (valor: ItemReuniao | null) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  salvando: boolean;
}) {
  if (item)
    return (
      <form className="pev-formulario" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>ITEM ESTRUTURADO</small>
            <h2>{item.id ? "Editar item" : "Adicionar tarefa ou encaminhamento"}</h2>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={() => setItem(null)}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <div className="pev-grade-campos">
          <Campo rotulo="Tipo">
            <select value={item.tipo} onChange={(e) => setItem({ ...item, tipo: e.target.value })}>
              <option value="pauta">Pauta</option>
              <option value="discussao">Discussão</option>
              <option value="decisao">Decisão</option>
              <option value="encaminhamento">Encaminhamento</option>
              <option value="tarefa">Tarefa</option>
              <option value="mocao">Moção</option>
            </select>
          </Campo>
          <Campo rotulo="Título">
            <input
              value={item.titulo}
              onChange={(e) => setItem({ ...item, titulo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Conteúdo" largo>
            <textarea
              rows={6}
              value={item.conteudo}
              onChange={(e) => setItem({ ...item, conteudo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Responsáveis">
            <input
              value={item.responsaveis}
              onChange={(e) => setItem({ ...item, responsaveis: e.target.value })}
              placeholder="Nomes ou funções"
            />
          </Campo>
          <Campo rotulo="Prazo">
            <input
              type="date"
              value={item.prazo}
              onChange={(e) => setItem({ ...item, prazo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Ordem">
            <input
              type="number"
              min={0}
              value={item.ordem}
              onChange={(e) => setItem({ ...item, ordem: Number(e.target.value) })}
            />
          </Campo>
        </div>
        <div className="pev-publicacao">
          <label>
            <CheckboxComAjuda
              checked={item.publicado}
              onChange={(e) => setItem({ ...item, publicado: e.target.checked })}
              explicacao={descricaoCheckbox("item")}
              aria-label={"Mostrar este item na página pública"}
            />
            <span>Mostrar este item na página pública</span>
          </label>
          <p>
            Tarefas internas, responsáveis sensíveis ou moções reservadas devem permanecer
            desmarcados.
          </p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={() => setItem(null)}
            disabled={salvando}
          >
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar item"}
          </button>
        </div>
      </form>
    );
  return (
    <section className="pev-subpainel">
      <div className="pev-subpainel__topo">
        <div>
          <h2>Tarefas, decisões e encaminhamentos</h2>
          <p>
            Cadastre cada responsabilidade separadamente para deixar prazo e responsáveis fáceis de
            consultar.
          </p>
        </div>
        <button
          type="button"
          className="pev-botao pev-botao--primario"
          onClick={() => setItem({ ...itemVazio, ordem: detalhes.itens.length + 1 })}
        >
          + Adicionar item
        </button>
      </div>
      {!detalhes.itens.length && (
        <EstadoVazio
          titulo="Nenhum item estruturado"
          texto="Adicione tarefas, decisões, encaminhamentos ou moções sem editar código."
        />
      )}
      <div className="pev-grade-subitens">
        {[...detalhes.itens]
          .sort((a, b) => a.ordem - b.ordem)
          .map((registro, indice) => (
            <article key={registro.id ?? indice}>
              <span className={classeStatus(registro.publicado ? "publicado" : "rascunho")}>
                {registro.publicado ? "Público" : "Interno"}
              </span>
              <h3>{registro.titulo || statusLegivel(registro.tipo)}</h3>
              <p>{registro.conteudo}</p>
              <small>
                {[
                  registro.responsaveis && `Responsáveis: ${registro.responsaveis}`,
                  registro.prazo && `Prazo: ${dataLegivel(registro.prazo)}`,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Sem responsáveis ou prazo informados"}
              </small>
              <button type="button" className="pev-botao" onClick={() => setItem({ ...registro })}>
                Editar item
              </button>
              <BotaoRemoverComplemento item={registro} remover={remover} salvando={salvando} />
            </article>
          ))}
      </div>
    </section>
  );
}

function PainelVotacoes({
  detalhes,
  remover,
  votacao,
  setVotacao,
  salvar,
  salvando,
}: {
  detalhes: Reuniao;
  remover: RemoverComplemento;
  votacao: VotacaoReuniao | null;
  setVotacao: (valor: VotacaoReuniao | null) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  salvando: boolean;
}) {
  if (votacao) {
    const mudarOpcao = (indice: number, dados: Partial<VotacaoReuniao["opcoes"][number]>) =>
      setVotacao({
        ...votacao,
        opcoes: votacao.opcoes.map((item, i) => (i === indice ? { ...item, ...dados } : item)),
      });

    return (
      <form className="pev-formulario" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>VOTAÇÃO DA REUNIÃO</small>
            <h2>{votacao.id ? "Editar votação" : "Adicionar votação"}</h2>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={() => setVotacao(null)}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <div className="pev-grade-campos">
          <Campo rotulo="Título">
            <input
              value={votacao.titulo}
              onChange={(e) => setVotacao({ ...votacao, titulo: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Pergunta ou proposta">
            <input
              value={votacao.pergunta}
              onChange={(e) => setVotacao({ ...votacao, pergunta: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Ordem">
            <input
              type="number"
              min={0}
              value={votacao.ordem}
              onChange={(e) => setVotacao({ ...votacao, ordem: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Contexto" largo>
            <textarea
              rows={4}
              value={votacao.contexto}
              onChange={(e) => setVotacao({ ...votacao, contexto: e.target.value })}
            />
          </Campo>
        </div>
        <fieldset className="pev-bloco">
          <legend>Opções e quantidade de votos</legend>
          <div className="pev-opcoes-votacao">
            {votacao.opcoes.map((opcao, indice) => (
              <div key={opcao.id ?? indice}>
                <label>
                  <span>Opção {indice + 1}</span>
                  <input
                    value={opcao.texto}
                    onChange={(e) => mudarOpcao(indice, { texto: e.target.value })}
                    required
                  />
                </label>
                <label>
                  <span>Votos</span>
                  <input
                    type="number"
                    min={0}
                    value={opcao.quantidadeVotos}
                    onChange={(e) =>
                      mudarOpcao(indice, { quantidadeVotos: Number(e.target.value) })
                    }
                  />
                </label>
                {votacao.opcoes.length > 2 && (
                  <button
                    type="button"
                    className="pev-botao pev-botao--perigoso"
                    onClick={() =>
                      setVotacao({
                        ...votacao,
                        opcoes: votacao.opcoes.filter((_, i) => i !== indice),
                      })
                    }
                  >
                    Remover
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="pev-botao"
            onClick={() =>
              setVotacao({
                ...votacao,
                opcoes: [
                  ...votacao.opcoes,
                  { texto: "", quantidadeVotos: 0, ordem: votacao.opcoes.length + 1, ativo: true },
                ],
              })
            }
          >
            + Adicionar opção
          </button>
        </fieldset>
        <div className="pev-grade-campos">
          <Campo rotulo="Abstenções">
            <input
              type="number"
              min={0}
              value={votacao.abstencoes}
              onChange={(e) => setVotacao({ ...votacao, abstencoes: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Resultado">
            <input
              value={votacao.resultado}
              onChange={(e) => setVotacao({ ...votacao, resultado: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Decisão final" largo>
            <textarea
              rows={3}
              value={votacao.decisaoFinal}
              onChange={(e) => setVotacao({ ...votacao, decisaoFinal: e.target.value })}
              placeholder="Decisão ou encaminhamento aprovado"
            />
          </Campo>
          <Campo rotulo="Observação pública" largo>
            <textarea
              rows={3}
              value={votacao.observacaoPublica}
              onChange={(e) => setVotacao({ ...votacao, observacaoPublica: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Observação interna" dica="Nunca aparece na página pública." largo>
            <textarea
              rows={3}
              value={votacao.observacaoInterna}
              onChange={(e) => setVotacao({ ...votacao, observacaoInterna: e.target.value })}
            />
          </Campo>
        </div>
        <div className="pev-publicacao">
          <label>
            <CheckboxComAjuda
              checked={votacao.publicado}
              onChange={(e) => setVotacao({ ...votacao, publicado: e.target.checked })}
              explicacao={descricaoCheckbox("votacao")}
              aria-label={"Mostrar resultado geral no portal"}
            />
            <span>Mostrar resultado geral no portal</span>
          </label>
          <p>Não cadastre votos individuais. Somente totais e resultado geral serão publicados.</p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={() => setVotacao(null)}
            disabled={salvando}
          >
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar votação"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <section className="pev-subpainel">
      <div className="pev-subpainel__topo">
        <div>
          <h2>Votações</h2>
          <p>Registre opções, totais, abstenções e escolha se o resultado geral será público.</p>
        </div>
        <button
          type="button"
          className="pev-botao pev-botao--primario"
          onClick={() =>
            setVotacao({
              ...votacaoVazia,
              ordem: detalhes.votacoes.length + 1,
              opcoes: votacaoVazia.opcoes.map((item) => ({ ...item })),
            })
          }
        >
          + Adicionar votação
        </button>
      </div>
      {!detalhes.votacoes.length && (
        <EstadoVazio
          titulo="Nenhuma votação registrada"
          texto="Adicione uma votação somente quando houver dados reais da reunião."
        />
      )}
      <div className="pev-grade-subitens">
        {[...detalhes.votacoes]
          .sort((a, b) => a.ordem - b.ordem)
          .map((item, indice) => (
            <article key={item.id ?? indice}>
              <span className={classeStatus(item.publicado ? "publicado" : "rascunho")}>
                {item.publicado ? "Pública" : "Interna"}
              </span>
              <h3>{item.titulo}</h3>
              <p>{item.pergunta}</p>
              <small>
                {item.opcoes.map((opcao) => `${opcao.texto}: ${opcao.quantidadeVotos}`).join(" · ")}
              </small>
              {item.decisaoFinal && (
                <p>
                  <strong>Decisão:</strong> {item.decisaoFinal}
                </p>
              )}
              <button
                type="button"
                className="pev-botao"
                onClick={() =>
                  setVotacao({ ...item, opcoes: item.opcoes.map((opcao) => ({ ...opcao })) })
                }
              >
                Editar votação
              </button>
              <BotaoRemoverComplemento item={item} remover={remover} salvando={salvando} />
            </article>
          ))}
      </div>
    </section>
  );
}

function PainelDocumentos({
  detalhes,
  remover,
  documento,
  setDocumento,
  salvar,
  enviar,
  salvando,
  enviando,
}: {
  detalhes: Reuniao;
  remover: RemoverComplemento;
  documento: DocumentoReuniao | null;
  setDocumento: (valor: DocumentoReuniao | null) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  enviar: (arquivo?: File) => void;
  salvando: boolean;
  enviando: boolean;
}) {
  if (documento)
    return (
      <form className="pev-formulario" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>ATA E ANEXOS</small>
            <h2>{documento.id ? "Editar documento" : "Adicionar documento"}</h2>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={() => setDocumento(null)}
            disabled={salvando || enviando}
          >
            Fechar
          </button>
        </div>
        <div className="pev-grade-campos">
          <Campo rotulo="Título">
            <input
              value={documento.titulo}
              onChange={(e) => setDocumento({ ...documento, titulo: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Tipo">
            <select
              value={documento.tipo}
              onChange={(e) => setDocumento({ ...documento, tipo: e.target.value })}
            >
              <option value="ata">Ata</option>
              <option value="transcricao">Transcrição</option>
              <option value="lista_presenca">Lista de presença</option>
              <option value="pauta">Pauta</option>
              <option value="apresentacao">Apresentação</option>
              <option value="relatorio">Relatório</option>
              <option value="anexo">Anexo</option>
            </select>
          </Campo>
          <Campo rotulo="Descrição" largo>
            <textarea
              rows={4}
              value={documento.descricao}
              onChange={(e) => setDocumento({ ...documento, descricao: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Data do documento">
            <input
              type="date"
              value={documento.data}
              onChange={(e) => setDocumento({ ...documento, data: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Ordem">
            <input
              type="number"
              min={0}
              value={documento.ordem}
              onChange={(e) => setDocumento({ ...documento, ordem: Number(e.target.value) })}
            />
          </Campo>
          <Campo
            rotulo="Link autorizado"
            dica="Links internos como /api/arquivos/... também são aceitos."
          >
            <input
              type="text"
              value={documento.linkExterno}
              onChange={(e) => setDocumento({ ...documento, linkExterno: e.target.value })}
              placeholder="https:// ou /api/arquivos/…"
            />
          </Campo>
          <Campo
            rotulo="Arquivo"
            dica="Todo upload começa privado; o servidor define a visibilidade definitiva ao salvar."
          >
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods,.odp"
              onChange={(e) => void enviar(e.target.files?.[0])}
              disabled={enviando}
            />
            <EscolherArquivo
              selecionar={(arquivo) => setDocumento({ ...documento, arquivoUrl: arquivo.url })}
            />
            {documento.arquivoUrl && (
              <span className="pev-arquivo-salvo">
                <a href={documento.arquivoUrl} target="_blank" rel="noreferrer">
                  Abrir arquivo enviado
                </a>
                <button
                  type="button"
                  onClick={() => setDocumento({ ...documento, arquivoUrl: "" })}
                >
                  Remover
                </button>
              </span>
            )}
          </Campo>
        </div>
        <div className="pev-publicacao">
          <label>
            <CheckboxComAjuda
              checked={documento.publicado}
              onChange={(e) => setDocumento({ ...documento, publicado: e.target.checked })}
              explicacao={descricaoCheckbox("publicado")}
              aria-label={"Documento público"}
            />
            <span>Documento público</span>
          </label>
          <p>
            O arquivo só será liberado depois que o servidor confirmar a publicação da reunião e
            deste documento.
          </p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={() => setDocumento(null)}
            disabled={salvando || enviando}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="pev-botao pev-botao--primario"
            disabled={salvando || enviando}
          >
            {enviando ? "Enviando…" : salvando ? "Salvando…" : "Salvar documento"}
          </button>
        </div>
      </form>
    );
  return (
    <section className="pev-subpainel">
      <div className="pev-subpainel__topo">
        <div>
          <h2>Ata e documentos</h2>
          <p>
            Uploads começam privados. A publicação efetiva ocorre somente depois da validação do
            servidor.
          </p>
        </div>
        <button
          type="button"
          className="pev-botao pev-botao--primario"
          onClick={() => setDocumento({ ...documentoVazio })}
        >
          + Adicionar documento
        </button>
      </div>
      {!detalhes.documentos.length && (
        <EstadoVazio
          titulo="Nenhum documento anexado"
          texto="Adicione a ata, pauta, lista de presença ou outro arquivo autorizado."
        />
      )}
      <div className="pev-grade-subitens">
        {detalhes.documentos.map((item, indice) => (
          <article key={item.id ?? indice}>
            <span className={classeStatus(item.publicado ? "publicado" : "rascunho")}>
              {item.publicado ? "Público" : "Privado"}
            </span>
            <h3>{item.titulo}</h3>
            <p>
              {item.tipo.replaceAll("_", " ")}
              {item.data ? ` · ${dataLegivel(item.data)}` : ""}
            </p>
            <div>
              {(item.arquivoUrl || item.linkExterno) && (
                <a
                  className="pev-botao"
                  href={item.arquivoUrl || item.linkExterno}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir
                </a>
              )}
              <button type="button" className="pev-botao" onClick={() => setDocumento({ ...item })}>
                Editar
              </button>
              <BotaoRemoverComplemento item={item} remover={remover} salvando={salvando} />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function PainelPresencas({
  detalhes,
  remover,
  presencaManual,
  mudarPresencaManual,
  abrirPresencaManual,
  fecharPresencaManual,
  salvarPresencaManual,
  filtrosGeracao,
  setFiltrosGeracao,
  gerar,
  busca,
  setBusca,
  filtroSituacao,
  setFiltroSituacao,
  filtroTurno,
  setFiltroTurno,
  filtroNivel,
  setFiltroNivel,
  filtradas,
  selecionadas,
  alternar,
  selecionarFiltradas,
  aplicar,
  alterarPublicacao,
  salvando,
}: {
  detalhes: Reuniao;
  remover: RemoverComplemento;
  presencaManual: PresencaManual | null;
  mudarPresencaManual: (valor: PresencaManual) => void;
  abrirPresencaManual: () => void;
  fecharPresencaManual: () => void;
  salvarPresencaManual: (evento: FormEvent<HTMLFormElement>) => void;
  filtrosGeracao: { nivelEnsino: string; turno: string; serie: string; turma: string };
  setFiltrosGeracao: (valor: {
    nivelEnsino: string;
    turno: string;
    serie: string;
    turma: string;
  }) => void;
  gerar: (evento: FormEvent<HTMLFormElement>) => void;
  busca: string;
  setBusca: (valor: string) => void;
  filtroSituacao: string;
  setFiltroSituacao: (valor: string) => void;
  filtroTurno: string;
  setFiltroTurno: (valor: string) => void;
  filtroNivel: string;
  setFiltroNivel: (valor: string) => void;
  filtradas: PresencaReuniao[];
  selecionadas: Set<Identificador>;
  alternar: (id: Identificador) => void;
  selecionarFiltradas: () => void;
  aplicar: (situacao: string, todas?: boolean) => void;
  alterarPublicacao: (publicado: boolean) => void;
  salvando: boolean;
}) {
  const reuniaoInterna = detalhes.tipo === "interna_gecep";

  if (presencaManual) {
    return (
      <form className="pev-formulario" onSubmit={salvarPresencaManual}>
        <div className="pev-formulario__topo">
          <div>
            <small>REUNIÃO INTERNA DO GECEP</small>
            <h2>Adicionar membro à presença</h2>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={fecharPresencaManual}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <p className="pev-introducao">
          Este registro preserva um retrato histórico da pessoa na data da reunião. Não informe
          telefone, e-mail ou outros dados pessoais.
        </p>
        <div className="pev-grade-campos pev-grade-campos--tres">
          <Campo rotulo="Nome">
            <input
              value={presencaManual.nome}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, nome: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Nível de ensino">
            <select
              value={presencaManual.nivelEnsino}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, nivelEnsino: e.target.value })
              }
            >
              {niveisPainel.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {valor ? nome : "Não informado"}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Ano ou série">
            <input
              value={presencaManual.serie}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, serie: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Turma">
            <input
              value={presencaManual.turma}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, turma: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Turno">
            <select
              value={presencaManual.turno}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, turno: e.target.value })}
            >
              {turnosPainel.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {valor ? nome : "Não informado"}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Função">
            <input
              value={presencaManual.funcao}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, funcao: e.target.value })}
              placeholder="Ex.: membro, diretoria, convidado"
            />
          </Campo>
          <Campo rotulo="Situação">
            <select
              value={presencaManual.situacao}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, situacao: e.target.value })}
            >
              {situacoesPresenca.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Observação pública" largo>
            <textarea
              rows={3}
              value={presencaManual.observacaoPublica}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, observacaoPublica: e.target.value })
              }
            />
          </Campo>
          <Campo rotulo="Observação interna" dica="Nunca aparece no portal." largo>
            <textarea
              rows={3}
              value={presencaManual.observacaoInterna}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, observacaoInterna: e.target.value })
              }
            />
          </Campo>
        </div>
        <div className="pev-publicacao">
          <label>
            <CheckboxComAjuda
              checked={presencaManual.publicado}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, publicado: e.target.checked })
              }
              explicacao={descricaoCheckbox("presenca")}
              aria-label={"Publicar esta presença no portal"}
            />
            <span>Publicar esta presença no portal</span>
          </label>
          <p>Por padrão, o registro fica oculto. A publicação exige confirmação ao salvar.</p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={fecharPresencaManual}
            disabled={salvando}
          >
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Salvando…" : "Adicionar à presença"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <section className="pev-subpainel">
      <div className="pev-subpainel__topo">
        <div>
          <h2>Lista de presença</h2>
          <p>
            Os nomes e turmas desta lista são cópias históricas e não mudam quando um mandato é
            alterado.
          </p>
        </div>
        {reuniaoInterna && (
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            onClick={abrirPresencaManual}
          >
            + Adicionar membro
          </button>
        )}
      </div>
      {!reuniaoInterna && !detalhes.presencas.length && (
        <form className="pev-gerar-presencas" onSubmit={gerar}>
          <h3>Gerar lista inicial de representantes ativos</h3>
          <div className="pev-grade-campos pev-grade-campos--quatro">
            <Campo rotulo="Nível">
              <select
                value={filtrosGeracao.nivelEnsino}
                onChange={(e) =>
                  setFiltrosGeracao({ ...filtrosGeracao, nivelEnsino: e.target.value })
                }
              >
                {niveisPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Turno">
              <select
                value={filtrosGeracao.turno}
                onChange={(e) => setFiltrosGeracao({ ...filtrosGeracao, turno: e.target.value })}
              >
                {turnosPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Ano / série">
              <input
                value={filtrosGeracao.serie}
                onChange={(e) => setFiltrosGeracao({ ...filtrosGeracao, serie: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Turma">
              <input
                value={filtrosGeracao.turma}
                onChange={(e) => setFiltrosGeracao({ ...filtrosGeracao, turma: e.target.value })}
              />
            </Campo>
          </div>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Gerando…" : "Gerar lista de presença"}
          </button>
        </form>
      )}
      {reuniaoInterna && !detalhes.presencas.length && (
        <EstadoVazio
          titulo="Nenhum membro registrado"
          texto="Adicione manualmente somente as pessoas que realmente participaram desta reunião interna."
        />
      )}
      {detalhes.presencas.length > 0 && (
        <>
          <div className="pev-filtros">
            <label className="pev-filtro--busca">
              <span>Buscar pessoa ou turma</span>
              <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </label>
            <label>
              <span>Situação</span>
              <select value={filtroSituacao} onChange={(e) => setFiltroSituacao(e.target.value)}>
                <option value="">Todas</option>
                {situacoesPresenca.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Turno</span>
              <select value={filtroTurno} onChange={(e) => setFiltroTurno(e.target.value)}>
                {turnosPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Nível</span>
              <select value={filtroNivel} onChange={(e) => setFiltroNivel(e.target.value)}>
                {niveisPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="pev-acoes-lote">
            <button type="button" className="pev-botao" onClick={selecionarFiltradas}>
              Selecionar resultados filtrados
            </button>
            <span>{selecionadas.size} selecionado(s)</span>
            <label>
              <span>Marcar selecionados como</span>
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) void aplicar(e.target.value);
                  e.target.value = "";
                }}
                disabled={salvando}
              >
                <option value="">Escolha…</option>
                {situacoesPresenca
                  .filter(([valor]) => valor !== "nao_informada")
                  .map(([valor, nome]) => (
                    <option key={valor} value={valor}>
                      {nome}
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void aplicar("presente", true)}
              disabled={salvando || !filtradas.length}
            >
              Todos filtrados presentes
            </button>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void aplicar("ausente", true)}
              disabled={salvando || !filtradas.length}
            >
              Todos filtrados ausentes
            </button>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void alterarPublicacao(true)}
              disabled={salvando || !selecionadas.size}
            >
              Publicar selecionados
            </button>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void alterarPublicacao(false)}
              disabled={salvando || !selecionadas.size}
            >
              Ocultar selecionados
            </button>
          </div>
          <div className="pev-tabela-wrap">
            <table className="pev-tabela">
              <thead>
                <tr>
                  <th scope="col">Selecionar</th>
                  <th scope="col">Nome preservado</th>
                  <th scope="col">Turma</th>
                  <th scope="col">Turno / nível</th>
                  <th scope="col">Função</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Portal</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <CheckboxComAjuda
                        aria-label={`Selecionar ${item.nome}`}
                        checked={selecionadas.has(item.id)}
                        onChange={() => alternar(item.id)}
                        explicacao={descricaoCheckbox("selecionada")}
                      />
                    </td>
                    <td>{item.nome}</td>
                    <td>{item.turma || "—"}</td>
                    <td>{[item.turno, item.nivelEnsino].filter(Boolean).join(" · ") || "—"}</td>
                    <td>{item.funcao || "—"}</td>
                    <td>
                      <span className={classeStatus(item.situacao)}>
                        {statusLegivel(item.situacao)}
                      </span>
                    </td>
                    <td>
                      <span className={classeStatus(item.publicado ? "publicado" : "rascunho")}>
                        {item.publicado ? "Público" : "Oculto"}
                      </span>
                      <BotaoRemoverComplemento item={item} remover={remover} salvando={salvando} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!filtradas.length && (
            <EstadoVazio
              titulo="Nenhuma presença encontrada"
              texto="Altere os filtros para visualizar outros registros."
            />
          )}
        </>
      )}
    </section>
  );
}

function montarDetalheReuniao(resultado: unknown, alternativa: Record<string, unknown>) {
  if (!resultado || typeof resultado !== "object") return alternativa;
  const detalhe = resultado as Record<string, unknown>;
  const item =
    detalhe.item && typeof detalhe.item === "object"
      ? (detalhe.item as Record<string, unknown>)
      : detalhe;
  return {
    ...item,
    documentos: Array.isArray(detalhe.documentos) ? detalhe.documentos : item.documentos,
    votacoes: Array.isArray(detalhe.votacoes) ? detalhe.votacoes : item.votacoes,
    presencas: Array.isArray(detalhe.presencas) ? detalhe.presencas : item.presencas,
    itens: Array.isArray(detalhe.itens) ? detalhe.itens : item.itens,
  };
}

function normalizarReuniao(registro: Record<string, unknown>): Reuniao {
  const lista = (chave: string) =>
    Array.isArray(registro[chave]) ? (registro[chave] as Record<string, unknown>[]) : [];
  const niveis = Array.isArray(registro.niveisEnsino)
    ? registro.niveisEnsino.filter((item): item is string => typeof item === "string")
    : obterTexto(registro, "nivelEnsino").split(",").filter(Boolean);
  return {
    versao: Number(registro.versao),
    salvo: registro,
    areaResponsavel: obterTexto(registro, "areaResponsavel") || "geral",
    id: (registro.id as Identificador) ?? crypto.randomUUID(),
    titulo: obterTexto(registro, "titulo"),
    slug: obterTexto(registro, "slug"),
    tipo: obterTexto(registro, "tipo") || "representantes",
    data: obterTexto(registro, "data"),
    horarioInicial: obterTexto(registro, "horarioInicial", "horario"),
    horarioFinal: obterTexto(registro, "horarioFinal"),
    local: obterTexto(registro, "local"),
    descricaoCurta: obterTexto(registro, "descricaoCurta"),
    responsaveis: obterTexto(registro, "responsaveis"),
    pauta: obterTexto(registro, "pauta"),
    pautaInterna: obterTexto(registro, "pautaInterna"),
    discussoes: obterTexto(registro, "discussoes", "assuntosDiscutidos"),
    resumo: obterTexto(registro, "resumo"),
    decisoes: obterTexto(registro, "decisoes"),
    propostas: obterTexto(registro, "propostas"),
    encaminhamentos: obterTexto(registro, "encaminhamentos"),
    ata: obterTexto(registro, "ata"),
    transcricao: obterTexto(registro, "transcricao"),
    observacoesPublicas: obterTexto(registro, "observacoesPublicas", "observacoes"),
    observacoesInternas: obterTexto(registro, "observacoesInternas"),
    situacao: obterTexto(registro, "situacao") || "agendada",
    turno: obterTexto(registro, "turno"),
    niveisEnsino: niveis,
    publicado: obterBooleano(registro, "publicado"),
    jaPublicado: obterBooleano(registro, "jaPublicado"),
    quantidadeParticipantesPublicada: obterBooleano(registro, "quantidadeParticipantesPublicada"),
    arquivado: obterBooleano(registro, "arquivado") || !obterBooleano(registro, "ativo", true),
    membrosGecepPresentes: lista("membrosGecepPresentes").map((item) => ({
      membroId: obterNumero(item, "membroId"),
      cargoChave: obterTexto(item, "cargoChave"),
      vaga: obterTexto(item, "vaga"),
      nome: obterTexto(item, "nome"),
      cargo: obterTexto(item, "cargo"),
      vagaNome: obterTexto(item, "vagaNome"),
      turno: obterTexto(item, "turno"),
    })),
    documentos: lista("documentos").map(normalizarDocumento),
    votacoes: lista("votacoes").map(normalizarVotacao),
    presencas: lista("presencas").map(normalizarPresenca),
    itens: lista("itens").map(normalizarItemReuniao),
    atualizadoEm: obterTexto(registro, "atualizadoEm") || undefined,
  };
}

function normalizarDocumento(item: Record<string, unknown>): DocumentoReuniao {
  return {
    jaPublicado: obterBooleano(item, "jaPublicado"),
    id: item.id as Identificador | undefined,
    titulo: obterTexto(item, "titulo"),
    tipo: obterTexto(item, "tipo"),
    descricao: obterTexto(item, "descricao"),
    arquivoUrl: obterTexto(item, "arquivoUrl", "url"),
    linkExterno: obterTexto(item, "linkExterno", "link"),
    data: obterTexto(item, "data", "dataDocumento"),
    ordem: obterNumero(item, "ordem"),
    publicado: obterBooleano(item, "publicado"),
  };
}
function normalizarVotacao(item: Record<string, unknown>): VotacaoReuniao {
  const opcoes = Array.isArray(item.opcoes) ? (item.opcoes as Record<string, unknown>[]) : [];
  return {
    jaPublicado: obterBooleano(item, "jaPublicado"),
    id: item.id as Identificador | undefined,
    titulo: obterTexto(item, "titulo"),
    pergunta: obterTexto(item, "pergunta", "proposta"),
    contexto: obterTexto(item, "contexto"),
    opcoes: opcoes.map((opcao, indice) => ({
      id: opcao.id as Identificador | undefined,
      texto: obterTexto(opcao, "texto", "nome"),
      quantidadeVotos: obterNumero(opcao, "quantidadeVotos"),
      ordem: obterNumero(opcao, "ordem") || indice + 1,
      ativo: obterBooleano(opcao, "ativo", true),
    })),
    abstencoes: obterNumero(item, "abstencoes"),
    resultado: obterTexto(item, "resultado"),
    decisaoFinal: obterTexto(item, "decisaoFinal"),
    observacaoPublica: obterTexto(item, "observacaoPublica", "observacao"),
    observacaoInterna: obterTexto(item, "observacaoInterna"),
    ordem: obterNumero(item, "ordem"),
    publicado: obterBooleano(item, "publicado", true),
  };
}
function normalizarPresenca(item: Record<string, unknown>): PresencaReuniao {
  return {
    jaPublicado: obterBooleano(item, "jaPublicado"),
    id: (item.id as Identificador) ?? crypto.randomUUID(),
    nome: obterTexto(item, "nomePreservado", "nome"),
    turma: obterTexto(item, "turmaPreservada", "turma"),
    turno: obterTexto(item, "turnoPreservado", "turno"),
    nivelEnsino: obterTexto(item, "nivelEnsinoPreservado", "nivelEnsino"),
    serie: obterTexto(item, "seriePreservada", "serie", "anoSerie"),
    funcao: obterTexto(item, "funcaoPreservada", "funcao"),
    situacao: obterTexto(item, "situacao") || "nao_informada",
    observacaoPublica: obterTexto(item, "observacaoPublica", "observacao"),
    observacaoInterna: obterTexto(item, "observacaoInterna"),
    publicado: obterBooleano(item, "publicado"),
  };
}
function normalizarItemReuniao(item: Record<string, unknown>): ItemReuniao {
  return {
    jaPublicado: obterBooleano(item, "jaPublicado"),
    id: item.id as Identificador | undefined,
    tipo: obterTexto(item, "tipo") || "item",
    titulo: obterTexto(item, "titulo"),
    conteudo: obterTexto(item, "conteudo", "descricao"),
    responsaveis: obterTexto(item, "responsaveis"),
    prazo: obterTexto(item, "prazo"),
    ordem: obterNumero(item, "ordem"),
    publicado: obterBooleano(item, "publicado"),
    ativo: obterBooleano(item, "ativo", true),
  };
}
