"use client";

// mostra o mesmo mês para o estudante e para quem organiza os dias no painel
import { useEffect, useRef, useState } from "react";
import { diaDaSemana, hojeNoParana } from "../servicos/calendario";
import { abreviacoesDia, tiposDia, type DiaEscolar } from "../servicos/tipos";

// completa o número visível do dia com mês e ano para leitura e comando de voz
function complementoData(data: string) {
  const texto = new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${data}T12:00:00Z`));
  return texto.replace(/^\d+/, "");
}

export default function GradeMesEscolar({
  anoLimite,
  mes,
  dias,
  selecionados = [],
  contagens = {},
  selecionar,
  mudarMes,
}: {
  anoLimite?: number;
  mes: string;
  dias: DiaEscolar[];
  selecionados?: string[];
  contagens?: Record<string, number>;
  selecionar: (data: string) => void;
  mudarMes: (mes: string) => void;
}) {
  const primeiro = `${mes}-01`;
  const tituloMes = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${primeiro}T12:00:00Z`));
  const mesAnterior = useRef(mes);
  const [anuncioMes, setAnuncioMes] = useState("");
  useEffect(() => {
    if (mesAnterior.current !== mes) {
      mesAnterior.current = mes;
      setAnuncioMes(tituloMes);
    }
  }, [mes, tituloMes]);
  const total = new Date(`${primeiro}T12:00:00Z`);
  total.setUTCMonth(total.getUTCMonth() + 1, 0);
  const datas = Array.from(
    { length: total.getUTCDate() },
    (_, indice) => `${mes}-${String(indice + 1).padStart(2, "0")}`,
  );
  function mover(direcao: number) {
    const data = new Date(`${primeiro}T12:00:00Z`);
    data.setUTCMonth(data.getUTCMonth() + direcao);
    mudarMes(data.toISOString().slice(0, 7));
  }
  return (
    <div className="mes-escolar">
      <span className="somente-leitor" role="status" aria-live="polite" aria-atomic="true">
        {anuncioMes}
      </span>
      <div className="mes-escolar-topo">
        <button
          type="button"
          aria-label="Mês anterior"
          disabled={Boolean(anoLimite && mes === `${anoLimite}-01`)}
          onClick={() => mover(-1)}
        >
          ‹
        </button>
        <h2>{tituloMes}</h2>
        <button
          type="button"
          aria-label="Próximo mês"
          disabled={Boolean(anoLimite && mes === `${anoLimite}-12`)}
          onClick={() => mover(1)}
        >
          ›
        </button>
      </div>
      <div className="semana-escolar">
        {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((nome) => (
          <span key={nome}>{nome}</span>
        ))}
      </div>
      <div className="grade-mes-escolar">
        {Array.from({ length: diaDaSemana(primeiro) }, (_, indice) => (
          <span key={`vazio-${indice}`} />
        ))}
        {datas.map((data) => {
          const dia = dias.find((item) => item.data === data);
          const abreviacao = dia ? abreviacoesDia[dia.tipo] : "";
          const detalhes = `${complementoData(data)}, ${dia ? tiposDia[dia.tipo] : "sem calendário escolar"}${dia?.letivo ? ", com aulas" : ""}${contagens[data] ? `, ${contagens[data]} ${contagens[data] === 1 ? "compromisso" : "compromissos"}` : ""}`;
          return (
            <button
              type="button"
              key={data}
              className={`tipo-dia-${dia?.tipo || "sem_aula"} ${dia?.letivo ? "conta-aula" : ""} ${data === hojeNoParana() ? "dia-hoje" : ""}`}
              aria-pressed={selecionados.includes(data)}
              onClick={() => selecionar(data)}
            >
              <span>{Number(data.slice(-2))}</span>
              <span className="somente-leitor">{detalhes}</span>
              {Boolean(contagens[data]) && (
                <b className="ponto-agenda" aria-hidden="true">
                  {contagens[data]}
                </b>
              )}
              <small aria-hidden="true">{abreviacao}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// mantém as cores acompanhadas das mesmas abreviações e nomes das células
export function LegendaCalendario() {
  return (
    <div className="legenda-escolar">
      {Object.entries(tiposDia).map(([chave, nome]) => (
        <span key={chave}>
          <i className={`tipo-dia-${chave}`} aria-hidden="true">
            {abreviacoesDia[chave as keyof typeof tiposDia]}
          </i>
          {nome}
        </span>
      ))}
    </div>
  );
}
