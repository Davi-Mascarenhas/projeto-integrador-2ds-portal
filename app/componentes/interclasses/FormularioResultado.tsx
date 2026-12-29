"use client";

import { type FormEvent, useEffect, useRef } from "react";
import { Campo, MensagensPainel } from "../painel-eventos-comum";
import type {
  FasePainel as Fase,
  ParticipantePainel as Participante,
  PartidaPainel as Partida,
} from "../../eventos/respostas-painel";
import { campoMotivo, camposPartida } from "../../eventos/campos-texto";
import {
  corrigeResultado,
  jogoConcluido,
  opcoesDoJogo,
  trocarParticipante,
  trocarSituacao,
  type ResultadoPartida,
} from "../../eventos/resultado-interclasse";

export default function FormularioResultado({
  jogo,
  fases,
  partidas,
  participantes,
  resultado,
  setResultado,
  salvar,
  fechar,
  salvando,
  erro,
  carregarAtual,
}: {
  jogo: Partida;
  fases: Fase[];
  partidas: Partida[];
  participantes: Participante[];
  resultado: ResultadoPartida;
  setResultado: (valor: ResultadoPartida) => void;
  salvar: (e: FormEvent<HTMLFormElement>) => void;
  fechar: () => void;
  salvando: boolean;
  erro: string;
  carregarAtual?: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const elemento = dialogo.current;
    const focoAnterior = document.activeElement as HTMLElement | null;
    elemento?.showModal();
    return () => {
      elemento?.close();
      focoAnterior?.focus();
    };
  }, []);
  const corrigindo = corrigeResultado(jogo, false);
  const final = jogoConcluido(resultado.situacao);
  const participantesAtivos = opcoesDoJogo(participantes, jogo);
  const nomeParticipante = (id: string) =>
    participantesAtivos.find((item) => String(item.id) === id)?.nomeExibicao ||
    participantesAtivos.find((item) => String(item.id) === id)?.nome ||
    "Participante";
  const proximasPartidas = partidas.filter((item) => String(item.id) !== String(jogo.id));

  return (
    <dialog
      ref={dialogo}
      className="ic-modal ic-modal-admin"
      aria-labelledby="ic-editor-jogo"
      onCancel={(e) => {
        e.preventDefault();
        fechar();
      }}
    >
      <form className="pev-resultado" onSubmit={salvar}>
        <div className="pev-formulario__topo">
          <div>
            <small>{corrigindo ? "CORREÇÃO COM HISTÓRICO" : "EDIÇÃO DO JOGO E RESULTADO"}</small>
            <h3 id="ic-editor-jogo">
              {jogo.participanteANome || "A definir"} × {jogo.participanteBNome || "A definir"}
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
        {corrigindo && (
          <p className="pev-aviso pev-aviso--atencao">
            Qualquer alteração deste jogo será registrada no histórico e exige um motivo. Mudar
            vencedor, participantes ou avanço pode afetar partidas posteriores e exigir nova
            confirmação.
          </p>
        )}
        {corrigindo && !final && (
          <p className="pev-aviso pev-aviso--atencao">
            Ao retirar o estado final, o placar, o vencedor e a forma de vitória serão limpos com
            registro histórico.
          </p>
        )}
        <div className="pev-grade-campos pev-grade-campos--tres">
          <Campo rotulo="Fase">
            <select
              value={resultado.faseId}
              onChange={(e) => setResultado({ ...resultado, faseId: e.target.value })}
              required
            >
              <option value="">Escolha a fase</option>
              {[...fases]
                .sort((a, b) => a.ordem - b.ordem)
                .map((fase) => (
                  <option value={String(fase.id)} key={fase.id}>
                    {fase.nome}
                  </option>
                ))}
            </select>
          </Campo>
          <Campo rotulo="Rodada">
            <input
              value={resultado.rodada}
              maxLength={camposPartida.rodada[1]}
              onChange={(e) => setResultado({ ...resultado, rodada: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Ordem na fase">
            <input
              type="number"
              min={0}
              value={resultado.ordem}
              onChange={(e) => setResultado({ ...resultado, ordem: Number(e.target.value) })}
            />
          </Campo>
          <Campo rotulo="Participante A">
            <select
              value={resultado.participanteAId}
              onChange={(e) =>
                setResultado(trocarParticipante(resultado, "participanteAId", e.target.value))
              }
            >
              <option value="">A definir</option>
              {participantesAtivos.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.nomeExibicao || item.nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Participante B">
            <select
              value={resultado.participanteBId}
              onChange={(e) =>
                setResultado(trocarParticipante(resultado, "participanteBId", e.target.value))
              }
            >
              <option value="">A definir</option>
              {participantesAtivos.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.nomeExibicao || item.nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Situação">
            <select
              value={resultado.situacao}
              onChange={(e) => setResultado(trocarSituacao(resultado, e.target.value, false))}
            >
              <option value="agendada">Agendada</option>
              <option value="em_andamento">Em andamento</option>
              <option value="encerrada">Encerrada</option>
              <option value="adiada">Adiada</option>
              <option value="cancelada">Cancelada</option>
              <option value="wo">Vitória por W.O.</option>
              <option value="data_a_definir">Data a definir</option>
            </select>
          </Campo>
          <Campo rotulo="Data">
            <input
              type="date"
              value={resultado.data}
              onChange={(e) => setResultado({ ...resultado, data: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Horário">
            <input
              type="time"
              value={resultado.horario}
              onChange={(e) => setResultado({ ...resultado, horario: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Local">
            <input
              value={resultado.local}
              maxLength={camposPartida.local[1]}
              onChange={(e) => setResultado({ ...resultado, local: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Próxima partida do vencedor">
            <select
              value={resultado.proximaPartidaId}
              onChange={(e) =>
                setResultado({
                  ...resultado,
                  proximaPartidaId: e.target.value,
                  proximaPosicao: e.target.value ? resultado.proximaPosicao : "",
                })
              }
            >
              <option value="">Sem avanço configurado</option>
              {proximasPartidas.map((item) => (
                <option value={String(item.id)} key={item.id}>
                  {fases.find((fase) => String(fase.id) === String(item.faseId))?.nome || "Fase"} —{" "}
                  {item.rodada || `Jogo ${item.ordem}`}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Posição na próxima partida">
            <select
              value={resultado.proximaPosicao}
              disabled={!resultado.proximaPartidaId}
              onChange={(e) =>
                setResultado({
                  ...resultado,
                  proximaPosicao: e.target.value as ResultadoPartida["proximaPosicao"],
                })
              }
            >
              <option value="">Escolha a posição</option>
              <option value="a">Participante A</option>
              <option value="b">Participante B</option>
            </select>
          </Campo>
          {final && (
            <>
              <Campo rotulo={`Placar — ${nomeParticipante(resultado.participanteAId)}`}>
                <input
                  type="number"
                  min={0}
                  value={resultado.placarA}
                  disabled={resultado.situacao === "wo"}
                  onChange={(e) => setResultado({ ...resultado, placarA: e.target.value })}
                />
              </Campo>
              <Campo rotulo={`Placar — ${nomeParticipante(resultado.participanteBId)}`}>
                <input
                  type="number"
                  min={0}
                  value={resultado.placarB}
                  disabled={resultado.situacao === "wo"}
                  onChange={(e) => setResultado({ ...resultado, placarB: e.target.value })}
                />
              </Campo>
              <Campo rotulo="Vencedor">
                <select
                  value={resultado.vencedorId}
                  onChange={(e) => setResultado({ ...resultado, vencedorId: e.target.value })}
                >
                  <option value="">Ainda não definido</option>
                  {resultado.participanteAId && (
                    <option value={resultado.participanteAId}>
                      {nomeParticipante(resultado.participanteAId)}
                    </option>
                  )}
                  {resultado.participanteBId && (
                    <option value={resultado.participanteBId}>
                      {nomeParticipante(resultado.participanteBId)}
                    </option>
                  )}
                </select>
              </Campo>
              <Campo rotulo="Forma da vitória">
                <input
                  value={resultado.formaVitoria}
                  maxLength={camposPartida.formaVitoria[1]}
                  onChange={(e) => setResultado({ ...resultado, formaVitoria: e.target.value })}
                  placeholder="Placar, W.O., decisão…"
                />
              </Campo>
            </>
          )}
          <Campo rotulo="Publicação do placar">
            <select
              value={resultado.placarPublicado ? "sim" : "nao"}
              onChange={(e) =>
                setResultado({ ...resultado, placarPublicado: e.target.value === "sim" })
              }
            >
              <option value="nao">Ocultar placar</option>
              <option value="sim">Mostrar placar</option>
            </select>
          </Campo>
          <Campo rotulo="Visibilidade do jogo">
            <select
              value={resultado.publicado ? "sim" : "nao"}
              onChange={(e) => setResultado({ ...resultado, publicado: e.target.value === "sim" })}
            >
              <option value="nao">Jogo em rascunho</option>
              <option value="sim">Jogo publicado</option>
            </select>
          </Campo>
          <Campo rotulo="Resumo da partida" largo>
            <textarea
              rows={4}
              value={resultado.resumo}
              maxLength={camposPartida.resumo[1]}
              onChange={(e) => setResultado({ ...resultado, resumo: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Destaques" largo>
            <textarea
              rows={3}
              value={resultado.destaques}
              maxLength={camposPartida.destaques[1]}
              onChange={(e) => setResultado({ ...resultado, destaques: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Observações públicas">
            <textarea
              rows={3}
              value={resultado.observacoesPublicas}
              maxLength={camposPartida.observacoesPublicas[1]}
              onChange={(e) => setResultado({ ...resultado, observacoesPublicas: e.target.value })}
            />
          </Campo>
          <Campo rotulo="Observações internas">
            <textarea
              rows={3}
              value={resultado.observacoesInternas}
              maxLength={camposPartida.observacoesInternas[1]}
              onChange={(e) => setResultado({ ...resultado, observacoesInternas: e.target.value })}
            />
          </Campo>
          {corrigindo && (
            <Campo
              rotulo="Motivo da correção"
              dica="Obrigatório para qualquer mudança após existir resultado."
              largo
            >
              <textarea
                rows={3}
                value={resultado.motivo}
                maxLength={campoMotivo[1]}
                onChange={(e) => setResultado({ ...resultado, motivo: e.target.value })}
                required
              />
            </Campo>
          )}
        </div>
        <div className="pev-acoes-formulario">
          <button type="button" className="pev-botao" onClick={fechar} disabled={salvando}>
            Cancelar
          </button>
          <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
            {salvando
              ? "Verificando impacto…"
              : corrigindo
                ? "Verificar e salvar correção"
                : final
                  ? "Registrar resultado"
                  : "Salvar jogo"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
