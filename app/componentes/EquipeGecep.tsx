"use client";

// controla a ficha aberta e usa os membros cadastrados no portal
import { useId, useLayoutEffect, useRef, useState } from "react";
import SeletorAno from "./SeletorAno";
import FotoEquipe from "./FotoEquipe";
import BannerChapa from "./BannerChapa";
import { EstadoAnoNovo, EstadoCarregando, EstadoErro } from "./EstadoConsultaPublica";
import { anoAnteriorPublicado, anoDoPortal } from "../conteudo/periodos";
import { anoDoRegistro } from "../conteudo/ciclos";
import { useConteudoPublico } from "../conteudo/useConteudoPublico";
// mostra a vaga e o turno que acompanham cada integrante publicado
import {
  apresentacaoMembro,
  gruposEquipe,
  cargoDaFicha,
  turnoDoCargo,
  turnosEquipe,
  vagasDoCargo,
} from "../lib/equipe";
import { cargosPainel } from "../lib/cargos";
import type { ChapaGecep, MembroGecep } from "../conteudo/tipos";
import { nomesDaGestao } from "../eventos/modelo-publico";
import {
  contatosDoMembro,
  enderecoContatoEquipe,
  tiposContatoEquipe,
  type ContatoEquipe,
} from "../conteudo/contatos-equipe";

type FichaAberta = {
  integrante: MembroGecep;
  contatos: ContatoEquipe[];
  iniciarNosContatos: boolean;
  acionador: HTMLButtonElement;
};

// reúne as pessoas publicadas no ano e segue a ordem dos cargos do estatuto
export default function EquipeGecep({
  membrosIniciais,
  chapasIniciais,
  ultimoAno = null,
}: {
  membrosIniciais: MembroGecep[] | null;
  chapasIniciais: ChapaGecep[] | null;
  ultimoAno?: number | null;
}) {
  const membros = useConteudoPublico("membros", membrosIniciais);
  const dados = membros.dados;
  const [ficha, setFicha] = useState<FichaAberta | null>(null);
  const consultaChapas = useConteudoPublico("chapas", chapasIniciais);
  const chapas = consultaChapas.dados;
  const [ano, setAno] = useState(String(anoDoPortal()));
  const publicados = dados.filter((item) => item.publicado !== false);
  const chapasDoAno = chapas.filter(
    (chapa) => chapa.publicado !== false && (ano === "todos" || chapa.ano === Number(ano)),
  );
  const integrantes = publicados
    .map((item) => {
      const { grupo, titulo, area } = apresentacaoMembro(item);
      const cargo = cargoDaFicha(item);
      return {
        grupo,
        integrante: { ...item, cargoChave: cargo?.chave, cargo: titulo, diretoria: area },
        anoRegistro: anoDoRegistro(item, item.criadoEm),
        ordem: cargo ? cargosPainel.indexOf(cargo) : cargosPainel.length,
      };
    })
    .filter((item) => ano === "todos" || item.anoRegistro === Number(ano))
    .sort(
      (a, b) =>
        b.anoRegistro - a.anoRegistro ||
        a.ordem - b.ordem ||
        (a.integrante.vaga || "").localeCompare(b.integrante.vaga || "") ||
        a.integrante.nome.localeCompare(b.integrante.nome, "pt-BR"),
    );

  // uma falha em qualquer das duas leituras usa o mesmo aviso
  const falhas = [membros, consultaChapas].filter((consulta) => consulta.erro);
  // os outros anos chegam depois da abertura da página
  const aguardandoAno = membros.carregando && ano !== String(anoDoPortal());
  const anosPublicados = [...publicados, ...chapas].map((item) =>
    anoDoRegistro(item, item.criadoEm),
  );
  const anterior =
    ano === String(anoDoPortal()) &&
    !falhas.length &&
    !integrantes.length &&
    !chapasDoAno.length &&
    anoAnteriorPublicado(anosPublicados, ultimoAno);

  return (
    <>
      <SeletorAno
        id="ano-equipe-publica"
        ano={ano}
        datas={anosPublicados.map((valor) => `${valor}-01-01`)}
        alterar={setAno}
      />
      {falhas.length > 0 &&
        (falhas.some((consulta) => consulta.carregando) ? (
          <EstadoCarregando />
        ) : (
          <EstadoErro
            mensagem={falhas[0].erro}
            tentarNovamente={() => falhas.forEach((consulta) => consulta.recarregar())}
          />
        ))}
      {chapasDoAno.map((chapa) => (
        <BannerChapa key={chapa.id} chapa={chapa} ano={Number(chapa.ano)} />
      ))}
      {aguardandoAno && !membros.erro ? (
        <p role="status">Carregando integrantes…</p>
      ) : anterior ? (
        <EstadoAnoNovo
          titulo={`A gestão de ${ano} ainda não foi publicada`}
          botao={`Ver gestão de ${anterior}`}
          escolher={() => setAno(String(anterior))}
          seletor="ano-equipe-publica"
        />
      ) : (
        (!membros.erro || integrantes.length > 0) &&
        gruposEquipe.map((grupo) => {
          const pessoas = integrantes.filter((item) => item.grupo === grupo.chave);
          if ((grupo.chave === "outros" || grupo.chave === "coe") && !pessoas.length) return null;
          return (
            <section
              className="grupo-diretoria-equipe"
              key={grupo.chave}
              aria-labelledby={`equipe-${grupo.chave}`}
            >
              <header className="cabecalho-diretoria-equipe">
                <h3 id={`equipe-${grupo.chave}`}>{grupo.nome}</h3>
                <p>{grupo.descricao}</p>
              </header>
              {pessoas.length ? (
                <div className="grade-equipe">
                  {pessoas.map(({ integrante, anoRegistro }) => (
                    <CartaoIntegrante
                      key={integrante.id ?? `${anoRegistro}-${integrante.nome}-${integrante.cargo}`}
                      integrante={integrante}
                      ano={ano === "todos" ? anoRegistro : undefined}
                      abrir={setFicha}
                    />
                  ))}
                </div>
              ) : (
                <p className="diretoria-sem-integrantes">
                  Nenhum integrante publicado {ano === "todos" ? "nesta diretoria" : `em ${ano}`}.
                </p>
              )}
            </section>
          );
        })
      )}
      {ficha && <FichaIntegrante ficha={ficha} fechar={() => setFicha(null)} />}
    </>
  );
}

