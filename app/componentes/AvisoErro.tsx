"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { campoMexido, observarCampos } from "../lib/envios";

// recria o aviso para o mesmo erro voltar à tela em cada tentativa
export function useErro() {
  const [erro, definir] = useState("");
  const vez = useRef(0);
  useEffect(() => observarCampos(document), []);
  const setErro = useCallback((texto: string) => {
    const atual = ++vez.current;
    definir("");
    if (texto) queueMicrotask(() => vez.current === atual && definir(texto));
  }, []);
  return [erro, setErro] as const;
}

// espera o aviso aparecer quando o foco deve ficar no campo a corrigir
export function depoisDoAviso(acao: () => void) {
  requestAnimationFrame(() => requestAnimationFrame(acao));
}

// leva o erro para a parte visível da tela e coloca o foco nele
export default function AvisoErro({
  texto,
  classe = "erro-painel",
  papel = true,
}: {
  texto?: string;
  classe?: string;
  papel?: boolean;
}) {
  const aviso = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!texto) return;
    function mostrar() {
      const alvo = aviso.current;
      // quem voltou a preencher um campo durante o envio só ouve o aviso
      if (!alvo || campoMexido()) return;
      // um diálogo aberto continua com o foco
      const janela = document.querySelector("dialog:modal");
      if (janela && !janela.contains(alvo)) return;
      alvo.focus({ preventScroll: true });
      alvo.scrollIntoView({ block: "center" });
    }
    const quadro = requestAnimationFrame(mostrar);
    return () => cancelAnimationFrame(quadro);
  }, [texto]);
  if (!texto) return null;
  return (
    <p
      className={classe}
      role={papel ? "alert" : undefined}
      tabIndex={-1}
      ref={aviso}
      data-aviso-erro
    >
      {texto}
    </p>
  );
}

// avisa que a lista não carregou e oferece uma nova consulta
export function AvisoLista({
  texto,
  tentarNovamente,
  ocupado,
}: {
  texto?: string;
  tentarNovamente: () => void;
  ocupado?: boolean;
}) {
  if (!texto) return null;
  return (
    <div className="erro-painel erro-lista" role="alert">
      <span>{texto}</span>
      <button type="button" onClick={() => !ocupado && tentarNovamente()} aria-disabled={ocupado}>
        {ocupado ? "Aguarde…" : "Tentar novamente"}
      </button>
    </div>
  );
}
