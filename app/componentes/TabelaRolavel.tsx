"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

// dá foco, papel e nome à área da tabela só quando ela realmente rola na horizontal
export default function TabelaRolavel({
  nome,
  id,
  children,
}: {
  nome: string;
  id?: string;
  children: ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [rola, setRola] = useState(false);

  useLayoutEffect(() => {
    const elemento = caixa.current;
    if (!elemento) return;
    const conferir = () => setRola(elemento.scrollWidth > elemento.clientWidth + 1);
    conferir();
    const observador = new ResizeObserver(conferir);
    observador.observe(elemento);
    if (elemento.firstElementChild) observador.observe(elemento.firstElementChild);
    return () => observador.disconnect();
  }, []);

  return (
    <div
      id={id}
      ref={caixa}
      className="tabela-responsiva"
      tabIndex={rola ? 0 : undefined}
      role={rola ? "region" : undefined}
      aria-label={rola ? nome : undefined}
    >
      {children}
    </div>
  );
}
