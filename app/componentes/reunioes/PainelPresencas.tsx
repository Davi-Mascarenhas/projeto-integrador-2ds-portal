"use client";

import type { FormEvent } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import {
  Campo,
  EstadoVazio,
  classeStatus,
  niveisPainel,
  statusLegivel,
  turnosPainel,
  type Identificador,
} from "../painel-eventos-comum";
import type {
  PresencaPainel as PresencaReuniao,
  ReuniaoPainel as Reuniao,
} from "../../eventos/respostas-painel";
import { camposPresenca } from "../../eventos/campos-texto";
import BotaoRemoverComplemento from "./BotaoRemoverComplemento";
import { situacoesPresenca, type PresencaManual, type RemoverComplemento } from "./formularios";

export default function PainelPresencas({
  detalhes,
  remover,
  presencaManual,
  mudarPresencaManual,
  abrirPresencaManual,
  fecharPresencaManual,
  salvarPresencaManual,
  filtrosGeracao,
  setFiltrosGeracao,
  gerar,
  busca,
  setBusca,
  filtroSituacao,
  setFiltroSituacao,
  filtroTurno,
  setFiltroTurno,
  filtroNivel,
  setFiltroNivel,
  filtradas,
  selecionadas,
  alternar,
  selecionarFiltradas,
  aplicar,
  alterarPublicacao,
  salvando,
}: {
  detalhes: Reuniao;
  remover: RemoverComplemento;
  presencaManual: PresencaManual | null;
  mudarPresencaManual: (valor: PresencaManual) => void;
  abrirPresencaManual: () => void;
  fecharPresencaManual: () => void;
  salvarPresencaManual: (evento: FormEvent<HTMLFormElement>) => void;
  filtrosGeracao: { nivelEnsino: string; turno: string; serie: string; turma: string };
  setFiltrosGeracao: (valor: {
    nivelEnsino: string;
    turno: string;
    serie: string;
    turma: string;
  }) => void;
  gerar: (evento: FormEvent<HTMLFormElement>) => void;
  busca: string;
  setBusca: (valor: string) => void;
  filtroSituacao: string;
  setFiltroSituacao: (valor: string) => void;
  filtroTurno: string;
  setFiltroTurno: (valor: string) => void;
  filtroNivel: string;
  setFiltroNivel: (valor: string) => void;
  filtradas: PresencaReuniao[];
  selecionadas: Set<Identificador>;
  alternar: (id: Identificador) => void;
  selecionarFiltradas: () => void;
  aplicar: (situacao: string, todas?: boolean) => void;
  alterarPublicacao: (publicado: boolean) => void;
  salvando: boolean;
}) {
  const reuniaoInterna = detalhes.tipo === "interna_gecep";

  if (presencaManual) {
    return (
      <form className="pev-formulario" onSubmit={salvarPresencaManual}>
        <div className="pev-formulario__topo">
          <div>
            <small>REUNIÃO INTERNA DO GECEP</small>
            <h2>Adicionar membro à presença</h2>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={fecharPresencaManual}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <p className="pev-introducao">
          Este registro preserva um retrato histórico da pessoa na data da reunião. Não informe
          telefone, e-mail ou outros dados pessoais.
        </p>
        <div className="pev-grade-campos pev-grade-campos--tres">
          <Campo rotulo="Nome">
            <input
              value={presencaManual.nome}
              maxLength={camposPresenca.nome[1]}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, nome: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Nível de ensino">
            <select
              value={presencaManual.nivelEnsino}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, nivelEnsino: e.target.value })
              }
            >
              {niveisPainel.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {valor ? nome : "Não informado"}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Ano ou série">
            <input
              value={presencaManual.serie}
              maxLength={camposPresenca.serie[1]}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, serie: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Turma">
            <input
              value={presencaManual.turma}
              maxLength={camposPresenca.turma[1]}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, turma: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Turno">
            <select
              value={presencaManual.turno}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, turno: e.target.value })}
            >
              {turnosPainel.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {valor ? nome : "Não informado"}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Função">
            <input
              value={presencaManual.funcao}
              maxLength={camposPresenca.funcao[1]}
              onChange={(e) => mudarPresencaManual({ ...presencaManual, funcao: e.target.value })}
              placeholder="Ex.: membro, diretoria, convidado"
            />
          </Campo>
          <Campo rotulo="Situação">
            <select
              value={presencaManual.situacao}
              onChange={(e) =>
                mudarPresencaManual({
                  ...presencaManual,
                  situacao: e.target.value as PresencaReuniao["situacao"],
                })
              }
            >
              {situacoesPresenca.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Observação pública" largo>
            <textarea
              rows={3}
              value={presencaManual.observacaoPublica}
              maxLength={camposPresenca.observacaoPublica[1]}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, observacaoPublica: e.target.value })
              }
            />
          </Campo>
          <Campo rotulo="Observação interna" dica="Nunca aparece no portal." largo>
            <textarea
              rows={3}
              value={presencaManual.observacaoInterna}
              maxLength={camposPresenca.observacaoInterna[1]}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, observacaoInterna: e.target.value })
              }
            />
          </Campo>
        </div>
        <div className="pev-publicacao">
          <label>
            <CheckboxComAjuda
              checked={presencaManual.publicado}
              onChange={(e) =>
                mudarPresencaManual({ ...presencaManual, publicado: e.target.checked })
              }
              explicacao={descricaoCheckbox("presenca")}
              aria-label={"Publicar esta presença no portal"}
            />
            <span>Publicar esta presença no portal</span>
          </label>
          <p>Por padrão, o registro fica oculto. A publicação exige confirmação ao salvar.</p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={fecharPresencaManual}
            disabled={salvando}
          >
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Salvando…" : "Adicionar à presença"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <section className="pev-subpainel">
      <div className="pev-subpainel__topo">
        <div>
          <h2>Lista de presença</h2>
          <p>
            Os nomes e turmas desta lista são cópias históricas e não mudam quando um mandato é
            alterado.
          </p>
        </div>
        {reuniaoInterna && (
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            onClick={abrirPresencaManual}
          >
            + Adicionar membro
          </button>
        )}
      </div>
      {!reuniaoInterna && !detalhes.presencas.length && (
        <form className="pev-gerar-presencas" onSubmit={gerar}>
          <h3>Gerar lista inicial de representantes ativos</h3>
          <div className="pev-grade-campos pev-grade-campos--quatro">
            <Campo rotulo="Nível">
              <select
                value={filtrosGeracao.nivelEnsino}
                onChange={(e) =>
                  setFiltrosGeracao({ ...filtrosGeracao, nivelEnsino: e.target.value })
                }
              >
                {niveisPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Turno">
              <select
                value={filtrosGeracao.turno}
                onChange={(e) => setFiltrosGeracao({ ...filtrosGeracao, turno: e.target.value })}
              >
                {turnosPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Ano / série">
              <input
                value={filtrosGeracao.serie}
                onChange={(e) => setFiltrosGeracao({ ...filtrosGeracao, serie: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Turma">
              <input
                value={filtrosGeracao.turma}
                onChange={(e) => setFiltrosGeracao({ ...filtrosGeracao, turma: e.target.value })}
              />
            </Campo>
          </div>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Gerando…" : "Gerar lista de presença"}
          </button>
        </form>
      )}
      {reuniaoInterna && !detalhes.presencas.length && (
        <EstadoVazio
          titulo="Nenhum membro registrado"
          texto="Adicione manualmente somente as pessoas que realmente participaram desta reunião interna."
        />
      )}
      {detalhes.presencas.length > 0 && (
        <>
          <div className="pev-filtros">
            <label className="pev-filtro--busca">
              <span>Buscar pessoa ou turma</span>
              <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </label>
            <label>
              <span>Situação</span>
              <select value={filtroSituacao} onChange={(e) => setFiltroSituacao(e.target.value)}>
                <option value="">Todas</option>
                {situacoesPresenca.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Turno</span>
              <select value={filtroTurno} onChange={(e) => setFiltroTurno(e.target.value)}>
                {turnosPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Nível</span>
              <select value={filtroNivel} onChange={(e) => setFiltroNivel(e.target.value)}>
                {niveisPainel.map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {nome}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="pev-acoes-lote">
            <button type="button" className="pev-botao" onClick={selecionarFiltradas}>
              Selecionar resultados filtrados
            </button>
            <span>{selecionadas.size} selecionado(s)</span>
            <label>
              <span>Marcar selecionados como</span>
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) void aplicar(e.target.value);
                  e.target.value = "";
                }}
                disabled={salvando}
              >
                <option value="">Escolha…</option>
                {situacoesPresenca
                  .filter(([valor]) => valor !== "nao_informada")
                  .map(([valor, nome]) => (
                    <option key={valor} value={valor}>
                      {nome}
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void aplicar("presente", true)}
              disabled={salvando || !filtradas.length}
            >
              Todos filtrados presentes
            </button>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void aplicar("ausente", true)}
              disabled={salvando || !filtradas.length}
            >
              Todos filtrados ausentes
            </button>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void alterarPublicacao(true)}
              disabled={salvando || !selecionadas.size}
            >
              Publicar selecionados
            </button>
            <button
              type="button"
              className="pev-botao"
              onClick={() => void alterarPublicacao(false)}
              disabled={salvando || !selecionadas.size}
            >
              Ocultar selecionados
            </button>
          </div>
          <div className="pev-tabela-wrap">
            <table className="pev-tabela">
              <thead>
                <tr>
                  <th scope="col">Selecionar</th>
                  <th scope="col">Nome preservado</th>
                  <th scope="col">Turma</th>
                  <th scope="col">Turno / nível</th>
                  <th scope="col">Função</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Portal</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <CheckboxComAjuda
                        aria-label={`Selecionar ${item.nome}`}
                        checked={selecionadas.has(item.id)}
                        onChange={() => alternar(item.id)}
                        explicacao={descricaoCheckbox("selecionada")}
                      />
                    </td>
                    <td>{item.nome}</td>
                    <td>{item.turma || "—"}</td>
                    <td>{[item.turno, item.nivelEnsino].filter(Boolean).join(" · ") || "—"}</td>
                    <td>{item.funcao || "—"}</td>
                    <td>
                      <span className={classeStatus(item.situacao)}>
                        {statusLegivel(item.situacao)}
                      </span>
                    </td>
                    <td>
                      <span className={classeStatus(item.publicado ? "publicado" : "rascunho")}>
                        {item.publicado ? "Público" : "Oculto"}
                      </span>
                      <BotaoRemoverComplemento item={item} remover={remover} salvando={salvando} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!filtradas.length && (
            <EstadoVazio
              titulo="Nenhuma presença encontrada"
              texto="Altere os filtros para visualizar outros registros."
            />
          )}
        </>
      )}
    </section>
  );
}
