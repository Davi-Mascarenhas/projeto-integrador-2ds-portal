import type { EstadoLimite } from "../lib/limites-tipos";
import { formatarInstante } from "../conteudo/periodos";

// mostra o motivo da espera e o horário em que o formulário será liberado
export default function AvisoLimite({
  limite,
  liberarEm,
}: {
  limite: EstadoLimite | null;
  liberarEm: number;
}) {
  if (!limite?.bloqueado) return null;
  return (
    <div className="aviso-limite" role="status">
      <strong>Vamos fazer uma pausa</strong>
      <p>{limite.aviso}</p>
      <p>
        Você poderá tentar novamente em{" "}
        <time dateTime={new Date(liberarEm).toISOString()}>
          {formatarInstante(new Date(liberarEm).toISOString())}
        </time>
        .
      </p>
    </div>
  );
}
