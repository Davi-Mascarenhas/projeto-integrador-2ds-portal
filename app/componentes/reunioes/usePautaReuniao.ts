import { useState, type FormEvent } from "react";
import type { ItemReuniaoPainel as ItemReuniao } from "../../eventos/respostas-painel";
import { requisitar, textoDoErro } from "../../lib/requisicao";
import { confirmarPublicacao } from "../confirmacao-painel";
import { confirmarSaida, corpoJson } from "../painel-eventos-comum";
import { useResultadoPublicacao } from "../ResultadoPublicacao";
import type { EdicaoComplemento } from "./formularios";

// cuida das tarefas, decisões e encaminhamentos da pauta
export function usePautaReuniao({
  idEditando,
  detalhes,
  recarregarDetalhes,
  mudou,
  setSalvando,
  setErro,
  setSucesso,
  setMudou,
}: EdicaoComplemento & { mudou: boolean }) {
  const mostrarResultado = useResultadoPublicacao();
  const [itemReuniao, setItemReuniao] = useState<ItemReuniao | null>(null);

  async function definirItemReuniao(valor: ItemReuniao | null) {
    if (valor === null && itemReuniao && mudou && !(await confirmarSaida(true))) return;
    setItemReuniao(valor);
    setMudou(Boolean(valor && itemReuniao));
  }

  async function salvarItemReuniao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!itemReuniao || !idEditando) return;
    if (!itemReuniao.titulo.trim() && !itemReuniao.conteudo.trim()) {
      setErro("Informe o título ou o conteúdo do item.");
      return;
    }
    const vaiPublicar = itemReuniao.ativo && itemReuniao.publicado && detalhes?.publicado;
    if (vaiPublicar && !(await confirmarPublicacao(itemReuniao.titulo || "Item da reunião")))
      return;
    setSalvando(true);
    setErro("");
    try {
      await requisitar("/api/reunioes", {
        method: itemReuniao.id ? "PUT" : "POST",
        ...corpoJson({
          entidade: "itens",
          reuniaoId: idEditando,
          ...(itemReuniao.id ? { id: itemReuniao.id } : {}),
          dados: itemReuniao,
        }),
        precisa: "item",
      });
      setItemReuniao(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(itemReuniao.titulo || "Item da reunião");
      else setSucesso("Item da reunião salvo com sucesso.");
      await recarregarDetalhes();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar o item da reunião."));
    } finally {
      setSalvando(false);
    }
  }

  return { itemReuniao, setItemReuniao, definirItemReuniao, salvarItemReuniao };
}
