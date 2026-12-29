"use client";

import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import type { ParticipantePainel as Participante } from "../../eventos/respostas-painel";
import { formatos, type FormularioCampeonato } from "./formularios";

// mostra o formato e explica como o sorteio aproxima as séries
export default function EtapaFormato({
  formulario,
  mudar,
  participantes,
  gerar,
  podeGerar,
  salvando,
  temChave = false,
  mostrarFormatos = true,
}: {
  formulario: FormularioCampeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  participantes: Participante[];
  gerar: () => void;
  podeGerar: boolean;
  salvando: boolean;
  temChave?: boolean;
  mostrarFormatos?: boolean;
}) {
  const mataMata = formulario.formato === "mata_mata";
  const limitar = formulario.diferencaMaximaAnos !== null;
  return (
    <>
      {/* permite escolher o formato do campeonato */}
      {mostrarFormatos && (
        <div className="pev-formatos">
          {formatos.map(([valor, nome]) => (
            <label className={formulario.formato === valor ? "ativo" : ""} key={valor}>
              <input
                type="radio"
                name="formato"
                value={valor}
                checked={formulario.formato === valor}
                disabled={salvando}
                onChange={() => mudar("formato", valor)}
              />
              <strong>{nome}</strong>
              <span>
                {valor === "mata_mata"
                  ? "O vencedor avança automaticamente até a final."
                  : "Você cria fases, confrontos e avanços manualmente."}
              </span>
            </label>
          ))}
        </div>
      )}
      {/* permite aproximar as séries durante o sorteio */}
      {mataMata && (
        <fieldset className="ic-regras-sorteio" disabled={salvando}>
          <legend>Regras do sorteio</legend>
          <label className="ic-limitar-series">
            <CheckboxComAjuda
              checked={limitar}
              onChange={(e) => mudar("diferencaMaximaAnos", e.target.checked ? 1 : null)}
              explicacao={descricaoCheckbox("limitar")}
              aria-label={
                "Impedir confrontos entre séries muito distantes Ative apenas quando quiser limitar a diferença entre as turmas."
              }
            />
            <span>
              <strong>Impedir confrontos entre séries muito distantes</strong>
              <small>Ative apenas quando quiser limitar a diferença entre as turmas.</small>
            </span>
          </label>
          {limitar && (
            <label className="ic-limite-anos">
              <span>Diferença máxima desejada</span>
              <select
                value={formulario.diferencaMaximaAnos ?? 1}
                onChange={(e) => mudar("diferencaMaximaAnos", Number(e.target.value))}
              >
                {[1, 2, 3].map((anos) => (
                  <option value={anos} key={anos}>
                    {anos} {anos === 1 ? "ano" : "anos"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {/* explica que a regra adia os encontros distantes sem impedir o fim do campeonato */}
          <p>
            O sorteio é aleatório. Quando sobram vagas, as folgas ficam na primeira rodada e são
            distribuídas entre os dois lados da chave.{" "}
            {limitar &&
              "O sorteio aproxima turmas de séries próximas. Turmas mais distantes ainda podem se enfrentar quando necessário. A sequência considerada é 6º → 7º → 8º → 9º → 1º → 2º → 3º."}
          </p>
        </fieldset>
      )}
      {/* salva o rascunho e sorteia a chave */}
      <div className="pev-gerar-chave">
        <div>
          <strong>{participantes.filter((item) => item.ativo).length} turmas ativas</strong>
          <p>
            {mataMata
              ? "Sorteie os confrontos e revise a chave antes de publicar. Para aplicar novas regras à chave existente, sorteie novamente."
              : "Adicione fases e jogos para montar os confrontos manualmente."}
          </p>
        </div>
        {mataMata && (
          <button
            type="button"
            className="pev-botao pev-botao--primario"
            disabled={
              !podeGerar || salvando || participantes.filter((item) => item.ativo).length < 2
            }
            onClick={() => void gerar()}
          >
            {salvando ? "Aguarde…" : temChave ? "Sortear novamente" : "Sortear chave inicial"}
          </button>
        )}
      </div>
    </>
  );
}
