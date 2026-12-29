"use client";

import type { FormEvent } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import EscolherArquivo from "../BibliotecaArquivos";
import { Campo, EstadoVazio, classeStatus, dataLegivel } from "../painel-eventos-comum";
import type {
  AtualizacaoPainel as AtualizacaoCampeonato,
  DetalhesCampeonatoPainel as DetalhesCampeonato,
  DocumentoCampeonatoPainel as DocumentoCampeonato,
} from "../../eventos/respostas-painel";
import { camposAtualizacao, camposDocumento } from "../../eventos/campos-texto";
import { atualizacaoVazia, documentoVazio, type FormularioAtualizacao } from "./formularios";

export default function GestaoConteudoInterclasse({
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
              maxLength={camposDocumento.descricao[1]}
              onChange={(e) => setDocumento({ ...documento, descricao: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Link autorizado">
            <input
              type="text"
              value={documento.linkExterno}
              maxLength={camposDocumento.linkExterno[1]}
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
              maxLength={camposAtualizacao.titulo[1]}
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
              maxLength={camposAtualizacao.texto[1]}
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
