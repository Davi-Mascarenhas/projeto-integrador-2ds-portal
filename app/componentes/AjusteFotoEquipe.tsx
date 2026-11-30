"use client";

import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  enquadramentoInicial,
  moverEnquadramento,
  zoomMaximoFoto,
  type EnquadramentoFoto,
} from "../conteudo/foto-equipe";
import FotoEquipe from "./FotoEquipe";

type Opcoes = {
  foto: string;
  ajuste: EnquadramentoFoto;
  aplicar: (valor: EnquadramentoFoto) => void;
};

// abre o ajuste a partir da miniatura que vai aparecer no portal
export default function AjusteFotoEquipe({ foto, ajuste, aplicar }: Opcoes) {
  const [aberto, setAberto] = useState(false);
  const [estado, setEstado] = useState<"carregando" | "pronta" | "erro">("carregando");
  return (
    <figure className="previa-foto-equipe campo-largo">
      <figcaption>Pré-visualização no portal</figcaption>
      <div className="quadro-previa-equipe">
        <FotoEquipe
          foto={foto}
          descricao="Foto no cartão do integrante"
          ajuste={ajuste}
          aoCarregar={() => setEstado("pronta")}
          aoFalhar={() => setEstado("erro")}
        />
        {estado === "pronta" && (
          <button
            type="button"
            className="botao-ajuste-equipe"
            aria-haspopup="dialog"
            onClick={() => setAberto(true)}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14" />
            </svg>
            Ajustar pré-visualização
          </button>
        )}
      </div>
      {estado === "erro" && (
        <p role="status">
          Não foi possível abrir a foto. Confira o endereço ou escolha outro arquivo.
        </p>
      )}
      {aberto &&
        createPortal(
          <EditorFoto
            foto={foto}
            ajuste={ajuste}
            aplicar={aplicar}
            fechar={() => setAberto(false)}
          />,
          document.body,
        )}
    </figure>
  );
}

// aplica as mudanças só quando a pessoa confirma o enquadramento
function EditorFoto({ foto, ajuste, aplicar, fechar }: Opcoes & { fechar: () => void }) {
  const [rascunho, setRascunho] = useState(ajuste);
  const [proporcao, setProporcao] = useState(0);
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const gesto = useRef<{
    id: number;
    x: number;
    y: number;
    lado: number;
    proporcao: number;
    inicio: EnquadramentoFoto;
  } | null>(null);

  useLayoutEffect(() => {
    const elemento = dialogo.current;
    elemento?.showModal();
    return () => elemento?.close();
  }, []);

  // usa o tamanho da foto original para acompanhar o mouse ou o dedo
  function iniciar(evento: PointerEvent<HTMLDivElement>) {
    if (!evento.isPrimary || evento.button !== 0) return;
    const quadro = evento.currentTarget;
    if (!proporcao) return;
    quadro.setPointerCapture(evento.pointerId);
    gesto.current = {
      id: evento.pointerId,
      x: evento.clientX,
      y: evento.clientY,
      lado: quadro.getBoundingClientRect().width,
      proporcao,
      inicio: rascunho,
    };
  }

  function mover(evento: PointerEvent<HTMLDivElement>) {
    const arraste = gesto.current;
    if (arraste?.id === evento.pointerId)
      setRascunho(
        moverEnquadramento(
          arraste.inicio,
          arraste.proporcao,
          arraste.lado,
          evento.clientX - arraste.x,
          evento.clientY - arraste.y,
        ),
      );
  }

  return (
    <dialog
      ref={dialogo}
      className="dialogo-integrante dialogo-ajuste-equipe"
      aria-labelledby={titulo}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
    >
      <header className="topo-ficha-integrante">
        <div>
          <small>FOTO DO INTEGRANTE</small>
          <h2 id={titulo}>Ajustar pré-visualização</h2>
        </div>
      </header>
      <div className="corpo-ajuste-equipe">
        <div
          className="arrastar-foto-equipe"
          onPointerDown={iniciar}
          onPointerMove={mover}
          onLostPointerCapture={() => {
            gesto.current = null;
          }}
        >
          <FotoEquipe
            foto={foto}
            descricao="Enquadramento do cartão"
            ajuste={rascunho}
            aoCarregar={setProporcao}
          />
        </div>
        <div className="controles-foto-equipe">
          <p>
            Arraste a foto ou use os controles. Amplie para mover em todas as direções. A ficha
            mostra a foto inteira.
          </p>
          {(
            [
              ["zoom", "Ampliação", 1, zoomMaximoFoto, 0.01],
              ["x", "Posição horizontal", 0, 100, 1],
              ["y", "Posição vertical", 0, 100, 1],
            ] as const
          ).map(([chave, nome, min, max, passo]) => {
            const porcentagem = Math.round(rascunho[chave] * (chave === "zoom" ? 100 : 1));
            const semEspaco =
              rascunho.zoom === 1 &&
              ((chave === "x" && proporcao <= 1) || (chave === "y" && proporcao >= 1));
            return (
              <label key={chave}>
                <span>
                  {nome} <output>{porcentagem}%</output>
                </span>
                <input
                  aria-label={nome}
                  aria-valuetext={`${porcentagem}%`}
                  type="range"
                  min={min}
                  max={max}
                  step={passo}
                  disabled={!proporcao || semEspaco}
                  value={rascunho[chave]}
                  onChange={(evento) =>
                    setRascunho({ ...rascunho, [chave]: Number(evento.target.value) })
                  }
                />
              </label>
            );
          })}
          <button
            type="button"
            className="restaurar-foto-equipe"
            onClick={() => setRascunho(enquadramentoInicial)}
          >
            Restaurar enquadramento
          </button>
        </div>
      </div>
      <footer className="acoes-ajuste-equipe">
        <button type="button" className="botao-secundario" onClick={fechar}>
          Cancelar
        </button>
        <button
          type="button"
          className="botao-primario"
          onClick={() => {
            aplicar(rascunho);
            fechar();
          }}
        >
          Aplicar ajuste
        </button>
      </footer>
    </dialog>
  );
}
