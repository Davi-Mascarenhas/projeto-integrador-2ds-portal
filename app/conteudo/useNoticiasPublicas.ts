"use client";

import { useEffect, useRef, useState } from "react";
import { foiCancelada, requisitar } from "../lib/requisicao";
import {
  enderecoNoticias,
  filtrarNoticias,
  maxPaginasNoticias,
  paginasNoticiasValidas,
  type PaginaNoticias,
} from "./noticias-publicas";
import { anoInicial } from "./periodos";

// tempo sem digitar antes de procurar no acervo
const pausaDaBusca = 250;

type Consulta = { busca: string; ano: string };
type ListaCarregada = PaginaNoticias & { busca: string; ano: string; paginas: number };

// atualiza o endereço sem recarregar a página e sem interromper a busca se o navegador recusar
function atualizarEndereco(destino: Consulta, paginas: number, modo: "push" | "replace") {
  if (typeof window === "undefined") return;
  const endereco = enderecoNoticias({ busca: destino.busca, ano: destino.ano, paginas });
  const atual = `${window.location.pathname}${window.location.search}`;
  if (endereco === atual) return;
  try {
    if (modo === "push") window.history.pushState(null, "", endereco);
    else window.history.replaceState(null, "", endereco);
  } catch {
    // alguns navegadores limitam trocas seguidas de endereço; a busca segue normalmente
  }
}

