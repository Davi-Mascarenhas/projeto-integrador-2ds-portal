"use client";

import CheckboxComAjuda from "../CheckboxComAjuda";
import EscolherArquivo from "../BibliotecaArquivos";
import { Campo } from "../painel-eventos-comum";
import type { DocumentoReuniaoPainel as DocumentoReuniao } from "../../eventos/respostas-painel";
import { camposDocumento } from "../../eventos/campos-texto";
import { documentoVazio } from "./formularios";

// permite anexar arquivos novos ou da biblioteca sem sair do cadastro
export default function AnexosNovosReuniao({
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
                  titulo: arquivo.nome.slice(0, 180),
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
                  maxLength={camposDocumento.titulo[1]}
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
