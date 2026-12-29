"use client";

import { anoDoPortal, anoEmDiante } from "../../conteudo/periodos";
import type { CampeonatoPainel as Campeonato } from "../../eventos/respostas-painel";
import { EstadoVazio, classeStatus, statusLegivel } from "../painel-eventos-comum";
import { campeonatoArquivado, situacoes } from "./formularios";
import type { useListaInterclasses } from "./useListaInterclasses";

// mostra os filtros e as edições cadastradas
export default function ListaInterclasses({
  lista,
  salvando,
  editar,
  remover,
}: {
  lista: ReturnType<typeof useListaInterclasses>;
  salvando: boolean;
  editar: (item: Campeonato, etapa?: number, atualizarJogos?: boolean) => Promise<void>;
  remover: (item: Campeonato) => Promise<void>;
}) {
  const {
    itens,
    filtrados,
    anos,
    modalidades,
    carregando,
    erroLista,
    busca,
    setBusca,
    filtroSituacao,
    setFiltroSituacao,
    filtroModalidade,
    setFiltroModalidade,
    filtroAno,
    setFiltroAno,
    filtroArquivo,
    setFiltroArquivo,
  } = lista;
  const temProximoAno = anos[0] > anoDoPortal();
  return (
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
          <select value={filtroModalidade} onChange={(e) => setFiltroModalidade(e.target.value)}>
            <option value="">Todas</option>
            {modalidades.map((nome) => (
              <option key={nome}>{nome}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Ano</span>
          <select
            value={filtroAno === anoEmDiante && !temProximoAno ? String(anoDoPortal()) : filtroAno}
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
          titulo={itens.length ? "Nenhum campeonato encontrado" : "Nenhum campeonato cadastrado"}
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
              <span className={classeStatus(item.situacao)}>{statusLegivel(item.situacao)}</span>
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
                  onClick={() => void remover(item)}
                >
                  {item.jaPublicado || item.publicado ? "Arquivar" : "Excluir rascunho"}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
