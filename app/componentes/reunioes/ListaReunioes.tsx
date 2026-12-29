"use client";

import { anoDoPortal, anoEmDiante } from "../../conteudo/periodos";
import type { ReuniaoPainel as Reuniao } from "../../eventos/respostas-painel";
import { EstadoVazio, classeStatus, dataLegivel, statusLegivel } from "../painel-eventos-comum";
import { publicacaoDaReuniao, situacoesReuniao } from "./formularios";
import type { useListaReunioes } from "./useListaReunioes";

// mostra os filtros e as reuniões cadastradas
export default function ListaReunioes({
  lista,
  salvando,
  editar,
  executar,
}: {
  lista: ReturnType<typeof useListaReunioes>;
  salvando: boolean;
  editar: (item: Reuniao) => Promise<boolean | undefined>;
  executar: (item: Reuniao, acao: "arquivar" | "cancelar" | "excluir") => Promise<void>;
}) {
  const {
    itens,
    filtrados,
    anos,
    carregando,
    erroLista,
    busca,
    setBusca,
    filtroTipo,
    setFiltroTipo,
    filtroSituacao,
    setFiltroSituacao,
    filtroAno,
    setFiltroAno,
    filtroArquivo,
    setFiltroArquivo,
  } = lista;
  const temProximoAno = Number(anos[0]) > anoDoPortal();
  return (
    <>
      <div className="pev-filtros pev-filtros--reunioes">
        <label className="pev-filtro--busca">
          <span>Buscar reunião</span>
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Título, local ou conteúdo do resumo"
          />
        </label>
        <label>
          <span>Exibir</span>
          <select
            value={filtroArquivo}
            onChange={(evento) => {
              setFiltroArquivo(evento.target.value);
              setFiltroAno(evento.target.value === "arquivadas" ? "" : anoEmDiante);
            }}
          >
            <option value="ativas">Ativas</option>
            <option value="arquivadas">Arquivadas</option>
            <option value="todas">Todas</option>
          </select>
        </label>
        <label>
          <span>Tipo</span>
          <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
            <option value="">Todos</option>
            <option value="representantes">Representantes de turma</option>
            <option value="interna_gecep">Interna do GECEP</option>
          </select>
        </label>
        <label>
          <span>Situação</span>
          <select value={filtroSituacao} onChange={(e) => setFiltroSituacao(e.target.value)}>
            <option value="">Todas</option>
            {situacoesReuniao.map(([valor, nome]) => (
              <option key={valor} value={valor}>
                {nome}
              </option>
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
          titulo="Carregando reuniões…"
          texto="Aguarde enquanto consultamos atas e listas de presença."
        />
      )}
      {!carregando && !erroLista && !filtrados.length && (
        <EstadoVazio
          titulo={itens.length ? "Nenhuma reunião encontrada" : "Nenhuma reunião cadastrada"}
          texto={
            itens.length
              ? "Altere os filtros ou a busca."
              : "Use “Nova reunião” para criar o primeiro rascunho."
          }
        />
      )}
      <div className="pev-lista">
        {filtrados.map((item) => (
          <article className="pev-cartao" key={item.id}>
            <div className="pev-cartao__estados">
              <span className={classeStatus(publicacaoDaReuniao(item).estado)}>
                {publicacaoDaReuniao(item).rotulo}
              </span>
              <span className={classeStatus(item.situacao)}>{statusLegivel(item.situacao)}</span>
            </div>
            <div className="pev-cartao__conteudo">
              <h2>{item.titulo || "Reunião sem título"}</h2>
              <p>
                {item.tipo === "interna_gecep"
                  ? "Reunião interna do GECEP"
                  : "Reunião com representantes"}{" "}
                · {dataLegivel(item.data)}
                {item.local ? ` · ${item.local}` : ""}
              </p>
              <small>
                {item.presencas.length
                  ? `${item.presencas.length} registros de presença`
                  : "Abra a reunião para consultar presenças"}
              </small>
            </div>
            <div className="pev-cartao__acoes">
              <button
                type="button"
                className="pev-botao"
                disabled={salvando}
                onClick={() => void editar(item)}
              >
                Editar
              </button>
              {!item.arquivado && item.situacao !== "cancelada" && (
                <button
                  type="button"
                  className="pev-botao"
                  disabled={salvando}
                  onClick={() => void executar(item, "cancelar")}
                >
                  Cancelar reunião
                </button>
              )}
              {item.jaPublicado || item.publicado
                ? !item.arquivado && (
                    <button
                      type="button"
                      className="pev-botao pev-botao--perigoso"
                      disabled={salvando}
                      onClick={() => void executar(item, "arquivar")}
                    >
                      Arquivar
                    </button>
                  )
                : !item.arquivado && (
                    <button
                      type="button"
                      className="pev-botao pev-botao--perigoso"
                      disabled={salvando}
                      onClick={() => void executar(item, "excluir")}
                    >
                      Excluir rascunho
                    </button>
                  )}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
