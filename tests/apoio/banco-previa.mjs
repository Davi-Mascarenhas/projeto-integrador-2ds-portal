// abre um banco em memória pelo mesmo caminho que a prévia local usa
import { DatabaseSync } from "node:sqlite";

const { ambienteDaRequisicao } = await import("../../worker/ambiente.ts");

export async function bancoDaPrevia(banco = new DatabaseSync(":memory:")) {
  const prepare = (sql, valores = []) => ({
    bind: (...recebidos) => prepare(sql, recebidos),
    async first() {
      return banco.prepare(sql).get(...valores) ?? null;
    },
    async all() {
      return { results: banco.prepare(sql).all(...valores) };
    },
    async run() {
      return banco.prepare(sql).run(...valores);
    },
  });
  const d1 = {
    prepare,
    async batch(comandos) {
      return Promise.all(comandos.map((comando) => comando.all()));
    },
  };
  const inicializador = await import(`../../db/inicializar.ts?teste=${Math.random()}`);
  await ambienteDaRequisicao.run({ DB: d1 }, () => inicializador.garantirBanco());
  return banco;
}