// o nome abre a ficha e o atalho leva direto aos contatos
function CartaoIntegrante({
  integrante,
  ano,
  abrir,
}: {
  integrante: MembroGecep;
  ano?: number;
  abrir: (ficha: FichaAberta) => void;
}) {
  const contatos = contatosDoMembro(integrante);
  const { principal, completo } = nomesDaGestao(integrante);
  const detalhe = detalheEquipe(integrante);
  function abrirFicha(acionador: HTMLButtonElement, iniciarNosContatos = false) {
    abrir({ integrante, contatos, iniciarNosContatos, acionador });
  }
  return (
    <article className="cartao-integrante">
      <FotoIntegrante integrante={integrante} />
      <small>{[integrante.diretoria, ano].filter(Boolean).join(" · ")}</small>
      <h4>
        <button
          type="button"
          className="nome-integrante"
          aria-haspopup="dialog"
          onClick={(evento) => abrirFicha(evento.currentTarget)}
        >
          {principal}
        </button>
      </h4>
      {completo && <span>{completo}</span>}
      <strong>{integrante.cargo}</strong>
      {detalhe && <small>{detalhe}</small>}
      {integrante.turma && <b>{integrante.turma}</b>}
      {integrante.biografia && <p>{integrante.biografia}</p>}
      {contatos.length > 0 && (
        <button
          type="button"
          className="contato-integrante"
          aria-haspopup="dialog"
          aria-label={`Contato de ${principal}`}
          onClick={(evento) => abrirFicha(evento.currentTarget, true)}
        >
          Contato ›
        </button>
      )}
    </article>
  );
}

