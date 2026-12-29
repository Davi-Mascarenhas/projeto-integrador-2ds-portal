"use client";

import { useEffect, useRef, useState } from "react";
import { configuracaoPainel } from "../conteudo/campos-painel";
import { tiposComAno } from "../conteudo/ciclos";
import { formatarInstante } from "../conteudo/periodos";
import { tiposConteudoRemoviveis, type TipoConteudo } from "../conteudo/tipos";
import {
  cargoComPermissoes,
  podeAcessar,
  recursoConteudo,
  type RecursoPainel,
} from "../lib/cargos";
import { enviando } from "../lib/envios";
import type { UsuarioPainel } from "../lib/sessao";
import AprovacaoSenha, { PainelDoTitular } from "./AprovacaoSenha";
import ArquivoMovimentos from "./ArquivoMovimentos";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import NoticiasPainel from "./NoticiasPainel";
import { useAvisoMudancas } from "./painel-eventos-comum";
import DescarteNoticia from "./painel/DescarteNoticia";
import FormularioRegistro from "./painel/FormularioRegistro";
import MenuPainel from "./painel/MenuPainel";
import PeriodoRegistros from "./painel/PeriodoRegistros";
import { useFormularioRegistro } from "./painel/useFormularioRegistro";
import { useNavegacaoPainel } from "./painel/useNavegacaoPainel";
import { useRegistrosPainel } from "./painel/useRegistrosPainel";
import { useSecoesPainel } from "./painel/useSecoesPainel";
import PainelCalendarioEscolar from "./PainelCalendarioEscolar";
import PainelCargos from "./PainelCargos";
import PainelConsulta from "./PainelConsulta";
import PainelDocumentos from "./PainelDocumentos";
import PainelEventosInternos from "./PainelEventosInternos";
import PainelHistoricoAcessos from "./PainelHistoricoAcessos";
import PainelInterclasses from "./PainelInterclasses";
import PainelMapaColegio from "./PainelMapaColegio";
import PainelMensagens from "./PainelMensagens";
import PainelModulos from "./PainelModulos";
import PainelRepresentantes from "./PainelRepresentantes";
import PainelReunioes from "./PainelReunioes";
import PainelSenhas from "./PainelSenhas";
import PainelTurmas from "./PainelTurmas";
import SessaoEncerrada from "./SessaoEncerrada";
import { useSaidaPainel } from "./useSaidaPainel";