// começa com a página do servidor e busca o restante conforme a pessoa pede
export function useNoticiasPublicas(
  iniciais: PaginaNoticias | null,
  buscaInicial: string,
  anoInicialValor: string,
  paginasIniciais = 1,
) {
  const [consulta, setConsulta] = useState<Consulta>({
    busca: buscaInicial,
    ano: anoInicialValor,
  });
  // guarda a qual busca, ano e páginas a lista responde
  const [lista, setLista] = useState<ListaCarregada | null>(
    iniciais && {
      ...iniciais,
      busca: buscaInicial.trim(),
      ano: anoInicialValor,
      paginas: paginasIniciais,
    },
  );
  const [anos, setAnos] = useState(iniciais?.anos ?? null);
  const [pedido, setPedido] = useState<"" | "lista" | "mais">("");
  // sem a lista do servidor a página já abre com o aviso
  const [erro, setErro] = useState<"" | "lista" | "mais">(iniciais ? "" : "lista");
  // lembra onde começam as últimas notícias carregadas pelo botão
  const [novas, setNovas] = useState<{ inicio: number; quantidade: number } | null>(null);
  const emCurso = useRef<AbortController | null>(null);
  const consultaRef = useRef(consulta);
  const listaRef = useRef(lista);
  const anosRef = useRef(anos);
  // guarda a quantidade de páginas do último pedido para repetir em Tentar novamente
  const paginasDoPedido = useRef(paginasIniciais);
  // marca quando há busca digitada aguardando o fim da pausa para gravar no endereço
  const enderecoPendente = useRef(false);

  function definirConsulta(nova: Consulta) {
    consultaRef.current = nova;
    setConsulta(nova);
  }

  function definirLista(nova: ListaCarregada | null) {
    listaRef.current = nova;
    setLista(nova);
  }

  const responde = (alvo: Consulta, atual = lista) =>
    atual !== null && atual.ano === alvo.ano && atual.busca === alvo.busca.trim();
  const completa = responde(consulta);

  // grava a busca pendente antes de sair para uma notícia durante a pausa
  function gravarEnderecoPendente() {
    if (!enderecoPendente.current) return;
    enderecoPendente.current = false;
    const alvo = consultaRef.current;
    const paginas = responde(alvo, listaRef.current) ? (listaRef.current?.paginas ?? 1) : 1;
    atualizarEndereco(alvo, paginas, "replace");
  }

  // só o pedido mais novo continua valendo
  function pedir(
    tipo: "lista" | "mais",
    { busca, ano }: Consulta,
    pausa = 0,
    paginas = 1,
    gravarEnderecoNaSaida = false,
  ) {
    emCurso.current?.abort();
    const controle = new AbortController();
    emCurso.current = controle;
    setPedido(tipo);
    // o aviso de falha fica no lugar até a nova resposta
    setErro((atual) => (atual === tipo ? atual : ""));
    const termo = busca.trim();
    const parametros = new URLSearchParams({ tipo: "noticias", pagina: "1", ano });
    if (termo) parametros.set("busca", termo);
    if (!anosRef.current) parametros.set("anos", "1");
    const anterior = tipo === "mais" ? listaRef.current : null;
    if (anterior?.proximo) parametros.set("apos", anterior.proximo);
    const paginasPedidas = Math.min(maxPaginasNoticias, Math.max(1, Math.floor(paginas) || 1));
    if (tipo === "lista") {
      paginasDoPedido.current = paginasPedidas;
      if (paginasPedidas > 1) parametros.set("paginas", String(paginasPedidas));
    }

    const espera = setTimeout(async () => {
      if (gravarEnderecoNaSaida) {
        enderecoPendente.current = false;
        atualizarEndereco({ busca: termo, ano }, paginasPedidas, "replace");
      }
      try {
        const resposta = await requisitar<PaginaNoticias>(`/api/conteudo?${parametros}`, {
          signal: controle.signal,
          cache: "no-store",
        });
        if (controle.signal.aborted) return;
        const presentes = anterior?.itens ?? [];
        const ids = new Set(presentes.map((noticia) => noticia.id));
        const chegadas = resposta.itens.filter((noticia) => !ids.has(noticia.id));
        const paginasAbertas =
          tipo === "mais"
            ? (anterior?.paginas ?? 1) + (chegadas.length > 0 ? 1 : 0)
            : paginasPedidas;
        definirLista({
          ...resposta,
          itens: [...presentes, ...chegadas],
          busca: termo,
          ano,
          paginas: paginasAbertas,
        });
        setNovas(anterior && { inicio: presentes.length, quantidade: chegadas.length });
        if (tipo === "mais" && chegadas.length > 0) {
          atualizarEndereco({ busca: termo, ano }, paginasAbertas, "replace");
        }
        if (resposta.anos) {
          anosRef.current = resposta.anos;
          setAnos(resposta.anos);
        }
        setErro("");
        setPedido("");
      } catch (falha) {
        if (controle.signal.aborted || foiCancelada(falha)) return;
        setErro(tipo);
        setPedido("");
      }
    }, pausa);
    controle.signal.addEventListener("abort", () => clearTimeout(espera));
  }

  // cancela o pedido pendente ao sair e acompanha a busca do cabeçalho e o histórico
  useEffect(() => {
    if (typeof window === "undefined") return () => emCurso.current?.abort();
    const aoBuscarNoCabecalho = (evento: Event) => {
      const detalhe = (evento as CustomEvent<{ busca?: string }>).detail;
      const texto = typeof detalhe?.busca === "string" ? detalhe.busca.trim() : "";
      const nova = { ...consultaRef.current, busca: texto };
      enderecoPendente.current = false;
      definirConsulta(nova);
      setNovas(null);
      atualizarEndereco(nova, 1, "push");
      pedir("lista", nova, 0, 1);
    };
    const aoNavegarHistorico = () => {
      if (window.location.pathname !== "/noticias") return;
      const parametros = new URLSearchParams(window.location.search);
      const nova = {
        busca: parametros.get("busca") ?? "",
        ano: anoInicial(parametros.get("ano") ?? undefined),
      };
      const paginas = paginasNoticiasValidas(parametros.get("pagina"));
      enderecoPendente.current = false;
      definirConsulta(nova);
      setNovas(null);
      const atual = listaRef.current;
      if (
        atual !== null &&
        atual.ano === nova.ano &&
        atual.busca === nova.busca.trim() &&
        atual.paginas === paginas
      ) {
        paginasDoPedido.current = paginas;
        emCurso.current?.abort();
        setPedido("");
        setErro("");
        return;
      }
      pedir("lista", nova, 0, paginas);
    };
    const aoClicarLink = (evento: MouseEvent) => {
      if (!enderecoPendente.current) return;
      const origem = evento.target instanceof Element ? evento.target : null;
      if (origem?.closest("a[href]")) gravarEnderecoPendente();
    };
    window.addEventListener("gecep-busca-noticias", aoBuscarNoCabecalho);
    window.addEventListener("popstate", aoNavegarHistorico);
    window.addEventListener("pagehide", gravarEnderecoPendente);
    if (typeof document !== "undefined") {
      document.addEventListener("click", aoClicarLink, true);
    }
    return () => {
      emCurso.current?.abort();
      window.removeEventListener("gecep-busca-noticias", aoBuscarNoCabecalho);
      window.removeEventListener("popstate", aoNavegarHistorico);
      window.removeEventListener("pagehide", gravarEnderecoPendente);
      if (typeof document !== "undefined") {
        document.removeEventListener("click", aoClicarLink, true);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function mudar(nova: Consulta, pausa = 0, modo: "push" | "replace" = "replace") {
    definirConsulta(nova);
    setNovas(null);
    const jaPronta = responde(nova, listaRef.current);
    if (!jaPronta) {
      if (pausa > 0 && modo === "replace") {
        // espera o fim da pausa para não exceder o limite de trocas de endereço no Safari
        enderecoPendente.current = true;
        return pedir("lista", nova, pausa, 1, true);
      }
      enderecoPendente.current = false;
      atualizarEndereco(nova, 1, modo);
      return pedir("lista", nova, pausa, 1);
    }
    // a pessoa voltou à lista que já está na tela
    enderecoPendente.current = false;
    const paginasAtuais = listaRef.current?.paginas ?? 1;
    paginasDoPedido.current = paginasAtuais;
    atualizarEndereco(nova, paginasAtuais, modo);
    emCurso.current?.abort();
    setPedido("");
    setErro("");
  }

  return {
    ...consulta,
    // até a resposta chegar mostra o que já serve entre as notícias recebidas
    noticias: completa
      ? lista!.itens
      : filtrarNoticias(lista?.itens ?? [], consulta.ano, consulta.busca),
    total: lista?.total ?? 0,
    anos: anos ?? [],
    completa,
    carregando: pedido === "lista",
    falha: erro === "lista",
    temMais: completa && Boolean(lista!.proximo),
    carregandoMais: pedido === "mais",
    falhaMais: erro === "mais",
    novas,
    mudarBusca: (busca: string) => mudar({ ...consulta, busca }, pausaDaBusca, "replace"),
    mudarAno: (ano: string) => mudar({ ...consulta, ano }, 0, "push"),
    tentar: () => pedir("lista", consulta, 0, paginasDoPedido.current),
    verMais: () => {
      if (completa && lista?.proximo && !pedido) pedir("mais", consulta);
    },
  };
}
