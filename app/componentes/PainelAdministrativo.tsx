"use client";

// explica as opções de marcar sem alterar seu funcionamento
import CheckboxComAjuda, { descricaoCheckbox } from "./CheckboxComAjuda";

import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  configuracaoPainel,
  tiposConteudoPainel,
  type CampoPainel,
  limiteTextoConteudo,
} from "../conteudo/campos-painel";
import { ordenarRegistrosMaisRecentes } from "../conteudo/ordenacao";
import type { RegistroConteudo, TipoConteudo, NoticiaGecep, MembroGecep } from "../conteudo/tipos";
import PainelMapaColegio from "./PainelMapaColegio";
import PainelTurmas from "./PainelTurmas";
import PainelEventosInternos from "./PainelEventosInternos";
import PainelInterclasses from "./PainelInterclasses";
import PainelReunioes from "./PainelReunioes";
import PainelRepresentantes from "./PainelRepresentantes";
import PainelDocumentos from "./PainelDocumentos";
import NoticiasPainel from "./NoticiasPainel";
// acrescenta as páginas modulares e a edição dos dias escolares
import PainelCalendarioEscolar from "./PainelCalendarioEscolar";
import PainelModulos from "./PainelModulos";
import { tiposConteudoRemoviveis } from "../conteudo/tipos";
import { confirmarNoPainel, confirmarPublicacao } from "./confirmacao-painel";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import AprovacaoSenha, { PainelDoTitular } from "./AprovacaoSenha";
import PainelSenhas from "./PainelSenhas";
import PainelCargos from "./PainelCargos";
import PainelHistoricoAcessos from "./PainelHistoricoAcessos";
import PainelConsulta from "./PainelConsulta";
import PainelMensagens from "./PainelMensagens";
import {
  areaRestrita,
  areasPainel,
  cargoComPermissoes,
  podeAcessar,
  recursoConteudo,
  type RecursoPainel,
} from "../lib/cargos";
import type { UsuarioPainel } from "../lib/sessao";
import { confirmarEncerramentoDestaque } from "./encerrar-destaque";
import { useSaidaPainel } from "./useSaidaPainel";
import EscolherArquivo from "./BibliotecaArquivos";
import SeletorPagina from "./SeletorPagina";
import SeletorAno from "./SeletorAno";
import ArquivoMovimentos from "./ArquivoMovimentos";
import { anoDoPortal, dataDoPortal } from "../conteudo/periodos";
import { tiposComAno, anoDoRegistro } from "../conteudo/ciclos";
// liga a composição da equipe às vagas do estatuto
import CamposCargoEquipe from "./CamposCargoEquipe";
import PeriodoGestao from "./PeriodoGestao";
import CamposMidiaChapa from "./CamposMidiaChapa";
import FotoEquipe from "./FotoEquipe";
import type { ChapaGecep, FotoChapa, LinkChapa } from "../conteudo/tipos";
import AjusteFotoEquipe from "./AjusteFotoEquipe";
import CamposContatoEquipe from "./CamposContatoEquipe";
import { contatosDoMembro, type ContatoEquipe } from "../conteudo/contatos-equipe";
import { apresentacaoMembro, cargoDaFicha } from "../lib/equipe";
import { enquadramentoDaFoto, enquadramentoInicial } from "../conteudo/foto-equipe";
import { confirmarSaida, useAvisoMudancas } from "./painel-eventos-comum";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import SessaoEncerrada from "./SessaoEncerrada";
import { enviando } from "../lib/envios";
import { valorMaximo } from "../lib/entrada";
import { ErroRequisicao, requisitar, textoDoErro } from "../lib/requisicao";
import { reduzirImagem } from "../lib/reduzir-imagem";

// define os valores aceitos nos campos
type ValorCampo = string | number | boolean;
// identifica as novas áreas administrativas especializadas
type SecaoEventosPainel =
  "eventos-internos" | "interclasses" | "reunioes" | "representantes" | "turmas";

