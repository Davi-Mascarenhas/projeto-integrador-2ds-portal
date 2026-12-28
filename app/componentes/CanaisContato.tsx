"use client";

import type { CanalContato } from "../conteudo/tipos";
import { useConteudoPublico } from "../conteudo/useConteudoPublico";
import { EstadoCarregando, EstadoErro } from "./EstadoConsultaPublica";

// mostra os destinos editáveis e mantém o envio de mensagens em um só lugar
export default function CanaisContato({ iniciais }: { iniciais: CanalContato[] | null }) {
  // a página já traz todos os canais
  const { dados, carregando, erro, recarregar } = useConteudoPublico("canais", iniciais, false);
  return (
    <>
      {erro &&
        (carregando ? (
          <EstadoCarregando />
        ) : (
          <EstadoErro mensagem={erro} tentarNovamente={recarregar} />
        ))}
      <div className="grade-canais-contato">
        {dados.map((canal) => {
          const externo = canal.link.startsWith("http");
          return (
            <a
              className="cartao-canal"
              href={canal.link}
              key={canal.id ?? canal.titulo}
              target={externo ? "_blank" : undefined}
              rel={externo ? "noreferrer" : undefined}
            >
              <span aria-hidden="true">{canal.icone}</span>
              <h2>{canal.titulo}</h2>
              <p>{canal.descricao}</p>
              <small>Acessar canal {externo ? "↗" : "›"}</small>
            </a>
          );
        })}
        <a className="cartao-canal" href="/sugestoes">
          <span aria-hidden="true">✉</span>
          <h2>Mensagem pelo portal</h2>
          <p>Envie dúvidas, propostas e sugestões para análise da gestão.</p>
          <small>Participar e enviar uma mensagem ›</small>
        </a>
      </div>
    </>
  );
}
