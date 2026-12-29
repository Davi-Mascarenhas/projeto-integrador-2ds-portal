"use client";

// mantém as edições separadas pelo ano local
import { anoDoPortal, anoEmDiante, arquivadoNoPainel } from "../conteudo/periodos";

// explica as opções de marcar sem alterar seu funcionamento
import CheckboxComAjuda, { descricaoCheckbox } from "./CheckboxComAjuda";

// permite reutilizar arquivos já enviados ao painel
import EscolherArquivo from "./BibliotecaArquivos";
import ArquivoPublicacao from "./ArquivoPublicacao";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import { confirmarNoPainel, confirmarPublicacao } from "./confirmacao-painel";

import ChaveInterativa, { type PosicaoChave } from "./ChaveInterativa";
import {
  esportesInterclasse,
  separarTurmas,
  normalizarNomeTurma,
  padraoTurmaInterclasse,
  placarObrigatorio,
} from "../eventos/interclasse-utilitarios";
import { ANO_MAXIMO, ANO_MINIMO } from "../eventos/validacao";
import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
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
  enviarArquivoPainel,
  houveConflito,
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
} from "./painel-eventos-comum";
import { depoisDoAviso, useErro } from "./AvisoErro";
import { ErroRequisicao, requisitar, textoDoErro } from "../lib/requisicao";

type Participante = {
  id?: Identificador;
  nome: string;
  nomeExibicao: string;
  apelido: string;
  posicaoInicial: number;
  ativo: boolean;
};
type Fase = {
  id: Identificador;
  nome: string;
  ordem: number;
  tipo: string;
  quantidadeJogos: number;
  publicado: boolean;
  ativo: boolean;
};
type Partida = {
  versao: number;
  id: Identificador;
  faseId: Identificador;
  rodada: string;
  ordem: number;
  participanteAId: Identificador | null;
  participanteBId: Identificador | null;
  participanteANome: string;
  participanteBNome: string;
  placarA: number | null;
  placarB: number | null;
  vencedorId: Identificador | null;
  vencedorNome: string;
  formaVitoria: string;
  data: string;
  horario: string;
  local: string;
  situacao: string;
  placarPublicado: boolean;
  resumo: string;
  destaques: string;
  observacoesPublicas: string;
  observacoesInternas: string;
  proximaPartidaId: Identificador | null;
  proximaPosicao: "" | "a" | "b";
  publicado: boolean;
};
type Campeonato = {
  id: Identificador;
  slug: string;
  nome: string;
  edicao: string;
  ano: number | null;
  modalidade: string;
  categoria: string;
  turno: string;
  descricao: string;
  premiacao: string;
  regulamento: string;
  organizacao: string;
  locais: string;
  observacoesPublicas: string;
  observacoesInternas: string;
  formato: string;
  situacao: string;
  faseAtual: string;
  dataInicial: string;
  dataFinal: string;
  imagemCapaUrl: string;
  chavePublicada: boolean;
  publicado: boolean;
  jaPublicado?: boolean;
  ativo: boolean;
  diferencaMaximaAnos: number | null;
  campeaoNome: string;
  atualizadoEm?: string;
};
type DocumentoCampeonato = {
  id?: Identificador;
  jaPublicado?: boolean;
  titulo: string;
  tipo: string;
  descricao: string;
  arquivoUrl: string;
  linkExterno: string;
  ordem: number;
  publicado: boolean;
  ativo: boolean;
};
type AtualizacaoCampeonato = {
  id?: Identificador;
  jaPublicado?: boolean;
  titulo: string;
  texto: string;
  data: string;
  ordem: number;
  publicado?: boolean;
  ativo?: boolean;
  atualizadoEm?: string;
};
type FormularioAtualizacao = Omit<AtualizacaoCampeonato, "atualizadoEm" | "publicado"> & {
  publicacao: "manter" | "publicar" | "ocultar";
};
type DetalhesCampeonato = {
  item: Campeonato;
  participantes: Participante[];
  fases: Fase[];
  partidas: Partida[];
  documentos: DocumentoCampeonato[];
  atualizacoes: AtualizacaoCampeonato[];
};
type FormularioCampeonato = Omit<Campeonato, "id" | "atualizadoEm" | "campeaoNome">;
type FormularioFase = Omit<Fase, "id"> & { id?: Identificador };
type FormularioPartida = Omit<
  Partida,
  | "id"
  | "versao"
  | "participanteANome"
  | "participanteBNome"
  | "vencedorNome"
  | "placarA"
  | "placarB"
  | "vencedorId"
  | "formaVitoria"
  | "situacao"
  | "placarPublicado"
  | "resumo"
  | "destaques"
>;
type ResultadoPartida = {
  faseId: string;
  rodada: string;
  ordem: number;
  participanteAId: string;
  participanteBId: string;
  placarA: string;
  placarB: string;
  vencedorId: string;
  formaVitoria: string;
  situacao: string;
  placarPublicado: boolean;
  data: string;
  horario: string;
  local: string;
  proximaPartidaId: string;
  proximaPosicao: "" | "a" | "b";
  publicado: boolean;
  resumo: string;
  destaques: string;
  observacoesPublicas: string;
  observacoesInternas: string;
  motivo: string;
};

// a tela só troca a forma que ela mesma preencheu
const formaAutomatica = (forma: string) => ["", "Placar", "Desempate"].includes(forma.trim());

// a segunda turma desfaz a folga
const formaComTurmas = (forma: string, turmaA: string, turmaB: string) =>
  forma === "bye" && turmaA && turmaB ? "" : forma;

// compara o resultado da tela com o que já está salvo no jogo
function mesmoResultado(jogo: Partida, resultado: ResultadoPartida) {
  return (
    [
      "participanteAId",
      "participanteBId",
      "placarA",
      "placarB",
      "vencedorId",
      "formaVitoria",
      "situacao",
    ] as const
  ).every((campo) => String(jogo[campo] ?? "") === String(resultado[campo]));
}

const formularioVazio: FormularioCampeonato = {
  slug: "",
  nome: "",
  edicao: "",
  ano: anoDoPortal(),
  modalidade: "",
  categoria: "",
  turno: "",
  descricao: "",
  premiacao: "",
  regulamento: "",
  organizacao: "",
  locais: "",
  observacoesPublicas: "",
  observacoesInternas: "",
  formato: "mata_mata",
  situacao: "proximo",
  faseAtual: "",
  dataInicial: "",
  dataFinal: "",
  imagemCapaUrl: "",
  chavePublicada: true,
  publicado: false,
  ativo: true,
  diferencaMaximaAnos: null,
};
const faseVazia: FormularioFase = {
  nome: "",
  ordem: 1,
  tipo: "eliminatoria",
  quantidadeJogos: 1,
  publicado: false,
  ativo: true,
};
const documentoVazio: DocumentoCampeonato = {
  titulo: "",
  tipo: "regulamento",
  descricao: "",
  arquivoUrl: "",
  linkExterno: "",
  ordem: 0,
  publicado: false,
  ativo: true,
};
const atualizacaoVazia: FormularioAtualizacao = {
  titulo: "",
  texto: "",
  data: "",
  ordem: 0,
  publicacao: "ocultar",
  ativo: true,
};
// mostra apenas os formatos que já podem ser usados no painel
const formatos = [
  ["mata_mata", "Mata-mata simples"],
  ["personalizada", "Chave personalizada"],
] as const;
const situacoes = [
  ["proximo", "Próximo"],
  ["em_andamento", "Em andamento"],
  ["encerrado", "Encerrado"],
  ["adiado", "Adiado"],
  ["cancelado", "Cancelado"],
] as const;
const nomesEtapas = ["Campeonato", "Turmas", "Chaves e jogos", "Revisar e publicar"];

// só a edição de um ano que já passou vai para o arquivo
const campeonatoArquivado = (item: Campeonato) => !item.ativo || arquivadoNoPainel(item.ano);

