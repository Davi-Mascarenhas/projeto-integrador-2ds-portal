"use client";

import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import type {
  DetalhesCampeonatoPainel as DetalhesCampeonato,
  ParticipantePainel as Participante,
} from "../../eventos/respostas-painel";
import type { FormularioCampeonato } from "./formularios";

// reúne as ações finais sem misturar rascunho e publicação
export default function EtapaPublicacao({
  formulario,
  mudar,
  participantes,
  detalhes,
  salvar,
  salvarRascunho,
  campeaoSelecionado,
  setCampeaoSelecionado,
  definirCampeao,
  salvando,
}: {
  formulario: FormularioCampeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  participantes: Participante[];
  detalhes: DetalhesCampeonato | null;
  salvar: () => void;
  salvarRascunho: () => void;
  campeaoSelecionado: string;
  setCampeaoSelecionado: (valor: string) => void;
  definirCampeao: () => void;
  salvando: boolean;
}) {
  const pronto = Boolean(formulario.nome && formulario.modalidade && participantes.length >= 2);
  return (
    <div className="pev-publicar-campeonato">
      <h3>Publicar no portal</h3>
      <label>
        <CheckboxComAjuda
          checked={formulario.chavePublicada}
          onChange={(evento) => mudar("chavePublicada", evento.target.checked)}
          explicacao={descricaoCheckbox("chavePublicada")}
          aria-label={
            "Publicar a chave e os jogos A página poderá mostrar fases, confrontos e placares marcados como públicos."
          }
        />
        <span>
          <strong>Publicar a chave e os jogos</strong>
          <small>
            A página poderá mostrar fases, confrontos e placares marcados como públicos.
          </small>
        </span>
      </label>
      <div className="pev-resumo-publicacao">
        <strong>
          {detalhes?.partidas.length ?? 0} jogos · {participantes.length} participantes
        </strong>
        <p>
          {pronto
            ? "Confira os dados e escolha como salvar. Publicar disponibiliza esta edição no portal. A opção ao lado mantém a edição no painel."
            : "Complete nome, modalidade e ao menos dois participantes."}
        </p>
      </div>
      <div className="pev-acoes-formulario">
        <button type="button" className="pev-botao" onClick={salvarRascunho} disabled={salvando}>
          {salvando
            ? "Salvando…"
            : detalhes?.item.publicado
              ? "Tirar do público"
              : detalhes?.item.jaPublicado
                ? "Salvar fora do público"
                : "Salvar rascunho"}
        </button>
        <button
          type="button"
          className="pev-botao pev-botao--primario"
          onClick={salvar}
          disabled={!pronto || salvando}
        >
          {salvando ? "Salvando…" : "Salvar e publicar campeonato"}
        </button>
      </div>
      <div className="pev-encerrar-campeonato">
        <h3>Encerrar campeonato</h3>
        <p>
          Use somente depois de conferir todos os resultados. Esta ação registra o campeão e muda a
          situação para encerrado.
        </p>
        <label>
          <span>Campeão</span>
          <select
            value={campeaoSelecionado}
            onChange={(evento) => setCampeaoSelecionado(evento.target.value)}
          >
            <option value="">Escolha o participante</option>
            {participantes
              .filter((item) => item.ativo && item.id !== undefined)
              .map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.nomeExibicao || item.nome}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          className="pev-botao pev-botao--perigoso"
          onClick={definirCampeao}
          disabled={!campeaoSelecionado || salvando}
        >
          Registrar campeão e encerrar
        </button>
      </div>
    </div>
  );
}
