"use client";

import { useEffect, useRef, useState } from "react";
import { foiCancelada, requisitar } from "../lib/requisicao";
import { filtrarNoticias, type PaginaNoticias } from "./noticias-publicas";

// tempo sem digitar antes de procurar no acervo
const pausaDaBusca = 250;

type Consulta = { busca: string; ano: string };

// começa com a página do servidor e busca o restante conforme a pessoa pede
export function useNoticiasPublicas(
  iniciais: PaginaNoticias | null,
  buscaInicial: string,
  anoInicial: string,
) {
  const [consulta, setConsulta] = useState<Consulta>({ busca: buscaInicial, ano: anoInicial });
  // guarda a qual busca e ano a lista responde
  const [lista, setLista] = useState(
    iniciais && { ...iniciais, busca: buscaInicial.trim(), ano: anoInicial },
  );
  const [anos, setAnos] = useState(iniciais?.anos ?? null);
  const [pedido, setPedido] = useState<"" | "lista" | "mais">("");
  // sem a lista do servidor a página já abre com o aviso
  const [erro, setErro] = useState<"" | "lista" | "mais">(iniciais ? "" : "lista");
  // lembra onde começam as últimas notícias carregadas pelo botão
  const [novas, setNovas] = useState<{ inicio: number; quantidade: number } | null>(null);
  const emCurso = useRef<AbortController | null>(null);

  // cancela o pedido pendente ao sair
  useEffect(() => () => emCurso.current?.abort(), []);

  const responde = ({ busca, ano }: Consulta) =>
    lista !== null && lista.ano === ano && lista.busca === busca.trim();
  const completa = responde(consulta);

  // só o pedido mais novo continua valendo
  function pedir(tipo: "lista" | "mais", { busca, ano }: Consulta, pausa = 0) {
    emCurso.current?.abort();
    const controle = new AbortController();
    emCurso.current = controle;
    setPedido(tipo);
    // o aviso de falha fica no lugar até a nova resposta
    setErro((atual) => (atual === tipo ? atual : ""));
    const termo = busca.trim();
    const parametros = new URLSearchParams({ tipo: "noticias", pagina: "1", ano });
    if (termo) parametros.set("busca", termo);
    if (!anos) parametros.set("anos", "1");
    const anterior = tipo === "mais" ? lista : null;
    if (anterior?.proximo) parametros.set("apos", anterior.proximo);

    const espera = setTimeout(async () => {
      try {
        const resposta = await requisitar<PaginaNoticias>(`/api/conteudo?${parametros}`, {
          signal: controle.signal,
          cache: "no-store",
        });
        if (controle.signal.aborted) return;
        const presentes = anterior?.itens ?? [];
        const ids = new Set(presentes.map((noticia) => noticia.id));
        const chegadas = resposta.itens.filter((noticia) => !ids.has(noticia.id));
        setLista({ ...resposta, itens: [...presentes, ...chegadas], busca: termo, ano });
        setNovas(anterior && { inicio: presentes.length, quantidade: chegadas.length });
        if (resposta.anos) setAnos(resposta.anos);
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

  function mudar(nova: Consulta, pausa = 0) {
    setConsulta(nova);
    setNovas(null);
    if (!responde(nova)) return pedir("lista", nova, pausa);
    // a pessoa voltou à lista que já está na tela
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
    mudarBusca: (busca: string) => mudar({ ...consulta, busca }, pausaDaBusca),
    mudarAno: (ano: string) => mudar({ ...consulta, ano }),
    tentar: () => pedir("lista", consulta),
    verMais: () => {
      if (completa && lista?.proximo && !pedido) pedir("mais", consulta);
    },
  };
}