// mostra a área administrativa
export default function PainelAdministrativo({ usuario }: { usuario: UsuarioPainel }) {
  const cargo = cargoComPermissoes(usuario.cargo, usuario.permissoes)!;
  const nomeUsuario = `${usuario.nome} · ${cargo.nome}`;
  const pode = (recurso: RecursoPainel, escrita = false) =>
    podeAcessar(usuario.cargo, recurso, escrita, usuario.permissoes);
  const permiteConteudo = (item: TipoConteudo) =>
    item === "documentos"
      ? ["documentos", "arquivos", "oficiais"].some((recurso) => pode(recurso as RecursoPainel))
      : pode(recursoConteudo(item));
  const secoes = useSecoesPainel({ titular: usuario.titular, pode, permiteConteudo });
  const {
    tipo,
    abaDocumentos,
    setAbaDocumentos,
    cargosAbertos,
    secaoServico,
    setSecaoServico,
    secaoSenhas,
    historicoAberto,
    mensagensAbertas,
    mapaAberto,
    secaoEventos,
  } = secoes;
  const senhasAbertas = Boolean(secaoSenhas);
  const conteudoPainel = useRef<HTMLDivElement>(null);
  const [arquivoMovimentos, setArquivoMovimentos] = useState(false);
  // guarda a mensagem de erro
  const [erro, setErro] = useErro();
  // controla o salvamento
  const [salvando, setSalvando] = useState(false);
  // reúne o estado não salvo do editor legado e do painel especializado aberto
  const [conteudoSujo, setConteudoSujo] = useState(false);
  const [painelFilhoSujo, setPainelFilhoSujo] = useState(false);

  const estadoSujo = conteudoSujo || painelFilhoSujo;
  useAvisoMudancas(estadoSujo);

  // mantém a janela aberta enquanto o envio não termina
  useEffect(() => {
    function segurarEsc(evento: KeyboardEvent) {
      if (evento.key !== "Escape" || !enviando()) return;
      // os avisos abertos por cima continuam fechando
      const alvo = evento.target instanceof Element ? evento.target : null;
      if (!alvo?.closest("[data-confirmacao], .dialogo-sessao")) evento.preventDefault();
    }
    document.addEventListener("keydown", segurarEsc, true);
    return () => document.removeEventListener("keydown", segurarEsc, true);
  }, []);

  // escolhe a configuração da seção
  const configuracao = configuracaoPainel[tipo];
  const registros = useRegistrosPainel({ usuario, secoes, salvando, setErro });
  const {
    itensDoPeriodo,
    carregando,
    erroLista,
    acaoLista,
    avisoAcao,
    setAvisoAcao,
    anoAtual,
    arquivoConteudo,
    equipeAberta,
  } = registros;
  const { formulario, ...registro } = useFormularioRegistro({
    tipo,
    cargo: usuario.cargo,
    salvando,
    setSalvando,
    setErro,
    conteudoSujo,
    setConteudoSujo,
    setItens: registros.setItens,
    setAnoConteudo: registros.setAnoConteudo,
    setArquivoConteudo: registros.setArquivoConteudo,
  });
  const navegacao = useNavegacaoPainel({
    secoes,
    conteudoPainel,
    salvando,
    estadoSujo,
    setErro,
    setConteudoSujo,
    setPainelFilhoSujo,
    arquivoMovimentos,
    setArquivoMovimentos,
    setCarregando: registros.setCarregando,
    setErroLista: registros.setErroLista,
    setAvisoAcao,
    setAnoConteudo: registros.setAnoConteudo,
    setArquivoConteudo: registros.setArquivoConteudo,
    setFormulario: registro.setFormulario,
    setIdEditando: registro.setIdEditando,
    setSenhaProximaGestao: registro.setSenhaProximaGestao,
  });
  const { trocarTipo, abrirServico, abrirSenhas, prepararTroca } = navegacao;

  // confirma a saída antes de trocar de página ou voltar pelo navegador
  useSaidaPainel(estadoSujo);

  const recursoAtual: RecursoPainel =
    secaoServico === "paginas"
      ? "paginas"
      : secaoServico === "calendario-escolar"
        ? "calendario"
        : mapaAberto
          ? "mapa"
          : mensagensAbertas
            ? "mensagens"
            : secaoEventos === "eventos-internos"
              ? "eventos"
              : secaoEventos ||
                (tipo === "documentos"
                  ? abaDocumentos === "arquivos"
                    ? "arquivos"
                    : abaDocumentos === "normas"
                      ? "oficiais"
                      : "documentos"
                  : recursoConteudo(tipo));
  const nomeSecaoAtual =
    secaoServico === "paginas"
      ? "Páginas e módulos"
      : secaoServico === "calendario-escolar"
        ? "Calendário escolar"
        : mapaAberto
          ? "Mapa e ensalamento"
          : mensagensAbertas
            ? "Mensagens recebidas"
            : secaoEventos === "eventos-internos"
              ? "Eventos internos"
              : secaoEventos === "interclasses"
                ? "Interclasses e campeonatos"
                : secaoEventos === "reunioes"
                  ? "Reuniões, atas e presenças"
                  : secaoEventos === "representantes"
                    ? "Representantes"
                    : secaoEventos === "turmas"
                      ? "Turmas"
                      : configuracao.nome;
  const somenteConsulta = !pode(recursoAtual, true);
  const abasEquipe = (
    <nav className="abas-periodo-painel abas-equipe-painel" aria-label="Cadastros da equipe">
      <button
        className="pev-botao"
        type="button"
        aria-pressed={tipo === "membros"}
        onClick={() => void trocarTipo("membros", false)}
      >
        Integrantes
      </button>
      <button
        className="pev-botao"
        type="button"
        aria-pressed={tipo === "chapas"}
        onClick={() => void trocarTipo("chapas", false)}
      >
        Chapa eleita
      </button>
    </nav>
  );
  return (
    <div className="painel-administrativo">
      <SessaoEncerrada />
      {!senhasAbertas && (usuario.titular || usuario.cargo === "geral") && (
        <AprovacaoSenha provisoria={usuario.provisoria} aoAbrir={() => abrirSenhas("troca")} />
      )}
      {/* menu lateral do painel */}
      <MenuPainel
        usuario={usuario}
        nomeUsuario={nomeUsuario}
        pode={pode}
        permiteConteudo={permiteConteudo}
        secoes={secoes}
        trocarTipo={trocarTipo}
        abrirServico={abrirServico}
        abrirSecaoEventos={navegacao.abrirSecaoEventos}
        abrirMapa={navegacao.abrirMapa}
        abrirMensagens={navegacao.abrirMensagens}
        abrirCargos={navegacao.abrirCargos}
        abrirSenhas={abrirSenhas}
        abrirHistorico={navegacao.abrirHistorico}
      />
      <DescarteNoticia
        aberto={registro.cancelarNoticia}
        continuar={() => registro.setCancelarNoticia(false)}
        descartar={registro.descartarNoticia}
      />
      {/* conteúdo da seção escolhida */}
      <div ref={conteudoPainel} className="conteudo-painel">
        {/* região fixa para falhas de arquivar/excluir que chegam depois de trocar de seção */}
        <div role="alert" aria-atomic="true">
          {avisoAcao && (
            <div className="erro-painel erro-lista">
              <span>{avisoAcao.texto}</span>
              <button type="button" onClick={() => setAvisoAcao(null)}>
                Fechar aviso
              </button>
            </div>
          )}
        </div>
        {!usuario.provisoria &&
          !cargosAbertos &&
          !historicoAberto &&
          !senhasAbertas &&
          !secaoEventos &&
          !mapaAberto &&
          !mensagensAbertas &&
          tipo === "agenda" &&
          secaoServico !== "paginas" && (
            <div className="abas-documentos" role="group" aria-label="Áreas do calendário">
              <button
                type="button"
                aria-pressed={!secaoServico}
                onClick={() => void trocarTipo("agenda", false)}
              >
                Agenda do GECEP
              </button>
              <button
                type="button"
                aria-pressed={secaoServico === "calendario-escolar"}
                onClick={() => void abrirServico("calendario-escolar", false)}
              >
                Calendário escolar e faltas
              </button>
            </div>
          )}
        {/* painel do mapa ou das mensagens */}
        {!usuario.provisoria &&
          !cargosAbertos &&
          !historicoAberto &&
          !senhasAbertas &&
          !secaoEventos &&
          !mapaAberto &&
          !mensagensAbertas &&
          tipo === "documentos" && (
            <div className="abas-documentos" role="group" aria-label="Áreas de documentos">
              {(
                [
                  ["arquivos", "Arquivos"],
                  ["normas", "Estatuto e Regimento"],
                  ["publicacoes", "Publicações"],
                ] as const
              )
                .filter(([aba]) =>
                  pode(
                    aba === "arquivos" ? "arquivos" : aba === "normas" ? "oficiais" : "documentos",
                  ),
                )
                .map(([aba, nome]) => (
                  <button
                    type="button"
                    key={aba}
                    aria-pressed={abaDocumentos === aba}
                    onClick={async () => {
                      if (!(await prepararTroca())) return;
                      registro.setFormulario(null);
                      setAbaDocumentos(aba);
                    }}
                  >
                    {nome}
                  </button>
                ))}
            </div>
          )}
        {cargosAbertos ? (
          <PainelCargos aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : historicoAberto ? (
          <PainelHistoricoAcessos />
        ) : senhasAbertas && usuario.titular ? (
          <PainelDoTitular provisoria={usuario.provisoria} />
        ) : usuario.provisoria ? (
          <section className="consulta-painel">
            <header className="topo-painel">
              <div>
                <span className="rotulo-secao">PRIMEIRO ACESSO</span>
                <h1>{nomeSecaoAtual}</h1>
                <p>Conclua o primeiro acesso para continuar.</p>
              </div>
            </header>
            <div className="pedido-senha">
              <p>
                Substitua a senha provisória por uma senha pessoal antes de usar esta seção do
                painel.
              </p>
              <button
                type="button"
                className="botao-primario"
                onClick={() => void abrirSenhas("troca")}
              >
                Definir senha pessoal
              </button>
            </div>
          </section>
        ) : senhasAbertas && usuario.cargo === "geral" ? (
          <PainelSenhas
            key={secaoSenhas}
            aoMudarEstadoSujo={setPainelFilhoSujo}
            trocaGeral={secaoSenhas === "troca"}
            abrirSenhas={abrirSenhas}
          />
        ) : !pode(recursoAtual) ? (
          <section className="consulta-painel">
            <h1>Nenhum menu disponível</h1>
            <p>Solicite à administração a liberação dos menus necessários para seu cargo.</p>
          </section>
        ) : secaoServico === "paginas" ? (
          <PainelModulos aoMudarEstadoSujo={setPainelFilhoSujo} somenteConsulta={somenteConsulta} />
        ) : secaoServico === "calendario-escolar" ? (
          <PainelCalendarioEscolar
            aoMudarEstadoSujo={setPainelFilhoSujo}
            somenteConsulta={somenteConsulta}
            aoPublicar={() => {
              setSecaoServico(null);
              setPainelFilhoSujo(false);
              registros.setCarregando(true);
            }}
          />
        ) : mensagensAbertas ? (
          <PainelMensagens somenteConsulta={somenteConsulta} />
        ) : somenteConsulta ? (
          <>
            {equipeAberta && abasEquipe}
            <PainelConsulta
              key={recursoAtual + tipo}
              recurso={recursoAtual}
              publicos={cargo.publicos}
              tipoEquipe={tipo === "chapas" ? "chapas" : "membros"}
            />
          </>
        ) : secaoEventos === "eventos-internos" ? (
          <PainelEventosInternos cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "interclasses" ? (
          <PainelInterclasses aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "reunioes" ? (
          <PainelReunioes cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "representantes" ? (
          <PainelRepresentantes cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : secaoEventos === "turmas" ? (
          <PainelTurmas cargo={usuario.cargo} aoMudarEstadoSujo={setPainelFilhoSujo} />
        ) : mapaAberto ? (
          <PainelMapaColegio
            aoMudarEstadoSujo={setPainelFilhoSujo}
            podeVincularTurma={pode("turmas", true)}
          />
        ) : tipo === "movimentos" && arquivoMovimentos ? (
          <ArquivoMovimentos voltar={() => setArquivoMovimentos(false)} />
        ) : (
          <>
            {equipeAberta && abasEquipe}
            {/* título e botão de novo registro */}
            <header className="topo-painel">
              <div>
                <span className="rotulo-secao">PAINEL DE CONTEÚDO</span>
                <h1>{configuracao.nome}</h1>
                <p>{configuracao.descricao}</p>
              </div>
              {!formulario && (tipo !== "documentos" || abaDocumentos === "publicacoes") && (
                <div className="acoes-topo-servicos">
                  {tipo === "noticias" && pode("calendario", true) && (
                    <button
                      className="botao-secundario"
                      type="button"
                      onClick={() => void trocarTipo("agenda")}
                    >
                      Publicar no calendário
                    </button>
                  )}
                  {tipo === "movimentos" && (
                    <button
                      className="botao-primario botao-historico-financeiro"
                      type="button"
                      onClick={() => setArquivoMovimentos(true)}
                    >
                      Ver registros de anos anteriores
                    </button>
                  )}
                  <button className="botao-primario" type="button" onClick={registro.novoRegistro}>
                    {tipo === "movimentos"
                      ? "+ Nova movimentação"
                      : tipo === "chapas"
                        ? "+ Nova chapa"
                        : `+ Novo ${configuracao.singular}`}
                  </button>
                </div>
              )}
            </header>

            {/* aviso de erro */}
            <AvisoErro texto={erro} />
            {!formulario && (tipo !== "documentos" || abaDocumentos === "publicacoes") && (
              <AvisoLista
                texto={erroLista}
                ocupado={carregando}
                tentarNovamente={registros.tentarNovamente}
              />
            )}

            {!formulario && tiposComAno.includes(tipo) && (
              <PeriodoRegistros tipo={tipo} registros={registros} />
            )}
            {!formulario && tipo === "movimentos" && (
              <p className="exercicio-financeiro">
                Exercício de <strong>{anoAtual}</strong>
              </p>
            )}

            {/* separa os arquivos privados das versões oficiais e das publicações */}

            {/* formulário ou lista de registros */}
            {tipo === "documentos" && abaDocumentos !== "publicacoes" ? (
              <PainelDocumentos
                key={abaDocumentos}
                aba={abaDocumentos}
                aoMudarEstadoSujo={setPainelFilhoSujo}
              />
            ) : formulario ? (
              <FormularioRegistro
                tipo={tipo}
                cargo={usuario.cargo}
                equipeAberta={equipeAberta}
                anoAtual={anoAtual}
                formulario={formulario}
                registro={registro}
                salvando={salvando}
                setSalvando={setSalvando}
                setConteudoSujo={setConteudoSujo}
              />
            ) : tipo === "noticias" ? (
              <NoticiasPainel
                editar={registro.editarRegistro}
                atualizacao={registro.revisaoNoticias}
              />
            ) : (
              <div className="lista-painel">
                {/* estados da lista */}
                {carregando && <p>Carregando registros...</p>}
                {!carregando && !erroLista && !itensDoPeriodo.length && (
                  <div className="vazio-painel">
                    <strong>Nenhum registro</strong>
                    <p>
                      {tiposComAno.includes(tipo) && arquivoConteudo
                        ? "Não há registros neste período."
                        : "Use o botão acima para adicionar o primeiro item."}
                    </p>
                  </div>
                )}
                {/* registros da seção */}
                {itensDoPeriodo
                  .filter((item) => !(tipo === "documentos" && "documentoOficial" in item.dados))
                  .map((item) => (
                    <article key={item.id}>
                      <span className={item.publicado ? "estado-publicado" : "estado-rascunho"}>
                        {item.arquivadoAno
                          ? `Arquivo · ${item.ano}`
                          : item.publicado
                            ? item.agendado
                              ? `Próxima gestão · ${item.ano}`
                              : "Publicado"
                            : item.jaPublicado
                              ? "Arquivado"
                              : "Rascunho"}
                      </span>
                      <div>
                        <h2>{item.titulo}</h2>
                        <p>Atualizado em {formatarInstante(item.atualizadoEm ?? "") || "agora"}</p>
                      </div>
                      <div className="acoes-item-painel">
                        <button
                          type="button"
                          disabled={salvando || Boolean(acaoLista)}
                          onClick={() => registro.editarRegistro(item)}
                        >
                          Editar
                        </button>
                        {item.publicado && (
                          <button
                            type="button"
                            disabled={salvando || Boolean(acaoLista)}
                            onClick={() => void registros.arquivar(item)}
                          >
                            {acaoLista?.id === item.id && !acaoLista.excluir
                              ? "Arquivando…"
                              : "Arquivar"}
                          </button>
                        )}
                        {((!item.jaPublicado && !item.publicado) ||
                          tiposConteudoRemoviveis.includes(item.tipo)) && (
                          <button
                            type="button"
                            disabled={salvando || Boolean(acaoLista)}
                            onClick={() => void registros.excluir(item)}
                          >
                            {acaoLista?.id === item.id && acaoLista.excluir
                              ? "Excluindo…"
                              : item.jaPublicado || item.publicado
                                ? "Excluir"
                                : "Excluir rascunho"}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
