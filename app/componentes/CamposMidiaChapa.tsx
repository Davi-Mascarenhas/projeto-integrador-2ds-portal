"use client";

import { useState } from "react";
import EscolherArquivo from "./BibliotecaArquivos";
import FotoEquipe from "./FotoEquipe";
import type { FotoChapa, LinkChapa } from "../conteudo/tipos";
import { reduzirImagem } from "../lib/reduzir-imagem";
import { requisitar, textoDoErro } from "../lib/requisicao";

// reúne os materiais opcionais sem deixar o cadastro principal comprido
export default function CamposMidiaChapa({
  fotos,
  links,
  alterarFotos,
  alterarLinks,
  aoOcupar,
}: {
  fotos: FotoChapa[];
  links: LinkChapa[];
  alterarFotos: (valor: FotoChapa[]) => void;
  alterarLinks: (valor: LinkChapa[]) => void;
  aoOcupar: (valor: boolean) => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  function foto(indice: number, dados: Partial<FotoChapa>) {
    alterarFotos(fotos.map((item, posicao) => (posicao === indice ? { ...item, ...dados } : item)));
  }
  function link(indice: number, dados: Partial<LinkChapa>) {
    alterarLinks(links.map((item, posicao) => (posicao === indice ? { ...item, ...dados } : item)));
  }
  async function enviar(indice: number, arquivo?: File) {
    if (!arquivo) return;
    setEnviando(true);
    aoOcupar(true);
    setErro("");
    try {
      const corpo = new FormData();
      corpo.append("arquivo", await reduzirImagem(arquivo));
      const dados = await requisitar<{ url: string }>("/api/arquivos", {
        method: "POST",
        body: corpo,
        precisa: "url",
      });
      foto(indice, { url: dados.url });
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar a foto."));
    } finally {
      setEnviando(false);
      aoOcupar(false);
    }
  }
  return (
    <details
      className="campo-largo midia-chapa-painel"
      onInvalidCapture={(evento) => {
        evento.currentTarget.open = true;
      }}
    >
      <summary>Fotos e links opcionais</summary>
      <fieldset disabled={enviando}>
        <legend>Fotos da chapa e da eleição</legend>
        <p>Até seis fotos. As imagens ficam disponíveis na ficha da chapa.</p>
        {fotos.map((item, indice) => (
          <div className="material-chapa-painel" key={indice}>
            {item.url && (
              <FotoEquipe
                foto={item.url}
                descricao={item.descricao || `Foto ${indice + 1} da chapa`}
                inteira
              />
            )}
            <label>
              Foto {indice + 1}
              <input
                type="text"
                inputMode="url"
                value={item.url}
                required
                onChange={(evento) => foto(indice, { url: evento.target.value })}
              />
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label={`Enviar foto ${indice + 1}`}
                onChange={(evento) => void enviar(indice, evento.target.files?.[0])}
              />
            </label>
            <EscolherArquivo
              aceitar="imagem"
              selecionar={(arquivo) => foto(indice, { url: arquivo.url })}
            />
            <label>
              Descrição da foto {indice + 1}
              <input
                value={item.descricao}
                required
                maxLength={200}
                onChange={(evento) => foto(indice, { descricao: evento.target.value })}
              />
            </label>
            <button
              type="button"
              className="pev-botao"
              onClick={() => alterarFotos(fotos.filter((_, posicao) => posicao !== indice))}
            >
              Remover foto {indice + 1}
            </button>
          </div>
        ))}
        {fotos.length < 6 && (
          <button
            type="button"
            className="pev-botao"
            onClick={() => alterarFotos([...fotos, { url: "", descricao: "" }])}
          >
            Adicionar foto
          </button>
        )}
      </fieldset>
      <fieldset disabled={enviando}>
        <legend>Links da chapa</legend>
        <p>Até cinco endereços, como a apresentação da chapa ou o resultado oficial.</p>
        {links.map((item, indice) => (
          <div className="material-chapa-painel" key={indice}>
            <label>
              Título do link {indice + 1}
              <input
                value={item.titulo}
                required
                maxLength={100}
                onChange={(evento) => link(indice, { titulo: evento.target.value })}
              />
            </label>
            <label>
              Endereço do link {indice + 1}
              <input
                type="text"
                inputMode="url"
                value={item.url}
                required
                onChange={(evento) => link(indice, { url: evento.target.value })}
              />
            </label>
            <button
              type="button"
              className="pev-botao"
              onClick={() => alterarLinks(links.filter((_, posicao) => posicao !== indice))}
            >
              Remover link {indice + 1}
            </button>
          </div>
        ))}
        {links.length < 5 && (
          <button
            type="button"
            className="pev-botao"
            onClick={() => alterarLinks([...links, { titulo: "", url: "" }])}
          >
            Adicionar link
          </button>
        )}
      </fieldset>
      {erro && (
        <p className="erro-painel" role="alert">
          {erro}
        </p>
      )}
    </details>
  );
}
