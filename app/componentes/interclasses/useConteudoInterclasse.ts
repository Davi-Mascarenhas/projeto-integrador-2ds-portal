import { useState, type FormEvent } from "react";
import type {
  AtualizacaoPainel as AtualizacaoCampeonato,
  DocumentoCampeonatoPainel as DocumentoCampeonato,
} from "../../eventos/respostas-painel";
import { requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarNoPainel, confirmarPublicacao } from "../confirmacao-painel";
import {
  confirmarSaida,
  corpoJson,
  enviarArquivoPainel,
  type EstadoEnvio,
} from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import type { FormularioAtualizacao } from "./formularios";
import type { CampeonatoAberto } from "./useCampeonatoAberto";

// cuida dos documentos e das atualizações publicadas junto do campeonato
export function useConteudoInterclasse({
  detalhes,
  idEditando,
  campeonatoPublico,
  atualizarDetalhes,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
  mudou,
  setEnviando,
}: Pick<CampeonatoAberto, "detalhes" | "idEditando" | "campeonatoPublico" | "atualizarDetalhes"> &
  Pick<EstadoEnvio, "setSalvando" | "setErro" | "setSucesso" | "setMudou"> & {
    mudou: boolean;
    setEnviando: (valor: "documento" | "") => void;
  }) {
  const mostrarResultado = useResultadoPublicacao();
  const [documento, setDocumento] = useState<DocumentoCampeonato | null>(null);
  const [atualizacao, setAtualizacao] = useState<FormularioAtualizacao | null>(null);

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
              titulo: atual.titulo || (resultado.nome || arquivo.name).slice(0, 180),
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
        precisa: "item",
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
        { method: "DELETE", precisa: acao === "excluir" ? "excluido" : "arquivado" },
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
        precisa: "item",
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
        { method: "DELETE", precisa: acao === "excluir" ? "excluido" : "arquivado" },
      );
      setSucesso(item.jaPublicado ? "Registro arquivado." : "Rascunho excluído.");
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o registro."));
    } finally {
      setSalvando(false);
    }
  }

  function fecharConteudo() {
    setDocumento(null);
    setAtualizacao(null);
  }

  return {
    documento,
    atualizacao,
    enviarDocumento,
    definirDocumento,
    salvarDocumento,
    removerDocumento,
    definirAtualizacao,
    salvarAtualizacao,
    removerAtualizacao,
    fecharConteudo,
  };
}
