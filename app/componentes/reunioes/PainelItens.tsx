"use client";

import type { FormEvent } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import {
  Campo,
  EstadoVazio,
  classeStatus,
  dataLegivel,
  statusLegivel,
} from "../painel-eventos-comum";
import type {
  ItemReuniaoPainel as ItemReuniao,
  ReuniaoPainel as Reuniao,
} from "../../eventos/respostas-painel";
import { camposItem } from "../../eventos/campos-texto";
import BotaoRemoverComplemento from "./BotaoRemoverComplemento";
import { itemVazio, type RemoverComplemento } from "./formularios";

export default function PainelItens({
  detalhes,
  remover,
  item,
  setItem,
  salvar,
  salvando,
}: {
  detalhes: Reuniao;
  remover: RemoverComplemento;
  item: ItemReuniao | null;
  setItem: (valor: ItemReuniao | null) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  salvando: boolean;
}) {
  if (item)
    return (
      <form className="pev-formulario" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>ITEM ESTRUTURADO</small>
            <h2>{item.id ? "Editar item" : "Adicionar tarefa ou encaminhamento"}</h2>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={() => setItem(null)}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <div className="pev-grade-campos">
          <Campo rotulo="Tipo">
            <select value={item.tipo} onChange={(e) => setItem({ ...item, tipo: e.target.value })}>
              <option value="pauta">Pauta</option>
              <option value="discussao">Discussão</option>
              <option value="decisao">Decisão</option>
              <option value="encaminhamento">Encaminhamento</option>
              <option value="tarefa">Tarefa</option>
              <option value="mocao">Moção</option>
            </select>
          </Campo>
          <Campo rotulo="Título">
            <input
              value={item.titulo}
              maxLength={camposItem.titulo[1]}
              onChange={(e) => setItem({ ...item, titulo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Conteúdo" largo>
            <textarea
              rows={6}
              value={item.conteudo}
              maxLength={camposItem.conteudo[1]}
              onChange={(e) => setItem({ ...item, conteudo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Responsáveis">
            <input
              value={item.responsaveis}
              maxLength={camposItem.responsaveis[1]}
              onChange={(e) => setItem({ ...item, responsaveis: e.target.value })}
              placeholder="Nomes ou funções"
            />
          </Campo>
          <Campo rotulo="Prazo">
            <input
              type="date"
              value={item.prazo}
              onChange={(e) => setItem({ ...item, prazo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Ordem">
            <input
              type="number"
              min={0}
              value={item.ordem}
              onChange={(e) => setItem({ ...item, ordem: Number(e.target.value) })}
            />
          </Campo>
        </div>
        <div className="pev-publicacao">
          <label>
            <CheckboxComAjuda
              checked={item.publicado}
              onChange={(e) => setItem({ ...item, publicado: e.target.checked })}
              explicacao={descricaoCheckbox("item")}
              aria-label={"Mostrar este item na página pública"}
            />
            <span>Mostrar este item na página pública</span>
          </label>
          <p>
            Tarefas internas, responsáveis sensíveis ou moções reservadas devem permanecer
            desmarcados.
          </p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={() => setItem(null)}
            disabled={salvando}
          >
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar item"}
          </button>
        </div>
      </form>
    );
  return (
    <section className="pev-subpainel">
      <div className="pev-subpainel__topo">
        <div>
          <h2>Tarefas, decisões e encaminhamentos</h2>
          <p>
            Cadastre cada responsabilidade separadamente para deixar prazo e responsáveis fáceis de
            consultar.
          </p>
        </div>
        <button
          type="button"
          className="pev-botao pev-botao--primario"
          onClick={() => setItem({ ...itemVazio, ordem: detalhes.itens.length + 1 })}
        >
          + Adicionar item
        </button>
      </div>
      {!detalhes.itens.length && (
        <EstadoVazio
          titulo="Nenhum item estruturado"
          texto="Adicione tarefas, decisões, encaminhamentos ou moções sem editar código."
        />
      )}
      <div className="pev-grade-subitens">
        {[...detalhes.itens]
          .sort((a, b) => a.ordem - b.ordem)
          .map((registro, indice) => (
            <article key={registro.id ?? indice}>
              <span className={classeStatus(registro.publicado ? "publicado" : "rascunho")}>
                {registro.publicado ? "Público" : "Interno"}
              </span>
              <h3>{registro.titulo || statusLegivel(registro.tipo)}</h3>
              <p>{registro.conteudo}</p>
              <small>
                {[
                  registro.responsaveis && `Responsáveis: ${registro.responsaveis}`,
                  registro.prazo && `Prazo: ${dataLegivel(registro.prazo)}`,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Sem responsáveis ou prazo informados"}
              </small>
              <button type="button" className="pev-botao" onClick={() => setItem({ ...registro })}>
                Editar item
              </button>
              <BotaoRemoverComplemento item={registro} remover={remover} salvando={salvando} />
            </article>
          ))}
      </div>
    </section>
  );
}
