// confere os campos dos serviços antes de gravar uma publicação
import { ErroJsonInvalido } from "../lib/corpo-json";
import { dataValida } from "./calendario";

export function validarServico(tipo: string, dados: Record<string, unknown>) {
  const falhar = (mensagem: string): never => {
    throw new ErroJsonInvalido(mensagem);
  };
  if (["agenda", "cardapios"].includes(tipo) && !dataValida(String(dados.data || "")))
    falhar("Informe uma data válida.");
  if (["agenda", "cardapios"].includes(tipo)) {
    dados.dataFim ||= dados.data;
    if (
      !dataValida(String(dados.dataFim)) ||
      String(dados.dataFim) < String(dados.data) ||
      Date.parse(String(dados.dataFim)) - Date.parse(String(dados.data)) > 366 * 86400000
    )
      falhar("Informe um período de até um ano, com o fim depois do início.");
  }
  if (tipo === "agenda") {
    if (!["anual", "semestral", "ambos"].includes(String(dados.modalidade)))
      falhar("Escolha para qual calendário esta data aparece.");
    if (dados.horario && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(dados.horario)))
      falhar("Informe um horário válido.");
  }
  if (tipo === "cardapios") {
    if (!["merenda", "apmf", "gecep", "robotica"].includes(String(dados.categoria)))
      falhar("Escolha um setor válido da cantina.");
    if (!["todos", "manha", "tarde", "noite"].includes(String(dados.turno)))
      falhar("Escolha um turno válido.");
    if (
      dados.preco &&
      (!/^\d{1,5}([.,]\d{1,2})?$/.test(String(dados.preco)) ||
        Number(String(dados.preco).replace(",", ".")) < 0)
    )
      falhar("Informe um preço válido ou deixe vazio.");
    if (dados.categoria === "merenda") dados.preco = "";
  }
}
