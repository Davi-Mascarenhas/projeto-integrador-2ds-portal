"use client";

import { anoDoPortal, anosDisponiveis } from "../conteudo/periodos";
import { useConsultaPublica } from "../eventos/useConsultaPublica";
import { AvisoLista } from "./AvisoErro";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

// permite trocar o período sem excluir as publicações anteriores
export default function SeletorAno({
  id,
  ano,
  datas = [],
  anos,
  anoAtual = anoDoPortal(),
  alterar,
  aceitarTodos = true,
  rotuloTodos = "Todos os anos",
}: {
  id: string;
  ano: string;
  datas?: string[];
  // limita a escolha aos anos que têm registros
  anos?: number[];
  anoAtual?: number;
  alterar: (ano: string) => void;
  aceitarTodos?: boolean;
  rotuloTodos?: string;
}) {
  const numero = Number(ano);
  const opcoes = anos
    ? [...new Set([anoAtual, numero, ...anos])].sort((a, b) => b - a)
    : anosDisponiveis(datas, ano);
  // com a lista limitada os botões pulam os anos sem registros
  const anterior = anos ? opcoes.find((valor) => valor < numero) : numero - 1;
  const proximo = anos ? opcoes.findLast((valor) => valor > numero) : numero + 1;
  const caixa = useRef<HTMLDetailsElement>(null);
  const caminho = usePathname();

  // fecha a escolha ao sair do controle ou navegar para outra página
  useEffect(() => {
    const controle = caixa.current;
    if (!controle) return;
    const fechar = () => {
      controle.open = false;
    };
    const clicarFora = (evento: PointerEvent) => {
      if (evento.target instanceof Node && !controle.contains(evento.target)) fechar();
    };
    const escapar = (evento: KeyboardEvent) => {
      if (evento.key !== "Escape" || !controle.open) return;
      fechar();
      if (controle.contains(document.activeElement)) controle.querySelector("summary")?.focus();
    };
    fechar();
    window.addEventListener("pagehide", fechar);
    window.addEventListener("pageshow", fechar);
    window.addEventListener("popstate", fechar);
    document.addEventListener("pointerdown", clicarFora);
    controle.addEventListener("keydown", escapar);
    return () => {
      fechar();
      window.removeEventListener("pagehide", fechar);
      window.removeEventListener("pageshow", fechar);
      window.removeEventListener("popstate", fechar);
      document.removeEventListener("pointerdown", clicarFora);
      controle.removeEventListener("keydown", escapar);
    };
  }, [caminho]);

  function escolher(valor: string) {
    if (caixa.current) caixa.current.open = false;
    caixa.current?.querySelector("summary")?.focus({ preventScroll: true });
    alterar(valor);
  }

  return (
    <details ref={caixa} className="periodo-recolhido">
      <summary>
        <span>
          Ano: <strong>{ano === "todos" ? "todos" : ano}</strong>
        </span>
        <span className="seta-seletor-ano" aria-hidden="true" />
      </summary>
      <nav className="seletor-ano" aria-label="Período das publicações">
        <label htmlFor={id}>
          Escolher ano
          <select id={id} value={ano} onChange={(evento) => escolher(evento.target.value)}>
            {aceitarTodos && <option value="todos">{rotuloTodos}</option>}
            {opcoes.map((valor) => (
              <option key={valor} value={valor}>
                {valor}
              </option>
            ))}
          </select>
        </label>
        <div className="acoes-seletor-ano">
          <button
            type="button"
            disabled={ano === "todos" || !anterior || numero <= 1900}
            onClick={() => escolher(String(anterior))}
          >
            ‹ Ano anterior
          </button>
          <button
            type="button"
            disabled={ano === "todos" || !proximo || numero >= 2199}
            onClick={() => escolher(String(proximo))}
          >
            Próximo ano ›
          </button>
        </div>
      </nav>
    </details>
  );
}

// oferece só o ano atual e os anteriores que o público pode consultar
export function SeletorAnoConsulta({
  id,
  ano,
  anoAtual,
  consulta,
  iniciais,
  alterar,
}: {
  id: string;
  ano: string;
  anoAtual?: number;
  consulta: string;
  // anos que vieram com a página
  iniciais?: number[] | null;
  alterar: (ano: string) => void;
}) {
  const { dados, erro, recarregar } = useConsultaPublica<{ anos: number[] }>(
    consulta,
    true,
    iniciais && { anos: iniciais },
  );
  return (
    <>
      <SeletorAno
        id={id}
        ano={ano}
        anos={dados?.anos || []}
        anoAtual={anoAtual}
        alterar={alterar}
        aceitarTodos={false}
      />
      <AvisoLista
        texto={erro && `Não foi possível buscar os outros anos. ${erro}`}
        tentarNovamente={recarregar}
      />
    </>
  );
}
