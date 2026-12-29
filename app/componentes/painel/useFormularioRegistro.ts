import { useState, type FormEvent } from "react";
import { configuracaoPainel } from "../../conteudo/campos-painel";
import { anoDoRegistro, tiposComAno } from "../../conteudo/ciclos";
import { contatosDoMembro, type ContatoEquipe } from "../../conteudo/contatos-equipe";
import { enquadramentoDaFoto, enquadramentoInicial } from "../../conteudo/foto-equipe";
import { ordenarRegistrosMaisRecentes } from "../../conteudo/ordenacao";
import { anoDoPortal, dataDoPortal } from "../../conteudo/periodos";
import {
  tiposConteudoRemoviveis,
  type ChapaGecep,
  type FotoChapa,
  type LinkChapa,
  type MembroGecep,
  type NoticiaGecep,
  type RegistroConteudo,
  type TipoConteudo,
} from "../../conteudo/tipos";
import { areaRestrita } from "../../lib/cargos";
import { apresentacaoMembro, cargoDaFicha } from "../../lib/equipe";
import { reduzirImagem } from "../../lib/reduzir-imagem";
import { requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarPublicacao } from "../confirmacao-painel";
import { confirmarEncerramentoDestaque } from "../encerrar-destaque";
import { confirmarSaida } from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import type { ValorCampo } from "./CampoFormulario";
import type { RegistrosPainel } from "./useRegistrosPainel";

// cuida do cadastro aberto, do envio de arquivos e da gravação
export function useFormularioRegistro({
  tipo,
  cargo,
  salvando,
  setSalvando,
  setErro,
  conteudoSujo,
  setConteudoSujo,
  setItens,
  setAnoConteudo,
  setArquivoConteudo,
}: {
  tipo: TipoConteudo;
  cargo: string;
  salvando: boolean;
  setSalvando: (salvando: boolean) => void;
  setErro: (texto: string) => void;
  conteudoSujo: boolean;
  setConteudoSujo: (sujo: boolean) => void;
} & Pick<RegistrosPainel, "setItens" | "setAnoConteudo" | "setArquivoConteudo">) {
  const mostrarResultado = useResultadoPublicacao();
  const configuracao = configuracaoPainel[tipo];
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
  // guarda a seção de conteúdo atual
  const [noticiaOriginal, setNoticiaOriginal] = useState<NoticiaGecep | null>(null);
  const [revisaoNoticias, setRevisaoNoticias] = useState(0);
  const [noticiaJaPublicada, setNoticiaJaPublicada] = useState(false);
  const [cancelarNoticia, setCancelarNoticia] = useState(false);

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
      areaResponsavel: areaRestrita(cargo) || "geral",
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

  // fecha a notícia sem guardar o que foi digitado
  function descartarNoticia() {
    setCancelarNoticia(false);
    setFormulario(null);
    setIdEditando(null);
    setConteudoSujo(false);
  }

  return {
    formulario,
    setFormulario,
    contatosEquipe,
    setContatosEquipe,
    enquadramentoFoto,
    setEnquadramentoFoto,
    fotosChapa,
    setFotosChapa,
    linksChapa,
    setLinksChapa,
    idEditando,
    setIdEditando,
    publicado,
    setPublicado,
    setSenhaProximaGestao,
    revisaoNoticias,
    noticiaJaPublicada,
    cancelarNoticia,
    setCancelarNoticia,
    descartarNoticia,
    novoRegistro,
    editarRegistro,
    salvar,
    enviarArquivo,
    mudarFormulario,
    fecharFormulario,
  };
}

export type FormularioRegistroAberto = ReturnType<typeof useFormularioRegistro>;
