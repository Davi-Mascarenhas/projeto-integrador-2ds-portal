import { useCallback, useEffect, useMemo, useState } from "react";
import { anoDoPortal, anoEmDiante } from "../../conteudo/periodos";
import { lerReuniao, type ReuniaoPainel as Reuniao } from "../../eventos/respostas-painel";
import { textoDoErro } from "../../lib/requisicao";
import { normalizarBusca, requisitarTodasPaginasPainel } from "../painel-eventos-comum";
import { publicacaoDaReuniao } from "./formularios";

// carrega as reuniões e guarda os filtros enquanto o editor está aberto
export function useListaReunioes() {
  const [itens, setItens] = useState<Reuniao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erroLista, setErroLista] = useState("");
  const [busca, setBusca] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroSituacao, setFiltroSituacao] = useState("");
  const [filtroAno, setFiltroAno] = useState(anoEmDiante);
  // deixa o histórico separado das reuniões atuais
  const [filtroArquivo, setFiltroArquivo] = useState("ativas");

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const itens = await requisitarTodasPaginasPainel("/api/reunioes?todos=1", lerReuniao);
      setItens(itens);
      setErroLista("");
    } catch (falha) {
      setErroLista(textoDoErro(falha, "Não foi possível carregar as reuniões."));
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
          String(anoDoPortal()),
          ...itens.map((item) => item.data.slice(0, 4)).filter(Boolean),
        ]),
      )
        .sort()
        .reverse(),
    [itens],
  );
  const filtrados = useMemo(() => {
    const termo = normalizarBusca(busca);
    return itens.filter(
      (item) =>
        (!termo ||
          normalizarBusca(`${item.titulo} ${item.local} ${item.resumo}`).includes(termo)) &&
        (filtroArquivo === "todas" ||
          (publicacaoDaReuniao(item).estado === "arquivado") ===
            (filtroArquivo === "arquivadas")) &&
        (!filtroTipo || item.tipo === filtroTipo) &&
        (!filtroSituacao || item.situacao === filtroSituacao) &&
        (!filtroAno ||
          (filtroAno === anoEmDiante
            ? item.data.slice(0, 4) >= String(anoDoPortal())
            : item.data.startsWith(filtroAno))),
    );
  }, [busca, filtroAno, filtroSituacao, filtroTipo, filtroArquivo, itens]);

  return {
    itens,
    filtrados,
    anos,
    carregando,
    setCarregando,
    erroLista,
    carregar,
    busca,
    setBusca,
    filtroTipo,
    setFiltroTipo,
    filtroSituacao,
    setFiltroSituacao,
    filtroAno,
    setFiltroAno,
    filtroArquivo,
    setFiltroArquivo,
  };
}
