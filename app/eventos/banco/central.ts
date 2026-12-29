import { anoDoPortal } from "../../conteudo/periodos";
import { getD1 } from "../../../db";
import type {
  CampeonatoPublico,
  CentralEventos,
  EventoInternoPublico,
  PartidaPublica,
  ReuniaoPublica,
} from "../tipos";
import type { Linha } from "./comum";
import { consultarEventos, montarEventos, proximosEventos } from "./eventos";
import {
  formatarPartida,
  jogoPublico,
  jogosPorVir,
  montarCampeonatos,
} from "./formatos-interclasses";
import { consultarCampeonatos } from "./campeonatos";
import { consultarReunioes, formatarReuniao } from "./reunioes";

// compõe a página central somente com dtos públicos e limites pequenos
export async function obterCentralEventos(): Promise<CentralEventos> {
  const parametrosAgora = new URLSearchParams({ situacao: "em_andamento", limite: "6" });
  const d1 = getD1();
  const [proximos, agora, interclasses, reunioes, jogos] = await d1.batch<Linha>([
    consultarEventos(proximosEventos(6)).lista,
    consultarEventos(parametrosAgora).lista,
    consultarCampeonatos(parametrosAgora).lista,
    consultarReunioes(new URLSearchParams({ limite: "6" })).lista,
    d1.prepare(
      `SELECT p.*, f.nome AS fase_nome, c.slug AS campeonato_slug, c.nome AS campeonato_nome
    FROM campeonatos c CROSS JOIN partidas p ON p.campeonato_id = c.id
    INNER JOIN fases_campeonato f ON f.id = p.fase_id
    WHERE p.situacao IN ${jogosPorVir} ${jogoPublico} AND f.publicado = 1 AND f.ativo = 1
      AND c.publicado = 1 AND c.ativo = 1 AND c.chave_publicada = 1 AND c.ano >= ${anoDoPortal()}
    ORDER BY CASE WHEN p.data = '' THEN 1 ELSE 0 END, p.data, p.horario, p.id LIMIT 8`,
    ),
  ]);
  const [eventos, campeonatos] = await Promise.all([
    montarEventos([...proximos.results, ...agora.results], false),
    montarCampeonatos(interclasses.results, false),
  ]);
  return {
    proximosEventos: eventos.slice(0, proximos.results.length) as EventoInternoPublico[],
    acontecendoAgora: eventos.slice(proximos.results.length) as EventoInternoPublico[],
    interclassesEmAndamento: campeonatos as CampeonatoPublico[],
    proximosJogos: jogos.results.map((linha) => formatarPartida(linha, false) as PartidaPublica),
    reunioesRecentes: reunioes.results.map(
      (linha) => formatarReuniao(linha, false) as ReuniaoPublica,
    ),
  };
}
