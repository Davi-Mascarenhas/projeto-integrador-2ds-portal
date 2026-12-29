import { useCallback, useEffect, useMemo, useState } from "react";
import { anoDoPortal, anoEmDiante } from "../../conteudo/periodos";
import { lerCampeonato, type CampeonatoPainel as Campeonato } from "../../eventos/respostas-painel";
import { textoDoErro } from "../../lib/requisicao";
import { normalizarBusca, requisitarTodasPaginasPainel } from "../painel-eventos-comum";
import { campeonatoArquivado } from "./formularios";

// carrega as edições e guarda os filtros enquanto o editor está aberto
export function useListaInterclasses() {
  const [itens, setItens] = useState<Campeonato[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erroLista, setErroLista] = useState("");
  const [busca, setBusca] = useState("");
  const [filtroSituacao, setFiltroSituacao] = useState("");
  const [filtroModalidade, setFiltroModalidade] = useState("");
  const [filtroAno, setFiltroAno] = useState(anoEmDiante);
  // começa mostrando apenas as edições ativas
  const [filtroArquivo, setFiltroArquivo] = useState("ativos");

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const itens = await requisitarTodasPaginasPainel("/api/interclasses?todos=1", lerCampeonato);
      setItens(itens);
      setErroLista("");
    } catch (falha) {
      setErroLista(textoDoErro(falha, "Não foi possível carregar os campeonatos."));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const temporizador = window.setTimeout(() => void carregar(), 0);
    return () => window.clearTimeout(temporizador);
  }, [carregar]);

  const anos = useMemo(
    () =>
      Array.from(
        new Set([
          anoDoPortal(),
          ...itens.map((item) => item.ano).filter((ano): ano is number => ano !== null),
        ]),
      ).sort((a, b) => b - a),
    [itens],
  );
  const modalidades = useMemo(
    () => Array.from(new Set(itens.map((item) => item.modalidade).filter(Boolean))).sort(),
    [itens],
  );
  const filtrados = useMemo(() => {
    const termo = normalizarBusca(busca);
    return itens.filter(
      (item) =>
        (filtroArquivo === "todos" ||
          campeonatoArquivado(item) === (filtroArquivo === "arquivados")) &&
        (!termo ||
          normalizarBusca(
            `${item.nome} ${item.edicao} ${item.modalidade} ${item.categoria}`,
          ).includes(termo)) &&
        (!filtroSituacao || item.situacao === filtroSituacao) &&
        (!filtroModalidade || item.modalidade === filtroModalidade) &&
        (!filtroAno ||
          (filtroAno === anoEmDiante
            ? Number(item.ano) >= anoDoPortal()
            : String(item.ano) === filtroAno)),
    );
  }, [busca, filtroAno, filtroModalidade, filtroSituacao, filtroArquivo, itens]);

  function limparFiltros() {
    setBusca("");
    setFiltroSituacao("");
    setFiltroModalidade("");
    setFiltroAno("");
    setFiltroArquivo("ativos");
  }

  return {
    itens,
    filtrados,
    anos,
    modalidades,
    carregando,
    setCarregando,
    erroLista,
    carregar,
    busca,
    setBusca,
    filtroSituacao,
    setFiltroSituacao,
    filtroModalidade,
    setFiltroModalidade,
    filtroAno,
    setFiltroAno,
    filtroArquivo,
    setFiltroArquivo,
    limparFiltros,
  };
}