export default function PainelInterclasses({
  aoMudarEstadoSujo,
}: { aoMudarEstadoSujo?: AoMudarEstadoSujo } = {}) {
  const [itens, setItens] = useState<Campeonato[]>([]);
  const [formulario, setFormulario] = useState<FormularioCampeonato | null>(null);
  const [detalhes, setDetalhes] = useState<DetalhesCampeonato | null>(null);
  const [idEditando, setIdEditando] = useState<Identificador | null>(null);
  const [etapa, setEtapa] = useState(0);
  const [etapaLiberada, setEtapaLiberada] = useState(0);
  const editorEtapas = useRef<HTMLDivElement>(null);
  // separa a atualização dos jogos da criação do campeonato
  const [atualizandoJogos, setAtualizandoJogos] = useState(false);
  const mostrarResultado = useResultadoPublicacao();
  const [participantesLocais, setParticipantesLocais] = useState<Participante[]>([]);
  // mantém as turmas digitadas mesmo quando a pessoa muda de etapa
  const [textoTurmas, setTextoTurmas] = useState("");
  const [novoParticipante, setNovoParticipante] = useState<Participante>({
    nome: "",
    nomeExibicao: "",
    apelido: "",
    posicaoInicial: 1,
    ativo: true,
  });
  const [fase, setFase] = useState<FormularioFase | null>(null);
  const [partida, setPartida] = useState<FormularioPartida | null>(null);
  const [conflito, setConflito] = useState(false);
  const [partidaResultado, setPartidaResultado] = useState<Partida | null>(null);
  const [resultado, setResultado] = useState<ResultadoPartida | null>(null);
  const [documento, setDocumento] = useState<DocumentoCampeonato | null>(null);
  const [atualizacao, setAtualizacao] = useState<FormularioAtualizacao | null>(null);
  const [campeaoSelecionado, setCampeaoSelecionado] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [enviando, setEnviando] = useState<"capa" | "documento" | "">("");
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [alterouCadastro, setMudou] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtroSituacao, setFiltroSituacao] = useState("");
  const [filtroModalidade, setFiltroModalidade] = useState("");
  const [filtroAno, setFiltroAno] = useState(anoEmDiante);
  // começa mostrando apenas as edições ativas
  const [filtroArquivo, setFiltroArquivo] = useState("ativos");

  const turmaPendente = Boolean(
    textoTurmas.trim() ||
      novoParticipante.nome.trim() ||
      novoParticipante.nomeExibicao.trim() ||
      novoParticipante.apelido.trim(),
  );
  const mudou = alterouCadastro || turmaPendente;
  useAvisoMudancas(mudou, aoMudarEstadoSujo);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const itens = await requisitarTodasPaginasPainel<Record<string, unknown>>(
        "/api/interclasses?todos=1",
        ["campeonatos", "interclasses"],
      );
      setItens(itens.map(normalizarCampeonato));
      setErroLista("");
    } catch (falha) {
      setErroLista(textoDoErro(falha, "Não foi possível carregar os campeonatos."));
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
          anoDoPortal(),
          ...itens.map((item) => item.ano).filter((ano): ano is number => ano !== null),
        ]),
      ).sort((a, b) => b - a),
    [itens],
  );
  const modalidades = useMemo(
    () => Array.from(new Set(itens.map((item) => item.modalidade).filter(Boolean))).sort(),
    [itens],
  );
  const temProximoAno = anos[0] > anoDoPortal();
  const filtrados = useMemo(() => {
    const termo = normalizarBusca(busca);
    return itens.filter(
      (item) =>
        (filtroArquivo === "todos" ||
          campeonatoArquivado(item) === (filtroArquivo === "arquivados")) &&
        (!termo ||
          normalizarBusca(
            `${item.nome} ${item.edicao} ${item.modalidade} ${item.categoria}`,
          ).includes(termo)) &&
        (!filtroSituacao || item.situacao === filtroSituacao) &&
        (!filtroModalidade || item.modalidade === filtroModalidade) &&
        (!filtroAno ||
          (filtroAno === anoEmDiante
            ? Number(item.ano) >= anoDoPortal()
            : String(item.ano) === filtroAno)),
    );
  }, [busca, filtroAno, filtroModalidade, filtroSituacao, filtroArquivo, itens]);
  const participantes = idEditando === null ? participantesLocais : (detalhes?.participantes ?? []);

  function mudar<K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) {
    setFormulario((atual) => (atual ? { ...atual, [chave]: valor } : atual));
    setMudou(true);
    setSucesso("");
  }

  async function enviarCapa(arquivo?: File) {
    if (!arquivo || !formulario) return;
    if (
      formulario.imagemCapaUrl &&
      !(await confirmarNoPainel(
        "Substituir a imagem de capa?",
        "A capa será trocada ao salvar o campeonato.",
        "Substituir",
        "Cancelar",
      ))
    )
      return;
    setEnviando("capa");
    setErro("");
    setSucesso("");
    try {
      const resultado = await enviarArquivoPainel(arquivo, "privada");
      mudar("imagemCapaUrl", resultado.url);
      setSucesso("Imagem enviada como privada. Salve o campeonato para associá-la ao registro.");
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar a imagem de capa."));
    } finally {
      setEnviando("");
    }
  }

  async function enviarDocumento(arquivo?: File) {
    if (!arquivo || !documento) return;
    setEnviando("documento");
    setErro("");
    setSucesso("");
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
        "Arquivo enviado como privado. O servidor definirá a visibilidade depois que o documento for salvo.",
      );
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar o documento."));
    } finally {
      setEnviando("");
    }
  }

  async function definirDocumento(valor: DocumentoCampeonato | null) {
    if (valor !== null && documento === null && mudou) {
      setErro("Salve primeiro as alterações do campeonato antes de abrir um documento.");
      return;
    }
    if (valor === null && documento && mudou && !(await confirmarSaida(true))) return;
    setDocumento(valor);
    setMudou(Boolean(valor && documento));
  }

  async function definirAtualizacao(valor: FormularioAtualizacao | null) {
    if (valor !== null && atualizacao === null && mudou) {
      setErro("Salve primeiro as alterações do campeonato antes de abrir uma atualização.");
      return;
    }
    if (valor === null && atualizacao && mudou && !(await confirmarSaida(true))) return;
    setAtualizacao(valor);
    setMudou(Boolean(valor && atualizacao));
  }

  const campeonatoPublico = Boolean(detalhes?.item.publicado && detalhes.item.ativo);
  const chavePublica = campeonatoPublico && Boolean(detalhes?.item.chavePublicada);
  function fasePublica(id: Identificador) {
    return (
      chavePublica &&
      detalhes?.fases.some((fase) => String(fase.id) === String(id) && fase.ativo && fase.publicado)
    );
  }

  async function salvarDocumento(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!documento || idEditando === null) return;
    if (!documento.arquivoUrl && !documento.linkExterno) {
      setErro("Envie um arquivo ou informe um link autorizado.");
      return;
    }
    const vaiPublicar = campeonatoPublico && documento.publicado && documento.ativo;
    if (vaiPublicar && !(await confirmarPublicacao(documento.titulo))) return;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      const editando = documento.id !== undefined;
      await requisitar("/api/interclasses", {
        method: editando ? "PUT" : "POST",
        ...corpoJson({
          entidade: "documentos",
          campeonatoId: idEditando,
          ...(editando ? { id: documento.id } : {}),
          dados: documento,
        }),
      });
      setDocumento(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(documento.titulo);
      else
        setSucesso(
          documento.publicado
            ? "Documento salvo e autorizado para publicação."
            : "Documento salvo como privado.",
        );
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar o documento."));
    } finally {
      setSalvando(false);
    }
  }

  async function removerDocumento(item: DocumentoCampeonato) {
    const acao = item.jaPublicado ? "arquivar" : "excluir";
    const botao = item.jaPublicado ? "Arquivar" : "Excluir rascunho";
    if (
      item.id === undefined ||
      !(await confirmarNoPainel(`${botao}?`, `“${item.titulo}”`, botao, "Cancelar"))
    )
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar(
        `/api/interclasses?entidade=documentos&id=${encodeURIComponent(String(item.id))}&acao=${acao}`,
        { method: "DELETE" },
      );
      setSucesso(item.jaPublicado ? "Registro arquivado." : "Rascunho excluído.");
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o registro."));
    } finally {
      setSalvando(false);
    }
  }

  async function salvarAtualizacao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!atualizacao || idEditando === null) return;
    if (!atualizacao.titulo.trim()) {
      setErro("Informe o título da atualização.");
      return;
    }
    const vaiPublicar =
      campeonatoPublico &&
      atualizacao.ativo !== false &&
      (atualizacao.publicacao === "publicar" ||
        (atualizacao.publicacao === "manter" &&
          detalhes?.atualizacoes.find((item) => item.id === atualizacao.id)?.publicado));
    if (vaiPublicar && !(await confirmarPublicacao(atualizacao.titulo))) return;
    const {
      publicacao,
      id,
      atualizadoEm: _atualizadoEm,
      ...campos
    } = atualizacao as FormularioAtualizacao & { atualizadoEm?: string };
    void _atualizadoEm;
    const dados = {
      ...campos,
      ...(publicacao === "manter" ? {} : { publicado: publicacao === "publicar" }),
    };
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      const editando = id !== undefined;
      await requisitar("/api/interclasses", {
        method: editando ? "PUT" : "POST",
        ...corpoJson({
          entidade: "atualizacoes",
          campeonatoId: idEditando,
          ...(editando ? { id } : {}),
          dados,
        }),
      });
      setAtualizacao(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(atualizacao.titulo);
      else
        setSucesso(
          publicacao === "publicar"
            ? "Atualização salva para quando o campeonato estiver público."
            : publicacao === "ocultar"
              ? "Atualização salva como rascunho."
              : "Atualização salva sem alterar a visibilidade atual.",
        );
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar a atualização."));
    } finally {
      setSalvando(false);
    }
  }

  async function removerAtualizacao(item: AtualizacaoCampeonato) {
    const acao = item.jaPublicado ? "arquivar" : "excluir";
    const botao = item.jaPublicado ? "Arquivar" : "Excluir rascunho";
    if (
      item.id === undefined ||
      !(await confirmarNoPainel(`${botao}?`, `“${item.titulo}”`, botao, "Cancelar"))
    )
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar(
        `/api/interclasses?entidade=atualizacoes&id=${encodeURIComponent(String(item.id))}&acao=${acao}`,
        { method: "DELETE" },
      );
      setSucesso(item.jaPublicado ? "Registro arquivado." : "Rascunho excluído.");
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o registro."));
    } finally {
      setSalvando(false);
    }
  }

  async function novo() {
    if (!(await confirmarSaida(mudou))) return;
    setAtualizandoJogos(false);
    setFormulario({ ...formularioVazio, ano: anoDoPortal() });
    setIdEditando(null);
    setDetalhes(null);
    setParticipantesLocais([]);
    setTextoTurmas("");
    setNovoParticipante({
      nome: "",
      nomeExibicao: "",
      apelido: "",
      posicaoInicial: 1,
      ativo: true,
    });
    setDocumento(null);
    setAtualizacao(null);
    setEtapa(0);
    setEtapaLiberada(0);
    setMudou(false);
    setErro("");
    setSucesso("");
  }

  async function carregarDetalhes(id: Identificador) {
    const resposta = await requisitar<Record<string, unknown>>(
      `/api/interclasses/${encodeURIComponent(String(id))}?todos=1`,
    );
    return normalizarDetalhes(resposta);
  }

  async function editar(item: Campeonato, etapaInicial = 0, atualizarJogos = false) {
    if (!(await confirmarSaida(mudou))) return;
    setCarregando(true);
    setErro("");
    try {
      const completo = await carregarDetalhes(item.id);
      const { id: _id, campeaoNome: _campeao, atualizadoEm: _atualizado, ...dados } = completo.item;
      void _id;
      void _campeao;
      void _atualizado;
      // abre a mesma chave em um menu próprio para resultados
      setAtualizandoJogos(atualizarJogos);
      setFase(null);
      setPartida(null);
      setResultado(null);
      setPartidaResultado(null);
      setSucesso("");
      setTextoTurmas("");
      setNovoParticipante({
        nome: "",
        nomeExibicao: "",
        apelido: "",
        posicaoInicial: 1,
        ativo: true,
      });
      // retoma um rascunho sem liberar etapas cujos dados ainda não existem
      const liberada =
        !dados.nome.trim() || !dados.modalidade.trim()
          ? 0
          : completo.participantes.filter((participante) => participante.ativo).length < 2
            ? 1
            : completo.fases.length || completo.partidas.length
              ? 3
              : 2;
      setFormulario(dados);
      setDetalhes(completo);
      setIdEditando(item.id);
      setDocumento(null);
      setAtualizacao(null);
      setEtapa(Math.min(etapaInicial, liberada));
      setEtapaLiberada(liberada);
      setMudou(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível abrir o campeonato."));
    } finally {
      setCarregando(false);
    }
  }

  async function atualizarDetalhes() {
    if (idEditando === null) return null;
    const completo = await carregarDetalhes(idEditando).catch(() => null);
    if (completo) setDetalhes(completo);
    else
      setErro(
        "A alteração foi salva, mas não foi possível atualizar a tela. Reabra o campeonato para conferir.",
      );
    return completo;
  }

  // fecha os editores depois que os dados já foram salvos
  function voltarVisaoGeral() {
    setTextoTurmas("");
    setNovoParticipante({
      nome: "",
      nomeExibicao: "",
      apelido: "",
      posicaoInicial: 1,
      ativo: true,
    });
    setFormulario(null);
    setDetalhes(null);
    setIdEditando(null);
    setMudou(false);
    setFase(null);
    setPartida(null);
    setPartidaResultado(null);
    setResultado(null);
    setDocumento(null);
    setAtualizacao(null);
    setAtualizandoJogos(false);
    setBusca("");
    setFiltroSituacao("");
    setFiltroModalidade("");
    setFiltroAno("");
    setFiltroArquivo("ativos");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function fechar() {
    if (salvando || !(await confirmarSaida(mudou))) return;
    voltarVisaoGeral();
  }

  async function salvarCampeonato(
    publicar = false,
    gerandoChave = false,
    publicacao?: boolean,
  ): Promise<Identificador | null> {
    if (!formulario) return null;
    if (turmaPendente) {
      setErro(
        "Há turmas digitadas que ainda não foram adicionadas. Adicione as turmas ou limpe esses campos antes de salvar.",
      );
      setEtapa(1);
      return null;
    }
    if (!formulario.nome.trim() || !formulario.modalidade.trim()) {
      setErro("Informe o nome e a modalidade antes de salvar.");
      setEtapa(0);
      return null;
    }
    if (publicar && formulario.chavePublicada && !detalhes?.partidas.length) {
      setErro("Gere a chave antes de publicar os confrontos.");
      setEtapa(1);
      return null;
    }
    if (participantes.some((item) => !item.nome.trim())) {
      setErro("Revise os participantes sem nome.");
      setEtapa(1);
      return null;
    }
    const atualizaCadastroPublico = gerandoChave && campeonatoPublico && mudou;
    if ((publicar || atualizaCadastroPublico) && !(await confirmarPublicacao(formulario.nome)))
      return null;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      const dados = {
        ...formulario,
        chavePublicada: gerandoChave
          ? (detalhes?.item.chavePublicada ?? false)
          : formulario.chavePublicada,
        slug: formulario.slug || criarSlug(formulario.nome),
        publicado: publicacao ?? (publicar ? true : (detalhes?.item.publicado ?? false)),
        ...(publicar ? { ativo: true } : {}),
        participantes:
          idEditando === null
            ? participantesLocais.map(({ id: _id, ...item }) => {
                void _id;
                return item;
              })
            : undefined,
      };
      const { item } = await requisitar<{ item: Campeonato }>("/api/interclasses", {
        method: idEditando === null ? "POST" : "PUT",
        ...corpoJson(idEditando === null ? { dados } : { id: idEditando, dados }),
      });
      if (!item?.id || (publicar && !item.publicado))
        throw new ErroRequisicao(
          "O servidor não confirmou a gravação do campeonato.",
          0,
          "resposta",
        );
      const novoId = item.id;
      setMudou(false);
      setSucesso(
        dados.publicado
          ? "Campeonato salvo e publicado com sucesso."
          : "Rascunho do campeonato salvo.",
      );
      // ao concluir a edição basta recarregar a lista que vai aparecer
      if (publicacao !== undefined) {
        void carregar();
        return novoId;
      }
      if (atualizaCadastroPublico && item.publicado)
        mostrarResultado({
          titulo: "Campeonato atualizado",
          mensagem:
            "Os dados do campeonato já estão no portal. Confira a nova chave antes de publicá-la.",
        });
      await carregar();
      if (idEditando === null) {
        const completo = await carregarDetalhes(novoId).catch(() => null);
        if (!completo) {
          // sai do editor para o mesmo campeonato não ser criado de novo
          voltarVisaoGeral();
          setSucesso("");
          setErro(
            "O campeonato foi salvo, mas não foi possível abrir a próxima etapa. Abra o cadastro pela lista para continuar.",
          );
          return null;
        }
        setIdEditando(novoId);
        setDetalhes(completo);
        const {
          id: _id,
          campeaoNome: _campeao,
          atualizadoEm: _atualizado,
          ...salvo
        } = completo.item;
        void _id;
        void _campeao;
        void _atualizado;
        setFormulario(salvo);
      } else if (idEditando !== null) {
        await atualizarDetalhes();
        setFormulario((atual) => (atual ? { ...atual, publicado: dados.publicado } : atual));
      }
      return novoId;
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar o campeonato."));
      return null;
    } finally {
      setSalvando(false);
    }
  }

  // confirma a gravação e devolve a pessoa para a lista
  async function salvarEVoltar(publicar: boolean) {
    const jaPublicado = Boolean(detalhes?.item.jaPublicado || detalhes?.item.publicado);
    if (
      !publicar &&
      detalhes?.item.publicado &&
      !(await confirmarNoPainel(
        "Tirar do público?",
        "A edição ficará guardada no painel com seus jogos e resultados.",
        "Tirar do público",
        "Cancelar",
      ))
    )
      return;
    if ((await salvarCampeonato(publicar, false, publicar)) === null) return;
    voltarVisaoGeral();
    setSucesso("");
    mostrarResultado({
      tipo: publicar ? "publicado" : jaPublicado ? "atualizado" : "rascunho",
      titulo: publicar
        ? "Interclasse publicado!"
        : jaPublicado
          ? "Alterações salvas"
          : "Rascunho salvo!",
      mensagem: publicar
        ? "O interclasse está disponível no portal."
        : jaPublicado
          ? "A edição está fora do público e continua disponível no painel."
          : "Você pode continuar a edição quando quiser.",
    });
  }

  // mantém o histórico de edições que já foram publicadas
  async function removerEdicao(item: Campeonato) {
    const arquivar = item.jaPublicado || item.publicado;
    const acao = arquivar ? "arquivar" : "excluir";
    const botao = arquivar ? "Arquivar" : "Excluir rascunho";
    const mensagem = arquivar
      ? "Jogos, participantes e resultados estarão disponíveis no painel."
      : "A exclusão do rascunho é definitiva.";
    if (!(await confirmarNoPainel(`${botao}?`, `“${item.nome}”. ${mensagem}`, botao, "Cancelar")))
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar(`/api/interclasses?id=${encodeURIComponent(String(item.id))}&acao=${acao}`, {
        method: "DELETE",
      });
      setSucesso(arquivar ? "Campeonato arquivado." : "Rascunho excluído.");
      await carregar();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o campeonato."));
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarParticipante(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (salvando || !novoParticipante.nome.trim()) return;
    if (await adicionarTurmas([novoParticipante])) {
      setNovoParticipante({
        nome: "",
        nomeExibicao: "",
        apelido: "",
        posicaoInicial: participantes.length + 2,
        ativo: true,
      });
    }
  }

  async function removerParticipante(item: Participante, indice: number) {
    const aviso = `A turma “${item.nomeExibicao || item.nome}” sairá da chave. Jogos já preenchidos poderão precisar de revisão.`;
    const lista = `Participantes de ${detalhes?.item.nome}`;
    const confirmou = campeonatoPublico
      ? await confirmarPublicacao(lista, { detalhe: aviso })
      : await confirmarNoPainel("Remover participante?", aviso, "Remover", "Cancelar");
    if (!confirmou) return;
    if (idEditando === null) {
      setParticipantesLocais((atuais) => atuais.filter((_, i) => i !== indice));
      setMudou(true);
      return;
    }
    if (!item.id) return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({
          entidade: "participantes",
          campeonatoId: idEditando,
          id: item.id,
          dados: { ativo: false },
          confirmar: true,
        }),
      });
      setSucesso("Participante retirado desta edição. O histórico foi preservado.");
      if (campeonatoPublico) mostrarResultado(lista);
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o participante."));
    } finally {
      setSalvando(false);
    }
  }

  async function renomearParticipante(item: Participante, indice: number) {
    const atual = item.nomeExibicao || item.nome;
    const nomeExibicao = window.prompt("Nome que deve aparecer na chave:", atual)?.trim();
    if (!nomeExibicao || nomeExibicao === atual) return;
    if (
      participantes.some(
        (outro, outroIndice) =>
          outroIndice !== indice &&
          normalizarBusca(outro.nomeExibicao || outro.nome) === normalizarBusca(nomeExibicao),
      )
    ) {
      setErro("Já existe outro participante com esse nome de exibição.");
      return;
    }
    if (idEditando === null) {
      setParticipantesLocais((atuais) =>
        atuais.map((registro, i) => (i === indice ? { ...registro, nomeExibicao } : registro)),
      );
      setMudou(true);
      return;
    }
    if (!item.id) return;
    const lista = `Participantes de ${detalhes?.item.nome}`;
    if (
      campeonatoPublico &&
      !(await confirmarPublicacao(lista, {
        detalhe: `O nome exibido passará de “${atual}” para “${nomeExibicao}”.`,
      }))
    )
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({
          entidade: "participantes",
          campeonatoId: idEditando,
          id: item.id,
          dados: { nomeExibicao },
        }),
      });
      setSucesso("Nome de exibição atualizado.");
      if (campeonatoPublico) mostrarResultado(lista);
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível renomear o participante."));
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarTurmas(recebidas: Participante[]): Promise<boolean> {
    if (salvando) return false;
    if (!recebidas.length || recebidas.length + participantes.length > 128) {
      setErro("Informe turmas para adicionar. O limite é 128 por campeonato.");
      return false;
    }
    const ultimaPosicao = Math.max(0, ...participantes.map((item) => item.posicaoInicial));
    const turmas = recebidas.map((item, indice) => ({
      nome: normalizarNomeTurma(item.nome),
      nomeExibicao: item.nomeExibicao.trim(),
      apelido: item.apelido.trim(),
      posicaoInicial: ultimaPosicao + indice + 1,
      ativo: true,
    }));
    if (turmas.some((item) => !padraoTurmaInterclasse.test(item.nome))) {
      setErro("Use a série (6 a 9 ou 1 a 3) seguida de 1 a 3 letras, como 6A, 1J ou 2DS.");
      return false;
    }
    const nomes = turmas.map((item) => normalizarBusca(item.nome));
    const exibidos = turmas.map((item) => normalizarBusca(item.nomeExibicao || item.nome));
    if (
      new Set(nomes).size !== nomes.length ||
      new Set(exibidos).size !== exibidos.length ||
      participantes.some(
        (item) =>
          nomes.includes(normalizarBusca(item.nome)) ||
          exibidos.includes(normalizarBusca(item.nomeExibicao || item.nome)),
      )
    ) {
      setErro("Há turmas repetidas na lista ou já cadastradas. Revise os nomes.");
      return false;
    }
    setErro("");
    setSucesso("");
    const mensagem = `${turmas.length} ${turmas.length === 1 ? "turma adicionada" : "turmas adicionadas"} à lista de participantes.`;
    if (idEditando === null) {
      setParticipantesLocais((atuais) => [...atuais, ...turmas]);
      setMudou(true);
      setSucesso(mensagem);
      return true;
    }
    const lista = `Participantes de ${detalhes?.item.nome}`;
    if (
      campeonatoPublico &&
      !(await confirmarPublicacao(lista, {
        detalhe: `Turmas selecionadas: ${turmas.map((item) => item.nomeExibicao || item.nome).join(", ")}.`,
      }))
    )
      return false;
    setSalvando(true);
    try {
      const resposta = await requisitar<Record<string, unknown>>("/api/interclasses", {
        method: "POST",
        ...corpoJson({ acao: "adicionar_turmas", id: idEditando, turmas }),
        precisa: "item",
      });
      setDetalhes(normalizarDetalhes(resposta));
      setSucesso(`${mensagem} Gere a chave para incluir todas nos confrontos.`);
      if (campeonatoPublico) mostrarResultado(lista);
      return true;
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível adicionar as turmas."));
      return false;
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarLote(nomes: string[]): Promise<boolean> {
    return adicionarTurmas(
      nomes.map((nome) => ({
        nome,
        nomeExibicao: "",
        apelido: "",
        posicaoInicial: 0,
        ativo: true,
      })),
    );
  }

  async function trocarTurmas(origem: PosicaoChave, destino: PosicaoChave) {
    if (idEditando === null || salvando) return;
    if (resultado || partida || fase) {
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
      const resposta = await requisitar<Record<string, unknown>>("/api/interclasses", {
        method: "PUT",
        ...corpoJson({ acao: "trocar_turmas", id: idEditando, origem, destino }),
        precisa: "item",
      });
      setDetalhes(normalizarDetalhes(resposta));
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
      const resposta = await requisitar<Record<string, unknown>>("/api/interclasses", {
        method: "PUT",
        ...corpoJson({ acao: "gerar_chave", id, confirmar: substituir }),
        precisa: "item",
      });
      const completo = normalizarDetalhes(resposta);
      setDetalhes(completo);
      setFormulario((atual) =>
        atual ? { ...atual, chavePublicada: true, faseAtual: completo.item.faseAtual } : atual,
      );
      setSucesso(
        "Chave gerada. Arraste as turmas para ajustar os confrontos e toque em um jogo para editar os detalhes.",
      );
      setEtapaLiberada((atual) => Math.max(2, atual));
      setEtapa(2);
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
    setResultado({
      faseId: String(jogo.faseId),
      rodada: jogo.rodada,
      ordem: jogo.ordem,
      participanteAId: jogo.participanteAId === null ? "" : String(jogo.participanteAId),
      participanteBId: jogo.participanteBId === null ? "" : String(jogo.participanteBId),
      placarA: jogo.placarA === null ? "" : String(jogo.placarA),
      placarB: jogo.placarB === null ? "" : String(jogo.placarB),
      vencedorId: jogo.vencedorId === null ? "" : String(jogo.vencedorId),
      formaVitoria: jogo.formaVitoria,
      situacao: jogo.situacao,
      placarPublicado: jogo.placarPublicado,
      data: jogo.data,
      horario: jogo.horario,
      local: jogo.local,
      proximaPartidaId: jogo.proximaPartidaId === null ? "" : String(jogo.proximaPartidaId),
      proximaPosicao: jogo.proximaPosicao,
      publicado: jogo.publicado,
      resumo: jogo.resumo,
      destaques: jogo.destaques,
      observacoesPublicas: jogo.observacoesPublicas,
      observacoesInternas: jogo.observacoesInternas,
      motivo: "",
    });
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
    if (
      resultado.participanteAId &&
      resultado.participanteBId &&
      resultado.participanteAId === resultado.participanteBId
    ) {
      setErro("Uma equipe não pode jogar contra ela mesma.");
      return;
    }
    if (!resultado.faseId) {
      setErro("Escolha a fase da partida.");
      return;
    }
    if (resultado.proximaPartidaId === String(partidaResultado.id)) {
      setErro("Uma partida não pode encaminhar o vencedor para ela mesma.");
      return;
    }
    if (resultado.proximaPartidaId && !resultado.proximaPosicao) {
      setErro("Escolha a posição do vencedor na próxima partida.");
      return;
    }
    const participantesValidos = [resultado.participanteAId, resultado.participanteBId].filter(
      Boolean,
    );
    // um resultado antigo sem mudança não impede a edição dos detalhes
    const resultadoMudou = !mesmoResultado(partidaResultado, resultado);
    if (
      resultadoMudou &&
      resultado.vencedorId &&
      !participantesValidos.includes(resultado.vencedorId)
    ) {
      setErro("O vencedor precisa ser um dos participantes deste jogo.");
      return;
    }
    // a folga mantém seu avanço automático ao editar os detalhes
    const folgaAutomatica = atualizandoJogos && partidaResultado.formaVitoria === "bye";
    const resultadoFinal =
      !folgaAutomatica && (resultado.situacao === "encerrada" || resultado.situacao === "wo");
    // permite mostrar o placar durante um jogo em andamento
    const podeTerPlacar =
      resultadoFinal || (atualizandoJogos && resultado.situacao === "em_andamento");
    if (
      resultadoMudou &&
      resultadoFinal &&
      resultado.situacao !== "wo" &&
      placarObrigatorio(formulario?.modalidade ?? "") &&
      (resultado.placarA === "" || resultado.placarB === "")
    ) {
      setErro("Informe os dois placares ou escolha vitória por W.O.");
      return;
    }
    if (resultadoMudou && resultadoFinal && !resultado.vencedorId) {
      setErro("Escolha o vencedor para concluir a partida.");
      return;
    }
    const corrigindo =
      !folgaAutomatica &&
      (partidaResultado.vencedorId !== null ||
        partidaResultado.placarA !== null ||
        partidaResultado.placarB !== null);
    if (corrigindo && !resultado.motivo.trim()) {
      setErro("Informe o motivo da correção para preservar o histórico.");
      return;
    }
    const empate =
      resultado.situacao === "encerrada" &&
      resultado.placarA !== "" &&
      Number(resultado.placarA) === Number(resultado.placarB);
    // escolher o vencedor de um empate já informa que houve desempate
    const formaVitoria =
      resultadoMudou && empate && formaAutomatica(resultado.formaVitoria)
        ? "Desempate"
        : resultado.formaVitoria;
    const edicao = { versao: partidaResultado.versao, original: partidaResultado };
    const nomeJogo = resultado.rodada || partidaResultado.rodada || "Jogo do interclasse";
    const vaiPublicar = resultado.publicado && fasePublica(resultado.faseId);
    if (!confirmarImpacto && vaiPublicar && !(await confirmarPublicacao(nomeJogo))) return;
    setSalvando(true);
    setConflito(false);
    setErro("");
    try {
      if (!atualizandoJogos && !resultadoFinal && !corrigindo) {
        await requisitar("/api/interclasses", {
          method: "PUT",
          ...corpoJson({
            entidade: "partidas",
            campeonatoId: idEditando,
            id: partidaResultado.id,
            ...edicao,
            dados: {
              faseId: resultado.faseId,
              participanteAId: resultado.participanteAId || null,
              participanteBId: resultado.participanteBId || null,
              rodada: resultado.rodada,
              ordem: resultado.ordem,
              data: resultado.data,
              horario: resultado.horario,
              local: resultado.local,
              situacao: resultado.situacao,
              placarPublicado: resultado.placarPublicado,
              resumo: resultado.resumo,
              destaques: resultado.destaques,
              observacoesPublicas: resultado.observacoesPublicas,
              observacoesInternas: resultado.observacoesInternas,
              proximaPartidaId: resultado.proximaPartidaId || null,
              proximaPosicao: resultado.proximaPartidaId ? resultado.proximaPosicao : "",
              publicado: resultado.publicado,
            },
          }),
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
            dados: {
              ...resultado,
              proximaPartidaId: resultado.proximaPartidaId || null,
              proximaPosicao: resultado.proximaPartidaId ? resultado.proximaPosicao : "",
              placarA: podeTerPlacar && resultado.placarA !== "" ? Number(resultado.placarA) : null,
              placarB: podeTerPlacar && resultado.placarB !== "" ? Number(resultado.placarB) : null,
              vencedorId:
                resultadoFinal && resultado.vencedorId ? Number(resultado.vencedorId) : null,
              formaVitoria: resultadoFinal ? formaVitoria : "",
            },
          }),
        });
      } catch (falha) {
        // a correção que muda outros jogos precisa ser confirmada
        const recebido =
          falha instanceof ErroRequisicao && falha.codigo === "servidor" ? falha : null;
        const dados = (recebido?.dados ?? {}) as {
          impacto?: {
            mensagem?: string;
            partidasAfetadas?: Array<{ fase?: string; resultadoPosteriorPreenchido?: boolean }>;
          };
          exigeConfirmacao?: boolean;
          mensagem?: string;
        };
        const exige = recebido?.status === 409 || dados.exigeConfirmacao || dados.impacto;
        if (!exige || confirmarImpacto || houveConflito(falha)) throw falha;
        const afetadas = dados.impacto?.partidasAfetadas
          ?.map(
            (item) =>
              `${item.fase || "Fase seguinte"}${item.resultadoPosteriorPreenchido ? " (já possui resultado)" : ""}`,
          )
          .join("\n");
        const confirmar = await confirmarNoPainel(
          "Revisar jogos seguintes?",
          `${dados.impacto?.mensagem || dados.mensagem || recebido?.message || "Esta correção afeta jogos posteriores."}${afetadas ? `\n\nJogos afetados:\n${afetadas}` : ""}`,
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
          corrigindo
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

  async function definirCampeao() {
    if (idEditando === null || !campeaoSelecionado) {
      setErro("Escolha o campeão antes de encerrar o campeonato.");
      return;
    }
    const nome =
      participantes.find((item) => String(item.id) === campeaoSelecionado)?.nomeExibicao ||
      participantes.find((item) => String(item.id) === campeaoSelecionado)?.nome ||
      "participante escolhido";
    const aviso = `“${nome}” será registrado como campeão e o campeonato será encerrado.`;
    const titulo = `Resultado de ${detalhes?.item.nome}`;
    const confirmou = campeonatoPublico
      ? await confirmarPublicacao(titulo, { detalhe: aviso })
      : await confirmarNoPainel("Encerrar campeonato?", aviso, "Registrar campeão", "Cancelar");
    if (!confirmou) return;
    setSalvando(true);
    setErro("");
    const enviar = (confirmarDiferente: boolean) =>
      requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({
          acao: "definir_campeao",
          id: idEditando,
          participanteId: Number(campeaoSelecionado),
          ...(confirmarDiferente ? { confirmarDiferente } : {}),
        }),
      });
    try {
      try {
        await enviar(false);
      } catch (falha) {
        if (!(falha instanceof ErroRequisicao) || falha.status !== 409 || houveConflito(falha))
          throw falha;
        const seguir = await confirmarNoPainel(
          "Campeão diferente do vencedor da final",
          falha.message,
          "Registrar mesmo assim",
          "Voltar",
        );
        if (!seguir) return;
        await enviar(true);
      }
      setSucesso("Campeão registrado e campeonato encerrado.");
      setFormulario((atual) => (atual ? { ...atual, situacao: "encerrado" } : atual));
      await atualizarDetalhes();
      await carregar();
      if (campeonatoPublico) {
        voltarVisaoGeral();
        mostrarResultado(titulo);
      }
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível encerrar o campeonato."));
    } finally {
      setSalvando(false);
    }
  }

  // confirma a troca e mantém os dados que pertencem ao mesmo campeonato
  // só libera a próxima etapa depois de validar os campos e concluir a atual
  function conferirEtapa() {
    const campos = editorEtapas.current?.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input, select, textarea");
    for (const campo of campos || [])
      if (etapa === 0 && !campo.closest("form") && !campo.disabled && !campo.checkValidity()) {
        depoisDoAviso(() => campo.reportValidity());
        setErro("Preencha e confira os campos desta etapa antes de continuar.");
        return false;
      }
    if (!formulario?.nome.trim() || !formulario.modalidade.trim()) {
      setErro("Informe o nome do campeonato e selecione o esporte para continuar.");
      return false;
    }
    if (etapa >= 1 && (participantes.length < 2 || turmaPendente)) {
      setErro(
        "Adicione pelo menos duas turmas e conclua os cadastros pendentes antes de continuar.",
      );
      return false;
    }
    return true;
  }

  async function continuarEtapa() {
    if (salvando || !conferirEtapa()) return;
    if (etapa === 1) {
      if (!detalhes?.fases.length && formulario?.formato === "mata_mata") {
        await gerarChave();
        return;
      }
      if (idEditando === null && (await salvarCampeonato(false)) === null) return;
    }
    setErro("");
    setEtapaLiberada((atual) => Math.max(atual, etapa + 1));
    setEtapa(etapa + 1);
  }

  async function irEtapa(nova: number) {
    if (nova === etapa || salvando) return;
    if (nova > etapaLiberada) {
      setErro("Conclua a etapa atual pelo botão Continuar antes de abrir as próximas.");
      return;
    }
    if (nova > etapa && !conferirEtapa()) return;
    const subeditor = Boolean(documento || atualizacao || fase || partida || resultado);
    if (subeditor && !(await confirmarSaida(mudou))) return;
    if (
      !subeditor &&
      mudou &&
      !(await confirmarNoPainel(
        "Trocar de etapa?",
        "Há alterações ainda não salvas. Os dados preenchidos serão mantidos neste cadastro, mas você precisa salvar o campeonato antes de sair dele.",
        "Continuar para outra etapa",
        "Continuar editando",
      ))
    )
      return;
    if (subeditor) {
      setDocumento(null);
      setAtualizacao(null);
      setFase(null);
      setPartida(null);
      setResultado(null);
      setPartidaResultado(null);
      setMudou(false);
    }
    setEtapa(nova);
  }

  return (
    <section className="pev-painel" aria-labelledby="titulo-painel-interclasses">
      <CabecalhoPainel
        rotulo="ESPORTE E INTEGRAÇÃO"
        titulo="Interclasses e campeonatos"
        descricao="Escolha o esporte, adicione as turmas e gere os confrontos. Ajuste a chave visual, registre jogos e publique quando estiver pronto."
        acao={formulario ? undefined : novo}
        nomeAcao="+ Novo campeonato"
      />
      <MensagensPainel
        erro={erro}
        sucesso={sucesso}
        erroLista={formulario ? "" : erroLista}
        tentarNovamente={() => void carregar()}
        carregando={carregando}
      />
      {formulario && idEditando !== null && (
        <ArquivoPublicacao area="interclasses" id={idEditando} cadastro={detalhes} />
      )}
      {formulario ? (
        <div className="pev-editor-completo">
          {atualizandoJogos ? (
            <div className="pev-formulario ic-atualizacao">
              <div className="pev-formulario__topo">
                <div>
                  <small>ATUALIZAR INTERCLASSE · {formulario.modalidade}</small>
                  <h2 id="titulo-painel-interclasses">{formulario.nome}</h2>
                </div>
                <button type="button" className="pev-botao" onClick={fechar} disabled={salvando}>
                  Voltar à visão geral
                </button>
              </div>
              <p className="pev-introducao">
                Clique em um jogo para informar o placar, escolher o vencedor ou atualizar data,
                horário e detalhes. Ao enviar, a atualização aparece no portal e você volta à visão
                geral.
              </p>
              <div className="ic-resumo-atualizacao">
                <span>
                  <strong>
                    {detalhes?.partidas.filter(
                      (jogo) =>
                        jogo.formaVitoria !== "bye" &&
                        (jogo.situacao === "encerrada" || jogo.situacao === "wo"),
                    ).length ?? 0}
                  </strong>{" "}
                  jogos concluídos
                </span>
                <span>
                  <strong>
                    {detalhes?.partidas.filter(
                      (jogo) => !["encerrada", "wo", "cancelada"].includes(jogo.situacao),
                    ).length ?? 0}
                  </strong>{" "}
                  jogos a acompanhar
                </span>
                <span>
                  <strong>{participantes.length}</strong> turmas
                </span>
              </div>
              <PreviaChave
                fases={detalhes?.fases ?? []}
                partidas={detalhes?.partidas ?? []}
                abrirResultado={abrirResultado}
                salvando={salvando}
                erro={erro}
              />
            </div>
          ) : (
            <>
              <nav className="pev-etapas" aria-label="Etapas do campeonato">
                {nomesEtapas.map((nome, indice) => (
                  <button
                    type="button"
                    className={
                      etapa === indice ? "ativo" : indice < etapaLiberada ? "concluida" : ""
                    }
                    aria-current={etapa === indice ? "step" : undefined}
                    onClick={() => irEtapa(indice)}
                    disabled={salvando || indice > etapaLiberada}
                    key={nome}
                  >
                    <span>{indice + 1}</span>
                    {nome}
                  </button>
                ))}
              </nav>
              <div className="pev-formulario" ref={editorEtapas}>
                <div className="pev-formulario__topo">
                  <div>
                    <small>
                      ETAPA {etapa + 1} DE {nomesEtapas.length}
                    </small>
                    <h2 id="titulo-painel-interclasses">{nomesEtapas[etapa]}</h2>
                  </div>
                  <button
                    type="button"
                    className="pev-botao pev-botao--texto"
                    onClick={fechar}
                    disabled={salvando || Boolean(enviando)}
                  >
                    Fechar
                  </button>
                </div>
                {etapa === 0 && !documento && !atualizacao && (
                  <EtapaInformacoes
                    formulario={formulario}
                    salvo={detalhes?.item}
                    mudar={mudar}
                    enviarCapa={enviarCapa}
                    enviando={enviando === "capa"}
                  />
                )}
                {etapa === 0 && (
                  <EtapaModalidade
                    formulario={formulario}
                    mudar={mudar}
                    detalhes={detalhes}
                    salvo={idEditando !== null}
                    documento={documento}
                    setDocumento={definirDocumento}
                    salvarDocumento={salvarDocumento}
                    enviarDocumento={enviarDocumento}
                    removerDocumento={removerDocumento}
                    atualizacao={atualizacao}
                    setAtualizacao={definirAtualizacao}
                    salvarAtualizacao={salvarAtualizacao}
                    removerAtualizacao={removerAtualizacao}
                    salvando={salvando}
                    enviandoDocumento={enviando === "documento"}
                  />
                )}
                {etapa === 1 && (
                  <EtapaParticipantes
                    textoTurmas={textoTurmas}
                    mudarTextoTurmas={setTextoTurmas}
                    participantes={participantes}
                    novoParticipante={novoParticipante}
                    setNovoParticipante={setNovoParticipante}
                    adicionar={adicionarParticipante}
                    adicionarLote={adicionarLote}
                    renomear={renomearParticipante}
                    remover={removerParticipante}
                    salvando={salvando}
                  />
                )}
                {etapa === 1 && (
                  <EtapaFormato
                    formulario={formulario}
                    mudar={mudar}
                    participantes={participantes}
                    gerar={gerarChave}
                    podeGerar={true}
                    salvando={salvando}
                    temChave={Boolean(detalhes?.fases.length)}
                  />
                )}
                {etapa === 2 && (
                  <EtapaFormato
                    formulario={formulario}
                    mudar={mudar}
                    participantes={participantes}
                    gerar={gerarChave}
                    podeGerar={true}
                    salvando={salvando || Boolean(fase || partida || resultado)}
                    temChave={Boolean(detalhes?.fases.length)}
                    mostrarFormatos={false}
                  />
                )}
                {etapa === 2 && (
                  <EtapaChave
                    detalhes={detalhes}
                    participantes={participantes}
                    fase={fase}
                    setFase={async (valor) => {
                      if (valor && !fase && mudou) {
                        setErro("Salve o campeonato antes de adicionar uma fase.");
                        return;
                      }
                      if (!valor && mudou && !(await confirmarSaida(true))) return;
                      setFase(valor);
                      setMudou(Boolean(valor && fase));
                    }}
                    salvarFase={salvarFase}
                    partida={partida}
                    setPartida={async (valor) => {
                      if (valor && !partida && mudou) {
                        setErro("Salve o campeonato antes de adicionar um jogo.");
                        return;
                      }
                      if (!valor && mudou && !(await confirmarSaida(true))) return;
                      setPartida(valor);
                      setMudou(Boolean(valor && partida));
                    }}
                    salvarPartida={salvarPartida}
                    abrirResultado={abrirResultado}
                    trocar={trocarTurmas}
                    salvando={salvando}
                    erro={erro}
                    sucesso={sucesso}
                  />
                )}
                {etapa === 3 && (
                  <EtapaRevisao
                    formulario={formulario}
                    participantes={participantes}
                    detalhes={detalhes}
                  />
                )}
                {etapa === 3 && (
                  <EtapaPublicacao
                    formulario={formulario}
                    mudar={mudar}
                    participantes={participantes}
                    detalhes={detalhes}
                    salvar={() => void salvarEVoltar(true)}
                    salvarRascunho={() => void salvarEVoltar(false)}
                    campeaoSelecionado={campeaoSelecionado}
                    setCampeaoSelecionado={setCampeaoSelecionado}
                    definirCampeao={definirCampeao}
                    salvando={salvando}
                  />
                )}
                {!resultado && !documento && !atualizacao && !fase && !partida && (
                  <div className="pev-navegacao-etapas">
                    <button
                      type="button"
                      className="pev-botao"
                      onClick={() => (etapa === 0 ? fechar() : irEtapa(etapa - 1))}
                      disabled={salvando || Boolean(enviando)}
                    >
                      {etapa === 0 ? "Cancelar" : "Voltar"}
                    </button>
                    <div>
                      <button
                        type="button"
                        className="pev-botao"
                        onClick={() => void salvarEVoltar(Boolean(detalhes?.item.publicado))}
                        disabled={salvando}
                      >
                        {salvando
                          ? "Salvando…"
                          : detalhes?.item.publicado
                            ? "Salvar alterações"
                            : "Salvar rascunho"}
                      </button>
                      {etapa < nomesEtapas.length - 1 && (
                        <button
                          type="button"
                          className="pev-botao pev-botao--primario"
                          onClick={() => void continuarEtapa()}
                          disabled={salvando}
                        >
                          Continuar
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="pev-filtros ic-filtros-admin">
            <label className="pev-filtro--busca">
              <span>Buscar campeonato</span>
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Nome, edição, modalidade ou categoria"
              />
            </label>
            <label>
              <span>Exibir</span>
              <select
                value={filtroArquivo}
                onChange={(e) => {
                  setFiltroArquivo(e.target.value);
                  setFiltroAno(e.target.value === "arquivados" ? "" : anoEmDiante);
                }}
              >
                <option value="ativos">Ativos</option>
                <option value="arquivados">Arquivados</option>
                <option value="todos">Todos</option>
              </select>
            </label>
            <label>
              <span>Situação</span>
              <select value={filtroSituacao} onChange={(e) => setFiltroSituacao(e.target.value)}>
                <option value="">Todas</option>
                {situacoes.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Modalidade</span>
              <select
                value={filtroModalidade}
                onChange={(e) => setFiltroModalidade(e.target.value)}
              >
                <option value="">Todas</option>
                {modalidades.map((nome) => (
                  <option key={nome}>{nome}</option>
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
              titulo="Carregando campeonatos…"
              texto="Aguarde enquanto consultamos chaves e resultados."
            />
          )}
          {!carregando && !erroLista && !filtrados.length && (
            <EstadoVazio
              titulo={
                itens.length ? "Nenhum campeonato encontrado" : "Nenhum campeonato cadastrado"
              }
              texto={
                itens.length
                  ? "Altere os filtros ou a busca."
                  : "Use “Novo campeonato” para iniciar uma edição."
              }
            />
          )}
          <div className="pev-lista">
            {filtrados.map((item) => (
              <article className="pev-cartao" key={item.id}>
                <div className="pev-cartao__estados">
                  <span
                    className={classeStatus(
                      campeonatoArquivado(item)
                        ? "arquivado"
                        : item.publicado
                          ? "publicado"
                          : "rascunho",
                    )}
                  >
                    {campeonatoArquivado(item)
                      ? "Arquivado"
                      : item.publicado
                        ? Number(item.ano) > anoDoPortal()
                          ? `Agendado para ${item.ano}`
                          : "Publicado"
                        : item.jaPublicado
                          ? "Fora do público"
                          : "Rascunho"}
                  </span>
                  <span className={classeStatus(item.situacao)}>
                    {statusLegivel(item.situacao)}
                  </span>
                </div>
                <div className="pev-cartao__conteudo">
                  <h2>{item.nome}</h2>
                  <p>
                    {[item.edicao || item.ano, item.modalidade, item.categoria]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <small>
                    {item.situacao === "encerrado" && item.campeaoNome
                      ? `Campeão: ${item.campeaoNome}`
                      : item.faseAtual
                        ? `Fase atual: ${item.faseAtual}`
                        : item.chavePublicada
                          ? "Chave publicada"
                          : "Chave ainda oculta"}
                  </small>
                </div>
                <div className="pev-cartao__acoes">
                  {item.ativo && item.publicado && (
                    <button
                      type="button"
                      className="pev-botao pev-botao--primario"
                      onClick={() => void editar(item, 2, true)}
                      disabled={carregando || salvando}
                    >
                      Atualizar interclasse
                    </button>
                  )}
                  <button
                    type="button"
                    className="pev-botao"
                    onClick={() => void editar(item)}
                    disabled={carregando || salvando}
                  >
                    Editar
                  </button>
                  <button type="button" className="pev-botao" onClick={() => void editar(item, 2)}>
                    Chave e jogos
                  </button>
                  {item.ativo && (
                    <button
                      type="button"
                      className="pev-botao pev-botao--perigoso"
                      disabled={salvando}
                      onClick={() => void removerEdicao(item)}
                    >
                      {item.jaPublicado || item.publicado ? "Arquivar" : "Excluir rascunho"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      {resultado &&
        partidaResultado &&
        (atualizandoJogos ? (
          <FormularioResultadoRapido
            jogo={partidaResultado}
            exigePlacar={placarObrigatorio(formulario?.modalidade ?? "")}
            resultado={resultado}
            setResultado={(valor) => {
              setResultado(valor);
              setMudou(true);
            }}
            salvar={registrarResultado}
            fechar={fecharResultado}
            salvando={salvando}
            erro={erro}
            carregarAtual={conflito ? () => void carregarJogoAtual() : undefined}
          />
        ) : (
          <FormularioResultado
            jogo={partidaResultado}
            fases={detalhes?.fases ?? []}
            partidas={detalhes?.partidas ?? []}
            participantes={participantes}
            resultado={resultado}
            setResultado={(valor) => {
              setResultado(valor);
              setMudou(true);
            }}
            salvar={registrarResultado}
            fechar={fecharResultado}
            salvando={salvando}
            erro={erro}
            carregarAtual={conflito ? () => void carregarJogoAtual() : undefined}
          />
        ))}
    </section>
  );
}

function EtapaInformacoes({
  formulario,
  salvo,
  mudar,
  enviarCapa,
  enviando,
}: {
  formulario: FormularioCampeonato;
  salvo?: Campeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  enviarCapa: (arquivo?: File) => void;
  enviando: boolean;
}) {
  // um registro antigo fora da faixa pode manter o ano e a data que já tinha
  const limitarAno = formulario.ano !== null && formulario.ano !== salvo?.ano;
  const limitarData = formulario.ano === null && formulario.dataInicial !== salvo?.dataInicial;
  return (
    <>
      <p className="pev-introducao">
        Comece pela identificação pública. Você poderá salvar o rascunho a qualquer momento.
      </p>
      <div className="pev-grade-campos">
        <Campo rotulo="Nome do campeonato">
          <input value={formulario.nome} onChange={(e) => mudar("nome", e.target.value)} required />
        </Campo>
        <Campo rotulo="Edição">
          <input
            value={formulario.edicao}
            onChange={(e) => mudar("edicao", e.target.value)}
            placeholder="Ex.: 2026 ou 12ª edição"
          />
        </Campo>
        <Campo rotulo="Ano">
          <input
            type="number"
            min={limitarAno ? ANO_MINIMO : undefined}
            max={limitarAno ? ANO_MAXIMO : undefined}
            value={formulario.ano ?? ""}
            onChange={(e) => mudar("ano", e.target.value ? Number(e.target.value) : null)}
          />
        </Campo>
        <Campo rotulo="Situação">
          <select value={formulario.situacao} onChange={(e) => mudar("situacao", e.target.value)}>
            {situacoes.map(([valor, nome]) => (
              <option key={valor} value={valor}>
                {nome}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Data inicial">
          <input
            type="date"
            min={limitarData ? `${ANO_MINIMO}-01-01` : undefined}
            max={limitarData ? `${ANO_MAXIMO}-12-31` : undefined}
            value={formulario.dataInicial}
            onChange={(e) => mudar("dataInicial", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Data prevista para encerramento">
          <input
            type="date"
            min={formulario.dataInicial || undefined}
            value={formulario.dataFinal}
            onChange={(e) => mudar("dataFinal", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Descrição completa" largo>
          <textarea
            rows={7}
            value={formulario.descricao}
            onChange={(e) => mudar("descricao", e.target.value)}
          />
        </Campo>
        <Campo
          rotulo="Premiação"
          dica="Informe os prêmios e as colocações. Esta informação aparece acima da chave pública."
          largo
        >
          <textarea
            rows={3}
            value={formulario.premiacao}
            onChange={(e) => mudar("premiacao", e.target.value)}
            placeholder="1º lugar: troféu e medalhas&#10;2º lugar: medalhas"
          />
        </Campo>
        <Campo rotulo="Organização">
          <input
            value={formulario.organizacao}
            onChange={(e) => mudar("organizacao", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Local ou locais">
          <input value={formulario.locais} onChange={(e) => mudar("locais", e.target.value)} />
        </Campo>
        <Campo rotulo="Endereço da imagem de capa" dica="Aceita endereço HTTPS ou arquivo interno.">
          <input
            type="text"
            value={formulario.imagemCapaUrl}
            onChange={(e) => mudar("imagemCapaUrl", e.target.value)}
            placeholder="https:// ou /api/arquivos/…"
          />
          {formulario.imagemCapaUrl && (
            <span className="pev-arquivo-salvo">
              <a href={formulario.imagemCapaUrl} target="_blank" rel="noreferrer">
                Abrir imagem atual
              </a>
              <button type="button" onClick={() => mudar("imagemCapaUrl", "")}>
                Remover
              </button>
            </span>
          )}
        </Campo>
        <Campo
          rotulo="Enviar nova imagem"
          dica="O upload sempre começa privado e só é associado depois de salvar."
        >
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => void enviarCapa(e.target.files?.[0])}
            disabled={enviando}
          />
          <EscolherArquivo
            aceitar="imagem"
            selecionar={(arquivo) => mudar("imagemCapaUrl", arquivo.url)}
          />
        </Campo>
      </div>
    </>
  );
}

function EtapaModalidade({
  formulario,
  mudar,
  detalhes,
  salvo,
  documento,
  setDocumento,
  salvarDocumento,
  enviarDocumento,
  removerDocumento,
  atualizacao,
  setAtualizacao,
  salvarAtualizacao,
  removerAtualizacao,
  salvando,
  enviandoDocumento,
}: {
  formulario: FormularioCampeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  detalhes: DetalhesCampeonato | null;
  salvo: boolean;
  documento: DocumentoCampeonato | null;
  setDocumento: (valor: DocumentoCampeonato | null) => void;
  salvarDocumento: (evento: FormEvent<HTMLFormElement>) => void;
  enviarDocumento: (arquivo?: File) => void;
  removerDocumento: (item: DocumentoCampeonato) => void;
  atualizacao: FormularioAtualizacao | null;
  setAtualizacao: (valor: FormularioAtualizacao | null) => void;
  salvarAtualizacao: (evento: FormEvent<HTMLFormElement>) => void;
  removerAtualizacao: (item: AtualizacaoCampeonato) => void;
  salvando: boolean;
  enviandoDocumento: boolean;
}) {
  if ((documento || atualizacao) && detalhes)
    return (
      <GestaoConteudoInterclasse
        detalhes={detalhes}
        documento={documento}
        setDocumento={setDocumento}
        salvarDocumento={salvarDocumento}
        enviarDocumento={enviarDocumento}
        removerDocumento={removerDocumento}
        atualizacao={atualizacao}
        setAtualizacao={setAtualizacao}
        salvarAtualizacao={salvarAtualizacao}
        removerAtualizacao={removerAtualizacao}
        salvando={salvando}
        enviandoDocumento={enviandoDocumento}
      />
    );
  return (
    <>
      <div className="pev-grade-campos">
        <Campo rotulo="Esporte">
          <select
            value={formulario.modalidade}
            onChange={(e) => mudar("modalidade", e.target.value)}
            required
          >
            <option value="">Selecione o esporte</option>
            {esportesInterclasse.map((esporte) => (
              <option key={esporte.nome} value={esporte.nome}>
                {esporte.simbolo} {esporte.nome}
              </option>
            ))}
            {formulario.modalidade &&
              !esportesInterclasse.some((item) => item.nome === formulario.modalidade) && (
                <option value={formulario.modalidade}>{formulario.modalidade}</option>
              )}
          </select>
        </Campo>
        <Campo rotulo="Categoria">
          <input
            value={formulario.categoria}
            onChange={(e) => mudar("categoria", e.target.value)}
            placeholder="Ex.: feminino, masculino ou mista"
          />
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
        <Campo rotulo="Fase atual">
          <input
            value={formulario.faseAtual}
            onChange={(e) => mudar("faseAtual", e.target.value)}
            placeholder="Ex.: quartas de final"
          />
        </Campo>
        <Campo rotulo="Regulamento" largo>
          <textarea
            rows={8}
            value={formulario.regulamento}
            onChange={(e) => mudar("regulamento", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Observações públicas">
          <textarea
            rows={4}
            value={formulario.observacoesPublicas}
            onChange={(e) => mudar("observacoesPublicas", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Observações internas" dica="Não aparecem no portal.">
          <textarea
            rows={4}
            value={formulario.observacoesInternas}
            onChange={(e) => mudar("observacoesInternas", e.target.value)}
          />
        </Campo>
      </div>
      {salvo && detalhes ? (
        <GestaoConteudoInterclasse
          detalhes={detalhes}
          documento={documento}
          setDocumento={setDocumento}
          salvarDocumento={salvarDocumento}
          enviarDocumento={enviarDocumento}
          removerDocumento={removerDocumento}
          atualizacao={atualizacao}
          setAtualizacao={setAtualizacao}
          salvarAtualizacao={salvarAtualizacao}
          removerAtualizacao={removerAtualizacao}
          salvando={salvando}
          enviandoDocumento={enviandoDocumento}
        />
      ) : (
        <p className="pev-aviso pev-aviso--atencao">
          Salve o campeonato como rascunho para adicionar documentos e atualizações.
        </p>
      )}
    </>
  );
}

function GestaoConteudoInterclasse({
  detalhes,
  documento,
  setDocumento,
  salvarDocumento,
  enviarDocumento,
  removerDocumento,
  atualizacao,
  setAtualizacao,
  salvarAtualizacao,
  removerAtualizacao,
  salvando,
  enviandoDocumento,
}: {
  detalhes: DetalhesCampeonato;
  documento: DocumentoCampeonato | null;
  setDocumento: (valor: DocumentoCampeonato | null) => void;
  salvarDocumento: (evento: FormEvent<HTMLFormElement>) => void;
  enviarDocumento: (arquivo?: File) => void;
  removerDocumento: (item: DocumentoCampeonato) => void;
  atualizacao: FormularioAtualizacao | null;
  setAtualizacao: (valor: FormularioAtualizacao | null) => void;
  salvarAtualizacao: (evento: FormEvent<HTMLFormElement>) => void;
  removerAtualizacao: (item: AtualizacaoCampeonato) => void;
  salvando: boolean;
  enviandoDocumento: boolean;
}) {
  function editarAtualizacao(item: AtualizacaoCampeonato) {
    const { publicado, atualizadoEm: _atualizadoEm, ...campos } = item;
    void _atualizadoEm;
    setAtualizacao({
      ...campos,
      publicacao: publicado === true ? "publicar" : publicado === false ? "ocultar" : "manter",
    });
  }

  if (documento)
    return (
      <form className="pev-formulario-inline" onSubmit={salvarDocumento}>
        <div className="pev-formulario__topo">
          <div>
            <small>DOCUMENTO DO CAMPEONATO</small>
            <h3>{documento.id === undefined ? "Adicionar documento" : "Editar documento"}</h3>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={() => setDocumento(null)}
            disabled={salvando || enviandoDocumento}
          >
            Fechar
          </button>
        </div>
        <div className="pev-grade-campos pev-grade-campos--tres">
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
              <option value="regulamento">Regulamento</option>
              <option value="tabela">Tabela</option>
              <option value="comunicado">Comunicado</option>
              <option value="relatorio">Relatório</option>
              <option value="imagem">Imagem</option>
              <option value="anexo">Anexo</option>
            </select>
          </Campo>
          <Campo rotulo="Ordem">
            <input
              type="number"
              min={0}
              value={documento.ordem}
              onChange={(e) => setDocumento({ ...documento, ordem: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Descrição" largo>
            <textarea
              rows={4}
              value={documento.descricao}
              onChange={(e) => setDocumento({ ...documento, descricao: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Link autorizado">
            <input
              type="text"
              value={documento.linkExterno}
              onChange={(e) => setDocumento({ ...documento, linkExterno: e.target.value })}
              placeholder="https://"
            />
          </Campo>
          <Campo
            rotulo="Arquivo"
            dica="Todo upload começa privado; o endpoint libera o objeto somente após persistir a publicação."
          >
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods,.odp"
              onChange={(e) => void enviarDocumento(e.target.files?.[0])}
              disabled={enviandoDocumento}
            />
            <EscolherArquivo
              selecionar={(arquivo) => setDocumento({ ...documento, arquivoUrl: arquivo.url })}
            />
            {documento.arquivoUrl && (
              <span className="pev-arquivo-salvo">
                <a href={documento.arquivoUrl} target="_blank" rel="noreferrer">
                  Abrir arquivo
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
              aria-label={"Publicar documento no portal"}
            />
            <span>Publicar documento no portal</span>
          </label>
          <p>Arquivos de rascunho permanecem privados. A publicação exige confirmação ao salvar.</p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={() => setDocumento(null)}
            disabled={salvando || enviandoDocumento}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="pev-botao pev-botao--primario"
            disabled={salvando || enviandoDocumento}
          >
            {enviandoDocumento ? "Enviando…" : salvando ? "Salvando…" : "Salvar documento"}
          </button>
        </div>
      </form>
    );

  if (atualizacao)
    return (
      <form className="pev-formulario-inline" onSubmit={salvarAtualizacao}>
        <div className="pev-formulario__topo">
          <div>
            <small>NOTÍCIA OU ATUALIZAÇÃO</small>
            <h3>{atualizacao.id === undefined ? "Adicionar atualização" : "Editar atualização"}</h3>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={() => setAtualizacao(null)}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <div className="pev-grade-campos pev-grade-campos--tres">
          <Campo rotulo="Título">
            <input
              value={atualizacao.titulo}
              onChange={(e) => setAtualizacao({ ...atualizacao, titulo: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Data">
            <input
              type="date"
              value={atualizacao.data}
              onChange={(e) => setAtualizacao({ ...atualizacao, data: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Ordem">
            <input
              type="number"
              min={0}
              value={atualizacao.ordem}
              onChange={(e) => setAtualizacao({ ...atualizacao, ordem: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Texto da atualização" largo>
            <textarea
              rows={6}
              value={atualizacao.texto}
              onChange={(e) => setAtualizacao({ ...atualizacao, texto: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Visibilidade">
            <select
              value={atualizacao.publicacao}
              onChange={(e) =>
                setAtualizacao({
                  ...atualizacao,
                  publicacao: e.target.value as FormularioAtualizacao["publicacao"],
                })
              }
            >
              {atualizacao.id !== undefined && (
                <option value="manter">Manter visibilidade atual</option>
              )}
              <option value="ocultar">Rascunho / oculta</option>
              <option value="publicar">Publicar no portal</option>
            </select>
          </Campo>
        </div>
        {atualizacao.id !== undefined && atualizacao.publicacao === "manter" && (
          <p className="pev-aviso pev-aviso--atencao">
            A API administrativa ainda não informa a visibilidade atual desta atualização. “Manter”
            evita alterar esse estado por engano.
          </p>
        )}
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={() => setAtualizacao(null)}
            disabled={salvando}
          >
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar atualização"}
          </button>
        </div>
      </form>
    );

  return (
    <div className="pev-grade-campos">
      <section className="pev-subpainel">
        <div className="pev-subpainel__topo">
          <div>
            <h2>Documentos</h2>
            <p>Publique regulamentos, tabelas, comunicados e anexos autorizados.</p>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            onClick={() => setDocumento({ ...documentoVazio, ordem: detalhes.documentos.length })}
          >
            + Adicionar documento
          </button>
        </div>
        {!detalhes.documentos.length && (
          <EstadoVazio
            titulo="Nenhum documento"
            texto="Adicione somente arquivos e links reais deste campeonato."
          />
        )}
        <div className="pev-grade-subitens">
          {detalhes.documentos.map((item, indice) => (
            <article key={item.id ?? indice}>
              <span className={classeStatus(item.publicado ? "publicado" : "rascunho")}>
                {item.publicado ? "Público" : "Privado"}
              </span>
              <h3>{item.titulo}</h3>
              <p>{item.tipo.replaceAll("_", " ")}</p>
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
                <button
                  type="button"
                  className="pev-botao"
                  onClick={() => setDocumento({ ...item })}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="pev-botao pev-botao--perigoso"
                  onClick={() => void removerDocumento(item)}
                  disabled={salvando}
                >
                  {item.jaPublicado ? "Arquivar" : "Excluir rascunho"}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
      <section className="pev-subpainel">
        <div className="pev-subpainel__topo">
          <div>
            <h2>Notícias e atualizações</h2>
            <p>Registre mudanças de fase, comunicados e informações públicas do campeonato.</p>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            onClick={() =>
              setAtualizacao({ ...atualizacaoVazia, ordem: detalhes.atualizacoes.length })
            }
          >
            + Adicionar atualização
          </button>
        </div>
        {!detalhes.atualizacoes.length && (
          <EstadoVazio
            titulo="Nenhuma atualização"
            texto="Use esta área quando houver uma informação real para registrar."
          />
        )}
        <div className="pev-grade-subitens">
          {detalhes.atualizacoes.map((item, indice) => (
            <article key={item.id ?? indice}>
              <span className={classeStatus(item.publicado === true ? "publicado" : "rascunho")}>
                {item.publicado === true
                  ? "Pública"
                  : item.publicado === false
                    ? "Rascunho"
                    : "Visibilidade não informada"}
              </span>
              <h3>{item.titulo}</h3>
              <p>{item.data ? dataLegivel(item.data) : "Sem data informada"}</p>
              <div>
                <button type="button" className="pev-botao" onClick={() => editarAtualizacao(item)}>
                  Editar
                </button>
                <button
                  type="button"
                  className="pev-botao pev-botao--perigoso"
                  onClick={() => void removerAtualizacao(item)}
                  disabled={salvando}
                >
                  {item.jaPublicado ? "Arquivar" : "Excluir rascunho"}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
function EtapaParticipantes({
  textoTurmas,
  mudarTextoTurmas,
  participantes,
  novoParticipante,
  setNovoParticipante,
  adicionar,
  adicionarLote,
  renomear,
  remover,
  salvando,
}: {
  textoTurmas: string;
  mudarTextoTurmas: (valor: string) => void;
  participantes: Participante[];
  novoParticipante: Participante;
  setNovoParticipante: (valor: Participante) => void;
  adicionar: (evento: FormEvent<HTMLFormElement>) => void;
  adicionarLote: (nomes: string[]) => Promise<boolean>;
  renomear: (item: Participante, indice: number) => void;
  remover: (item: Participante, indice: number) => void;
  salvando: boolean;
}) {
  return (
    <>
      <EntradaTurmas
        texto={textoTurmas}
        setTexto={mudarTextoTurmas}
        adicionar={adicionarLote}
        salvando={salvando}
      />
      <p className="pev-introducao">
        Para cadastrar uma turma individualmente, preencha os campos abaixo e pressione Enter. Nome
        exibido e apelido são opcionais.
      </p>
      <form
        className="pev-adicionar-inline ic-participante-individual"
        onSubmit={adicionar}
        onKeyDown={(evento) => {
          if (evento.key === "Enter" && !evento.nativeEvent.isComposing) {
            evento.preventDefault();
            if (!salvando) evento.currentTarget.requestSubmit();
          }
        }}
        aria-label="Cadastro individual de turma"
      >
        <label>
          <span>Turma (série + letras)</span>
          <input
            value={novoParticipante.nome}
            onChange={(e) =>
              setNovoParticipante({ ...novoParticipante, nome: e.target.value.toUpperCase() })
            }
            placeholder="Ex.: 6A ou 2DS"
            pattern="[1236789][A-Za-z]{1,3}"
            title="Série 6 a 9 ou 1 a 3, seguida de 1 a 3 letras"
            required
            maxLength={4}
            disabled={salvando}
          />
        </label>
        <label>
          <span>Nome exibido na chave</span>
          <input
            value={novoParticipante.nomeExibicao}
            onChange={(e) =>
              setNovoParticipante({ ...novoParticipante, nomeExibicao: e.target.value })
            }
            placeholder="Deixe vazio para repetir o nome"
            maxLength={160}
            disabled={salvando}
          />
        </label>
        <label>
          <span>Apelido opcional</span>
          <input
            value={novoParticipante.apelido}
            onChange={(e) => setNovoParticipante({ ...novoParticipante, apelido: e.target.value })}
            maxLength={100}
            disabled={salvando}
          />
        </label>
      </form>
      {!participantes.length && (
        <EstadoVazio
          titulo="Nenhum participante"
          texto="Adicione as turmas ou equipes que disputarão esta edição."
        />
      )}
      <ol className="pev-participantes">
        {participantes.map((item, indice) => (
          <li key={item.id ?? `${item.nome}-${indice}`}>
            <span>{indice + 1}</span>
            <div>
              <strong>{item.nomeExibicao || item.nome}</strong>
              {item.apelido && <small>{item.apelido}</small>}
            </div>
            <div>
              <button
                type="button"
                className="pev-botao"
                onClick={() => void renomear(item, indice)}
                disabled={salvando}
              >
                Renomear na chave
              </button>
              <button
                type="button"
                className="pev-botao pev-botao--perigoso"
                onClick={() => void remover(item, indice)}
                disabled={salvando}
              >
                Remover
              </button>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
// mostra o formato e explica como o sorteio aproxima as séries
function EtapaFormato({
  formulario,
  mudar,
  participantes,
  gerar,
  podeGerar,
  salvando,
  temChave = false,
  mostrarFormatos = true,
}: {
  formulario: FormularioCampeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  participantes: Participante[];
  gerar: () => void;
  podeGerar: boolean;
  salvando: boolean;
  temChave?: boolean;
  mostrarFormatos?: boolean;
}) {
  const mataMata = formulario.formato === "mata_mata";
  const limitar = formulario.diferencaMaximaAnos !== null;
  return (
    <>
      {/* permite escolher o formato do campeonato */}
      {mostrarFormatos && (
        <div className="pev-formatos">
          {formatos.map(([valor, nome]) => (
            <label className={formulario.formato === valor ? "ativo" : ""} key={valor}>
              <input
                type="radio"
                name="formato"
                value={valor}
                checked={formulario.formato === valor}
                disabled={salvando}
                onChange={() => mudar("formato", valor)}
              />
              <strong>{nome}</strong>
              <span>
                {valor === "mata_mata"
                  ? "O vencedor avança automaticamente até a final."
                  : "Você cria fases, confrontos e avanços manualmente."}
              </span>
            </label>
          ))}
        </div>
      )}
      {/* permite aproximar as séries durante o sorteio */}
      {mataMata && (
        <fieldset className="ic-regras-sorteio" disabled={salvando}>
          <legend>Regras do sorteio</legend>
          <label className="ic-limitar-series">
            <CheckboxComAjuda
              checked={limitar}
              onChange={(e) => mudar("diferencaMaximaAnos", e.target.checked ? 1 : null)}
              explicacao={descricaoCheckbox("limitar")}
              aria-label={
                "Impedir confrontos entre séries muito distantes Ative apenas quando quiser limitar a diferença entre as turmas."
              }
            />
            <span>
              <strong>Impedir confrontos entre séries muito distantes</strong>
              <small>Ative apenas quando quiser limitar a diferença entre as turmas.</small>
            </span>
          </label>
          {limitar && (
            <label className="ic-limite-anos">
              <span>Diferença máxima desejada</span>
              <select
                value={formulario.diferencaMaximaAnos ?? 1}
                onChange={(e) => mudar("diferencaMaximaAnos", Number(e.target.value))}
              >
                {[1, 2, 3].map((anos) => (
                  <option value={anos} key={anos}>
                    {anos} {anos === 1 ? "ano" : "anos"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {/* explica que a regra adia os encontros distantes sem impedir o fim do campeonato */}
          <p>
            O sorteio é aleatório. Quando sobram vagas, as folgas ficam na primeira rodada e são
            distribuídas entre os dois lados da chave.{" "}
            {limitar &&
              "O sorteio aproxima turmas de séries próximas. Turmas mais distantes ainda podem se enfrentar quando necessário. A sequência considerada é 6º → 7º → 8º → 9º → 1º → 2º → 3º."}
          </p>
        </fieldset>
      )}
      {/* salva o rascunho e sorteia a chave */}
      <div className="pev-gerar-chave">
        <div>
          <strong>{participantes.filter((item) => item.ativo).length} turmas ativas</strong>
          <p>
            {mataMata
              ? "Sorteie os confrontos e revise a chave antes de publicar. Para aplicar novas regras à chave existente, sorteie novamente."
              : "Adicione fases e jogos para montar os confrontos manualmente."}
          </p>
        </div>
        {mataMata && (
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            disabled={
              !podeGerar || salvando || participantes.filter((item) => item.ativo).length < 2
            }
            onClick={() => void gerar()}
          >
            {salvando ? "Aguarde…" : temChave ? "Sortear novamente" : "Sortear chave inicial"}
          </button>
        )}
      </div>
    </>
  );
}

function EtapaChave({
  detalhes,
  participantes,
  fase,
  setFase,
  salvarFase,
  partida,
  setPartida,
  salvarPartida,
  abrirResultado,
  trocar,
  salvando,
  erro,
  sucesso,
}: {
  erro?: string;
  sucesso?: string;
  detalhes: DetalhesCampeonato | null;
  participantes: Participante[];
  fase: FormularioFase | null;
  setFase: (valor: FormularioFase | null) => void;
  salvarFase: (e: FormEvent<HTMLFormElement>) => void;
  partida: FormularioPartida | null;
  setPartida: (valor: FormularioPartida | null) => void;
  salvarPartida: (e: FormEvent<HTMLFormElement>) => void;
  abrirResultado: (jogo: Partida) => void;
  trocar: (origem: PosicaoChave, destino: PosicaoChave) => void;
  salvando: boolean;
}) {
  const fases = detalhes?.fases ?? [];
  const jogos = detalhes?.partidas ?? [];
  const chavePublicada = Boolean(detalhes?.item.chavePublicada);
  const participantesAtivos = participantes.filter((item) => item.ativo);

  return (
    <>
      <div className="pev-barra-resultados">
        <div>
          <strong>Prévia administrativa da chave</strong>
          <p>
            O público só verá fases e jogos marcados como publicados quando a chave também estiver
            publicada.
          </p>
        </div>
        <div>
          <button
            type="button"
            className="pev-botao"
            onClick={() =>
              setFase({ ...faseVazia, ordem: fases.length + 1, publicado: chavePublicada })
            }
          >
            + Adicionar fase
          </button>
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            disabled={!fases.length}
            onClick={() =>
              setPartida({
                faseId: fases[0]?.id ?? "",
                rodada: "",
                ordem: jogos.length + 1,
                participanteAId: null,
                participanteBId: null,
                data: "",
                horario: "",
                local: "",
                observacoesPublicas: "",
                observacoesInternas: "",
                proximaPartidaId: null,
                proximaPosicao: "",
                publicado: chavePublicada,
              })
            }
          >
            + Adicionar jogo
          </button>
        </div>
      </div>

      {!!fases.length && (
        <div className="ic-fases-editor" role="group" aria-label="Editar fases do campeonato">
          {[...fases]
            .sort((a, b) => a.ordem - b.ordem)
            .map((item) => (
              <button
                type="button"
                className="pev-botao"
                key={item.id}
                onClick={() => setFase({ ...item })}
                disabled={salvando || Boolean(fase || partida)}
              >
                Editar {item.nome}
              </button>
            ))}
        </div>
      )}
      {fase && (
        <form className="pev-formulario-inline" onSubmit={salvarFase}>
          <h3>{fase.id === undefined ? "Nova fase" : "Editar fase"}</h3>
          <div className="pev-grade-campos pev-grade-campos--quatro">
            <Campo rotulo="Nome">
              <input
                value={fase.nome}
                onChange={(e) => setFase({ ...fase, nome: e.target.value })}
                required
              />
            </Campo>
            <Campo rotulo="Tipo">
              <select
                value={fase.tipo}
                onChange={(e) => setFase({ ...fase, tipo: e.target.value })}
              >
                <option value="eliminatoria">Eliminatória</option>
                <option value="grupos">Grupos</option>
                <option value="classificacao">Classificação</option>
                <option value="terceiro_lugar">Terceiro lugar</option>
                <option value="personalizada">Personalizada</option>
              </select>
            </Campo>
            <Campo rotulo="Ordem">
              <input
                type="number"
                min={1}
                value={fase.ordem}
                onChange={(e) => setFase({ ...fase, ordem: Number(e.target.value) })}
              />
            </Campo>
            <Campo rotulo="Jogos previstos">
              <input
                type="number"
                min={1}
                value={fase.quantidadeJogos}
                onChange={(e) => setFase({ ...fase, quantidadeJogos: Number(e.target.value) })}
              />
            </Campo>
          </div>
          <div className="pev-publicacao">
            <label>
              <CheckboxComAjuda
                checked={fase.publicado}
                onChange={(e) => setFase({ ...fase, publicado: e.target.checked })}
                explicacao={descricaoCheckbox("fase")}
                aria-label={"Publicar fase na chave pública"}
              />
              <span>Publicar fase na chave pública</span>
            </label>
            <p>
              Quando a chave do campeonato já está publicada, novas fases podem nascer públicas ou
              continuar em revisão.
            </p>
          </div>
          <div>
            <button
              type="button"
              className="pev-botao"
              onClick={() => setFase(null)}
              disabled={salvando}
            >
              Cancelar
            </button>
            <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
              Salvar fase
            </button>
          </div>
        </form>
      )}

      {partida && (
        <form className="pev-formulario-inline" onSubmit={salvarPartida}>
          <h3>Novo jogo</h3>
          <div className="pev-grade-campos pev-grade-campos--quatro">
            <Campo rotulo="Fase">
              <select
                value={String(partida.faseId)}
                onChange={(e) => setPartida({ ...partida, faseId: e.target.value })}
              >
                {fases.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Participante A">
              <select
                value={partida.participanteAId === null ? "" : String(partida.participanteAId)}
                onChange={(e) =>
                  setPartida({ ...partida, participanteAId: e.target.value || null })
                }
              >
                <option value="">A definir</option>
                {participantesAtivos.map((item) => (
                  <option key={item.id ?? item.nome} value={item.id}>
                    {item.nomeExibicao || item.nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Participante B">
              <select
                value={partida.participanteBId === null ? "" : String(partida.participanteBId)}
                onChange={(e) =>
                  setPartida({ ...partida, participanteBId: e.target.value || null })
                }
              >
                <option value="">A definir</option>
                {participantesAtivos.map((item) => (
                  <option key={item.id ?? item.nome} value={item.id}>
                    {item.nomeExibicao || item.nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Rodada">
              <input
                value={partida.rodada}
                onChange={(e) => setPartida({ ...partida, rodada: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Data">
              <input
                type="date"
                value={partida.data}
                onChange={(e) => setPartida({ ...partida, data: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Horário">
              <input
                type="time"
                value={partida.horario}
                onChange={(e) => setPartida({ ...partida, horario: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Local">
              <input
                value={partida.local}
                onChange={(e) => setPartida({ ...partida, local: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Próxima partida">
              <select
                value={partida.proximaPartidaId === null ? "" : String(partida.proximaPartidaId)}
                onChange={(e) =>
                  setPartida({
                    ...partida,
                    proximaPartidaId: e.target.value || null,
                    proximaPosicao: e.target.value ? partida.proximaPosicao : "",
                  })
                }
              >
                <option value="">Sem avanço configurado</option>
                {jogos.map((jogo) => (
                  <option key={jogo.id} value={jogo.id}>
                    {jogo.rodada || `Jogo ${jogo.ordem}`} — {jogo.participanteANome || "A definir"}{" "}
                    × {jogo.participanteBNome || "A definir"}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Posição na próxima partida">
              <select
                value={partida.proximaPosicao}
                disabled={!partida.proximaPartidaId}
                onChange={(e) =>
                  setPartida({ ...partida, proximaPosicao: e.target.value as "" | "a" | "b" })
                }
              >
                <option value="">Sem posição</option>
                <option value="a">Posição A</option>
                <option value="b">Posição B</option>
              </select>
            </Campo>
          </div>
          <div className="pev-publicacao">
            <label>
              <CheckboxComAjuda
                checked={partida.publicado}
                onChange={(e) => setPartida({ ...partida, publicado: e.target.checked })}
                explicacao={descricaoCheckbox("partida")}
                aria-label={"Publicar jogo na chave pública"}
              />
              <span>Publicar jogo na chave pública</span>
            </label>
            <p>
              Use rascunho para jogos que ainda precisam de revisão, mesmo em campeonatos já
              publicados.
            </p>
          </div>
          <div>
            <button
              type="button"
              className="pev-botao"
              onClick={() => setPartida(null)}
              disabled={salvando}
            >
              Cancelar
            </button>
            <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
              Salvar jogo
            </button>
          </div>
        </form>
      )}

      <PreviaChave
        fases={fases}
        partidas={jogos}
        abrirResultado={abrirResultado}
        trocar={trocar}
        salvando={salvando}
        erro={erro}
        sucesso={sucesso}
      />
      {!fases.length && (
        <EstadoVazio
          titulo="Chave ainda não gerada"
          texto="Volte à etapa de turmas para gerar o mata-mata ou adicione uma fase manualmente."
        />
      )}
    </>
  );
}

function PreviaChave({
  fases,
  partidas,
  abrirResultado,
  trocar,
  salvando,
  erro,
  sucesso,
}: {
  erro?: string;
  sucesso?: string;
  fases: Fase[];
  partidas: Partida[];
  abrirResultado?: (jogo: Partida) => void;
  trocar?: (origem: PosicaoChave, destino: PosicaoChave) => void;
  salvando?: boolean;
}) {
  const podeTrocar =
    trocar &&
    !partidas.some(
      (jogo) =>
        jogo.situacao === "em_andamento" ||
        jogo.placarA !== null ||
        jogo.placarB !== null ||
        (jogo.vencedorId !== null && jogo.formaVitoria !== "bye"),
    );
  return (
    <ChaveInterativa
      erro={erro}
      sucesso={sucesso}
      fases={fases.map((fase) => ({ ...fase, id: Number(fase.id) }))}
      partidas={partidas.map((jogo) => ({
        ...jogo,
        id: Number(jogo.id),
        faseId: Number(jogo.faseId),
        participanteAId: jogo.participanteAId === null ? null : Number(jogo.participanteAId),
        participanteBId: jogo.participanteBId === null ? null : Number(jogo.participanteBId),
        vencedorId: jogo.vencedorId === null ? null : Number(jogo.vencedorId),
        proximaPartidaId: jogo.proximaPartidaId === null ? null : Number(jogo.proximaPartidaId),
        placarPublicado: true,
      }))}
      abrirJogo={
        abrirResultado
          ? (jogo) => {
              const original = partidas.find((item) => String(item.id) === String(jogo.id));
              if (original) abrirResultado(original);
            }
          : undefined
      }
      trocar={podeTrocar ? trocar : undefined}
      desabilitado={salvando}
    />
  );
}

function EntradaTurmas({
  texto,
  setTexto,
  adicionar,
  salvando,
}: {
  texto: string;
  setTexto: (valor: string) => void;
  adicionar: (nomes: string[]) => Promise<boolean>;
  salvando: boolean;
}) {
  const turmas = separarTurmas(texto);
  const invalidas = turmas.filter((turma) => !padraoTurmaInterclasse.test(turma));
  return (
    <form
      className="ic-lote"
      onSubmit={async (evento) => {
        evento.preventDefault();
        if (salvando || !turmas.length || turmas.length > 128 || invalidas.length) return;
        if (await adicionar(turmas)) setTexto("");
      }}
    >
      <h3>Adicione todas as turmas de uma vez</h3>
      <p>
        Separe por espaços ou linhas. Use a série (6 a 9 ou 1 a 3) seguida de 1 a 3 letras, como{" "}
        <strong>6A 9B 1J 2DS</strong>. Ao adicionar, cada nome vira um participante com o nome
        cadastrado; os campos opcionais ficam vazios.
      </p>
      <label>
        <span className="somente-leitor">Lista de turmas</span>
        <textarea
          rows={4}
          value={texto}
          aria-invalid={invalidas.length > 0}
          aria-describedby="ic-formato-turmas"
          onChange={(e) => setTexto(e.target.value.toUpperCase())}
          placeholder="6A 7B 8C 9A 1J 2DS 3C"
          disabled={salvando}
          maxLength={12000}
        />
      </label>
      <div className="ic-turmas" role="group" aria-label="Turmas que serão adicionadas">
        {turmas.slice(0, 128).map((turma, indice) => (
          <span
            className={padraoTurmaInterclasse.test(turma) ? undefined : "ic-turma-invalida"}
            key={indice}
          >
            {turma}
          </span>
        ))}
      </div>
      <p id="ic-formato-turmas" role={invalidas.length ? "alert" : undefined}>
        {invalidas.length
          ? `Corrija as turmas destacadas: ${invalidas.slice(0, 8).join(", ")}. Exemplo válido: 2DS.`
          : "Cada turma será cadastrada com seu nome. Nome exibido e apelido continuam opcionais."}
      </p>
      <div className="ic-lote-acoes">
        <small aria-live="polite">
          {turmas.length} turmas identificadas · até 128 por campeonato
        </small>
        <button
          type="submit"
          className="pev-botao pev-botao--primario"
          disabled={!turmas.length || salvando || turmas.length > 128 || invalidas.length > 0}
        >
          {salvando ? "Adicionando…" : "Adicionar turmas"}
        </button>
      </div>
    </form>
  );
}

function EtapaRevisao({
  formulario,
  participantes,
  detalhes,
}: {
  formulario: FormularioCampeonato;
  participantes: Participante[];
  detalhes: DetalhesCampeonato | null;
}) {
  const alertas = [
    !formulario.nome && "Nome não informado",
    !formulario.modalidade && "Modalidade não informada",
    participantes.length < 2 && "Menos de dois participantes",
    !detalhes?.fases.length && "Chave ainda não gerada",
    !formulario.dataInicial && "Data inicial não informada",
  ].filter(Boolean) as string[];
  return (
    <>
      <div className="pev-revisao">
        <article>
          <span>Campeonato</span>
          <strong>{formulario.nome || "Não informado"}</strong>
          <p>
            {[formulario.edicao || formulario.ano, formulario.modalidade, formulario.categoria]
              .filter(Boolean)
              .join(" · ") || "Complete as informações básicas."}
          </p>
        </article>
        <article>
          <span>Participantes</span>
          <strong>{participantes.length}</strong>
          <p>
            {participantes.map((item) => item.nomeExibicao || item.nome).join(", ") ||
              "Nenhum participante"}
          </p>
        </article>
        <article>
          <span>Estrutura</span>
          <strong>
            {detalhes?.fases.length ?? 0} fase(s) · {detalhes?.partidas.length ?? 0} jogo(s)
          </strong>
          <p>{formatos.find(([valor]) => valor === formulario.formato)?.[1]}</p>
        </article>
      </div>
      {alertas.length ? (
        <div className="pev-aviso pev-aviso--atencao">
          <strong>Revise antes de publicar:</strong>
          <ul>
            {alertas.map((alerta) => (
              <li key={alerta}>{alerta}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="pev-aviso pev-aviso--sucesso">
          Informações essenciais preenchidas. Confira a prévia da chave e siga para a publicação.
        </p>
      )}
      <PreviaChave fases={detalhes?.fases ?? []} partidas={detalhes?.partidas ?? []} />
    </>
  );
}
// reúne as ações finais sem misturar rascunho e publicação
function EtapaPublicacao({
  formulario,
  mudar,
  participantes,
  detalhes,
  salvar,
  salvarRascunho,
  campeaoSelecionado,
  setCampeaoSelecionado,
  definirCampeao,
  salvando,
}: {
  formulario: FormularioCampeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  participantes: Participante[];
  detalhes: DetalhesCampeonato | null;
  salvar: () => void;
  salvarRascunho: () => void;
  campeaoSelecionado: string;
  setCampeaoSelecionado: (valor: string) => void;
  definirCampeao: () => void;
  salvando: boolean;
}) {
  const pronto = Boolean(formulario.nome && formulario.modalidade && participantes.length >= 2);
  return (
    <div className="pev-publicar-campeonato">
      <h3>Publicar no portal</h3>
      <label>
        <CheckboxComAjuda
          checked={formulario.chavePublicada}
          onChange={(evento) => mudar("chavePublicada", evento.target.checked)}
          explicacao={descricaoCheckbox("chavePublicada")}
          aria-label={
            "Publicar a chave e os jogos A página poderá mostrar fases, confrontos e placares marcados como públicos."
          }
        />
        <span>
          <strong>Publicar a chave e os jogos</strong>
          <small>
            A página poderá mostrar fases, confrontos e placares marcados como públicos.
          </small>
        </span>
      </label>
      <div className="pev-resumo-publicacao">
        <strong>
          {detalhes?.partidas.length ?? 0} jogos · {participantes.length} participantes
        </strong>
        <p>
          {pronto
            ? "Confira os dados e escolha como salvar. Publicar disponibiliza esta edição no portal. A opção ao lado mantém a edição no painel."
            : "Complete nome, modalidade e ao menos dois participantes."}
        </p>
      </div>
      <div className="pev-acoes-formulario">
        <button type="button" className="pev-botao" onClick={salvarRascunho} disabled={salvando}>
          {salvando
            ? "Salvando…"
            : detalhes?.item.publicado
              ? "Tirar do público"
              : detalhes?.item.jaPublicado
                ? "Salvar fora do público"
                : "Salvar rascunho"}
        </button>
        <button
          type="button"
          className="pev-botao pev-botao--primario"
          onClick={salvar}
          disabled={!pronto || salvando}
        >
          {salvando ? "Salvando…" : "Salvar e publicar campeonato"}
        </button>
      </div>
      <div className="pev-encerrar-campeonato">
        <h3>Encerrar campeonato</h3>
        <p>
          Use somente depois de conferir todos os resultados. Esta ação registra o campeão e muda a
          situação para encerrado.
        </p>
        <label>
          <span>Campeão</span>
          <select
            value={campeaoSelecionado}
            onChange={(evento) => setCampeaoSelecionado(evento.target.value)}
          >
            <option value="">Escolha o participante</option>
            {participantes
              .filter((item) => item.ativo && item.id !== undefined)
              .map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.nomeExibicao || item.nome}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          className="pev-botao pev-botao--perigoso"
          onClick={definirCampeao}
          disabled={!campeaoSelecionado || salvando}
        >
          Registrar campeão e encerrar
        </button>
      </div>
    </div>
  );
}

// edita os dados do jogo sem mostrar os controles da chave
function FormularioResultadoRapido({
  jogo,
  exigePlacar,
  resultado,
  setResultado,
  salvar,
  fechar,
  salvando,
  erro,
  carregarAtual,
}: {
  jogo: Partida;
  exigePlacar: boolean;
  resultado: ResultadoPartida;
  setResultado: (valor: ResultadoPartida) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  fechar: () => void;
  salvando: boolean;
  erro: string;
  carregarAtual?: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  // mantém o jogo acima da chave, inclusive em tela cheia
  useEffect(() => {
    const elemento = dialogo.current;
    const focoAnterior = document.activeElement as HTMLElement | null;
    elemento?.showModal();
    return () => {
      elemento?.close();
      focoAnterior?.focus();
    };
  }, []);
  // as folgas mantêm o vencedor automático
  const folga = jogo.formaVitoria === "bye";
  const temAdversarios = Boolean(resultado.participanteAId && resultado.participanteBId);
  const final = resultado.situacao === "encerrada" || resultado.situacao === "wo";
  const conferir = final && !mesmoResultado(jogo, resultado);
  const corrigindo =
    !folga && (jogo.vencedorId !== null || jogo.placarA !== null || jogo.placarB !== null);
  const nomeA = jogo.participanteANome || "A definir";
  const nomeB = jogo.participanteBNome || (folga ? "Folga" : "A definir");

  // sugere o vencedor pelo placar e permite escolher em caso de empate
  function mudarPlacar(campo: "placarA" | "placarB", valor: string) {
    const novo = { ...resultado, [campo]: valor };
    if (novo.placarA !== "" && novo.placarB !== "") {
      novo.vencedorId =
        Number(novo.placarA) > Number(novo.placarB)
          ? novo.participanteAId
          : Number(novo.placarB) > Number(novo.placarA)
            ? novo.participanteBId
            : "";
      novo.situacao = "encerrada";
      if (formaAutomatica(novo.formaVitoria) || resultado.situacao === "wo")
        novo.formaVitoria = novo.vencedorId ? "Placar" : "Desempate";
    }
    setResultado(novo);
  }

  return (
    <dialog
      ref={dialogo}
      className="ic-modal ic-modal-admin ic-modal-atualizacao"
      aria-labelledby={titulo}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
    >
      <form className="pev-resultado" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>ATUALIZAR JOGO · {jogo.rodada || `Jogo ${jogo.ordem}`}</small>
            <h3 id={titulo}>
              {nomeA} × {nomeB}
            </h3>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={fechar}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <MensagensPainel erro={erro} carregando={salvando} carregarAtual={carregarAtual} />
        {folga && (
          <p className="pev-aviso pev-aviso--atencao">
            Esta turma avança por folga. Você pode atualizar os detalhes; o avanço permanece
            automático.
          </p>
        )}
        {!folga && !temAdversarios && (
          <p className="pev-aviso pev-aviso--atencao">
            Os adversários serão preenchidos pelos jogos anteriores. Você já pode informar a data e
            os detalhes.
          </p>
        )}
        {corrigindo && (
          <p className="pev-aviso pev-aviso--atencao">
            Este jogo já tem resultado. Informe o motivo da correção; se ela afetar outros jogos,
            você verá uma confirmação antes de enviar.
          </p>
        )}
        <fieldset disabled={salvando} className="ic-campos-atualizacao">
          {!folga && (
            <>
              <div className="ic-placar-edicao">
                <Campo rotulo={nomeA}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={resultado.placarA}
                    onChange={(evento) => mudarPlacar("placarA", evento.target.value)}
                    disabled={!temAdversarios || resultado.situacao === "wo"}
                    required={conferir && exigePlacar && resultado.situacao !== "wo"}
                    placeholder="—"
                    aria-label={`Placar de ${nomeA}`}
                  />
                </Campo>
                <span aria-hidden="true">×</span>
                <Campo rotulo={nomeB}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={resultado.placarB}
                    onChange={(evento) => mudarPlacar("placarB", evento.target.value)}
                    disabled={!temAdversarios || resultado.situacao === "wo"}
                    required={conferir && exigePlacar && resultado.situacao !== "wo"}
                    placeholder="—"
                    aria-label={`Placar de ${nomeB}`}
                  />
                </Campo>
              </div>
              <div className="pev-grade-campos">
                <Campo rotulo="Situação">
                  <select
                    value={resultado.situacao}
                    onChange={(evento) =>
                      setResultado({
                        ...resultado,
                        situacao: evento.target.value,
                        ...(evento.target.value === "wo"
                          ? { placarA: "", placarB: "", formaVitoria: "W.O." }
                          : { formaVitoria: "" }),
                      })
                    }
                  >
                    <option value="data_a_definir">Data a definir</option>
                    <option value="agendada">Agendada</option>
                    <option value="em_andamento" disabled={!temAdversarios}>
                      Em andamento
                    </option>
                    <option value="encerrada" disabled={!temAdversarios}>
                      Encerrada
                    </option>
                    <option value="wo" disabled={!temAdversarios}>
                      Vitória por W.O.
                    </option>
                    <option value="adiada">Adiada</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                </Campo>
                {final && (
                  <Campo
                    rotulo="Vencedor"
                    dica="Em caso de empate, escolha quem avançou no desempate."
                  >
                    <select
                      value={resultado.vencedorId}
                      onChange={(evento) =>
                        setResultado({ ...resultado, vencedorId: evento.target.value })
                      }
                      required={conferir}
                    >
                      <option value="">Escolha o vencedor</option>
                      {resultado.participanteAId && (
                        <option value={resultado.participanteAId}>{nomeA}</option>
                      )}
                      {resultado.participanteBId && (
                        <option value={resultado.participanteBId}>{nomeB}</option>
                      )}
                    </select>
                  </Campo>
                )}
              </div>
            </>
          )}
          <div className="pev-grade-campos">
            <Campo rotulo="Data">
              <input
                type="date"
                value={resultado.data}
                onChange={(evento) => setResultado({ ...resultado, data: evento.target.value })}
              />
            </Campo>
            <Campo rotulo="Horário">
              <input
                type="time"
                value={resultado.horario}
                onChange={(evento) => setResultado({ ...resultado, horario: evento.target.value })}
              />
            </Campo>
            <Campo rotulo="Local" largo>
              <input
                value={resultado.local}
                onChange={(evento) => setResultado({ ...resultado, local: evento.target.value })}
              />
            </Campo>
            <Campo rotulo="Resumo do jogo" largo>
              <textarea
                rows={3}
                value={resultado.resumo}
                onChange={(evento) => setResultado({ ...resultado, resumo: evento.target.value })}
                placeholder="Conte como foi a partida…"
              />
            </Campo>
          </div>
          <details className="ic-detalhes-atualizacao">
            <summary>Mais informações do jogo</summary>
            <div className="pev-grade-campos">
              {final && !folga && (
                <Campo rotulo="Forma da vitória" largo>
                  <input
                    value={resultado.formaVitoria}
                    onChange={(evento) =>
                      setResultado({ ...resultado, formaVitoria: evento.target.value })
                    }
                    placeholder="Placar, pênaltis, desempate…"
                  />
                </Campo>
              )}
              <Campo rotulo="Destaques" largo>
                <textarea
                  rows={3}
                  value={resultado.destaques}
                  onChange={(evento) =>
                    setResultado({ ...resultado, destaques: evento.target.value })
                  }
                />
              </Campo>
              <Campo rotulo="Observações públicas" largo>
                <textarea
                  rows={3}
                  value={resultado.observacoesPublicas}
                  onChange={(evento) =>
                    setResultado({ ...resultado, observacoesPublicas: evento.target.value })
                  }
                />
              </Campo>
              <Campo rotulo="Observações internas" dica="Visíveis apenas no painel." largo>
                <textarea
                  rows={3}
                  value={resultado.observacoesInternas}
                  onChange={(evento) =>
                    setResultado({ ...resultado, observacoesInternas: evento.target.value })
                  }
                />
              </Campo>
            </div>
          </details>
          {corrigindo && (
            <Campo rotulo="Motivo da correção">
              <textarea
                rows={2}
                value={resultado.motivo}
                onChange={(evento) => setResultado({ ...resultado, motivo: evento.target.value })}
                required
              />
            </Campo>
          )}
          <p className="ic-aviso-envio">
            Ao enviar, os dados públicos deste jogo serão atualizados no portal.
          </p>
          <div className="pev-acoes-formulario">
            <button type="button" className="pev-botao" onClick={fechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="pev-botao pev-botao--primario">
              {salvando ? "Enviando…" : "Enviar"}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}

function FormularioResultado({
  jogo,
  fases,
  partidas,
  participantes,
  resultado,
  setResultado,
  salvar,
  fechar,
  salvando,
  erro,
  carregarAtual,
}: {
  jogo: Partida;
  fases: Fase[];
  partidas: Partida[];
  participantes: Participante[];
  resultado: ResultadoPartida;
  setResultado: (valor: ResultadoPartida) => void;
  salvar: (e: FormEvent<HTMLFormElement>) => void;
  fechar: () => void;
  salvando: boolean;
  erro: string;
  carregarAtual?: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const elemento = dialogo.current;
    const focoAnterior = document.activeElement as HTMLElement | null;
    elemento?.showModal();
    return () => {
      elemento?.close();
      focoAnterior?.focus();
    };
  }, []);
  const corrigindo = jogo.vencedorId !== null || jogo.placarA !== null || jogo.placarB !== null;
  const final = resultado.situacao === "encerrada" || resultado.situacao === "wo";
  const emUso = participantes.filter((item) => item.ativo && item.id !== undefined);
  // a turma retirada continua entre as opções do jogo que já era dela
  const participantesAtivos = [
    ...emUso,
    ...[
      { id: jogo.participanteAId, nome: jogo.participanteANome },
      { id: jogo.participanteBId, nome: jogo.participanteBNome },
    ].flatMap(({ id, nome }) =>
      id === null || emUso.some((item) => String(item.id) === String(id))
        ? []
        : [{ id, nome, nomeExibicao: `${nome} (retirada)` }],
    ),
  ];
  const nomeParticipante = (id: string) =>
    participantesAtivos.find((item) => String(item.id) === id)?.nomeExibicao ||
    participantesAtivos.find((item) => String(item.id) === id)?.nome ||
    "Participante";
  const proximasPartidas = partidas.filter((item) => String(item.id) !== String(jogo.id));

  return (
    <dialog
      ref={dialogo}
      className="ic-modal ic-modal-admin"
      aria-labelledby="ic-editor-jogo"
      onCancel={(e) => {
        e.preventDefault();
        fechar();
      }}
    >
      <form className="pev-resultado" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>{corrigindo ? "CORREÇÃO COM HISTÓRICO" : "EDIÇÃO DO JOGO E RESULTADO"}</small>
            <h3 id="ic-editor-jogo">
              {jogo.participanteANome || "A definir"} × {jogo.participanteBNome || "A definir"}
            </h3>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={fechar}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <MensagensPainel erro={erro} carregando={salvando} carregarAtual={carregarAtual} />
        {corrigindo && (
          <p className="pev-aviso pev-aviso--atencao">
            Qualquer alteração deste jogo será registrada no histórico e exige um motivo. Mudar
            vencedor, participantes ou avanço pode afetar partidas posteriores e exigir nova
            confirmação.
          </p>
        )}
        {corrigindo && !final && (
          <p className="pev-aviso pev-aviso--atencao">
            Ao retirar o estado final, o placar, o vencedor e a forma de vitória serão limpos com
            registro histórico.
          </p>
        )}
        <div className="pev-grade-campos pev-grade-campos--tres">
          <Campo rotulo="Fase">
            <select
              value={resultado.faseId}
              onChange={(e) => setResultado({ ...resultado, faseId: e.target.value })}
              required
            >
              <option value="">Escolha a fase</option>
              {[...fases]
                .sort((a, b) => a.ordem - b.ordem)
                .map((fase) => (
                  <option value={String(fase.id)} key={fase.id}>
                    {fase.nome}
                  </option>
                ))}
            </select>
          </Campo>
          <Campo rotulo="Rodada">
            <input
              value={resultado.rodada}
              onChange={(e) => setResultado({ ...resultado, rodada: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Ordem na fase">
            <input
              type="number"
              min={0}
              value={resultado.ordem}
              onChange={(e) => setResultado({ ...resultado, ordem: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Participante A">
            <select
              value={resultado.participanteAId}
              onChange={(e) =>
                setResultado({
                  ...resultado,
                  participanteAId: e.target.value,
                  formaVitoria: formaComTurmas(
                    resultado.formaVitoria,
                    e.target.value,
                    resultado.participanteBId,
                  ),
                  vencedorId:
                    resultado.vencedorId &&
                    resultado.vencedorId !== e.target.value &&
                    resultado.vencedorId !== resultado.participanteBId
                      ? ""
                      : resultado.vencedorId,
                })
              }
            >
              <option value="">A definir</option>
              {participantesAtivos.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.nomeExibicao || item.nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Participante B">
            <select
              value={resultado.participanteBId}
              onChange={(e) =>
                setResultado({
                  ...resultado,
                  participanteBId: e.target.value,
                  formaVitoria: formaComTurmas(
                    resultado.formaVitoria,
                    resultado.participanteAId,
                    e.target.value,
                  ),
                  vencedorId:
                    resultado.vencedorId &&
                    resultado.vencedorId !== e.target.value &&
                    resultado.vencedorId !== resultado.participanteAId
                      ? ""
                      : resultado.vencedorId,
                })
              }
            >
              <option value="">A definir</option>
              {participantesAtivos.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.nomeExibicao || item.nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Situação">
            <select
              value={resultado.situacao}
              onChange={(e) =>
                setResultado({
                  ...resultado,
                  situacao: e.target.value,
                  ...(e.target.value === "wo"
                    ? { placarA: "", placarB: "", formaVitoria: "W.O." }
                    : resultado.situacao === "wo"
                      ? { formaVitoria: "" }
                      : {}),
                })
              }
            >
              <option value="agendada">Agendada</option>
              <option value="em_andamento">Em andamento</option>
              <option value="encerrada">Encerrada</option>
              <option value="adiada">Adiada</option>
              <option value="cancelada">Cancelada</option>
              <option value="wo">Vitória por W.O.</option>
              <option value="data_a_definir">Data a definir</option>
            </select>
          </Campo>
          <Campo rotulo="Data">
            <input
              type="date"
              value={resultado.data}
              onChange={(e) => setResultado({ ...resultado, data: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Horário">
            <input
              type="time"
              value={resultado.horario}
              onChange={(e) => setResultado({ ...resultado, horario: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Local">
            <input
              value={resultado.local}
              onChange={(e) => setResultado({ ...resultado, local: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Próxima partida do vencedor">
            <select
              value={resultado.proximaPartidaId}
              onChange={(e) =>
                setResultado({
                  ...resultado,
                  proximaPartidaId: e.target.value,
                  proximaPosicao: e.target.value ? resultado.proximaPosicao : "",
                })
              }
            >
              <option value="">Sem avanço configurado</option>
              {proximasPartidas.map((item) => (
                <option value={String(item.id)} key={item.id}>
                  {fases.find((fase) => String(fase.id) === String(item.faseId))?.nome || "Fase"} —{" "}
                  {item.rodada || `Jogo ${item.ordem}`}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Posição na próxima partida">
            <select
              value={resultado.proximaPosicao}
              disabled={!resultado.proximaPartidaId}
              onChange={(e) =>
                setResultado({
                  ...resultado,
                  proximaPosicao: e.target.value as ResultadoPartida["proximaPosicao"],
                })
              }
            >
              <option value="">Escolha a posição</option>
              <option value="a">Participante A</option>
              <option value="b">Participante B</option>
            </select>
          </Campo>
          {final && (
            <>
              <Campo rotulo={`Placar — ${nomeParticipante(resultado.participanteAId)}`}>
                <input
                  type="number"
                  min={0}
                  value={resultado.placarA}
                  disabled={resultado.situacao === "wo"}
                  onChange={(e) => setResultado({ ...resultado, placarA: e.target.value })}
                />
              </Campo>
              <Campo rotulo={`Placar — ${nomeParticipante(resultado.participanteBId)}`}>
                <input
                  type="number"
                  min={0}
                  value={resultado.placarB}
                  disabled={resultado.situacao === "wo"}
                  onChange={(e) => setResultado({ ...resultado, placarB: e.target.value })}
                />
              </Campo>
              <Campo rotulo="Vencedor">
                <select
                  value={resultado.vencedorId}
                  onChange={(e) => setResultado({ ...resultado, vencedorId: e.target.value })}
                >
                  <option value="">Ainda não definido</option>
                  {resultado.participanteAId && (
                    <option value={resultado.participanteAId}>
                      {nomeParticipante(resultado.participanteAId)}
                    </option>
                  )}
                  {resultado.participanteBId && (
                    <option value={resultado.participanteBId}>
                      {nomeParticipante(resultado.participanteBId)}
                    </option>
                  )}
                </select>
              </Campo>
              <Campo rotulo="Forma da vitória">
                <input
                  value={resultado.formaVitoria}
                  onChange={(e) => setResultado({ ...resultado, formaVitoria: e.target.value })}
                  placeholder="Placar, W.O., decisão…"
                />
              </Campo>
            </>
          )}
          <Campo rotulo="Publicação do placar">
            <select
              value={resultado.placarPublicado ? "sim" : "nao"}
              onChange={(e) =>
                setResultado({ ...resultado, placarPublicado: e.target.value === "sim" })
              }
            >
              <option value="nao">Ocultar placar</option>
              <option value="sim">Mostrar placar</option>
            </select>
          </Campo>
          <Campo rotulo="Visibilidade do jogo">
            <select
              value={resultado.publicado ? "sim" : "nao"}
              onChange={(e) => setResultado({ ...resultado, publicado: e.target.value === "sim" })}
            >
              <option value="nao">Jogo em rascunho</option>
              <option value="sim">Jogo publicado</option>
            </select>
          </Campo>
          <Campo rotulo="Resumo da partida" largo>
            <textarea
              rows={4}
              value={resultado.resumo}
              onChange={(e) => setResultado({ ...resultado, resumo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Destaques" largo>
            <textarea
              rows={3}
              value={resultado.destaques}
              onChange={(e) => setResultado({ ...resultado, destaques: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Observações públicas">
            <textarea
              rows={3}
              value={resultado.observacoesPublicas}
              onChange={(e) => setResultado({ ...resultado, observacoesPublicas: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Observações internas">
            <textarea
              rows={3}
              value={resultado.observacoesInternas}
              onChange={(e) => setResultado({ ...resultado, observacoesInternas: e.target.value })}
            />
          </Campo>
          {corrigindo && (
            <Campo
              rotulo="Motivo da correção"
              dica="Obrigatório para qualquer mudança após existir resultado."
              largo
            >
              <textarea
                rows={3}
                value={resultado.motivo}
                onChange={(e) => setResultado({ ...resultado, motivo: e.target.value })}
                required
              />
            </Campo>
          )}
        </div>
        <div className="pev-acoes-formulario">
          <button type="button" className="pev-botao" onClick={fechar} disabled={salvando}>
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando
              ? "Verificando impacto…"
              : corrigindo
                ? "Verificar e salvar correção"
                : final
                  ? "Registrar resultado"
                  : "Salvar jogo"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function normalizarCampeonato(item: Record<string, unknown>): Campeonato {
  const campeao =
    item.campeao && typeof item.campeao === "object"
      ? (item.campeao as Record<string, unknown>)
      : {};
  return {
    id: (item.id as Identificador) ?? crypto.randomUUID(),
    slug: obterTexto(item, "slug"),
    nome: obterTexto(item, "nome", "titulo"),
    edicao: obterTexto(item, "edicao"),
    ano: item.ano === null || item.ano === undefined ? null : obterNumero(item, "ano"),
    modalidade: obterTexto(item, "modalidade"),
    categoria: obterTexto(item, "categoria"),
    turno: obterTexto(item, "turno"),
    descricao: obterTexto(item, "descricao"),
    premiacao: obterTexto(item, "premiacao"),
    regulamento: obterTexto(item, "regulamento"),
    organizacao: obterTexto(item, "organizacao"),
    locais: obterTexto(item, "locais", "local"),
    observacoesPublicas: obterTexto(item, "observacoesPublicas"),
    observacoesInternas: obterTexto(item, "observacoesInternas"),
    formato: obterTexto(item, "formato") || "mata_mata",
    situacao: obterTexto(item, "situacao") || "proximo",
    faseAtual: obterTexto(item, "faseAtual"),
    dataInicial: obterTexto(item, "dataInicial"),
    dataFinal: obterTexto(item, "dataFinal"),
    imagemCapaUrl: obterTexto(item, "imagemCapaUrl"),
    chavePublicada: obterBooleano(item, "chavePublicada"),
    publicado: obterBooleano(item, "publicado"),
    jaPublicado: obterBooleano(item, "jaPublicado"),
    ativo: obterBooleano(item, "ativo", true),
    diferencaMaximaAnos:
      item.diferencaMaximaAnos == null ? null : obterNumero(item, "diferencaMaximaAnos"),
    campeaoNome: obterTexto(campeao, "nome") || obterTexto(item, "campeaoNome"),
    atualizadoEm: obterTexto(item, "atualizadoEm") || undefined,
  };
}
function normalizarDetalhes(resposta: Record<string, unknown>): DetalhesCampeonato {
  const item =
    resposta.item && typeof resposta.item === "object"
      ? (resposta.item as Record<string, unknown>)
      : resposta;
  return {
    item: normalizarCampeonato(item),
    participantes: (Array.isArray(resposta.participantes)
      ? (resposta.participantes as Record<string, unknown>[])
      : []
    ).map((p) => ({
      id: p.id as Identificador,
      nome: obterTexto(p, "nome"),
      nomeExibicao: obterTexto(p, "nomeExibicao"),
      apelido: obterTexto(p, "apelido"),
      posicaoInicial: obterNumero(p, "posicaoInicial"),
      ativo: obterBooleano(p, "ativo", true),
    })),
    fases: (Array.isArray(resposta.fases) ? (resposta.fases as Record<string, unknown>[]) : []).map(
      (f) => ({
        id: f.id as Identificador,
        nome: obterTexto(f, "nome"),
        ordem: obterNumero(f, "ordem"),
        tipo: obterTexto(f, "tipo"),
        quantidadeJogos: obterNumero(f, "quantidadeJogos"),
        publicado: obterBooleano(f, "publicado"),
        ativo: obterBooleano(f, "ativo", true),
      }),
    ),
    partidas: (Array.isArray(resposta.partidas)
      ? (resposta.partidas as Record<string, unknown>[])
      : []
    ).map(normalizarPartida),
    documentos: (Array.isArray(resposta.documentos)
      ? (resposta.documentos as Record<string, unknown>[])
      : []
    ).map(normalizarDocumentoCampeonato),
    atualizacoes: (Array.isArray(resposta.atualizacoes)
      ? (resposta.atualizacoes as Record<string, unknown>[])
      : []
    ).map(normalizarAtualizacaoCampeonato),
  };
}
function normalizarPartida(p: Record<string, unknown>): Partida {
  const numeroOuNulo = (chave: string) =>
    p[chave] === null || p[chave] === undefined ? null : Number(p[chave]);
  return {
    versao: Number(p.versao),
    id: p.id as Identificador,
    faseId: p.faseId as Identificador,
    rodada: obterTexto(p, "rodada"),
    ordem: obterNumero(p, "ordem"),
    participanteAId: p.participanteAId as Identificador | null,
    participanteBId: p.participanteBId as Identificador | null,
    participanteANome: obterTexto(p, "participanteANome"),
    participanteBNome: obterTexto(p, "participanteBNome"),
    placarA: numeroOuNulo("placarA"),
    placarB: numeroOuNulo("placarB"),
    vencedorId: p.vencedorId as Identificador | null,
    vencedorNome: obterTexto(p, "vencedorNome"),
    formaVitoria: obterTexto(p, "formaVitoria"),
    data: obterTexto(p, "data"),
    horario: obterTexto(p, "horario"),
    local: obterTexto(p, "local"),
    situacao: obterTexto(p, "situacao") || "agendada",
    placarPublicado: obterBooleano(p, "placarPublicado"),
    resumo: obterTexto(p, "resumo"),
    destaques: obterTexto(p, "destaques"),
    observacoesPublicas: obterTexto(p, "observacoesPublicas"),
    observacoesInternas: obterTexto(p, "observacoesInternas"),
    proximaPartidaId: p.proximaPartidaId as Identificador | null,
    proximaPosicao: (obterTexto(p, "proximaPosicao") as "" | "a" | "b") || "",
    publicado: obterBooleano(p, "publicado"),
  };
}
function normalizarDocumentoCampeonato(item: Record<string, unknown>): DocumentoCampeonato {
  return {
    jaPublicado: obterBooleano(item, "jaPublicado"),
    id: item.id as Identificador | undefined,
    titulo: obterTexto(item, "titulo"),
    tipo: obterTexto(item, "tipo") || "anexo",
    descricao: obterTexto(item, "descricao"),
    arquivoUrl: obterTexto(item, "arquivoUrl", "url"),
    linkExterno: obterTexto(item, "linkExterno", "link"),
    ordem: obterNumero(item, "ordem"),
    publicado: obterBooleano(item, "publicado"),
    ativo: obterBooleano(item, "ativo", true),
  };
}
function normalizarAtualizacaoCampeonato(item: Record<string, unknown>): AtualizacaoCampeonato {
  return {
    jaPublicado: obterBooleano(item, "jaPublicado"),
    id: item.id as Identificador | undefined,
    titulo: obterTexto(item, "titulo"),
    texto: obterTexto(item, "texto", "descricao"),
    data: obterTexto(item, "data"),
    ordem: obterNumero(item, "ordem"),
    publicado: Object.hasOwn(item, "publicado") ? obterBooleano(item, "publicado") : undefined,
    ativo: Object.hasOwn(item, "ativo") ? obterBooleano(item, "ativo", true) : undefined,
    atualizadoEm: obterTexto(item, "atualizadoEm") || undefined,
  };
}
