"use client";

import Link from "next/link";
import type { EventoResumo } from "../eventos/banco";
import { formatarData } from "../eventos/modelo-publico";
import type { LeituraInicial } from "../eventos/pagina-publica";
import { useConsultaPublica } from "../eventos/useConsultaPublica";

// mostra os próximos eventos na tela inicial
export default function AgendaInicio({ iniciais }: { iniciais: LeituraInicial<EventoResumo[]> }) {
  // os três eventos vêm com a página e a consulta fica para tentar de novo ou voltar
  const { dados, carregando, erro, recarregar } = useConsultaPublica<{ itens: EventoResumo[] }>(
    "/api/eventos?situacao=proximo&limite=3",
    true,
    iniciais.dados && { itens: iniciais.dados },
    iniciais.marca,
  );
  const eventos = dados?.itens ?? [];

  return (
    <section className="secao-agenda-inicial">
      <div className="limite grade-agenda-inicial">
        {/* título e botão da agenda */}
        <div className="agenda-inicial-titulo">
          <span className="rotulo-secao">DATAS MAIS RECENTES</span>
          <h2>Acompanhe a agenda estudantil</h2>
          <p>
            A central reúne atividades, interclasses, partidas, reuniões e atas publicadas pela
            gestão.
          </p>
          <Link prefetch={false} className="botao-claro" href="/eventos">
            Abrir central de eventos
          </Link>
        </div>
        {/* lista dos eventos mais recentes */}
        <div className="lista-eventos-inicial">
          {carregando ? (
            <p className="agenda-vazia" role="status">
              Carregando próximos eventos…
            </p>
          ) : erro ? (
            <div className="agenda-vazia" role="alert">
              <p>A agenda está temporariamente indisponível.</p>
              <button type="button" className="botao-claro" onClick={recarregar}>
                Tentar novamente
              </button>
            </div>
          ) : eventos.length ? (
            eventos.map((evento) => {
              /* separa as partes da data */
              const [, mes = "", dia = ""] = evento.dataInicial.split("-");
              return (
                <Link
                  prefetch={false}
                  href={`/eventos/internos/${encodeURIComponent(evento.slug)}`}
                  className="evento-inicial"
                  key={evento.id}
                >
                  <span className="data-evento">
                    <strong>{dia || "—"}</strong>
                    <small>{mes || "Data"}</small>
                  </span>
                  <span>
                    <small>{evento.categoria || "Evento"}</small>
                    <strong>{evento.titulo}</strong>
                    <b>
                      {[formatarData(evento.dataInicial), evento.horario, evento.local]
                        .filter(Boolean)
                        .join(" · ")}
                    </b>
                  </span>
                  <i aria-hidden="true">›</i>
                </Link>
              );
            })
          ) : (
            <p className="agenda-vazia">Nenhuma atividade publicada.</p>
          )}
        </div>
      </div>
    </section>
  );
}
