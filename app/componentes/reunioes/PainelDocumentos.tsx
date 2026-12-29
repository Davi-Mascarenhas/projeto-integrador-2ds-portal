"use client";

import type { FormEvent } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import EscolherArquivo from "../BibliotecaArquivos";
import { Campo, EstadoVazio, classeStatus, dataLegivel } from "../painel-eventos-comum";
import type {
  DocumentoReuniaoPainel as DocumentoReuniao,
  ReuniaoPainel as Reuniao,
} from "../../eventos/respostas-painel";
import { camposDocumento } from "../../eventos/campos-texto";
import BotaoRemoverComplemento from "./BotaoRemoverComplemento";
import { documentoVazio, type RemoverComplemento } from "./formularios";

export default function PainelDocumentos({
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
              maxLength={camposDocumento.titulo[1]}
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
              maxLength={camposDocumento.descricao[1]}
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
              maxLength={camposDocumento.linkExterno[1]}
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
