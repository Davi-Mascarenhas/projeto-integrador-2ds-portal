"use client";

import type { FormEvent } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import type { PosicaoChave } from "../ChaveInterativa";
import { Campo, EstadoVazio } from "../painel-eventos-comum";
import type {
  DetalhesCampeonatoPainel as DetalhesCampeonato,
  FasePainel as Fase,
  ParticipantePainel as Participante,
  PartidaPainel as Partida,
} from "../../eventos/respostas-painel";
import { camposFase, camposPartida } from "../../eventos/campos-texto";
import PreviaChave from "./PreviaChave";
import { faseVazia, type FormularioFase, type FormularioPartida } from "./formularios";

export default function EtapaChave({
  detalhes,
  participantes,
  fase,
  setFase,
  salvarFase,
  partida,
  setPartida,
  salvarPartida,
  abrirResultado,
  trocar,
  salvando,
  erro,
  sucesso,
}: {
  erro?: string;
  sucesso?: string;
  detalhes: DetalhesCampeonato | null;
  participantes: Participante[];
  fase: FormularioFase | null;
  setFase: (valor: FormularioFase | null) => void;
  salvarFase: (e: FormEvent<HTMLFormElement>) => void;
  partida: FormularioPartida | null;
  setPartida: (valor: FormularioPartida | null) => void;
  salvarPartida: (e: FormEvent<HTMLFormElement>) => void;
  abrirResultado: (jogo: Partida) => void;
  trocar: (origem: PosicaoChave, destino: PosicaoChave) => void;
  salvando: boolean;
}) {
  const fases = detalhes?.fases ?? [];
  const jogos = detalhes?.partidas ?? [];
  const chavePublicada = Boolean(detalhes?.item.chavePublicada);
  const participantesAtivos = participantes.filter((item) => item.ativo);

  return (
    <>
      <div className="pev-barra-resultados">
        <div>
          <strong>Prévia administrativa da chave</strong>
          <p>
            O público só verá fases e jogos marcados como publicados quando a chave também estiver
            publicada.
          </p>
        </div>
        <div>
          <button
            type="button"
            className="pev-botao"
            onClick={() =>
              setFase({ ...faseVazia, ordem: fases.length + 1, publicado: chavePublicada })
            }
          >
            + Adicionar fase
          </button>
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            disabled={!fases.length}
            onClick={() =>
              setPartida({
                faseId: fases[0]?.id ?? "",
                rodada: "",
                ordem: jogos.length + 1,
                participanteAId: null,
                participanteBId: null,
                data: "",
                horario: "",
                local: "",
                observacoesPublicas: "",
                observacoesInternas: "",
                proximaPartidaId: null,
                proximaPosicao: "",
                publicado: chavePublicada,
              })
            }
          >
            + Adicionar jogo
          </button>
        </div>
      </div>

      {!!fases.length && (
        <div className="ic-fases-editor" role="group" aria-label="Editar fases do campeonato">
          {[...fases]
            .sort((a, b) => a.ordem - b.ordem)
            .map((item) => (
              <button
                type="button"
                className="pev-botao"
                key={item.id}
                onClick={() => setFase({ ...item })}
                disabled={salvando || Boolean(fase || partida)}
              >
                Editar {item.nome}
              </button>
            ))}
        </div>
      )}
      {fase && (
        <form className="pev-formulario-inline" onSubmit={salvarFase}>
          <h3>{fase.id === undefined ? "Nova fase" : "Editar fase"}</h3>
          <div className="pev-grade-campos pev-grade-campos--quatro">
            <Campo rotulo="Nome">
              <input
                value={fase.nome}
                maxLength={camposFase.nome[1]}
                onChange={(e) => setFase({ ...fase, nome: e.target.value })}
                required
              />
            </Campo>
            <Campo rotulo="Tipo">
              <select
                value={fase.tipo}
                onChange={(e) => setFase({ ...fase, tipo: e.target.value as Fase["tipo"] })}
              >
                <option value="eliminatoria">Eliminatória</option>
                <option value="grupos">Grupos</option>
                <option value="classificacao">Classificação</option>
                <option value="terceiro_lugar">Terceiro lugar</option>
                <option value="personalizada">Personalizada</option>
              </select>
            </Campo>
            <Campo rotulo="Ordem">
              <input
                type="number"
                min={1}
                value={fase.ordem}
                onChange={(e) => setFase({ ...fase, ordem: Number(e.target.value) })}
              />
            </Campo>
            <Campo rotulo="Jogos previstos">
              <input
                type="number"
                min={1}
                value={fase.quantidadeJogos}
                onChange={(e) => setFase({ ...fase, quantidadeJogos: Number(e.target.value) })}
              />
            </Campo>
          </div>
          <div className="pev-publicacao">
            <label>
              <CheckboxComAjuda
                checked={fase.publicado}
                onChange={(e) => setFase({ ...fase, publicado: e.target.checked })}
                explicacao={descricaoCheckbox("fase")}
                aria-label={"Publicar fase na chave pública"}
              />
              <span>Publicar fase na chave pública</span>
            </label>
            <p>
              Quando a chave do campeonato já está publicada, novas fases podem nascer públicas ou
              continuar em revisão.
            </p>
          </div>
          <div>
            <button
              type="button"
              className="pev-botao"
              onClick={() => setFase(null)}
              disabled={salvando}
            >
              Cancelar
            </button>
            <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
              Salvar fase
            </button>
          </div>
        </form>
      )}

      {partida && (
        <form className="pev-formulario-inline" onSubmit={salvarPartida}>
          <h3>Novo jogo</h3>
          <div className="pev-grade-campos pev-grade-campos--quatro">
            <Campo rotulo="Fase">
              <select
                value={String(partida.faseId)}
                onChange={(e) => setPartida({ ...partida, faseId: e.target.value })}
              >
                {fases.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Participante A">
              <select
                value={partida.participanteAId === null ? "" : String(partida.participanteAId)}
                onChange={(e) =>
                  setPartida({ ...partida, participanteAId: e.target.value || null })
                }
              >
                <option value="">A definir</option>
                {participantesAtivos.map((item) => (
                  <option key={item.id ?? item.nome} value={item.id}>
                    {item.nomeExibicao || item.nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Participante B">
              <select
                value={partida.participanteBId === null ? "" : String(partida.participanteBId)}
                onChange={(e) =>
                  setPartida({ ...partida, participanteBId: e.target.value || null })
                }
              >
                <option value="">A definir</option>
                {participantesAtivos.map((item) => (
                  <option key={item.id ?? item.nome} value={item.id}>
                    {item.nomeExibicao || item.nome}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Rodada">
              <input
                value={partida.rodada}
                maxLength={camposPartida.rodada[1]}
                onChange={(e) => setPartida({ ...partida, rodada: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Data">
              <input
                type="date"
                value={partida.data}
                onChange={(e) => setPartida({ ...partida, data: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Horário">
              <input
                type="time"
                value={partida.horario}
                onChange={(e) => setPartida({ ...partida, horario: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Local">
              <input
                value={partida.local}
                maxLength={camposPartida.local[1]}
                onChange={(e) => setPartida({ ...partida, local: e.target.value })}
              />
            </Campo>
            <Campo rotulo="Próxima partida">
              <select
                value={partida.proximaPartidaId === null ? "" : String(partida.proximaPartidaId)}
                onChange={(e) =>
                  setPartida({
                    ...partida,
                    proximaPartidaId: e.target.value || null,
                    proximaPosicao: e.target.value ? partida.proximaPosicao : "",
                  })
                }
              >
                <option value="">Sem avanço configurado</option>
                {jogos.map((jogo) => (
                  <option key={jogo.id} value={jogo.id}>
                    {jogo.rodada || `Jogo ${jogo.ordem}`} — {jogo.participanteANome || "A definir"}{" "}
                    × {jogo.participanteBNome || "A definir"}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo rotulo="Posição na próxima partida">
              <select
                value={partida.proximaPosicao}
                disabled={!partida.proximaPartidaId}
                onChange={(e) =>
                  setPartida({ ...partida, proximaPosicao: e.target.value as "" | "a" | "b" })
                }
              >
                <option value="">Sem posição</option>
                <option value="a">Posição A</option>
                <option value="b">Posição B</option>
              </select>
            </Campo>
          </div>
          <div className="pev-publicacao">
            <label>
              <CheckboxComAjuda
                checked={partida.publicado}
                onChange={(e) => setPartida({ ...partida, publicado: e.target.checked })}
                explicacao={descricaoCheckbox("partida")}
                aria-label={"Publicar jogo na chave pública"}
              />
              <span>Publicar jogo na chave pública</span>
            </label>
            <p>
              Use rascunho para jogos que ainda precisam de revisão, mesmo em campeonatos já
              publicados.
            </p>
          </div>
          <div>
            <button
              type="button"
              className="pev-botao"
              onClick={() => setPartida(null)}
              disabled={salvando}
            >
              Cancelar
            </button>
            <button type="submit" className="pev-botao pev-botao--primario" disabled={salvando}>
              Salvar jogo
            </button>
          </div>
        </form>
      )}

      <PreviaChave
        fases={fases}
        partidas={jogos}
        abrirResultado={abrirResultado}
        trocar={trocar}
        salvando={salvando}
        erro={erro}
        sucesso={sucesso}
      />
      {!fases.length && (
        <EstadoVazio
          titulo="Chave ainda não gerada"
          texto="Volte à etapa de turmas para gerar o mata-mata ou adicione uma fase manualmente."
        />
      )}
    </>
  );
}
