// acompanha os pedidos em andamento e o que a pessoa faz enquanto espera
const campos = "input, select, textarea, label, [contenteditable]";
const acoes = "button, a, summary";
const documentos = new WeakSet<EventTarget>();
let envios = 0;
let pedidos = 0;
let mexeu = false;
let emSequencia = false;
let espera: ReturnType<typeof setTimeout> | undefined;

// informa se algum envio ainda aguarda a resposta do servidor
export function enviando() {
  return envios > 0;
}

export function iniciarPedido(envio = true) {
  // o segundo envio da mesma ação lembra o que a pessoa fez no primeiro
  if (envio && !envios && !emSequencia) mexeu = false;
  pedidos += 1;
  if (envio) envios += 1;
}

export function terminarPedido(envio = true) {
  pedidos -= 1;
  if (envio) envios -= 1;
  emSequencia = true;
  clearTimeout(espera);
  espera = setTimeout(() => (emSequencia = false), 100);
}

// evita tirar do campo quem voltou a preencher durante o envio
export function campoMexido() {
  return mexeu;
}

export function observarCampos(documento: EventTarget) {
  if (documentos.has(documento)) return;
  documentos.add(documento);
  let comTab = false;
  const em = (evento: Event, seletor: string) =>
    Boolean((evento.target as Element | null)?.closest?.(seletor));
  const mexer = (evento: Event) => {
    if ((pedidos || emSequencia) && em(evento, campos)) mexeu = true;
  };
  // uma nova ação volta a levar a pessoa até o aviso
  const agir = () => {
    if (envios) return;
    mexeu = false;
    emSequencia = false;
  };
  documento.addEventListener("input", mexer, true);
  documento.addEventListener(
    "click",
    (evento) => {
      comTab = false;
      if (em(evento, acoes)) agir();
      else mexer(evento);
    },
    true,
  );
  documento.addEventListener(
    "keydown",
    (evento) => {
      const tecla = (evento as KeyboardEvent).key;
      comTab = tecla === "Tab";
      if (tecla === "Enter") agir();
    },
    true,
  );
  documento.addEventListener(
    "focusin",
    (evento) => {
      if (comTab) mexer(evento);
      comTab = false;
    },
    true,
  );
}