// mostra a área administrativa
export default function PainelAdministrativo({ usuario }: { usuario: UsuarioPainel }) {
  const mostrarResultado = useResultadoPublicacao();
  const cargo = cargoComPermissoes(usuario.cargo, usuario.permissoes)!;
  const nomeUsuario = `${usuario.nome} · ${cargo.nome}`;
  const pode = (recurso: RecursoPainel, escrita = false) =>
    podeAcessar(usuario.cargo, recurso, escrita, usuario.permissoes);
  const [cargosAbertos, setCargosAbertos] = useState(false);
  const permiteConteudo = (item: TipoConteudo) =>
    item === "documentos"
      ? ["documentos", "arquivos", "oficiais"].some((recurso) => pode(recurso as RecursoPainel))
      : pode(recursoConteudo(item));
  const primeiroTipo = tiposConteudoPainel.find(
    (item) => item !== "eventos" && permiteConteudo(item),
  );
  const [secaoServico, setSecaoServico] = useState<"calendario-escolar" | "paginas" | null>(
    !primeiroTipo && pode("paginas") ? "paginas" : null,
  );
  const primeiraSecao =
    !primeiroTipo && !pode("paginas")
      ? (
          [
            ["eventos", "eventos-internos"],
            ["interclasses", "interclasses"],
            ["reunioes", "reunioes"],
            ["representantes", "representantes"],
            ["turmas", "turmas"],
          ] as const
        ).find(([recurso]) => pode(recurso))?.[1]
      : undefined;
  const [secaoSenhas, setSecaoSenhas] = useState<"registro" | "troca" | null>(
    !primeiroTipo &&
      !pode("paginas") &&
      !primeiraSecao &&
      !pode("mapa") &&
      !pode("mensagens") &&
      usuario.titular
      ? "troca"
      : null,
  );
  const senhasAbertas = Boolean(secaoSenhas);
  const conteudoPainel = useRef<HTMLDivElement>(null);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  // guarda a seção de conteúdo atual
  const [noticiaOriginal, setNoticiaOriginal] = useState<NoticiaGecep | null>(null);
  const [revisaoNoticias, setRevisaoNoticias] = useState(0);
  const [noticiaJaPublicada, setNoticiaJaPublicada] = useState(false);
  const [cancelarNoticia, setCancelarNoticia] = useState(false);
  const janelaCancelar = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (cancelarNoticia) janelaCancelar.current?.showModal();
  }, [cancelarNoticia]);
  const [tipo, setTipo] = useState<TipoConteudo>(primeiroTipo || "noticias");
  const [abaDocumentos, setAbaDocumentos] = useState<"arquivos" | "normas" | "publicacoes">(
    pode("arquivos") ? "arquivos" : pode("oficiais") ? "normas" : "publicacoes",
  );
  // controla a seção de mensagens
  const [mensagensAbertas, setMensagensAbertas] = useState(
    !primeiroTipo && !pode("paginas") && !primeiraSecao && !pode("mapa") && pode("mensagens"),
  );
  // controla a seção do mapa
  const [mapaAberto, setMapaAberto] = useState(
    !primeiroTipo && !pode("paginas") && !primeiraSecao && pode("mapa"),
  );
  // controla as áreas especializadas de eventos e representação
  const [secaoEventos, setSecaoEventos] = useState<SecaoEventosPainel | null>(
    primeiraSecao || null,
  );
  // guarda os registros carregados
  const [anoConteudo, setAnoConteudo] = useState(String(anoDoPortal()));
  const [arquivoConteudo, setArquivoConteudo] = useState(false);
  const [arquivoMovimentos, setArquivoMovimentos] = useState(false);
  const [itens, setItens] = useState<RegistroConteudo[]>([]);
  // controla o carregamento
  const [carregando, setCarregando] = useState(true);
  // guarda a mensagem de erro
  const [erro, setErro] = useErro();
  // separa a falha da lista para uma ação não esconder o aviso
  const [erroLista, setErroLista] = useState("");
  const [tentativa, setTentativa] = useState(0);
  // mostra qual registro está sendo alterado na lista
  const [acaoLista, setAcaoLista] = useState<{ id: number; excluir: boolean } | null>(null);
  // guarda falha de arquivar/excluir que chegou depois de trocar de seção
  const [avisoAcao, setAvisoAcao] = useState<{ itemId: number; texto: string } | null>(null);
  // guarda os campos do formulário
  const [formulario, setFormulario] = useState<Record<string, ValorCampo> | null>(null);
  const [contatosEquipe, setContatosEquipe] = useState<ContatoEquipe[]>([]);
  const [enquadramentoFoto, setEnquadramentoFoto] = useState(enquadramentoInicial);
  const [senhaProximaGestao, setSenhaProximaGestao] = useState("");
  const [fotosChapa, setFotosChapa] = useState<FotoChapa[]>([]);
  const [linksChapa, setLinksChapa] = useState<LinkChapa[]>([]);
  // guarda o registro em edição
  const [idEditando, setIdEditando] = useState<number | null>(null);
  // controla a publicação do registro
  const [publicado, setPublicado] = useState(true);
  // controla o salvamento
  const [salvando, setSalvando] = useState(false);
  // reúne o estado não salvo do editor legado e do painel especializado aberto
  const [conteudoSujo, setConteudoSujo] = useState(false);
  const [painelFilhoSujo, setPainelFilhoSujo] = useState(false);

  const estadoSujo = conteudoSujo || painelFilhoSujo;
  useAvisoMudancas(estadoSujo);

  // mantém a janela aberta enquanto o envio não termina
  useEffect(() => {
    function segurarEsc(evento: KeyboardEvent) {
      if (evento.key !== "Escape" || !enviando()) return;
      // os avisos abertos por cima continuam fechando
      const alvo = evento.target instanceof Element ? evento.target : null;
      if (!alvo?.closest("[data-confirmacao], .dialogo-sessao")) evento.preventDefault();
    }
    document.addEventListener("keydown", segurarEsc, true);
    return () => document.removeEventListener("keydown", segurarEsc, true);
  }, []);

  // identifica a seção atual para saber quando uma ação da lista terminou após trocar de seção
  const secaoAtual = cargosAbertos
    ? "cargos"
    : historicoAberto
      ? "historico"
      : secaoSenhas
        ? `senhas:${secaoSenhas}`
        : secaoServico
          ? `servico:${secaoServico}`
          : mapaAberto
            ? "mapa"
            : mensagensAbertas
              ? "mensagens"
              : secaoEventos
                ? `eventos:${secaoEventos}`
                : tipo === "documentos"
                  ? `documentos:${abaDocumentos}`
                  : `conteudo:${tipo}`;
  const secaoRef = useRef(secaoAtual);
  useLayoutEffect(() => {
    secaoRef.current = secaoAtual;
  }, [secaoAtual]);

  // escolhe a configuração da seção
  const configuracao = configuracaoPainel[tipo];

  // carrega os registros da seção atual
  useEffect(() => {
    if (
      usuario.provisoria ||
      tipo === "noticias" ||
      cargosAbertos ||
      senhasAbertas ||
      historicoAberto ||
      secaoEventos ||
      secaoServico ||
      mapaAberto ||
      mensagensAbertas ||
      !podeAcessar(usuario.cargo, recursoConteudo(tipo), true, usuario.permissoes)
    )
      return;
    // evita atualizar a tela depois de sair
    let ativo = true;
    // consulta todos os registros do tipo
    requisitar<{ itens?: RegistroConteudo[] }>(`/api/conteudo?tipo=${tipo}&todos=1`)
      .then((dados) => {
        if (!ativo) return;
        setItens(ordenarRegistrosMaisRecentes(dados.itens ?? []));
        setErroLista("");
      })
      .catch(
        (falha) =>
          ativo && setErroLista(textoDoErro(falha, "Não foi possível carregar os registros.")),
      )
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [
    tipo,
    usuario.cargo,
    usuario.permissoes,
    usuario.provisoria,
    cargosAbertos,
    senhasAbertas,
    historicoAberto,
    secaoEventos,
    secaoServico,
    mapaAberto,
    mensagensAbertas,
    tentativa,
  ]);

  // no celular o conteúdo fica abaixo do menu; leva a tela até o título sem alterar o foco
  function rolarParaSecaoNoCelular() {
    if (typeof window === "undefined" || !window.matchMedia("(max-width: 780px)").matches) return;
    requestAnimationFrame(() => {
      const titulo = conteudoPainel.current?.querySelector<HTMLElement>("h1, h2");
      const destino = titulo?.closest("header") ?? titulo ?? conteudoPainel.current;
      destino?.scrollIntoView({ block: "start" });
    });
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

  // confirma a saída antes de trocar de página ou voltar pelo navegador
  useSaidaPainel(estadoSujo);

  // prepara um formulário vazio
  function novoRegistro() {
    // cria o valor inicial de cada campo
    const valores = Object.fromEntries(
      configuracao.campos.map((campo) => [
        campo.chave,
        campo.tipo === "checkbox"
          ? false
          : campo.chave === "ano"
            ? anoDoPortal()
            : tipo === "chapas" && ["votos", "votosValidos"].includes(campo.chave)
              ? ""
              : campo.tipo === "number"
                ? 0
                : (campo.opcoes?.[0]?.valor ?? ""),
      ]),
    );
    setFormulario({
      ...valores,
      ...(tipo === "membros" ? { cargoChave: "", vaga: "", turno: "" } : {}),
      ...(tipo === "movimentos" ? { data: dataDoPortal() } : {}),
      areaResponsavel: areaRestrita(usuario.cargo) || "geral",
    });
    setContatosEquipe([]);
    setEnquadramentoFoto(enquadramentoInicial);
    setSenhaProximaGestao("");
    setFotosChapa([]);
    setLinksChapa([]);
    setPublicado(true);
    setNoticiaJaPublicada(false);
    setNoticiaOriginal(null);
    setIdEditando(null);
    setConteudoSujo(false);
  }

  // preenche o formulário para edição
  function editarRegistro(item: RegistroConteudo) {
    // lê os dados salvos do registro
    const dados = item.dados as unknown as Record<string, ValorCampo>;
    // completa campos que ainda não possuem valor
    setFormulario(
      Object.fromEntries(
        configuracao.campos.map((campo) => [
          campo.chave,
          dados[campo.chave] ??
            // um valor perdido volta vazio para não virar zero sem a pessoa ver
            (campo.tipo === "checkbox"
              ? false
              : campo.tipo === "number" && campo.chave !== "valor"
                ? 0
                : ""),
        ]),
      ),
    );
    setFormulario((atual) =>
      atual
        ? {
            ...atual,
            ...(tipo === "membros"
              ? {
                  cargoChave: cargoDaFicha(dados)?.chave || "",
                  cargoExibicao: apresentacaoMembro(dados).titulo,
                  vaga: String(dados.vaga || ""),
                  turno: String(dados.turno || ""),
                }
              : {}),
            areaResponsavel: String(dados.areaResponsavel || "geral"),
          }
        : atual,
    );
    setContatosEquipe(item.tipo === "membros" ? contatosDoMembro(item.dados as MembroGecep) : []);
    setEnquadramentoFoto(enquadramentoDaFoto((item.dados as MembroGecep).enquadramentoFoto));
    setSenhaProximaGestao("");
    setFotosChapa(item.tipo === "chapas" ? (item.dados as ChapaGecep).fotos || [] : []);
    setLinksChapa(item.tipo === "chapas" ? (item.dados as ChapaGecep).links || [] : []);
    setPublicado(item.publicado);
    setNoticiaOriginal(item.tipo === "noticias" ? (item.dados as NoticiaGecep) : null);
    setNoticiaJaPublicada(
      item.publicado ||
        item.jaPublicado ||
        Boolean((item.dados as { jaPublicada?: boolean }).jaPublicada),
    );
    setIdEditando(item.id);
    setConteudoSujo(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // salva um registro novo ou editado
  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!formulario || salvando) return;
    const rascunho =
      tipo === "noticias" &&
      (evento.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "rascunho";
    const vaiPublicar = tipo === "noticias" ? !rascunho : publicado;
    const titulo = String(
      formulario.titulo || formulario.nome || formulario.descricao || configuracao.nome,
    );
    if (
      vaiPublicar &&
      !(await confirmarPublicacao(titulo, { removivel: tiposConteudoRemoviveis.includes(tipo) }))
    )
      return;
    setSalvando(true);
    setErro("");

    try {
      // envia o formulário para a api
      const dados =
        tipo === "membros"
          ? {
              ...formulario,
              contatos: contatosEquipe,
              enquadramentoFoto: formulario.fotoUrl ? enquadramentoFoto : undefined,
            }
          : tipo === "chapas"
            ? { ...formulario, fotos: fotosChapa, links: linksChapa }
            : formulario;
      const resultado = await requisitar<{ item?: RegistroConteudo }>("/api/conteudo", {
        method: idEditando ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: idEditando,
          tipo,
          dados,
          publicado: vaiPublicar,
          senhaProximaGestao,
        }),
      });
      if (!resultado.item) throw new Error("resposta sem o registro");
      // atualiza e reordena a lista na tela
      setItens((atuais) =>
        ordenarRegistrosMaisRecentes(
          idEditando
            ? atuais.map((item) =>
                item.id === idEditando ? (resultado.item as RegistroConteudo) : item,
              )
            : [...atuais, resultado.item as RegistroConteudo],
        ),
      );
      setRevisaoNoticias((valor) => valor + 1);
      setFormulario(null);
      setSenhaProximaGestao("");
      setIdEditando(null);
      setConteudoSujo(false);
      if (resultado.item.publicado) {
        if (tiposComAno.includes(tipo)) {
          const ano = anoDoRegistro(
            resultado.item.dados as unknown as Record<string, unknown>,
            resultado.item.criadoEm,
          );
          setAnoConteudo(String(ano));
          setArquivoConteudo(Boolean(resultado.item.arquivadoAno));
        }
        if (resultado.item.agendado) {
          mostrarResultado({
            titulo: "Próxima gestão publicada",
            mensagem: `“${titulo}” pertence à gestão de ${resultado.item.ano}. Já pode ser consultado ao escolher esse ano no portal e aparecerá na gestão atual quando o ano chegar.`,
          });
        } else if (tipo === "cardapios" || tipo === "agenda") {
          mostrarResultado({
            titulo: "Publicação confirmada",
            mensagem: `“${titulo}” foi salvo para a data escolhida e aparece enquanto a seção estiver habilitada.`,
          });
        } else mostrarResultado(resultado.item.titulo);
      }
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar."));
    } finally {
      setSalvando(false);
    }
  }

  // exclui um registro após confirmação
  async function excluir(item: RegistroConteudo) {
    if (
      salvando ||
      Boolean(acaoLista) ||
      !(await confirmarNoPainel(
        "Excluir registro?",
        `Excluir “${item.titulo}”? Esta ação não pode ser desfeita.`,
        "Excluir",
        "Cancelar",
      ))
    )
      return;
    const secaoOrigem = secaoRef.current;
    setAcaoLista({ id: item.id, excluir: true });
    setErro("");
    setAvisoAcao((atual) => (atual?.itemId === item.id ? null : atual));
    try {
      await requisitar(`/api/conteudo?id=${item.id}`, { method: "DELETE" });
      if (secaoRef.current === secaoOrigem) {
        setItens((atuais) =>
          atuais.filter((registro) => !(registro.id === item.id && registro.tipo === item.tipo)),
        );
      }
    } catch (falha) {
      if (secaoRef.current === secaoOrigem) {
        setErro(textoDoErro(falha, "Não foi possível excluir o registro."));
      } else if (!(falha instanceof ErroRequisicao && falha.codigo === "sessao")) {
        const motivo = textoDoErro(falha, "");
        setAvisoAcao({
          itemId: item.id,
          texto: motivo
            ? `Não foi possível excluir “${item.titulo}”. ${motivo}`
            : `Não foi possível excluir “${item.titulo}”.`,
        });
      }
    } finally {
      setAcaoLista((atual) => (atual?.id === item.id ? null : atual));
    }
  }

  // retira a publicação do portal e mantém o registro na lista
  async function arquivar(item: RegistroConteudo) {
    if (
      salvando ||
      Boolean(acaoLista) ||
      !(await confirmarNoPainel(
        "Arquivar registro?",
        `“${item.titulo}” sairá do portal e continuará guardado no painel.`,
        "Arquivar",
        "Cancelar",
      ))
    )
      return;
    const secaoOrigem = secaoRef.current;
    setAcaoLista({ id: item.id, excluir: false });
    setErro("");
    setAvisoAcao((atual) => (atual?.itemId === item.id ? null : atual));
    try {
      const resultado = await requisitar<{ item?: RegistroConteudo }>("/api/conteudo", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: item.id, acao: "arquivar" }),
      });
      if (!resultado.item) throw new Error("resposta sem o registro");
      const atualizado = resultado.item;
      if (secaoRef.current === secaoOrigem) {
        setItens((atuais) =>
          atuais.map((registro) =>
            registro.id === atualizado.id && registro.tipo === atualizado.tipo
              ? atualizado
              : registro,
          ),
        );
      }
    } catch (falha) {
      if (secaoRef.current === secaoOrigem) {
        setErro(textoDoErro(falha, "Não foi possível tirar o registro do público."));
      } else if (!(falha instanceof ErroRequisicao && falha.codigo === "sessao")) {
        const motivo = textoDoErro(falha, "");
        setAvisoAcao({
          itemId: item.id,
          texto: motivo
            ? `Não foi possível arquivar “${item.titulo}”. ${motivo}`
            : `Não foi possível arquivar “${item.titulo}”.`,
        });
      }
    } finally {
      setAcaoLista((atual) => (atual?.id === item.id ? null : atual));
    }
  }

  // envia um arquivo e guarda seu endereço
  async function enviarArquivo(campo: string, arquivo?: File) {
    if (!arquivo || !formulario) return;
    setSalvando(true);
    setErro("");
    const dados = new FormData();
    try {
      dados.append("arquivo", await reduzirImagem(arquivo));
      // envia o arquivo para o servidor
      const resultado = await requisitar<{ url?: string }>("/api/arquivos", {
        method: "POST",
        body: dados,
      });
      if (!resultado.url) throw new Error("resposta sem o endereço");
      await mudarFormulario(campo, resultado.url);
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar o arquivo."));
    } finally {
      setSalvando(false);
    }
  }

  async function mudarFormulario(campo: string, valor: ValorCampo) {
    if (tipo === "membros" && campo === "fotoUrl" && valor !== formulario?.fotoUrl)
      setEnquadramentoFoto(enquadramentoInicial);
    if (
      tipo === "noticias" &&
      campo === "destaque" &&
      valor === false &&
      publicado &&
      noticiaOriginal?.destaque
    ) {
      if (!(await confirmarEncerramentoDestaque(noticiaOriginal.destaqueAte, true))) return;
    }
    setFormulario((atual) => (atual ? { ...atual, [campo]: valor } : atual));
    setConteudoSujo(true);
  }

  async function fecharFormulario() {
    if (salvando) return;
    if (tipo === "noticias" && conteudoSujo) {
      setCancelarNoticia(true);
      return;
    }
    if (!(await confirmarSaida(conteudoSujo))) return;
    setFormulario(null);
    setSenhaProximaGestao("");
    setIdEditando(null);
    setConteudoSujo(false);
  }

  const recursoAtual: RecursoPainel =
    secaoServico === "paginas"
      ? "paginas"
      : secaoServico === "calendario-escolar"
        ? "calendario"
        : mapaAberto
          ? "mapa"
          : mensagensAbertas
            ? "mensagens"
            : secaoEventos === "eventos-internos"
              ? "eventos"
              : secaoEventos ||
                (tipo === "documentos"
                  ? abaDocumentos === "arquivos"
                    ? "arquivos"
                    : abaDocumentos === "normas"
                      ? "oficiais"
                      : "documentos"
                  : recursoConteudo(tipo));
  const nomeSecaoAtual =
    secaoServico === "paginas"
      ? "Páginas e módulos"
      : secaoServico === "calendario-escolar"
        ? "Calendário escolar"
        : mapaAberto
          ? "Mapa e ensalamento"
          : mensagensAbertas
            ? "Mensagens recebidas"
            : secaoEventos === "eventos-internos"
              ? "Eventos internos"
              : secaoEventos === "interclasses"
                ? "Interclasses e campeonatos"
                : secaoEventos === "reunioes"
                  ? "Reuniões, atas e presenças"
                  : secaoEventos === "representantes"
                    ? "Representantes"
                    : secaoEventos === "turmas"
                      ? "Turmas"
                      : configuracao.nome;
  const somenteConsulta = !pode(recursoAtual, true);
  const anoAtual = anoDoPortal();
  const itensDaSecao = itens.filter((item) => item.tipo === tipo);
  const equipeAberta = tipo === "membros" || tipo === "chapas";
  const proximaGestao = equipeAberta && !arquivoConteudo && Number(anoConteudo) === anoAtual + 1;
  // usa uma escolha única de período para evitar filtros incompatíveis
  const itensDoPeriodo = itensDaSecao.filter((item) => {
    if (!tiposComAno.includes(tipo) && tipo !== "movimentos") return true;
    const anoItem = anoDoRegistro(item.dados as unknown as Record<string, unknown>, item.criadoEm);
    if (tipo === "movimentos") return anoItem === anoAtual;
    const arquivado = item.arquivadoAno || (item.jaPublicado && !item.publicado);
    return arquivoConteudo
      ? arquivado && (anoConteudo === "todos" || anoItem === Number(anoConteudo))
      : !arquivado && (!equipeAberta || anoItem === Number(anoConteudo));
  });
  const abasEquipe = (
    <nav className="abas-periodo-painel abas-equipe-painel" aria-label="Cadastros da equipe">
      <button
        className="pev-botao"
        type="button"
        aria-pressed={tipo === "membros"}
        onClick={() => void trocarTipo("membros", false)}
      >
        Integrantes
      </button>
      <button
        className="pev-botao"
        type="button"
        aria-pressed={tipo === "chapas"}
        onClick={() => void trocarTipo("chapas", false)}
      >
        Chapa eleita
      </button>
    </nav>
  );
  return (
    <div className="painel-administrativo">
      <SessaoEncerrada />
      {!senhasAbertas && (usuario.titular || usuario.cargo === "geral") && (
        <AprovacaoSenha provisoria={usuario.provisoria} aoAbrir={() => abrirSenhas("troca")} />
      )}
      {/* menu lateral do painel */}
      <aside className="menu-painel">
        {/* identificação do usuário */}
        <div className="usuario-painel">
          <span>GE</span>
          <div>
            <small>Área da gestão</small>
            <strong>{nomeUsuario}</strong>
          </div>
        </div>
        {/* botões das seções */}
        <nav aria-label="Seções do painel">
          {/* eventos legados continuam no backup e na migração, mas novas edições
              usam somente o painel relacional para não criar duas fontes */}
          {tiposConteudoPainel
            .filter((nomeTipo) => nomeTipo !== "eventos" && permiteConteudo(nomeTipo))
            .map((nomeTipo) => {
              const ativo =
                !cargosAbertos &&
                !senhasAbertas &&
                !historicoAberto &&
                !mensagensAbertas &&
                !mapaAberto &&
                !secaoEventos &&
                secaoServico !== "paginas" &&
                (tipo === nomeTipo || (nomeTipo === "membros" && tipo === "chapas"));
              return (
                <button
                  type="button"
                  className={ativo ? "ativo" : ""}
                  aria-current={ativo ? "page" : undefined}
                  onClick={() => trocarTipo(nomeTipo)}
                  key={nomeTipo}
                >
                  {configuracaoPainel[nomeTipo].nome}
                </button>
              );
            })}
          {pode("paginas") && (
            <button
              type="button"
              className={secaoServico === "paginas" ? "ativo" : ""}
              aria-current={secaoServico === "paginas" ? "page" : undefined}
              onClick={() => void abrirServico("paginas")}
            >
              Páginas e módulos
            </button>
          )}
          <span className="grupo-menu-painel">Eventos, reuniões e turmas</span>
          {pode("eventos") && (
            <button
              type="button"
              className={secaoEventos === "eventos-internos" ? "ativo" : ""}
              aria-current={secaoEventos === "eventos-internos" ? "page" : undefined}
              onClick={() => abrirSecaoEventos("eventos-internos")}
            >
              Eventos internos
            </button>
          )}
          {pode("interclasses") && (
            <button
              type="button"
              className={secaoEventos === "interclasses" ? "ativo" : ""}
              aria-current={secaoEventos === "interclasses" ? "page" : undefined}
              onClick={() => abrirSecaoEventos("interclasses")}
            >
              Interclasses e campeonatos
            </button>
          )}
          {pode("reunioes") && (
            <button
              type="button"
              className={secaoEventos === "reunioes" ? "ativo" : ""}
              aria-current={secaoEventos === "reunioes" ? "page" : undefined}
              onClick={() => abrirSecaoEventos("reunioes")}
            >
              Reuniões, atas e presenças
            </button>
          )}
          {pode("representantes") && (
            <button
              type="button"
              className={secaoEventos === "representantes" ? "ativo" : ""}
              aria-current={secaoEventos === "representantes" ? "page" : undefined}
              onClick={() => abrirSecaoEventos("representantes")}
            >
              Representantes
            </button>
          )}
          {pode("turmas") && (
            <button
              type="button"
              className={secaoEventos === "turmas" ? "ativo" : ""}
              aria-current={secaoEventos === "turmas" ? "page" : undefined}
              onClick={() => abrirSecaoEventos("turmas")}
            >
              Turmas
            </button>
          )}
          {pode("mapa") && (
            <button
              type="button"
              className={mapaAberto ? "ativo" : ""}
              aria-current={mapaAberto ? "page" : undefined}
              onClick={abrirMapa}
            >
              Mapa e ensalamento
            </button>
          )}
          {pode("mensagens") && (
            <button
              type="button"
              className={mensagensAbertas ? "ativo" : ""}
              aria-current={mensagensAbertas ? "page" : undefined}
              onClick={abrirMensagens}
            >
              Mensagens recebidas
            </button>
          )}
          {usuario.cargo === "geral" && (
            <>
              <span className="grupo-menu-painel">Administração</span>
              <button
                type="button"
                className={cargosAbertos ? "ativo" : ""}
                aria-current={cargosAbertos ? "page" : undefined}
                onClick={async () => {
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
                }}
              >
                Gerenciamento de cargos
              </button>
              <button
                type="button"
                className={secaoSenhas === "registro" ? "ativo" : ""}
                aria-current={secaoSenhas === "registro" ? "page" : undefined}
                onClick={() => abrirSenhas("registro")}
              >
                Registro de senhas
              </button>
              <button
                type="button"
                className={historicoAberto ? "ativo" : ""}
                aria-current={historicoAberto ? "page" : undefined}
                onClick={async () => {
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
                }}
              >
                Histórico de acessos
              </button>
            </>
          )}
          {(usuario.cargo === "geral" || usuario.titular) && (
            <>
              {usuario.titular && <span className="grupo-menu-painel">Segurança</span>}
              <button
                type="button"
                className={secaoSenhas === "troca" ? "ativo" : ""}
                aria-current={secaoSenhas === "troca" ? "page" : undefined}
                onClick={() => abrirSenhas("troca")}
              >
                Senha do administrador
              </button>
            </>
          )}
        </nav>
        {/* saída do painel */}
        <form action="/api/logout" method="post">
          <button type="submit" className="sair-painel">
            Sair do painel
          </button>
        </form>
      </aside>

      {/* confirma o descarte sem usar uma janela do navegador */}
      <dialog
        ref={janelaCancelar}
        className="dialogo-anonimato"
        aria-labelledby="titulo-cancelar-noticia"
        onCancel={() => setCancelarNoticia(false)}
      >
        <h2 id="titulo-cancelar-noticia">Descartar alterações?</h2>
        <p>As alterações não salvas desta notícia serão perdidas.</p>
        <div className="acoes-dialogo-anonimato">
          <button
            type="button"
            className="botao-secundario"
            onClick={() => {
              janelaCancelar.current?.close();
              setCancelarNoticia(false);
            }}
          >
            Continuar editando
          </button>
          <button
            type="button"
            className="botao-primario"
            onClick={() => {
              janelaCancelar.current?.close();
              setCancelarNoticia(false);
              setFormulario(null);
              setIdEditando(null);
              setConteudoSujo(false);
            }}
          >
            Descartar alterações
          </button>
        </div>
      </dialog>
      {/* conteúdo da seção escolhida */}
      <div ref={conteudoPainel} className="conteudo-painel">
        {/* região fixa para falhas de arquivar/excluir que chegam depois de trocar de seção */}
        <div role="alert" aria-atomic="true">
          {avisoAcao && (
            <div className="erro-painel erro-lista">
              <span>{avisoAcao.texto}</span>
              <button type="button" onClick={() => setAvisoAcao(null)}>
                Fechar aviso
              </button>
            </div>
          )}
        </div>
        {!usuario.provisoria &&
          !cargosAbertos &&
          !historicoAberto &&
          !senhasAbertas &&
          !secaoEventos &&
          !mapaAberto &&
          !mensagensAbertas &&
          tipo === "agenda" &&
          secaoServico !== "paginas" && (
            <div className="abas-documentos" role="group" aria-label="Áreas do calendário">
              <button
                type="button"
                aria-pressed={!secaoServico}
                onClick={() => void trocarTipo("agenda", false)}
              >
                Agenda do GECEP
              </button>
              <button
                type="button"
                aria-pressed={secaoServico === "calendario-escolar"}
                onClick={() => void abrirServico("calendario-escolar", false)}
              >
                Calendário escolar e faltas
              </button>
            </div>
          )}
        {/* painel do mapa ou das mensagens */}
        {!usuario.provisoria &&
          !cargosAbertos &&
          !historicoAberto &&
          !senhasAbertas &&
          !secaoEventos &&
          !mapaAberto &&
          !mensagensAbertas &&
          tipo === "documentos" && (
            <div className="abas-documentos" role="group" aria-label="Áreas de documentos">
              {(
                [
                  ["arquivos", "Arquivos"],
                  ["normas", "Estatuto e Regimento"],
                  ["publicacoes", "Publicações"],
                ] as const
              )
                .filter(([aba]) =>
                  pode(
                    aba === "arquivos" ? "arquivos" : aba === "normas" ? "oficiais" : "documentos",
                  ),
                )
                .map(([aba, nome]) => (
                  <button
                    type="button"
                    key={aba}
                    aria-pressed={abaDocumentos === aba}
                    onClick={async () => {
                      if (!(await prepararTroca())) return;
                      setFormulario(null);
                      setAbaDocumentos(aba);
                    }}
                  >
                    {nome}
                  </button>
                ))}
            </div>
          )}
        {cargosAbertos ? (
          <PainelCargos aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : historicoAberto ? (
          <PainelHistoricoAcessos />
        ) : senhasAbertas && usuario.titular ? (
          <PainelDoTitular provisoria={usuario.provisoria} />
        ) : usuario.provisoria ? (
          <section className="consulta-painel">
            <header className="topo-painel">
              <div>
                <span className="rotulo-secao">PRIMEIRO ACESSO</span>
                <h1>{nomeSecaoAtual}</h1>
                <p>Conclua o primeiro acesso para continuar.</p>
              </div>
            </header>
            <div className="pedido-senha">
              <p>
                Substitua a senha provisória por uma senha pessoal antes de usar esta seção do
                painel.
              </p>
              <button
                type="button"
                className="botao-primario"
                onClick={() => void abrirSenhas("troca")}
              >
                Definir senha pessoal
              </button>
            </div>
          </section>
        ) : senhasAbertas && usuario.cargo === "geral" ? (
          <PainelSenhas
            key={secaoSenhas}
            aoMudarEstadoSujo={setPainelFilhoSujo}
            trocaGeral={secaoSenhas === "troca"}
            abrirSenhas={abrirSenhas}
          />
        ) : !pode(recursoAtual) ? (
          <section className="consulta-painel">
            <h1>Nenhum menu disponível</h1>
            <p>Solicite à administração a liberação dos menus necessários para seu cargo.</p>
          </section>
        ) : secaoServico === "paginas" ? (
          <PainelModulos aoMudarEstadoSujo={setPainelFilhoSujo} somenteConsulta={somenteConsulta} />
        ) : secaoServico === "calendario-escolar" ? (
          <PainelCalendarioEscolar
            aoMudarEstadoSujo={setPainelFilhoSujo}
            somenteConsulta={somenteConsulta}
            aoPublicar={() => {
              setSecaoServico(null);
              setPainelFilhoSujo(false);
              setCarregando(true);
            }}
          />
        ) : mensagensAbertas ? (
          <PainelMensagens somenteConsulta={somenteConsulta} />
        ) : somenteConsulta ? (
          <>
            {equipeAberta && abasEquipe}
            <PainelConsulta
              key={recursoAtual + tipo}
              recurso={recursoAtual}
              publicos={cargo.publicos}
              tipoEquipe={tipo === "chapas" ? "chapas" : "membros"}
            />
          </>
        ) : secaoEventos === "eventos-internos" ? (
          <PainelEventosInternos cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "interclasses" ? (
          <PainelInterclasses aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "reunioes" ? (
          <PainelReunioes cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "representantes" ? (
          <PainelRepresentantes cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "turmas" ? (
          <PainelTurmas cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : mapaAberto ? (
          <PainelMapaColegio
            aoMudarEstadoSujo={setPainelFilhoSujo}
            podeVincularTurma={pode("turmas", true)}
          />
        ) : tipo === "movimentos" && arquivoMovimentos ? (
          <ArquivoMovimentos voltar={() => setArquivoMovimentos(false)} />
        ) : (
          <>
            {equipeAberta && abasEquipe}
            {/* título e botão de novo registro */}
            <header className="topo-painel">
              <div>
                <span className="rotulo-secao">PAINEL DE CONTEÚDO</span>
                <h1>{configuracao.nome}</h1>
                <p>{configuracao.descricao}</p>
              </div>
              {!formulario && (tipo !== "documentos" || abaDocumentos === "publicacoes") && (
                <div className="acoes-topo-servicos">
                  {tipo === "noticias" && pode("calendario", true) && (
                    <button
                      className="botao-secundario"
                      type="button"
                      onClick={() => void trocarTipo("agenda")}
                    >
                      Publicar no calendário
                    </button>
                  )}
                  {tipo === "movimentos" && (
                    <button
                      className="botao-primario botao-historico-financeiro"
                      type="button"
                      onClick={() => setArquivoMovimentos(true)}
                    >
                      Ver registros de anos anteriores
                    </button>
                  )}
                  <button className="botao-primario" type="button" onClick={novoRegistro}>
                    {tipo === "movimentos"
                      ? "+ Nova movimentação"
                      : tipo === "chapas"
                        ? "+ Nova chapa"
                        : `+ Novo ${configuracao.singular}`}
                  </button>
                </div>
              )}
            </header>

            {/* aviso de erro */}
            <AvisoErro texto={erro} />
            {!formulario && (tipo !== "documentos" || abaDocumentos === "publicacoes") && (
              <AvisoLista
                texto={erroLista}
                ocupado={carregando}
                tentarNovamente={() => {
                  setCarregando(true);
                  setTentativa((valor) => valor + 1);
                }}
              />
            )}

            {!formulario && tiposComAno.includes(tipo) && (
              <div className="ferramentas-ano-painel">
                <div
                  className="abas-periodo-painel"
                  role="group"
                  aria-label="Período dos registros"
                >
                  <button
                    className="pev-botao"
                    type="button"
                    aria-pressed={!arquivoConteudo && !proximaGestao}
                    onClick={() => {
                      setArquivoConteudo(false);
                      setAnoConteudo(String(anoAtual));
                    }}
                  >
                    {equipeAberta ? "Gestão atual" : "Ano atual"}
                  </button>
                  {equipeAberta && (
                    <button
                      className="pev-botao"
                      type="button"
                      aria-pressed={proximaGestao}
                      onClick={() => {
                        setArquivoConteudo(false);
                        setAnoConteudo(String(anoAtual + 1));
                      }}
                    >
                      Próxima gestão
                    </button>
                  )}
                  <button
                    className="pev-botao"
                    type="button"
                    aria-pressed={arquivoConteudo}
                    onClick={() => {
                      setArquivoConteudo(true);
                      setAnoConteudo("todos");
                    }}
                  >
                    Arquivados
                  </button>
                </div>
                <SeletorAno
                  key={tipo}
                  id="ano-conteudo-painel"
                  ano={anoConteudo}
                  datas={itensDaSecao.map(
                    (item) =>
                      `${anoDoRegistro(item.dados as unknown as Record<string, unknown>, item.criadoEm)}-01-01`,
                  )}
                  alterar={(ano) => {
                    setAnoConteudo(ano);
                    setArquivoConteudo(
                      ano !== String(anoAtual) && !(equipeAberta && ano === String(anoAtual + 1)),
                    );
                  }}
                  rotuloTodos="Todos os anos arquivados"
                />
              </div>
            )}
            {!formulario && tipo === "movimentos" && (
              <p className="exercicio-financeiro">
                Exercício de <strong>{anoAtual}</strong>
              </p>
            )}

            {/* separa os arquivos privados das versões oficiais e das publicações */}

            {/* formulário ou lista de registros */}
            {tipo === "documentos" && abaDocumentos !== "publicacoes" ? (
              <PainelDocumentos
                key={abaDocumentos}
                aba={abaDocumentos}
                aoMudarEstadoSujo={setPainelFilhoSujo}
              />
            ) : formulario ? (
              <form
                className={
                  tipo === "noticias" ? "formulario-painel formulario-noticia" : "formulario-painel"
                }
                onChangeCapture={(evento) => {
                  if (
                    !["membros", "chapas"].includes(tipo) ||
                    evento.currentTarget.contains(evento.target)
                  )
                    setConteudoSujo(true);
                }}
                onSubmit={salvar}
              >
                {/* título do formulário */}
                <div className="titulo-formulario-painel">
                  <div>
                    <small>{idEditando ? "EDITANDO" : "NOVO REGISTRO"}</small>
                    <h2>
                      {idEditando ? "Atualizar" : "Adicionar"} {configuracao.singular}
                    </h2>
                  </div>
                  <button type="button" onClick={fecharFormulario} disabled={salvando}>
                    Fechar
                  </button>
                </div>
                {/* campos configurados para a seção */}
                <div className="grade-campos-painel">
                  {["noticias", "projetos", "documentos", "agenda", "cardapios"].includes(tipo) && (
                    <label className="campo-largo">
                      <span>Área responsável</span>
                      {areaRestrita(usuario.cargo) ? (
                        <input
                          value={
                            areasPainel.find((area) => area.chave === areaRestrita(usuario.cargo))
                              ?.nome || ""
                          }
                          readOnly
                        />
                      ) : (
                        <select
                          value={String(formulario.areaResponsavel || "geral")}
                          onChange={(evento) =>
                            void mudarFormulario("areaResponsavel", evento.target.value)
                          }
                        >
                          {areasPainel.map((area) => (
                            <option key={area.chave} value={area.chave}>
                              {area.nome}
                            </option>
                          ))}
                        </select>
                      )}
                      <small>
                        A área define quem pode editar esta publicação. Use Colégio e comunidade
                        escolar para assuntos do CEP que afetam os estudantes. Comunicação e acesso
                        geral acompanham todas as áreas.
                      </small>
                    </label>
                  )}

                  {configuracao.campos
                    .filter(
                      (campo) =>
                        (tipo !== "membros" || campo.chave !== "diretoria") &&
                        (!campo.dependeDe || Boolean(formulario[campo.dependeDe])),
                    )
                    .map((campo) =>
                      equipeAberta && campo.chave === "ano" ? (
                        <PeriodoGestao
                          key={campo.chave}
                          ano={Number(formulario.ano)}
                          alterar={(ano, senha) => {
                            setSenhaProximaGestao(senha);
                            void mudarFormulario("ano", ano);
                          }}
                        />
                      ) : tipo === "membros" && campo.chave === "cargo" ? (
                        <CamposCargoEquipe
                          key={campo.chave}
                          dados={formulario}
                          mudar={mudarFormulario}
                        />
                      ) : (
                        <CampoFormulario
                          campo={campo}
                          valor={formulario[campo.chave]}
                          mudar={(valor) => mudarFormulario(campo.chave, valor)}
                          enviarArquivo={(arquivo) => enviarArquivo(campo.chave, arquivo)}
                          anoLimite={
                            tipo === "movimentos" && campo.chave === "data" ? anoAtual : undefined
                          }
                          key={campo.chave}
                        />
                      ),
                    )}
                  {tipo === "membros" && Boolean(formulario.fotoUrl) && (
                    <AjusteFotoEquipe
                      key={String(formulario.fotoUrl)}
                      foto={String(formulario.fotoUrl)}
                      ajuste={enquadramentoFoto}
                      aplicar={(valor) => {
                        setEnquadramentoFoto(valor);
                        setConteudoSujo(true);
                      }}
                    />
                  )}
                  {tipo === "membros" && (
                    <CamposContatoEquipe
                      contatos={contatosEquipe}
                      desabilitado={salvando}
                      alterar={(contatos) => {
                        setContatosEquipe(contatos);
                        setConteudoSujo(true);
                      }}
                    />
                  )}
                  {tipo === "chapas" && Boolean(formulario.logoUrl) && (
                    <div className="campo-largo previa-logo-chapa">
                      <FotoEquipe
                        foto={String(formulario.logoUrl)}
                        descricao="Prévia da logo da chapa"
                        inteira
                      />
                    </div>
                  )}
                  {tipo === "chapas" && (
                    <CamposMidiaChapa
                      fotos={fotosChapa}
                      links={linksChapa}
                      alterarFotos={(valor) => {
                        setFotosChapa(valor);
                        setConteudoSujo(true);
                      }}
                      alterarLinks={(valor) => {
                        setLinksChapa(valor);
                        setConteudoSujo(true);
                      }}
                      aoOcupar={setSalvando}
                    />
                  )}
                  {tipo !== "noticias" && (
                    <label className="campo-publicado">
                      <CheckboxComAjuda
                        checked={publicado}
                        onChange={(evento) => {
                          setPublicado(evento.target.checked);
                          setConteudoSujo(true);
                        }}
                        explicacao={descricaoCheckbox("publicado")}
                        aria-label={"Publicar este registro no portal"}
                      />
                      <span>Publicar este registro no portal</span>
                    </label>
                  )}
                </div>
                {tipo === "noticias" && (
                  <p className="ajuda-busca">
                    Ao publicar, a notícia entra no portal e passa a fazer parte do histórico da
                    gestão.
                  </p>
                )}
                {/* botões do formulário */}
                <div className="acoes-formulario-painel">
                  <button type="button" onClick={fecharFormulario} disabled={salvando}>
                    Cancelar
                  </button>
                  {tipo === "noticias" && !noticiaJaPublicada && (
                    <button
                      type="submit"
                      name="acao"
                      value="rascunho"
                      formNoValidate
                      disabled={salvando}
                    >
                      Salvar em rascunho
                    </button>
                  )}
                  <button type="submit" name="acao" value="publicar" disabled={salvando}>
                    {salvando
                      ? "Salvando…"
                      : tipo === "noticias" || publicado
                        ? "Salvar e publicar"
                        : noticiaJaPublicada
                          ? "Salvar fora do público"
                          : "Salvar rascunho"}
                  </button>
                </div>
              </form>
            ) : tipo === "noticias" ? (
              <NoticiasPainel editar={editarRegistro} atualizacao={revisaoNoticias} />
            ) : (
              <div className="lista-painel">
                {/* estados da lista */}
                {carregando && <p>Carregando registros...</p>}
                {!carregando && !erroLista && !itensDoPeriodo.length && (
                  <div className="vazio-painel">
                    <strong>Nenhum registro</strong>
                    <p>
                      {tiposComAno.includes(tipo) && arquivoConteudo
                        ? "Não há registros neste período."
                        : "Use o botão acima para adicionar o primeiro item."}
                    </p>
                  </div>
                )}
                {/* registros da seção */}
                {itensDoPeriodo
                  .filter((item) => !(tipo === "documentos" && "documentoOficial" in item.dados))
                  .map((item) => (
                    <article key={item.id}>
                      <span className={item.publicado ? "estado-publicado" : "estado-rascunho"}>
                        {item.arquivadoAno
                          ? `Arquivo · ${item.ano}`
                          : item.publicado
                            ? item.agendado
                              ? `Próxima gestão · ${item.ano}`
                              : "Publicado"
                            : item.jaPublicado
                              ? "Arquivado"
                              : "Rascunho"}
                      </span>
                      <div>
                        <h2>{item.titulo}</h2>
                        <p>Atualizado em {formatarData(item.atualizadoEm)}</p>
                      </div>
                      <div className="acoes-item-painel">
                        <button
                          type="button"
                          disabled={salvando || Boolean(acaoLista)}
                          onClick={() => editarRegistro(item)}
                        >
                          Editar
                        </button>
                        {item.publicado && (
                          <button
                            type="button"
                            disabled={salvando || Boolean(acaoLista)}
                            onClick={() => void arquivar(item)}
                          >
                            {acaoLista?.id === item.id && !acaoLista.excluir
                              ? "Arquivando…"
                              : "Arquivar"}
                          </button>
                        )}
                        {((!item.jaPublicado && !item.publicado) ||
                          tiposConteudoRemoviveis.includes(item.tipo)) && (
                          <button
                            type="button"
                            disabled={salvando || Boolean(acaoLista)}
                            onClick={() => void excluir(item)}
                          >
                            {acaoLista?.id === item.id && acaoLista.excluir
                              ? "Excluindo…"
                              : item.jaPublicado || item.publicado
                                ? "Excluir"
                                : "Excluir rascunho"}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// mostra um campo conforme seu tipo
function CampoFormulario({
  campo,
  valor,
  mudar,
  enviarArquivo,
  anoLimite,
}: {
  campo: CampoPainel;
  valor: ValorCampo | undefined;
  mudar: (valor: ValorCampo) => void;
  enviarArquivo: (arquivo?: File) => void;
  anoLimite?: number;
}) {
  // o valor antigo só passa pelas regras do navegador depois que a pessoa muda o campo
  const [inicial] = useState(valor);
  const intocado = valor === inicial;
  const limite = campo.limite ?? limiteTextoConteudo;
  // mostra uma caixa de seleção
  if (campo.tipo === "checkbox")
    return (
      <label className="campo-publicado">
        <CheckboxComAjuda
          checked={Boolean(valor)}
          onChange={(evento) => mudar(evento.target.checked)}
          explicacao={descricaoCheckbox(campo.chave)}
          aria-label={campo.rotulo}
        />
        <span>{campo.rotulo}</span>
      </label>
    );
  // mostra uma área de texto
  if (campo.tipo === "textarea")
    return (
      <label className="campo-largo">
        <span>{campo.rotulo}</span>
        <textarea
          rows={5}
          value={String(valor ?? "")}
          onChange={(evento) => mudar(evento.target.value)}
          maxLength={limite}
          required={campo.obrigatorio}
        />
        {campo.dica && <small>{campo.dica}</small>}
      </label>
    );
  // mostra uma lista de opções
  if (campo.tipo === "select")
    return (
      <label>
        <span>{campo.rotulo}</span>
        <select
          value={String(valor ?? "")}
          onChange={(evento) => mudar(evento.target.value)}
          required={campo.obrigatorio}
        >
          {campo.opcoes?.map((opcao) => (
            <option value={opcao.valor} key={opcao.valor}>
              {opcao.nome}
            </option>
          ))}
        </select>
      </label>
    );
  // mostra o endereço e envio de arquivo
  if (campo.tipo === "arquivo")
    return (
      <div className="campo-largo">
        <label>
          <span>{campo.rotulo}</span>
          <input
            type="text"
            inputMode="url"
            value={String(valor ?? "")}
            onChange={(evento) => mudar(evento.target.value)}
            placeholder="Cole um link ou envie um arquivo abaixo"
            maxLength={limite}
            required={campo.obrigatorio}
          />
          <input
            className="entrada-arquivo"
            type="file"
            accept={
              ["imagemUrl", "fotoUrl", "logoUrl"].includes(campo.chave)
                ? "image/png,image/jpeg,image/webp"
                : campo.chave === "planoAcaoUrl"
                  ? "application/pdf"
                  : ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods,.odp"
            }
            onChange={(evento) => enviarArquivo(evento.target.files?.[0])}
          />
          {campo.dica && <small>{campo.dica}</small>}
          <small>O link deve começar com https:// ou http://, ou com / para algo do portal.</small>
        </label>
        <EscolherArquivo
          aceitar={
            ["imagemUrl", "fotoUrl", "logoUrl"].includes(campo.chave)
              ? "imagem"
              : campo.chave === "planoAcaoUrl"
                ? "pdf"
                : "todos"
          }
          selecionar={(arquivo) => mudar(arquivo.url)}
        />
      </div>
    );
  // oferece páginas publicadas para o botão interno da notícia
  if (campo.tipo === "pagina")
    return (
      <label>
        <span>{campo.rotulo}</span>
        <SeletorPagina
          valor={String(valor ?? "")}
          mudar={(endereco) => mudar(endereco)}
          obrigatorio={campo.chave !== "paginaUrl"}
        />
        {campo.dica && <small>{campo.dica}</small>}
      </label>
    );
  const dinheiro = campo.chave === "valor";
  const enderecoAntigo =
    campo.tipo === "url" && intocado && Boolean(valor) && !/^https?:\/\//i.test(String(valor));
  // mostra um campo simples
  return (
    <label className={campo.chave === "destaqueAte" ? "campo-largo" : undefined}>
      <span>{campo.rotulo}</span>
      <input
        type={enderecoAntigo ? "text" : campo.tipo}
        inputMode={campo.tipo === "url" ? "url" : undefined}
        maxLength={["text", "url"].includes(campo.tipo) ? limite : undefined}
        value={String(valor ?? "")}
        min={anoLimite ? `${anoLimite}-01-01` : dinheiro && !intocado ? 0 : undefined}
        max={anoLimite ? `${anoLimite}-12-31` : dinheiro && !intocado ? valorMaximo : undefined}
        step={
          campo.tipo === "number"
            ? ["ano", "votos", "votosValidos"].includes(campo.chave)
              ? "1"
              : intocado
                ? "any"
                : "0.01"
            : undefined
        }
        onChange={(evento) =>
          mudar(
            campo.tipo === "number" && evento.target.value !== ""
              ? Number(evento.target.value)
              : evento.target.value,
          )
        }
        required={campo.obrigatorio}
      />
      {anoLimite && <small>O lançamento deve ser de {anoLimite}.</small>}
      {campo.dica && <small>{campo.dica}</small>}
      {campo.tipo === "url" && <small>Use o endereço completo, com https:// ou http://.</small>}
      {dinheiro && <small>De 0 até 10.000.000,00, com no máximo duas casas.</small>}
    </label>
  );
}

// transforma a data para leitura
function formatarData(data?: string) {
  if (!data) return "agora";
  // trata datas do banco como horário universal
  const momento = new Date(data.replace(" ", "T") + (data.includes("Z") ? "" : "Z"));
  return Number.isNaN(momento.getTime())
    ? data
    : momento.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
