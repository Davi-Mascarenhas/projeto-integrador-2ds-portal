"use client";

import { configuracaoPainel, tiposConteudoPainel } from "../../conteudo/campos-painel";
import type { TipoConteudo } from "../../conteudo/tipos";
import type { RecursoPainel } from "../../lib/cargos";
import type { UsuarioPainel } from "../../lib/sessao";
import type { SecaoEventosPainel, useSecoesPainel } from "./useSecoesPainel";

// menu lateral do painel
export default function MenuPainel({
  usuario,
  nomeUsuario,
  pode,
  permiteConteudo,
  secoes,
  trocarTipo,
  abrirServico,
  abrirSecaoEventos,
  abrirMapa,
  abrirMensagens,
  abrirCargos,
  abrirSenhas,
  abrirHistorico,
}: {
  usuario: UsuarioPainel;
  nomeUsuario: string;
  pode: (recurso: RecursoPainel) => boolean;
  permiteConteudo: (tipo: TipoConteudo) => boolean;
  secoes: Pick<
    ReturnType<typeof useSecoesPainel>,
    | "tipo"
    | "cargosAbertos"
    | "secaoSenhas"
    | "historicoAberto"
    | "mensagensAbertas"
    | "mapaAberto"
    | "secaoEventos"
    | "secaoServico"
  >;
  trocarTipo: (tipo: TipoConteudo) => Promise<void>;
  abrirServico: (secao: "calendario-escolar" | "paginas") => Promise<void>;
  abrirSecaoEventos: (secao: SecaoEventosPainel) => Promise<void>;
  abrirMapa: () => Promise<void>;
  abrirMensagens: () => Promise<void>;
  abrirCargos: () => Promise<void>;
  abrirSenhas: (secao: "registro" | "troca") => Promise<void>;
  abrirHistorico: () => Promise<void>;
}) {
  const {
    tipo,
    cargosAbertos,
    secaoSenhas,
    historicoAberto,
    mensagensAbertas,
    mapaAberto,
    secaoEventos,
    secaoServico,
  } = secoes;
  const senhasAbertas = Boolean(secaoSenhas);
  return (
    <aside className="menu-painel">
      {/* identificação do usuário */}
      <div className="usuario-painel">
        <span>GE</span>
        <div>
          <small>Área da gestão</small>
          <strong>{nomeUsuario}</strong>
        </div>
      </div>
      {/* botões das seções */}
      <nav aria-label="Seções do painel">
        {/* eventos legados continuam no backup e na migração, mas novas edições
            usam somente o painel relacional para não criar duas fontes */}
        {tiposConteudoPainel
          .filter((nomeTipo) => nomeTipo !== "eventos" && permiteConteudo(nomeTipo))
          .map((nomeTipo) => {
            const ativo =
              !cargosAbertos &&
              !senhasAbertas &&
              !historicoAberto &&
              !mensagensAbertas &&
              !mapaAberto &&
              !secaoEventos &&
              secaoServico !== "paginas" &&
              (tipo === nomeTipo || (nomeTipo === "membros" && tipo === "chapas"));
            return (
              <button
                type="button"
                className={ativo ? "ativo" : ""}
                aria-current={ativo ? "page" : undefined}
                onClick={() => trocarTipo(nomeTipo)}
                key={nomeTipo}
              >
                {configuracaoPainel[nomeTipo].nome}
              </button>
            );
          })}
        {pode("paginas") && (
          <button
            type="button"
            className={secaoServico === "paginas" ? "ativo" : ""}
            aria-current={secaoServico === "paginas" ? "page" : undefined}
            onClick={() => void abrirServico("paginas")}
          >
            Páginas e módulos
          </button>
        )}
        <span className="grupo-menu-painel">Eventos, reuniões e turmas</span>
        {pode("eventos") && (
          <button
            type="button"
            className={secaoEventos === "eventos-internos" ? "ativo" : ""}
            aria-current={secaoEventos === "eventos-internos" ? "page" : undefined}
            onClick={() => abrirSecaoEventos("eventos-internos")}
          >
            Eventos internos
          </button>
        )}
        {pode("interclasses") && (
          <button
            type="button"
            className={secaoEventos === "interclasses" ? "ativo" : ""}
            aria-current={secaoEventos === "interclasses" ? "page" : undefined}
            onClick={() => abrirSecaoEventos("interclasses")}
          >
            Interclasses e campeonatos
          </button>
        )}
        {pode("reunioes") && (
          <button
            type="button"
            className={secaoEventos === "reunioes" ? "ativo" : ""}
            aria-current={secaoEventos === "reunioes" ? "page" : undefined}
            onClick={() => abrirSecaoEventos("reunioes")}
          >
            Reuniões, atas e presenças
          </button>
        )}
        {pode("representantes") && (
          <button
            type="button"
            className={secaoEventos === "representantes" ? "ativo" : ""}
            aria-current={secaoEventos === "representantes" ? "page" : undefined}
            onClick={() => abrirSecaoEventos("representantes")}
          >
            Representantes
          </button>
        )}
        {pode("turmas") && (
          <button
            type="button"
            className={secaoEventos === "turmas" ? "ativo" : ""}
            aria-current={secaoEventos === "turmas" ? "page" : undefined}
            onClick={() => abrirSecaoEventos("turmas")}
          >
            Turmas
          </button>
        )}
        {pode("mapa") && (
          <button
            type="button"
            className={mapaAberto ? "ativo" : ""}
            aria-current={mapaAberto ? "page" : undefined}
            onClick={abrirMapa}
          >
            Mapa e ensalamento
          </button>
        )}
        {pode("mensagens") && (
          <button
            type="button"
            className={mensagensAbertas ? "ativo" : ""}
            aria-current={mensagensAbertas ? "page" : undefined}
            onClick={abrirMensagens}
          >
            Mensagens recebidas
          </button>
        )}
        {usuario.cargo === "geral" && (
          <>
            <span className="grupo-menu-painel">Administração</span>
            <button
              type="button"
              className={cargosAbertos ? "ativo" : ""}
              aria-current={cargosAbertos ? "page" : undefined}
              onClick={abrirCargos}
            >
              Gerenciamento de cargos
            </button>
            <button
              type="button"
              className={secaoSenhas === "registro" ? "ativo" : ""}
              aria-current={secaoSenhas === "registro" ? "page" : undefined}
              onClick={() => abrirSenhas("registro")}
            >
              Registro de senhas
            </button>
            <button
              type="button"
              className={historicoAberto ? "ativo" : ""}
              aria-current={historicoAberto ? "page" : undefined}
              onClick={abrirHistorico}
            >
              Histórico de acessos
            </button>
          </>
        )}
        {(usuario.cargo === "geral" || usuario.titular) && (
          <>
            {usuario.titular && <span className="grupo-menu-painel">Segurança</span>}
            <button
              type="button"
              className={secaoSenhas === "troca" ? "ativo" : ""}
              aria-current={secaoSenhas === "troca" ? "page" : undefined}
              onClick={() => abrirSenhas("troca")}
            >
              Senha do administrador
            </button>
          </>
        )}
      </nav>
      {/* saída do painel */}
      <form action="/api/logout" method="post">
        <button type="submit" className="sair-painel">
          Sair do painel
        </button>
      </form>
    </aside>
  );
}
