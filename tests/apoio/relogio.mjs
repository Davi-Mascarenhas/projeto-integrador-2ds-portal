// muda só o relógio dos testes e deixa o tempo correr a partir do instante pedido
const DataReal = globalThis.Date;
const agora = process.env.PORTAL_TESTE_AGORA;

function diferencaAte(instanteISO) {
  const instante = DataReal.parse(instanteISO);
  if (Number.isNaN(instante)) throw new Error(`Data de teste inválida: ${instanteISO}`);
  return instante - DataReal.now();
}

function criarData(diferenca) {
  return class Date extends DataReal {
    constructor(...valores) {
      super(...(valores.length ? valores : [DataReal.now() + diferenca]));
    }
    static now() {
      return DataReal.now() + diferenca;
    }
  };
}

// a data da suíte vale para todos os testes que não escolhem outro instante
if (agora) acertarRelogio(agora);

export function acertarRelogio(instanteISO) {
  globalThis.Date = criarData(diferencaAte(instanteISO));
}

export async function comRelogio(instanteISO, tarefa) {
  const anterior = globalThis.Date;
  acertarRelogio(instanteISO);
  try {
    return await tarefa();
  } finally {
    globalThis.Date = anterior;
  }
}

export function anoVigente(instante = new Date()) {
  return Number(
    new Intl.DateTimeFormat("en-CA", { year: "numeric", timeZone: "America/Sao_Paulo" }).format(
      instante,
    ),
  );
}
