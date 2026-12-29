"use client";

import type { FormEvent } from "react";
import { separarTurmas, padraoTurmaInterclasse } from "../../eventos/interclasse-utilitarios";
import { EstadoVazio } from "../painel-eventos-comum";
import type { ParticipantePainel as Participante } from "../../eventos/respostas-painel";

export default function EtapaParticipantes({
  textoTurmas,
  mudarTextoTurmas,
  participantes,
  novoParticipante,
  setNovoParticipante,
  adicionar,
  adicionarLote,
  renomear,
  remover,
  salvando,
}: {
  textoTurmas: string;
  mudarTextoTurmas: (valor: string) => void;
  participantes: Participante[];
  novoParticipante: Participante;
  setNovoParticipante: (valor: Participante) => void;
  adicionar: (evento: FormEvent<HTMLFormElement>) => void;
  adicionarLote: (nomes: string[]) => Promise<boolean>;
  renomear: (item: Participante, indice: number) => void;
  remover: (item: Participante, indice: number) => void;
  salvando: boolean;
}) {
  return (
    <>
      <EntradaTurmas
        texto={textoTurmas}
        setTexto={mudarTextoTurmas}
        adicionar={adicionarLote}
        salvando={salvando}
      />
      <p className="pev-introducao">
        Para cadastrar uma turma individualmente, preencha os campos abaixo e pressione Enter. Nome
        exibido e apelido são opcionais.
      </p>
      <form
        className="pev-adicionar-inline ic-participante-individual"
        onSubmit={adicionar}
        onKeyDown={(evento) => {
          if (evento.key === "Enter" && !evento.nativeEvent.isComposing) {
            evento.preventDefault();
            if (!salvando) evento.currentTarget.requestSubmit();
          }
        }}
        aria-label="Cadastro individual de turma"
      >
        <label>
          <span>Turma (série + letras)</span>
          <input
            value={novoParticipante.nome}
            onChange={(e) =>
              setNovoParticipante({ ...novoParticipante, nome: e.target.value.toUpperCase() })
            }
            placeholder="Ex.: 6A ou 2DS"
            pattern="[1236789][A-Za-z]{1,3}"
            title="Série 6 a 9 ou 1 a 3, seguida de 1 a 3 letras"
            required
            maxLength={4}
            disabled={salvando}
          />
        </label>
        <label>
          <span>Nome exibido na chave</span>
          <input
            value={novoParticipante.nomeExibicao}
            onChange={(e) =>
              setNovoParticipante({ ...novoParticipante, nomeExibicao: e.target.value })
            }
            placeholder="Deixe vazio para repetir o nome"
            maxLength={160}
            disabled={salvando}
          />
        </label>
        <label>
          <span>Apelido opcional</span>
          <input
            value={novoParticipante.apelido}
            onChange={(e) => setNovoParticipante({ ...novoParticipante, apelido: e.target.value })}
            maxLength={100}
            disabled={salvando}
          />
        </label>
      </form>
      {!participantes.length && (
        <EstadoVazio
          titulo="Nenhum participante"
          texto="Adicione as turmas ou equipes que disputarão esta edição."
        />
      )}
      <ol className="pev-participantes">
        {participantes.map((item, indice) => (
          <li key={item.id ?? `${item.nome}-${indice}`}>
            <span>{indice + 1}</span>
            <div>
              <strong>{item.nomeExibicao || item.nome}</strong>
              {item.apelido && <small>{item.apelido}</small>}
            </div>
            <div>
              <button
                type="button"
                className="pev-botao"
                onClick={() => void renomear(item, indice)}
                disabled={salvando}
              >
                Renomear na chave
              </button>
              <button
                type="button"
                className="pev-botao pev-botao--perigoso"
                onClick={() => void remover(item, indice)}
                disabled={salvando}
              >
                Remover
              </button>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

function EntradaTurmas({
  texto,
  setTexto,
  adicionar,
  salvando,
}: {
  texto: string;
  setTexto: (valor: string) => void;
  adicionar: (nomes: string[]) => Promise<boolean>;
  salvando: boolean;
}) {
  const turmas = separarTurmas(texto);
  const invalidas = turmas.filter((turma) => !padraoTurmaInterclasse.test(turma));
  return (
    <form
      className="ic-lote"
      onSubmit={async (evento) => {
        evento.preventDefault();
        if (salvando || !turmas.length || turmas.length > 128 || invalidas.length) return;
        if (await adicionar(turmas)) setTexto("");
      }}
    >
      <h3>Adicione todas as turmas de uma vez</h3>
      <p>
        Separe por espaços ou linhas. Use a série (6 a 9 ou 1 a 3) seguida de 1 a 3 letras, como{" "}
        <strong>6A 9B 1J 2DS</strong>. Ao adicionar, cada nome vira um participante com o nome
        cadastrado; os campos opcionais ficam vazios.
      </p>
      <label>
        <span className="somente-leitor">Lista de turmas</span>
        <textarea
          rows={4}
          value={texto}
          aria-invalid={invalidas.length > 0}
          aria-describedby="ic-formato-turmas"
          onChange={(e) => setTexto(e.target.value.toUpperCase())}
          placeholder="6A 7B 8C 9A 1J 2DS 3C"
          disabled={salvando}
          maxLength={12000}
        />
      </label>
      <div className="ic-turmas" role="group" aria-label="Turmas que serão adicionadas">
        {turmas.slice(0, 128).map((turma, indice) => (
          <span
            className={padraoTurmaInterclasse.test(turma) ? undefined : "ic-turma-invalida"}
            key={indice}
          >
            {turma}
          </span>
        ))}
      </div>
      <p id="ic-formato-turmas" role={invalidas.length ? "alert" : undefined}>
        {invalidas.length
          ? `Corrija as turmas destacadas: ${invalidas.slice(0, 8).join(", ")}. Exemplo válido: 2DS.`
          : "Cada turma será cadastrada com seu nome. Nome exibido e apelido continuam opcionais."}
      </p>
      <div className="ic-lote-acoes">
        <small aria-live="polite">
          {turmas.length} turmas identificadas · até 128 por campeonato
        </small>
        <button
          type="submit"
          className="pev-botao pev-botao--primario"
          disabled={!turmas.length || salvando || turmas.length > 128 || invalidas.length > 0}
        >
          {salvando ? "Adicionando…" : "Adicionar turmas"}
        </button>
      </div>
    </form>
  );
}