// abre os dados completos da pessoa e pode levar direto aos contatos
function FichaIntegrante({ ficha, fechar }: { ficha: FichaAberta; fechar: () => void }) {
  const { integrante, contatos, iniciarNosContatos, acionador } = ficha;
  const janela = useRef<HTMLDialogElement>(null);
  const primeiroContato = useRef<HTMLAnchorElement>(null);
  const titulo = useId();
  const { principal, completo } = nomesDaGestao(integrante);
  const detalhe = detalheEquipe(integrante);

  // consulta rápida dos links durante o teste da ficha
  // console.table(contatos)

  // abre a ficha e devolve o foco ao nome ou ao botão de contato ao fechar
  useLayoutEffect(() => {
    const elemento = janela.current;
    if (!elemento) return;
    elemento.showModal();
    if (iniciarNosContatos) {
      primeiroContato.current?.focus({ preventScroll: true });
      elemento.scrollTop = elemento.scrollHeight;
    }
    return () => {
      elemento.close();
      acionador.focus({ preventScroll: true });
    };
  }, [acionador, iniciarNosContatos]);

  return (
    <dialog
      ref={janela}
      className="dialogo-integrante"
      aria-labelledby={titulo}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
      onClick={(evento) => {
        if (evento.target !== evento.currentTarget) return;
        const caixa = evento.currentTarget.getBoundingClientRect();
        if (
          evento.clientX < caixa.left ||
          evento.clientX > caixa.right ||
          evento.clientY < caixa.top ||
          evento.clientY > caixa.bottom
        )
          fechar();
      }}
    >
      <header className="topo-ficha-integrante">
        <div>
          <small>{integrante.diretoria}</small>
          <h2 id={titulo}>{principal}</h2>
          {completo && <span>{completo}</span>}
        </div>
        <button
          className="botao-secundario"
          type="button"
          aria-label="Fechar ficha do integrante"
          onClick={fechar}
        >
          Fechar
        </button>
      </header>
      <div className="corpo-ficha-integrante">
        {/* a foto fica em retrato e os dados acompanham ao lado */}
        <div className="retrato-ficha-integrante">
          <FotoIntegrante integrante={integrante} inteira />
        </div>
        <div className="dados-ficha-integrante">
          <small>Cargo</small>
          <strong>{integrante.cargo}</strong>
          {detalhe && <span>{detalhe}</span>}
          {integrante.turma && <span>Turma {integrante.turma}</span>}
        </div>
        {integrante.biografia && (
          <section className="apresentacao-ficha-integrante">
            <h3>Apresentação</h3>
            <p>{integrante.biografia}</p>
          </section>
        )}
        {contatos.length > 0 && (
          <section className="contatos-ficha-integrante">
            <h3>Contatos</h3>
            <ul>
              {contatos.map((contato, indice) => (
                <li key={indice}>
                  <a
                    className="botao-secundario"
                    ref={indice === 0 ? primeiroContato : undefined}
                    href={enderecoContatoEquipe(contato)}
                  >
                    <strong>{tiposContatoEquipe[contato.tipo].nome}</strong>
                    <span>{contato.valor}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </dialog>
  );
}

// usa a foto publicada ou mostra as iniciais no lugar dela
function FotoIntegrante({
  integrante,
  inteira = false,
}: {
  integrante: MembroGecep;
  inteira?: boolean;
}) {
  const [fotoIndisponivel, setFotoIndisponivel] = useState("");
  return integrante.fotoUrl && fotoIndisponivel !== integrante.fotoUrl ? (
    <FotoEquipe
      foto={integrante.fotoUrl}
      descricao={`Foto de ${integrante.nome}`}
      ajuste={integrante.enquadramentoFoto}
      inteira={inteira}
      aoFalhar={() => setFotoIndisponivel(integrante.fotoUrl)}
    />
  ) : (
    <span className="foto-integrante-vazia" aria-hidden="true">
      {iniciais(integrante.nome)}
    </span>
  );
}

// mantém visíveis as vagas duplas e os turnos da equipe
function detalheEquipe(integrante: MembroGecep) {
  const vagas = vagasDoCargo(integrante.cargoChave || "");
  const vaga = vagas.length > 1 ? vagas.find((item) => item.chave === integrante.vaga)?.nome : "";
  const chaveTurno = turnoDoCargo(integrante.cargoChave || "") || integrante.turno;
  const turno = chaveTurno && turnosEquipe.find((item) => item.chave === chaveTurno)?.nome;
  return [vaga, turno].filter(Boolean).join(" · ");
}

// cria as iniciais do nome
function iniciais(nome: string) {
  return nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join("")
    .toUpperCase();
}
