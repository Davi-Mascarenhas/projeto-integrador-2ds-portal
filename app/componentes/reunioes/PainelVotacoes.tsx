"use client";

import type { FormEvent } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import { Campo, EstadoVazio, classeStatus } from "../painel-eventos-comum";
import type {
  ReuniaoPainel as Reuniao,
  VotacaoPainel as VotacaoReuniao,
} from "../../eventos/respostas-painel";
import { camposVotacao, limiteOpcao } from "../../eventos/campos-texto";
import BotaoRemoverComplemento from "./BotaoRemoverComplemento";
import { votacaoVazia, type RemoverComplemento } from "./formularios";

export default function PainelVotacoes({
  detalhes,
  remover,
  votacao,
  setVotacao,
  salvar,
  salvando,
}: {
  detalhes: Reuniao;
  remover: RemoverComplemento;
  votacao: VotacaoReuniao | null;
  setVotacao: (valor: VotacaoReuniao | null) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  salvando: boolean;
}) {
  if (votacao) {
    const mudarOpcao = (indice: number, dados: Partial<VotacaoReuniao["opcoes"][number]>) =>
      setVotacao({
        ...votacao,
        opcoes: votacao.opcoes.map((item, i) => (i === indice ? { ...item, ...dados } : item)),
      });

    return (
      <form className="pev-formulario" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>VOTAÇÃO DA REUNIÃO</small>
            <h2>{votacao.id ? "Editar votação" : "Adicionar votação"}</h2>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={() => setVotacao(null)}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <div className="pev-grade-campos">
          <Campo rotulo="Título">
            <input
              value={votacao.titulo}
              maxLength={camposVotacao.titulo[1]}
              onChange={(e) => setVotacao({ ...votacao, titulo: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Pergunta ou proposta">
            <input
              value={votacao.pergunta}
              maxLength={camposVotacao.pergunta[1]}
              onChange={(e) => setVotacao({ ...votacao, pergunta: e.target.value })}
              required
            />
          </Campo>
          <Campo rotulo="Ordem">
            <input
              type="number"
              min={0}
              value={votacao.ordem}
              onChange={(e) => setVotacao({ ...votacao, ordem: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Contexto" largo>
            <textarea
              rows={4}
              value={votacao.contexto}
              maxLength={camposVotacao.contexto[1]}
              onChange={(e) => setVotacao({ ...votacao, contexto: e.target.value })}
            />
          </Campo>
        </div>
        <fieldset className="pev-bloco">
          <legend>Opções e quantidade de votos</legend>
          <div className="pev-opcoes-votacao">
            {votacao.opcoes.map((opcao, indice) => (
              <div key={opcao.id ?? indice}>
                <label>
                  <span>Opção {indice + 1}</span>
                  <input
                    value={opcao.texto}
                    maxLength={limiteOpcao}
                    onChange={(e) => mudarOpcao(indice, { texto: e.target.value })}
                    required
                  />
                </label>
                <label>
                  <span>Votos</span>
                  <input
                    type="number"
                    min={0}
                    value={opcao.quantidadeVotos}
                    onChange={(e) =>
                      mudarOpcao(indice, { quantidadeVotos: Number(e.target.value) })
                    }
                  />
                </label>
                {votacao.opcoes.length > 2 && (
                  <button
                    type="button"
                    className="pev-botao pev-botao--perigoso"
                    onClick={() =>
                      setVotacao({
                        ...votacao,
                        opcoes: votacao.opcoes.filter((_, i) => i !== indice),
                      })
                    }
                  >
                    Remover
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="pev-botao"
            onClick={() =>
              setVotacao({
                ...votacao,
                opcoes: [
                  ...votacao.opcoes,
                  { texto: "", quantidadeVotos: 0, ordem: votacao.opcoes.length + 1, ativo: true },
                ],
              })
            }
          >
            + Adicionar opção
          </button>
        </fieldset>
        <div className="pev-grade-campos">
          <Campo rotulo="Abstenções">
            <input
              type="number"
              min={0}
              value={votacao.abstencoes}
              onChange={(e) => setVotacao({ ...votacao, abstencoes: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Resultado">
            <input
              value={votacao.resultado}
              maxLength={camposVotacao.resultado[1]}
              onChange={(e) => setVotacao({ ...votacao, resultado: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Decisão final" largo>
            <textarea
              rows={3}
              value={votacao.decisaoFinal}
              maxLength={camposVotacao.decisaoFinal[1]}
              onChange={(e) => setVotacao({ ...votacao, decisaoFinal: e.target.value })}
              placeholder="Decisão ou encaminhamento aprovado"
            />
          </Campo>
          <Campo rotulo="Observação pública" largo>
            <textarea
              rows={3}
              value={votacao.observacaoPublica}
              maxLength={camposVotacao.observacaoPublica[1]}
              onChange={(e) => setVotacao({ ...votacao, observacaoPublica: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Observação interna" dica="Nunca aparece na página pública." largo>
            <textarea
              rows={3}
              value={votacao.observacaoInterna}
              maxLength={camposVotacao.observacaoInterna[1]}
              onChange={(e) => setVotacao({ ...votacao, observacaoInterna: e.target.value })}
            />
          </Campo>
        </div>
        <div className="pev-publicacao">
          <label>
            <CheckboxComAjuda
              checked={votacao.publicado}
              onChange={(e) => setVotacao({ ...votacao, publicado: e.target.checked })}
              explicacao={descricaoCheckbox("votacao")}
              aria-label={"Mostrar resultado geral no portal"}
            />
            <span>Mostrar resultado geral no portal</span>
          </label>
          <p>Não cadastre votos individuais. Somente totais e resultado geral serão publicados.</p>
        </div>
        <div className="pev-acoes-formulario">
          <button
            type="button"
            className="pev-botao"
            onClick={() => setVotacao(null)}
            disabled={salvando}
          >
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar votação"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <section className="pev-subpainel">
      <div className="pev-subpainel__topo">
        <div>
          <h2>Votações</h2>
          <p>Registre opções, totais, abstenções e escolha se o resultado geral será público.</p>
        </div>
        <button
          type="button"
          className="pev-botao pev-botao--primario"
          onClick={() =>
            setVotacao({
              ...votacaoVazia,
              ordem: detalhes.votacoes.length + 1,
              opcoes: votacaoVazia.opcoes.map((item) => ({ ...item })),
            })
          }
        >
          + Adicionar votação
        </button>
      </div>
      {!detalhes.votacoes.length && (
        <EstadoVazio
          titulo="Nenhuma votação registrada"
          texto="Adicione uma votação somente quando houver dados reais da reunião."
        />
      )}
      <div className="pev-grade-subitens">
        {[...detalhes.votacoes]
          .sort((a, b) => a.ordem - b.ordem)
          .map((item, indice) => (
            <article key={item.id ?? indice}>
              <span className={classeStatus(item.publicado ? "publicado" : "rascunho")}>
                {item.publicado ? "Pública" : "Interna"}
              </span>
              <h3>{item.titulo}</h3>
              <p>{item.pergunta}</p>
              <small>
                {item.opcoes.map((opcao) => `${opcao.texto}: ${opcao.quantidadeVotos}`).join(" · ")}
              </small>
              {item.decisaoFinal && (
                <p>
                  <strong>Decisão:</strong> {item.decisaoFinal}
                </p>
              )}
              <button
                type="button"
                className="pev-botao"
                onClick={() =>
                  setVotacao({ ...item, opcoes: item.opcoes.map((opcao) => ({ ...opcao })) })
                }
              >
                Editar votação
              </button>
              <BotaoRemoverComplemento item={item} remover={remover} salvando={salvando} />
            </article>
          ))}
      </div>
    </section>
  );
}
