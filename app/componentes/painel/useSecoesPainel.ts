import { useState } from "react";
import { tiposConteudoPainel } from "../../conteudo/campos-painel";
import type { TipoConteudo } from "../../conteudo/tipos";
import type { RecursoPainel } from "../../lib/cargos";

// identifica as novas áreas administrativas especializadas
export type SecaoEventosPainel =
  "eventos-internos" | "interclasses" | "reunioes" | "representantes" | "turmas";

// guarda qual seção está aberta e começa pela primeira que o cargo pode ver
export function useSecoesPainel({
  titular,
  pode,
  permiteConteudo,
}: {
  titular: boolean;
  pode: (recurso: RecursoPainel) => boolean;
  permiteConteudo: (tipo: TipoConteudo) => boolean;
}) {
  const [cargosAbertos, setCargosAbertos] = useState(false);
  const primeiroTipo = tiposConteudoPainel.find(
    (item) => item !== "eventos" && permiteConteudo(item),
  );
  const [secaoServico, setSecaoServico] = useState<"calendario-escolar" | "paginas" | null>(
    !primeiroTipo && pode("paginas") ? "paginas" : null,
  );
  const primeiraSecao =
    !primeiroTipo && !pode("paginas")
      ? (
          [
            ["eventos", "eventos-internos"],
            ["interclasses", "interclasses"],
            ["reunioes", "reunioes"],
            ["representantes", "representantes"],
            ["turmas", "turmas"],
          ] as const
        ).find(([recurso]) => pode(recurso))?.[1]
      : undefined;
  const [secaoSenhas, setSecaoSenhas] = useState<"registro" | "troca" | null>(
    !primeiroTipo &&
      !pode("paginas") &&
      !primeiraSecao &&
      !pode("mapa") &&
      !pode("mensagens") &&
      titular
      ? "troca"
      : null,
  );
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [tipo, setTipo] = useState<TipoConteudo>(primeiroTipo || "noticias");
  const [abaDocumentos, setAbaDocumentos] = useState<"arquivos" | "normas" | "publicacoes">(
    pode("arquivos") ? "arquivos" : pode("oficiais") ? "normas" : "publicacoes",
  );
  // controla a seção de mensagens
  const [mensagensAbertas, setMensagensAbertas] = useState(
    !primeiroTipo && !pode("paginas") && !primeiraSecao && !pode("mapa") && pode("mensagens"),
  );
  // controla a seção do mapa
  const [mapaAberto, setMapaAberto] = useState(
    !primeiroTipo && !pode("paginas") && !primeiraSecao && pode("mapa"),
  );
  // controla as áreas especializadas de eventos e representação
  const [secaoEventos, setSecaoEventos] = useState<SecaoEventosPainel | null>(
    primeiraSecao || null,
  );

  // identifica a seção atual para saber quando uma ação da lista terminou após trocar de seção
  const secaoAtual = cargosAbertos
    ? "cargos"
    : historicoAberto
      ? "historico"
      : secaoSenhas
        ? `senhas:${secaoSenhas}`
        : secaoServico
          ? `servico:${secaoServico}`
          : mapaAberto
            ? "mapa"
            : mensagensAbertas
              ? "mensagens"
              : secaoEventos
                ? `eventos:${secaoEventos}`
                : tipo === "documentos"
                  ? `documentos:${abaDocumentos}`
                  : `conteudo:${tipo}`;

  return {
    secaoAtual,
    tipo,
    setTipo,
    abaDocumentos,
    setAbaDocumentos,
    cargosAbertos,
    setCargosAbertos,
    secaoServico,
    setSecaoServico,
    secaoSenhas,
    setSecaoSenhas,
    historicoAberto,
    setHistoricoAberto,
    mensagensAbertas,
    setMensagensAbertas,
    mapaAberto,
    setMapaAberto,
    secaoEventos,
    setSecaoEventos,
  };
}

export type SecoesPainel = ReturnType<typeof useSecoesPainel>;
