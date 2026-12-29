"use client";

import type {
  DetalhesCampeonatoPainel as DetalhesCampeonato,
  ParticipantePainel as Participante,
} from "../../eventos/respostas-painel";
import PreviaChave from "./PreviaChave";
import { formatos, type FormularioCampeonato } from "./formularios";

export default function EtapaRevisao({
  formulario,
  participantes,
  detalhes,
}: {
  formulario: FormularioCampeonato;
  participantes: Participante[];
  detalhes: DetalhesCampeonato | null;
}) {
  const alertas = [
    !formulario.nome && "Nome não informado",
    !formulario.modalidade && "Modalidade não informada",
    participantes.length < 2 && "Menos de dois participantes",
    !detalhes?.fases.length && "Chave ainda não gerada",
    !formulario.dataInicial && "Data inicial não informada",
  ].filter(Boolean) as string[];
  return (
    <>
      <div className="pev-revisao">
        <article>
          <span>Campeonato</span>
          <strong>{formulario.nome || "Não informado"}</strong>
          <p>
            {[formulario.edicao || formulario.ano, formulario.modalidade, formulario.categoria]
              .filter(Boolean)
              .join(" · ") || "Complete as informações básicas."}
          </p>
        </article>
        <article>
          <span>Participantes</span>
          <strong>{participantes.length}</strong>
          <p>
            {participantes.map((item) => item.nomeExibicao || item.nome).join(", ") ||
              "Nenhum participante"}
          </p>
        </article>
        <article>
          <span>Estrutura</span>
          <strong>
            {detalhes?.fases.length ?? 0} fase(s) · {detalhes?.partidas.length ?? 0} jogo(s)
          </strong>
          <p>{formatos.find(([valor]) => valor === formulario.formato)?.[1]}</p>
        </article>
      </div>
      {alertas.length ? (
        <div className="pev-aviso pev-aviso--atencao">
          <strong>Revise antes de publicar:</strong>
          <ul>
            {alertas.map((alerta) => (
              <li key={alerta}>{alerta}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="pev-aviso pev-aviso--sucesso">
          Informações essenciais preenchidas. Confira a prévia da chave e siga para a publicação.
        </p>
      )}
      <PreviaChave fases={detalhes?.fases ?? []} partidas={detalhes?.partidas ?? []} />
    </>
  );
}
