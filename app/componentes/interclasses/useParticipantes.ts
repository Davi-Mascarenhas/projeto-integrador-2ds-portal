import { useState, type FormEvent } from "react";
import { normalizarNomeTurma, padraoTurmaInterclasse } from "../../eventos/interclasse-utilitarios";
import {
  lerDetalheCampeonato,
  type ParticipantePainel as Participante,
} from "../../eventos/respostas-painel";
import { requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarNoPainel, confirmarPublicacao } from "../confirmacao-painel";
import { corpoJson, normalizarBusca, type EstadoEnvio } from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import { participanteVazio } from "./formularios";
import type { CampeonatoAberto } from "./useCampeonatoAberto";

// reúne as turmas salvas, as do cadastro novo e o que ainda está sendo digitado
export function useParticipantes({
  detalhes,
  setDetalhes,
  idEditando,
  campeonatoPublico,
  atualizarDetalhes,
  salvando,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
}: Pick<
  CampeonatoAberto,
  "detalhes" | "setDetalhes" | "idEditando" | "campeonatoPublico" | "atualizarDetalhes"
> &
  Pick<EstadoEnvio, "salvando" | "setSalvando" | "setErro" | "setSucesso" | "setMudou">) {
  const mostrarResultado = useResultadoPublicacao();
  const [participantesLocais, setParticipantesLocais] = useState<Participante[]>([]);
  // mantém as turmas digitadas mesmo quando a pessoa muda de etapa
  const [textoTurmas, setTextoTurmas] = useState("");
  const [novoParticipante, setNovoParticipante] = useState<Participante>(participanteVazio);
  const participantes = idEditando === null ? participantesLocais : (detalhes?.participantes ?? []);
  const turmaPendente = Boolean(
    textoTurmas.trim() ||
    novoParticipante.nome.trim() ||
    novoParticipante.nomeExibicao.trim() ||
    novoParticipante.apelido.trim(),
  );

  function limparDigitadas() {
    setTextoTurmas("");
    setNovoParticipante(participanteVazio);
  }

  async function adicionarParticipante(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (salvando || !novoParticipante.nome.trim()) return;
    if (await adicionarTurmas([novoParticipante])) {
      setNovoParticipante({ ...participanteVazio, posicaoInicial: participantes.length + 2 });
    }
  }

  async function removerParticipante(item: Participante, indice: number) {
    const aviso = `A turma “${item.nomeExibicao || item.nome}” sairá da chave. Jogos já preenchidos poderão precisar de revisão.`;
    const lista = `Participantes de ${detalhes?.item.nome}`;
    const confirmou = campeonatoPublico
      ? await confirmarPublicacao(lista, { detalhe: aviso })
      : await confirmarNoPainel("Remover participante?", aviso, "Remover", "Cancelar");
    if (!confirmou) return;
    if (idEditando === null) {
      setParticipantesLocais((atuais) => atuais.filter((_, i) => i !== indice));
      setMudou(true);
      return;
    }
    if (!item.id) return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({
          entidade: "participantes",
          campeonatoId: idEditando,
          id: item.id,
          dados: { ativo: false },
          confirmar: true,
        }),
        precisa: "arquivado",
      });
      setSucesso("Participante retirado desta edição. O histórico foi preservado.");
      if (campeonatoPublico) mostrarResultado(lista);
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o participante."));
    } finally {
      setSalvando(false);
    }
  }

  async function renomearParticipante(item: Participante, indice: number) {
    const atual = item.nomeExibicao || item.nome;
    const nomeExibicao = window.prompt("Nome que deve aparecer na chave:", atual)?.trim();
    if (!nomeExibicao || nomeExibicao === atual) return;
    if (
      participantes.some(
        (outro, outroIndice) =>
          outroIndice !== indice &&
          normalizarBusca(outro.nomeExibicao || outro.nome) === normalizarBusca(nomeExibicao),
      )
    ) {
      setErro("Já existe outro participante com esse nome de exibição.");
      return;
    }
    if (idEditando === null) {
      setParticipantesLocais((atuais) =>
        atuais.map((registro, i) => (i === indice ? { ...registro, nomeExibicao } : registro)),
      );
      setMudou(true);
      return;
    }
    if (!item.id) return;
    const lista = `Participantes de ${detalhes?.item.nome}`;
    if (
      campeonatoPublico &&
      !(await confirmarPublicacao(lista, {
        detalhe: `O nome exibido passará de “${atual}” para “${nomeExibicao}”.`,
      }))
    )
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({
          entidade: "participantes",
          campeonatoId: idEditando,
          id: item.id,
          dados: { nomeExibicao },
        }),
        precisa: "item",
      });
      setSucesso("Nome de exibição atualizado.");
      if (campeonatoPublico) mostrarResultado(lista);
      await atualizarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível renomear o participante."));
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarTurmas(recebidas: Participante[]): Promise<boolean> {
    if (salvando) return false;
    if (!recebidas.length || recebidas.length + participantes.length > 128) {
      setErro("Informe turmas para adicionar. O limite é 128 por campeonato.");
      return false;
    }
    const ultimaPosicao = Math.max(0, ...participantes.map((item) => item.posicaoInicial));
    const turmas = recebidas.map((item, indice) => ({
      nome: normalizarNomeTurma(item.nome),
      nomeExibicao: item.nomeExibicao.trim(),
      apelido: item.apelido.trim(),
      posicaoInicial: ultimaPosicao + indice + 1,
      ativo: true,
    }));
    if (turmas.some((item) => !padraoTurmaInterclasse.test(item.nome))) {
      setErro("Use a série (6 a 9 ou 1 a 3) seguida de 1 a 3 letras, como 6A, 1J ou 2DS.");
      return false;
    }
    const nomes = turmas.map((item) => normalizarBusca(item.nome));
    const exibidos = turmas.map((item) => normalizarBusca(item.nomeExibicao || item.nome));
    if (
      new Set(nomes).size !== nomes.length ||
      new Set(exibidos).size !== exibidos.length ||
      participantes.some(
        (item) =>
          nomes.includes(normalizarBusca(item.nome)) ||
          exibidos.includes(normalizarBusca(item.nomeExibicao || item.nome)),
      )
    ) {
      setErro("Há turmas repetidas na lista ou já cadastradas. Revise os nomes.");
      return false;
    }
    setErro("");
    setSucesso("");
    const mensagem = `${turmas.length} ${turmas.length === 1 ? "turma adicionada" : "turmas adicionadas"} à lista de participantes.`;
    if (idEditando === null) {
      setParticipantesLocais((atuais) => [...atuais, ...turmas]);
      setMudou(true);
      setSucesso(mensagem);
      return true;
    }
    const lista = `Participantes de ${detalhes?.item.nome}`;
    if (
      campeonatoPublico &&
      !(await confirmarPublicacao(lista, {
        detalhe: `Turmas selecionadas: ${turmas.map((item) => item.nomeExibicao || item.nome).join(", ")}.`,
      }))
    )
      return false;
    setSalvando(true);
    try {
      const completo = await requisitar("/api/interclasses", {
        method: "POST",
        ...corpoJson({ acao: "adicionar_turmas", id: idEditando, turmas }),
        ler: lerDetalheCampeonato,
      });
      setDetalhes(completo);
      setSucesso(`${mensagem} Gere a chave para incluir todas nos confrontos.`);
      if (campeonatoPublico) mostrarResultado(lista);
      return true;
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível adicionar as turmas."));
      return false;
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarLote(nomes: string[]): Promise<boolean> {
    return adicionarTurmas(
      nomes.map((nome) => ({
        nome,
        nomeExibicao: "",
        apelido: "",
        posicaoInicial: 0,
        ativo: true,
      })),
    );
  }

  return {
    participantes,
    participantesLocais,
    setParticipantesLocais,
    turmaPendente,
    textoTurmas,
    setTextoTurmas,
    novoParticipante,
    setNovoParticipante,
    limparDigitadas,
    adicionarParticipante,
    removerParticipante,
    renomearParticipante,
    adicionarLote,
  };
}
