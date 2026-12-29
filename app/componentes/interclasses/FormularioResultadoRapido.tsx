"use client";

import { type FormEvent, useEffect, useId, useRef } from "react";
import { Campo, MensagensPainel } from "../painel-eventos-comum";
import type { PartidaPainel as Partida } from "../../eventos/respostas-painel";
import { campoMotivo, camposPartida } from "../../eventos/campos-texto";
import {
  corrigeResultado,
  informarPlacar,
  jogoConcluido,
  mesmoResultado,
  trocarSituacao,
  type ResultadoPartida,
} from "../../eventos/resultado-interclasse";

// edita os dados do jogo sem mostrar os controles da chave
export default function FormularioResultadoRapido({
  jogo,
  exigePlacar,
  resultado,
  setResultado,
  salvar,
  fechar,
  salvando,
  erro,
  carregarAtual,
}: {
  jogo: Partida;
  exigePlacar: boolean;
  resultado: ResultadoPartida;
  setResultado: (valor: ResultadoPartida) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  fechar: () => void;
  salvando: boolean;
  erro: string;
  carregarAtual?: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  // mantém o jogo acima da chave, inclusive em tela cheia
  useEffect(() => {
    const elemento = dialogo.current;
    const focoAnterior = document.activeElement as HTMLElement | null;
    elemento?.showModal();
    return () => {
      elemento?.close();
      focoAnterior?.focus();
    };
  }, []);
  // as folgas mantêm o vencedor automático
  const folga = jogo.formaVitoria === "bye";
  const temAdversarios = Boolean(resultado.participanteAId && resultado.participanteBId);
  const final = jogoConcluido(resultado.situacao);
  const conferir = final && !mesmoResultado(jogo, resultado);
  const corrigindo = corrigeResultado(jogo, true);
  const nomeA = jogo.participanteANome || "A definir";
  const nomeB = jogo.participanteBNome || (folga ? "Folga" : "A definir");

  return (
    <dialog
      ref={dialogo}
      className="ic-modal ic-modal-admin ic-modal-atualizacao"
      aria-labelledby={titulo}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
    >
      <form className="pev-resultado" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>ATUALIZAR JOGO · {jogo.rodada || `Jogo ${jogo.ordem}`}</small>
            <h3 id={titulo}>
              {nomeA} × {nomeB}
            </h3>
          </div>
          <button
            type="button"
            className="pev-botao pev-botao--texto"
            onClick={fechar}
            disabled={salvando}
          >
            Fechar
          </button>
        </div>
        <MensagensPainel erro={erro} carregando={salvando} carregarAtual={carregarAtual} />
        {folga && (
          <p className="pev-aviso pev-aviso--atencao">
            Esta turma avança por folga. Você pode atualizar os detalhes; o avanço permanece
            automático.
          </p>
        )}
        {!folga && !temAdversarios && (
          <p className="pev-aviso pev-aviso--atencao">
            Os adversários serão preenchidos pelos jogos anteriores. Você já pode informar a data e
            os detalhes.
          </p>
        )}
        {corrigindo && (
          <p className="pev-aviso pev-aviso--atencao">
            Este jogo já tem resultado. Informe o motivo da correção; se ela afetar outros jogos,
            você verá uma confirmação antes de enviar.
          </p>
        )}
        <fieldset disabled={salvando} className="ic-campos-atualizacao">
          {!folga && (
            <>
              <div className="ic-placar-edicao">
                <Campo rotulo={nomeA}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={resultado.placarA}
                    onChange={(evento) =>
                      setResultado(informarPlacar(resultado, "placarA", evento.target.value))
                    }
                    disabled={!temAdversarios || resultado.situacao === "wo"}
                    required={conferir && exigePlacar && resultado.situacao !== "wo"}
                    placeholder="—"
                    aria-label={`Placar de ${nomeA}`}
                  />
                </Campo>
                <span aria-hidden="true">×</span>
                <Campo rotulo={nomeB}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={resultado.placarB}
                    onChange={(evento) =>
                      setResultado(informarPlacar(resultado, "placarB", evento.target.value))
                    }
                    disabled={!temAdversarios || resultado.situacao === "wo"}
                    required={conferir && exigePlacar && resultado.situacao !== "wo"}
                    placeholder="—"
                    aria-label={`Placar de ${nomeB}`}
                  />
                </Campo>
              </div>
              <div className="pev-grade-campos">
                <Campo rotulo="Situação">
                  <select
                    value={resultado.situacao}
                    onChange={(evento) =>
                      setResultado(trocarSituacao(resultado, evento.target.value, true))
                    }
                  >
                    <option value="data_a_definir">Data a definir</option>
                    <option value="agendada">Agendada</option>
                    <option value="em_andamento" disabled={!temAdversarios}>
                      Em andamento
                    </option>
                    <option value="encerrada" disabled={!temAdversarios}>
                      Encerrada
                    </option>
                    <option value="wo" disabled={!temAdversarios}>
                      Vitória por W.O.
                    </option>
                    <option value="adiada">Adiada</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                </Campo>
                {final && (
                  <Campo
                    rotulo="Vencedor"
                    dica="Em caso de empate, escolha quem avançou no desempate."
                  >
                    <select
                      value={resultado.vencedorId}
                      onChange={(evento) =>
                        setResultado({ ...resultado, vencedorId: evento.target.value })
                      }
                      required={conferir}
                    >
                      <option value="">Escolha o vencedor</option>
                      {resultado.participanteAId && (
                        <option value={resultado.participanteAId}>{nomeA}</option>
                      )}
                      {resultado.participanteBId && (
                        <option value={resultado.participanteBId}>{nomeB}</option>
                      )}
                    </select>
                  </Campo>
                )}
              </div>
            </>
          )}
          <div className="pev-grade-campos">
            <Campo rotulo="Data">
              <input
                type="date"
                value={resultado.data}
                onChange={(evento) => setResultado({ ...resultado, data: evento.target.value })}
              />
            </Campo>
            <Campo rotulo="Horário">
              <input
                type="time"
                value={resultado.horario}
                onChange={(evento) => setResultado({ ...resultado, horario: evento.target.value })}
              />
            </Campo>
            <Campo rotulo="Local" largo>
              <input
                value={resultado.local}
                maxLength={camposPartida.local[1]}
                onChange={(evento) => setResultado({ ...resultado, local: evento.target.value })}
              />
            </Campo>
            <Campo rotulo="Resumo do jogo" largo>
              <textarea
                rows={3}
                value={resultado.resumo}
                maxLength={camposPartida.resumo[1]}
                onChange={(evento) => setResultado({ ...resultado, resumo: evento.target.value })}
                placeholder="Conte como foi a partida…"
              />
            </Campo>
          </div>
          <details className="ic-detalhes-atualizacao">
            <summary>Mais informações do jogo</summary>
            <div className="pev-grade-campos">
              {final && !folga && (
                <Campo rotulo="Forma da vitória" largo>
                  <input
                    value={resultado.formaVitoria}
                    maxLength={camposPartida.formaVitoria[1]}
                    onChange={(evento) =>
                      setResultado({ ...resultado, formaVitoria: evento.target.value })
                    }
                    placeholder="Placar, pênaltis, desempate…"
                  />
                </Campo>
              )}
              <Campo rotulo="Destaques" largo>
                <textarea
                  rows={3}
                  value={resultado.destaques}
                  maxLength={camposPartida.destaques[1]}
                  onChange={(evento) =>
                    setResultado({ ...resultado, destaques: evento.target.value })
                  }
                />
              </Campo>
              <Campo rotulo="Observações públicas" largo>
                <textarea
                  rows={3}
                  value={resultado.observacoesPublicas}
                  maxLength={camposPartida.observacoesPublicas[1]}
                  onChange={(evento) =>
                    setResultado({ ...resultado, observacoesPublicas: evento.target.value })
                  }
                />
              </Campo>
              <Campo rotulo="Observações internas" dica="Visíveis apenas no painel." largo>
                <textarea
                  rows={3}
                  value={resultado.observacoesInternas}
                  maxLength={camposPartida.observacoesInternas[1]}
                  onChange={(evento) =>
                    setResultado({ ...resultado, observacoesInternas: evento.target.value })
                  }
                />
              </Campo>
            </div>
          </details>
          {corrigindo && (
            <Campo rotulo="Motivo da correção">
              <textarea
                rows={2}
                value={resultado.motivo}
                maxLength={campoMotivo[1]}
                onChange={(evento) => setResultado({ ...resultado, motivo: evento.target.value })}
                required
              />
            </Campo>
          )}
          <p className="ic-aviso-envio">
            Ao enviar, os dados públicos deste jogo serão atualizados no portal.
          </p>
          <div className="pev-acoes-formulario">
            <button type="button" className="pev-botao" onClick={fechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="pev-botao pev-botao--primario">
              {salvando ? "Enviando…" : "Enviar"}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
