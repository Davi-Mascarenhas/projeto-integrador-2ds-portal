"use client";

import { confirmarPublicacao } from "./confirmacao-painel";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import { useEffect, useState } from "react";
import EscolherArquivo, { ListaBiblioteca } from "./BibliotecaArquivos";
import type { DocumentoOficial } from "../arquivos/documentos-oficiais";
import {
  enviarArquivoPainel,
  corpoJson,
  MensagensPainel,
  useAvisoMudancas,
} from "./painel-eventos-comum";
import { useErro } from "./AvisoErro";
import { formatarDataDoInstante } from "../conteudo/periodos";
import { foiCancelada, requisitar, textoDoErro } from "../lib/requisicao";

// mantém os uploads privados e separa a troca dos dois documentos oficiais
export default function PainelDocumentos({
  aba,
  aoMudarEstadoSujo,
}: {
  aba: "arquivos" | "normas";
  aoMudarEstadoSujo: (mudou: boolean) => void;
}) {
  const [documentos, setDocumentos] = useState<DocumentoOficial[]>([]);
  const [alterados, setAlterados] = useState<Record<string, boolean>>({});
  const [atualizacao, setAtualizacao] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const [sucesso, setSucesso] = useState("");
  const mostrarResultado = useResultadoPublicacao();
  useAvisoMudancas(enviando || Object.values(alterados).some(Boolean), aoMudarEstadoSujo);
  useEffect(() => {
    if (aba !== "normas") return;
    const controle = new AbortController();
    requisitar<{ itens: DocumentoOficial[] }>("/api/documentos-oficiais?todos=1", {
      cache: "no-store",
      signal: controle.signal,
    })
      .then((dados) => {
        setDocumentos(dados.itens);
        setErroLista("");
      })
      .catch((falha) => {
        if (!foiCancelada(falha))
          setErroLista(textoDoErro(falha, "Não foi possível consultar os documentos oficiais."));
      });
    return () => controle.abort();
  }, [aba, tentativa]);
  function alterar(chave: string, campo: "arquivoUrl" | "versao", valor: string) {
    setDocumentos((atuais) =>
      atuais.map((item) => (item.chave === chave ? { ...item, [campo]: valor } : item)),
    );
    setAlterados((atuais) => ({ ...atuais, [chave]: true }));
    setSucesso("");
  }
  async function enviar(arquivo?: File, chave?: string) {
    if (!arquivo) return;
    if (
      chave &&
      (!arquivo.name.toLowerCase().endsWith(".pdf") ||
        (arquivo.type && arquivo.type !== "application/pdf"))
    ) {
      setErro("Estatuto e Regimento aceitam apenas PDF.");
      return;
    }
    setEnviando(true);
    setErro("");
    setSucesso("");
    try {
      const resultado = await enviarArquivoPainel(arquivo, "privada");
      if (chave) alterar(chave, "arquivoUrl", resultado.url);
      setAtualizacao((valor) => valor + 1);
      setSucesso(
        chave
          ? "PDF enviado. Clique em Salvar versão para atualizar o site."
          : `“${resultado.nome || arquivo.name}” foi guardado na biblioteca e continua privado.`,
      );
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar o arquivo."));
    } finally {
      setEnviando(false);
    }
  }
  async function salvar(item: DocumentoOficial) {
    if (
      !(await confirmarPublicacao(item.titulo, {
        detalhe: "O novo PDF passará a ser a versão consultada no site.",
      }))
    )
      return;
    setEnviando(true);
    setErro("");
    setSucesso("");
    try {
      const resultado = await requisitar<{ itens: DocumentoOficial[] }>(
        "/api/documentos-oficiais",
        {
          method: "PUT",
          ...corpoJson({ chave: item.chave, arquivoUrl: item.arquivoUrl, versao: item.versao }),
          precisa: "itens",
        },
      );
      setDocumentos((atuais) =>
        atuais.map((atual) =>
          atual.chave === item.chave
            ? resultado.itens.find((novo) => novo.chave === item.chave)!
            : atual,
        ),
      );
      setAlterados((atuais) => ({ ...atuais, [item.chave]: false }));
      mostrarResultado({
        titulo: "Versão publicada",
        mensagem: `A nova versão de “${item.titulo}” já está disponível no portal.`,
      });
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar a versão."));
    } finally {
      setEnviando(false);
    }
  }
  return (
    <section className="painel-documentos">
      <MensagensPainel
        erro={erro}
        sucesso={sucesso}
        erroLista={erroLista}
        tentarNovamente={() => setTentativa((valor) => valor + 1)}
      />
      {aba === "arquivos" ? (
        <>
          <label className="biblioteca-envio">
            <strong>Enviar arquivo para a biblioteca</strong>
            <span>PDF, imagens, documentos, planilhas, apresentações, CSV e TXT de até 10 MB.</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods,.odp"
              disabled={enviando}
              onChange={(evento) => {
                void enviar(evento.target.files?.[0]);
                evento.target.value = "";
              }}
            />
          </label>
          <p>
            Os uploads ficam privados até serem utilizados em uma publicação. Você também pode
            continuar enviando arquivos diretamente nos editores.
          </p>
          <ListaBiblioteca atualizacao={atualizacao} />
        </>
      ) : (
        <>
          <p>
            Escolha a última versão de cada documento. Salvar atualiza os links públicos e o leitor
            do Estatuto.
          </p>
          <div className="grade-documentos-oficiais">
            {documentos.map((item) => (
              <article key={item.chave}>
                <span>PDF</span>
                <h2>{item.titulo}</h2>
                <p>Última versão{item.versao ? ` · ${item.versao}` : ""}</p>
                <label>
                  Versão ou identificação
                  <input
                    value={item.versao}
                    maxLength={60}
                    placeholder="Ex.: 2027"
                    onChange={(evento) => alterar(item.chave, "versao", evento.target.value)}
                  />
                </label>
                <label>
                  Enviar novo PDF
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    disabled={enviando}
                    onChange={(evento) => {
                      void enviar(evento.target.files?.[0], item.chave);
                      evento.target.value = "";
                    }}
                  />
                </label>
                <EscolherArquivo
                  aceitar="pdf"
                  selecionar={(arquivo) => alterar(item.chave, "arquivoUrl", arquivo.url)}
                />
                <a href={item.arquivoUrl} target="_blank" rel="noreferrer">
                  Abrir PDF selecionado ↗
                </a>
                <button
                  type="button"
                  className="pev-botao"
                  disabled={enviando || !alterados[item.chave]}
                  onClick={() => void salvar(item)}
                >
                  Salvar versão
                </button>
                {Boolean(item.anteriores?.length) && (
                  <details className="arquivo-publicacao">
                    <summary>Versões arquivadas</summary>
                    <ul>
                      {item.anteriores?.map((versao) => (
                        <li key={versao.id}>
                          <a href={versao.arquivoUrl} target="_blank" rel="noreferrer">
                            {versao.versao || "Versão anterior"} ·{" "}
                            {formatarDataDoInstante(versao.arquivadoEm)}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
