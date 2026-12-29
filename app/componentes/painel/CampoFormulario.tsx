"use client";

import { useState } from "react";
import { limiteTextoConteudo, type CampoPainel } from "../../conteudo/campos-painel";
import { valorMaximo } from "../../lib/entrada";
import EscolherArquivo from "../BibliotecaArquivos";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import SeletorPagina from "../SeletorPagina";

// define os valores aceitos nos campos
export type ValorCampo = string | number | boolean;

// mostra um campo conforme seu tipo
export default function CampoFormulario({
  campo,
  valor,
  mudar,
  enviarArquivo,
  anoLimite,
}: {
  campo: CampoPainel;
  valor: ValorCampo | undefined;
  mudar: (valor: ValorCampo) => void;
  enviarArquivo: (arquivo?: File) => void;
  anoLimite?: number;
}) {
  // o valor antigo só passa pelas regras do navegador depois que a pessoa muda o campo
  const [inicial] = useState(valor);
  const intocado = valor === inicial;
  const limite = campo.limite ?? limiteTextoConteudo;
  // mostra uma caixa de seleção
  if (campo.tipo === "checkbox")
    return (
      <label className="campo-publicado">
        <CheckboxComAjuda
          checked={Boolean(valor)}
          onChange={(evento) => mudar(evento.target.checked)}
          explicacao={descricaoCheckbox(campo.chave)}
          aria-label={campo.rotulo}
        />
        <span>{campo.rotulo}</span>
      </label>
    );
  // mostra uma área de texto
  if (campo.tipo === "textarea")
    return (
      <label className="campo-largo">
        <span>{campo.rotulo}</span>
        <textarea
          rows={5}
          value={String(valor ?? "")}
          onChange={(evento) => mudar(evento.target.value)}
          maxLength={limite}
          required={campo.obrigatorio}
        />
        {campo.dica && <small>{campo.dica}</small>}
      </label>
    );
  // mostra uma lista de opções
  if (campo.tipo === "select")
    return (
      <label>
        <span>{campo.rotulo}</span>
        <select
          value={String(valor ?? "")}
          onChange={(evento) => mudar(evento.target.value)}
          required={campo.obrigatorio}
        >
          {campo.opcoes?.map((opcao) => (
            <option value={opcao.valor} key={opcao.valor}>
              {opcao.nome}
            </option>
          ))}
        </select>
      </label>
    );
  // mostra o endereço e envio de arquivo
  if (campo.tipo === "arquivo")
    return (
      <div className="campo-largo">
        <label>
          <span>{campo.rotulo}</span>
          <input
            type="text"
            inputMode="url"
            value={String(valor ?? "")}
            onChange={(evento) => mudar(evento.target.value)}
            placeholder="Cole um link ou envie um arquivo abaixo"
            maxLength={limite}
            required={campo.obrigatorio}
          />
          <input
            className="entrada-arquivo"
            type="file"
            accept={
              ["imagemUrl", "fotoUrl", "logoUrl"].includes(campo.chave)
                ? "image/png,image/jpeg,image/webp"
                : campo.chave === "planoAcaoUrl"
                  ? "application/pdf"
                  : ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.odt,.ods,.odp"
            }
            onChange={(evento) => enviarArquivo(evento.target.files?.[0])}
          />
          {campo.dica && <small>{campo.dica}</small>}
          <small>O link deve começar com https:// ou http://, ou com / para algo do portal.</small>
        </label>
        <EscolherArquivo
          aceitar={
            ["imagemUrl", "fotoUrl", "logoUrl"].includes(campo.chave)
              ? "imagem"
              : campo.chave === "planoAcaoUrl"
                ? "pdf"
                : "todos"
          }
          selecionar={(arquivo) => mudar(arquivo.url)}
        />
      </div>
    );
  // oferece páginas publicadas para o botão interno da notícia
  if (campo.tipo === "pagina")
    return (
      <label>
        <span>{campo.rotulo}</span>
        <SeletorPagina
          valor={String(valor ?? "")}
          mudar={(endereco) => mudar(endereco)}
          obrigatorio={campo.chave !== "paginaUrl"}
        />
        {campo.dica && <small>{campo.dica}</small>}
      </label>
    );
  const dinheiro = campo.chave === "valor";
  const enderecoAntigo =
    campo.tipo === "url" && intocado && Boolean(valor) && !/^https?:\/\//i.test(String(valor));
  // mostra um campo simples
  return (
    <label className={campo.chave === "destaqueAte" ? "campo-largo" : undefined}>
      <span>{campo.rotulo}</span>
      <input
        type={enderecoAntigo ? "text" : campo.tipo}
        inputMode={campo.tipo === "url" ? "url" : undefined}
        maxLength={["text", "url"].includes(campo.tipo) ? limite : undefined}
        value={String(valor ?? "")}
        min={anoLimite ? `${anoLimite}-01-01` : dinheiro && !intocado ? 0 : undefined}
        max={anoLimite ? `${anoLimite}-12-31` : dinheiro && !intocado ? valorMaximo : undefined}
        step={
          campo.tipo === "number"
            ? ["ano", "votos", "votosValidos"].includes(campo.chave)
              ? "1"
              : intocado
                ? "any"
                : "0.01"
            : undefined
        }
        onChange={(evento) =>
          mudar(
            campo.tipo === "number" && evento.target.value !== ""
              ? Number(evento.target.value)
              : evento.target.value,
          )
        }
        required={campo.obrigatorio}
      />
      {anoLimite && <small>O lançamento deve ser de {anoLimite}.</small>}
      {campo.dica && <small>{campo.dica}</small>}
      {campo.tipo === "url" && <small>Use o endereço completo, com https:// ou http://.</small>}
      {dinheiro && <small>De 0 até 10.000.000,00, com no máximo duas casas.</small>}
    </label>
  );
}
