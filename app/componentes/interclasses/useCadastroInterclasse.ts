import { useState } from "react";
import {
  lerCampeonatoSalvo,
  type CampeonatoPainel as Campeonato,
} from "../../eventos/respostas-painel";
import { ErroRequisicao, requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarNoPainel, confirmarPublicacao } from "../confirmacao-painel";
import {
  corpoJson,
  criarSlug,
  enviarArquivoPainel,
  houveConflito,
  type EstadoEnvio,
  type Identificador,
} from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import type { FormularioCampeonato } from "./formularios";
import { carregarDetalhes, type CampeonatoAberto } from "./useCampeonatoAberto";
import type { useParticipantes } from "./useParticipantes";

// salva, publica, arquiva e encerra o campeonato
export function useCadastroInterclasse({
  formulario,
  setFormulario,
  detalhes,
  setDetalhes,
  idEditando,
  setIdEditando,
  campeonatoPublico,
  atualizarDetalhes,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
  mudou,
  participantes,
  participantesLocais,
  turmaPendente,
  setEnviando,
  setEtapa,
  carregar,
  voltarVisaoGeral,
}: Pick<
  CampeonatoAberto,
  | "formulario"
  | "setFormulario"
  | "detalhes"
  | "setDetalhes"
  | "idEditando"
  | "setIdEditando"
  | "campeonatoPublico"
  | "atualizarDetalhes"
> &
  Pick<EstadoEnvio, "setSalvando" | "setErro" | "setSucesso" | "setMudou"> &
  Pick<
    ReturnType<typeof useParticipantes>,
    "participantes" | "participantesLocais" | "turmaPendente"
  > & {
    mudou: boolean;
    setEnviando: (valor: "capa" | "") => void;
    setEtapa: (etapa: number) => void;
    carregar: () => Promise<void>;
    voltarVisaoGeral: () => void;
  }) {
  const mostrarResultado = useResultadoPublicacao();
  const [campeaoSelecionado, setCampeaoSelecionado] = useState("");

  function mudar<K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) {
    setFormulario((atual) => (atual ? { ...atual, [chave]: valor } : atual));
    setMudou(true);
    setSucesso("");
  }

  async function enviarCapa(arquivo?: File) {
    if (!arquivo || !formulario) return;
    if (
      formulario.imagemCapaUrl &&
      !(await confirmarNoPainel(
        "Substituir a imagem de capa?",
        "A capa será trocada ao salvar o campeonato.",
        "Substituir",
        "Cancelar",
      ))
    )
      return;
    setEnviando("capa");
    setErro("");
    setSucesso("");
    try {
      const resultado = await enviarArquivoPainel(arquivo, "privada");
      mudar("imagemCapaUrl", resultado.url);
      setSucesso("Imagem enviada como privada. Salve o campeonato para associá-la ao registro.");
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar a imagem de capa."));
    } finally {
      setEnviando("");
    }
  }

  async function salvarCampeonato(
    publicar = false,
    gerandoChave = false,
    publicacao?: boolean,
  ): Promise<Identificador | null> {
    if (!formulario) return null;
    if (turmaPendente) {
      setErro(
        "Há turmas digitadas que ainda não foram adicionadas. Adicione as turmas ou limpe esses campos antes de salvar.",
      );
      setEtapa(1);
      return null;
    }
    if (!formulario.nome.trim() || !formulario.modalidade.trim()) {
      setErro("Informe o nome e a modalidade antes de salvar.");
      setEtapa(0);
      return null;
    }
    if (publicar && formulario.chavePublicada && !detalhes?.partidas.length) {
      setErro("Gere a chave antes de publicar os confrontos.");
      setEtapa(1);
      return null;
    }
    if (participantes.some((item) => !item.nome.trim())) {
      setErro("Revise os participantes sem nome.");
      setEtapa(1);
      return null;
    }
    const atualizaCadastroPublico = gerandoChave && campeonatoPublico && mudou;
    if ((publicar || atualizaCadastroPublico) && !(await confirmarPublicacao(formulario.nome)))
      return null;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      const dados = {
        ...formulario,
        chavePublicada: gerandoChave
          ? (detalhes?.item.chavePublicada ?? false)
          : formulario.chavePublicada,
        slug: formulario.slug || criarSlug(formulario.nome),
        publicado: publicacao ?? (publicar ? true : (detalhes?.item.publicado ?? false)),
        ...(publicar ? { ativo: true } : {}),
        participantes:
          idEditando === null
            ? participantesLocais.map(({ id: _id, ...item }) => {
                void _id;
                return item;
              })
            : undefined,
      };
      const item = await requisitar("/api/interclasses", {
        method: idEditando === null ? "POST" : "PUT",
        ...corpoJson(idEditando === null ? { dados } : { id: idEditando, dados }),
        ler: lerCampeonatoSalvo,
      });
      if (publicar && !item.publicado)
        throw new ErroRequisicao(
          "O servidor não confirmou a gravação do campeonato.",
          0,
          "resposta",
        );
      const novoId = item.id;
      setMudou(false);
      setSucesso(
        dados.publicado
          ? "Campeonato salvo e publicado com sucesso."
          : "Rascunho do campeonato salvo.",
      );
      // ao concluir a edição basta recarregar a lista que vai aparecer
      if (publicacao !== undefined) {
        void carregar();
        return novoId;
      }
      if (atualizaCadastroPublico && item.publicado)
        mostrarResultado({
          titulo: "Campeonato atualizado",
          mensagem:
            "Os dados do campeonato já estão no portal. Confira a nova chave antes de publicá-la.",
        });
      await carregar();
      if (idEditando === null) {
        const completo = await carregarDetalhes(novoId).catch(() => null);
        if (!completo) {
          // sai do editor para o mesmo campeonato não ser criado de novo
          voltarVisaoGeral();
          setSucesso("");
          setErro(
            "O campeonato foi salvo, mas não foi possível abrir a próxima etapa. Abra o cadastro pela lista para continuar.",
          );
          return null;
        }
        setIdEditando(novoId);
        setDetalhes(completo);
        const {
          id: _id,
          campeaoNome: _campeao,
          atualizadoEm: _atualizado,
          ...salvo
        } = completo.item;
        void _id;
        void _campeao;
        void _atualizado;
        setFormulario(salvo);
      } else if (idEditando !== null) {
        await atualizarDetalhes();
        setFormulario((atual) => (atual ? { ...atual, publicado: dados.publicado } : atual));
      }
      return novoId;
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar o campeonato."));
      return null;
    } finally {
      setSalvando(false);
    }
  }

  // confirma a gravação e devolve a pessoa para a lista
  async function salvarEVoltar(publicar: boolean) {
    const jaPublicado = Boolean(detalhes?.item.jaPublicado || detalhes?.item.publicado);
    if (
      !publicar &&
      detalhes?.item.publicado &&
      !(await confirmarNoPainel(
        "Tirar do público?",
        "A edição ficará guardada no painel com seus jogos e resultados.",
        "Tirar do público",
        "Cancelar",
      ))
    )
      return;
    if ((await salvarCampeonato(publicar, false, publicar)) === null) return;
    voltarVisaoGeral();
    setSucesso("");
    mostrarResultado({
      tipo: publicar ? "publicado" : jaPublicado ? "atualizado" : "rascunho",
      titulo: publicar
        ? "Interclasse publicado!"
        : jaPublicado
          ? "Alterações salvas"
          : "Rascunho salvo!",
      mensagem: publicar
        ? "O interclasse está disponível no portal."
        : jaPublicado
          ? "A edição está fora do público e continua disponível no painel."
          : "Você pode continuar a edição quando quiser.",
    });
  }

  // mantém o histórico de edições que já foram publicadas
  async function removerEdicao(item: Campeonato) {
    const arquivar = item.jaPublicado || item.publicado;
    const acao = arquivar ? "arquivar" : "excluir";
    const botao = arquivar ? "Arquivar" : "Excluir rascunho";
    const mensagem = arquivar
      ? "Jogos, participantes e resultados estarão disponíveis no painel."
      : "A exclusão do rascunho é definitiva.";
    if (!(await confirmarNoPainel(`${botao}?`, `“${item.nome}”. ${mensagem}`, botao, "Cancelar")))
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar(`/api/interclasses?id=${encodeURIComponent(String(item.id))}&acao=${acao}`, {
        method: "DELETE",
        precisa: acao === "excluir" ? "excluido" : "arquivado",
      });
      setSucesso(arquivar ? "Campeonato arquivado." : "Rascunho excluído.");
      await carregar();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível remover o campeonato."));
    } finally {
      setSalvando(false);
    }
  }

  async function definirCampeao() {
    if (idEditando === null || !campeaoSelecionado) {
      setErro("Escolha o campeão antes de encerrar o campeonato.");
      return;
    }
    const nome =
      participantes.find((item) => String(item.id) === campeaoSelecionado)?.nomeExibicao ||
      participantes.find((item) => String(item.id) === campeaoSelecionado)?.nome ||
      "participante escolhido";
    const aviso = `“${nome}” será registrado como campeão e o campeonato será encerrado.`;
    const titulo = `Resultado de ${detalhes?.item.nome}`;
    const confirmou = campeonatoPublico
      ? await confirmarPublicacao(titulo, { detalhe: aviso })
      : await confirmarNoPainel("Encerrar campeonato?", aviso, "Registrar campeão", "Cancelar");
    if (!confirmou) return;
    setSalvando(true);
    setErro("");
    const enviar = (confirmarDiferente: boolean) =>
      requisitar("/api/interclasses", {
        method: "PUT",
        ...corpoJson({
          acao: "definir_campeao",
          id: idEditando,
          participanteId: Number(campeaoSelecionado),
          ...(confirmarDiferente ? { confirmarDiferente } : {}),
        }),
        precisa: "item",
      });
    try {
      try {
        await enviar(false);
      } catch (falha) {
        if (!(falha instanceof ErroRequisicao) || falha.status !== 409 || houveConflito(falha))
          throw falha;
        const seguir = await confirmarNoPainel(
          "Campeão diferente do vencedor da final",
          falha.message,
          "Registrar mesmo assim",
          "Voltar",
        );
        if (!seguir) return;
        await enviar(true);
      }
      setSucesso("Campeão registrado e campeonato encerrado.");
      setFormulario((atual) => (atual ? { ...atual, situacao: "encerrado" } : atual));
      await atualizarDetalhes();
      await carregar();
      if (campeonatoPublico) {
        voltarVisaoGeral();
        mostrarResultado(titulo);
      }
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível encerrar o campeonato."));
    } finally {
      setSalvando(false);
    }
  }

  return {
    mudar,
    enviarCapa,
    salvarCampeonato,
    salvarEVoltar,
    removerEdicao,
    campeaoSelecionado,
    setCampeaoSelecionado,
    definirCampeao,
  };
}
