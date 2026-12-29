import { useState, type FormEvent } from "react";
import type { DocumentoReuniaoPainel as DocumentoReuniao } from "../../eventos/respostas-painel";
import { requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarPublicacao } from "../confirmacao-painel";
import { confirmarSaida, corpoJson, enviarArquivoPainel } from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import { documentoVazio, type EdicaoComplemento } from "./formularios";

// cuida da ata, dos documentos e dos anexos do cadastro novo
export function useAnexosReuniao({
  idEditando,
  detalhes,
  recarregarDetalhes,
  mudou,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
}: EdicaoComplemento & { mudou: boolean }) {
  const mostrarResultado = useResultadoPublicacao();
  const [documento, setDocumento] = useState<DocumentoReuniao | null>(null);
  // guarda os anexos opcionais até salvar as informações da reunião
  const [documentosNovos, setDocumentosNovos] = useState<DocumentoReuniao[]>([]);
  const [enviando, setEnviando] = useState(false);

  async function definirDocumento(valor: DocumentoReuniao | null) {
    if (valor === null && documento && mudou && !(await confirmarSaida(true))) return;
    setDocumento(valor);
    setMudou(Boolean(valor && documento));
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
        precisa: "item",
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
              titulo: atual.titulo || (resultado.nome || arquivo.name).slice(0, 180),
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
            titulo: (resultado.nome || arquivo.name).slice(0, 180),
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

  return {
    documento,
    setDocumento,
    definirDocumento,
    salvarDocumento,
    enviarDocumento,
    documentosNovos,
    setDocumentosNovos,
    enviarDocumentosNovos,
    mudarDocumentosNovos,
    enviando,
  };
}
