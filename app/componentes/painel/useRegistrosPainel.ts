import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { anoDoRegistro, tiposComAno } from "../../conteudo/ciclos";
import { ordenarRegistrosMaisRecentes } from "../../conteudo/ordenacao";
import { anoDoPortal } from "../../conteudo/periodos";
import type { RegistroConteudo } from "../../conteudo/tipos";
import { podeAcessar, recursoConteudo } from "../../lib/cargos";
import { ErroRequisicao, requisitar, textoDoErro } from "../../lib/requisicao";
import type { UsuarioPainel } from "../../lib/sessao";
import { confirmarNoPainel } from "../confirmacao-painel";
import type { SecoesPainel } from "./useSecoesPainel";

// carrega a lista da seção, filtra o período e arquiva ou exclui um registro
export function useRegistrosPainel({
  usuario,
  secoes,
  salvando,
  setErro,
}: {
  usuario: UsuarioPainel;
  secoes: SecoesPainel;
  salvando: boolean;
  setErro: (texto: string) => void;
}) {
  const {
    secaoAtual,
    tipo,
    cargosAbertos,
    secaoSenhas,
    historicoAberto,
    secaoEventos,
    secaoServico,
    mapaAberto,
    mensagensAbertas,
  } = secoes;
  const senhasAbertas = Boolean(secaoSenhas);
  // guarda os registros carregados
  const [anoConteudo, setAnoConteudo] = useState(String(anoDoPortal()));
  const [arquivoConteudo, setArquivoConteudo] = useState(false);
  const [itens, setItens] = useState<RegistroConteudo[]>([]);
  // controla o carregamento
  const [carregando, setCarregando] = useState(true);
  // separa a falha da lista para uma ação não esconder o aviso
  const [erroLista, setErroLista] = useState("");
  const [tentativa, setTentativa] = useState(0);
  // mostra qual registro está sendo alterado na lista
  const [acaoLista, setAcaoLista] = useState<{ id: number; excluir: boolean } | null>(null);
  // guarda falha de arquivar/excluir que chegou depois de trocar de seção
  const [avisoAcao, setAvisoAcao] = useState<{ itemId: number; texto: string } | null>(null);

  const secaoRef = useRef(secaoAtual);
  useLayoutEffect(() => {
    secaoRef.current = secaoAtual;
  }, [secaoAtual]);

  // carrega os registros da seção atual
  useEffect(() => {
    if (
      usuario.provisoria ||
      tipo === "noticias" ||
      cargosAbertos ||
      senhasAbertas ||
      historicoAberto ||
      secaoEventos ||
      secaoServico ||
      mapaAberto ||
      mensagensAbertas ||
      !podeAcessar(usuario.cargo, recursoConteudo(tipo), true, usuario.permissoes)
    )
      return;
    // evita atualizar a tela depois de sair
    let ativo = true;
    // consulta todos os registros do tipo
    requisitar<{ itens?: RegistroConteudo[] }>(`/api/conteudo?tipo=${tipo}&todos=1`)
      .then((dados) => {
        if (!ativo) return;
        setItens(ordenarRegistrosMaisRecentes(dados.itens ?? []));
        setErroLista("");
      })
      .catch(
        (falha) =>
          ativo && setErroLista(textoDoErro(falha, "Não foi possível carregar os registros.")),
      )
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [
    tipo,
    usuario.cargo,
    usuario.permissoes,
    usuario.provisoria,
    cargosAbertos,
    senhasAbertas,
    historicoAberto,
    secaoEventos,
    secaoServico,
    mapaAberto,
    mensagensAbertas,
    tentativa,
  ]);

  // exclui um registro após confirmação
  async function excluir(item: RegistroConteudo) {
    if (
      salvando ||
      Boolean(acaoLista) ||
      !(await confirmarNoPainel(
        "Excluir registro?",
        `Excluir “${item.titulo}”? Esta ação não pode ser desfeita.`,
        "Excluir",
        "Cancelar",
      ))
    )
      return;
    const secaoOrigem = secaoRef.current;
    setAcaoLista({ id: item.id, excluir: true });
    setErro("");
    setAvisoAcao((atual) => (atual?.itemId === item.id ? null : atual));
    try {
      await requisitar(`/api/conteudo?id=${item.id}`, { method: "DELETE" });
      if (secaoRef.current === secaoOrigem) {
        setItens((atuais) =>
          atuais.filter((registro) => !(registro.id === item.id && registro.tipo === item.tipo)),
        );
      }
    } catch (falha) {
      if (secaoRef.current === secaoOrigem) {
        setErro(textoDoErro(falha, "Não foi possível excluir o registro."));
      } else if (!(falha instanceof ErroRequisicao && falha.codigo === "sessao")) {
        const motivo = textoDoErro(falha, "");
        setAvisoAcao({
          itemId: item.id,
          texto: motivo
            ? `Não foi possível excluir “${item.titulo}”. ${motivo}`
            : `Não foi possível excluir “${item.titulo}”.`,
        });
      }
    } finally {
      setAcaoLista((atual) => (atual?.id === item.id ? null : atual));
    }
  }

  // retira a publicação do portal e mantém o registro na lista
  async function arquivar(item: RegistroConteudo) {
    if (
      salvando ||
      Boolean(acaoLista) ||
      !(await confirmarNoPainel(
        "Arquivar registro?",
        `“${item.titulo}” sairá do portal e continuará guardado no painel.`,
        "Arquivar",
        "Cancelar",
      ))
    )
      return;
    const secaoOrigem = secaoRef.current;
    setAcaoLista({ id: item.id, excluir: false });
    setErro("");
    setAvisoAcao((atual) => (atual?.itemId === item.id ? null : atual));
    try {
      const resultado = await requisitar<{ item?: RegistroConteudo }>("/api/conteudo", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: item.id, acao: "arquivar" }),
      });
      if (!resultado.item) throw new Error("resposta sem o registro");
      const atualizado = resultado.item;
      if (secaoRef.current === secaoOrigem) {
        setItens((atuais) =>
          atuais.map((registro) =>
            registro.id === atualizado.id && registro.tipo === atualizado.tipo
              ? atualizado
              : registro,
          ),
        );
      }
    } catch (falha) {
      if (secaoRef.current === secaoOrigem) {
        setErro(textoDoErro(falha, "Não foi possível tirar o registro do público."));
      } else if (!(falha instanceof ErroRequisicao && falha.codigo === "sessao")) {
        const motivo = textoDoErro(falha, "");
        setAvisoAcao({
          itemId: item.id,
          texto: motivo
            ? `Não foi possível arquivar “${item.titulo}”. ${motivo}`
            : `Não foi possível arquivar “${item.titulo}”.`,
        });
      }
    } finally {
      setAcaoLista((atual) => (atual?.id === item.id ? null : atual));
    }
  }

  const anoAtual = anoDoPortal();
  const itensDaSecao = itens.filter((item) => item.tipo === tipo);
  const equipeAberta = tipo === "membros" || tipo === "chapas";
  const proximaGestao = equipeAberta && !arquivoConteudo && Number(anoConteudo) === anoAtual + 1;
  // usa uma escolha única de período para evitar filtros incompatíveis
  const itensDoPeriodo = itensDaSecao.filter((item) => {
    if (!tiposComAno.includes(tipo) && tipo !== "movimentos") return true;
    const anoItem = anoDoRegistro(item.dados as unknown as Record<string, unknown>, item.criadoEm);
    if (tipo === "movimentos") return anoItem === anoAtual;
    const arquivado = item.arquivadoAno || (item.jaPublicado && !item.publicado);
    return arquivoConteudo
      ? arquivado && (anoConteudo === "todos" || anoItem === Number(anoConteudo))
      : !arquivado && (!equipeAberta || anoItem === Number(anoConteudo));
  });

  function tentarNovamente() {
    setCarregando(true);
    setTentativa((valor) => valor + 1);
  }

  return {
    itensDaSecao,
    itensDoPeriodo,
    setItens,
    carregando,
    setCarregando,
    erroLista,
    setErroLista,
    tentarNovamente,
    acaoLista,
    avisoAcao,
    setAvisoAcao,
    excluir,
    arquivar,
    anoAtual,
    anoConteudo,
    setAnoConteudo,
    arquivoConteudo,
    setArquivoConteudo,
    equipeAberta,
    proximaGestao,
  };
}

export type RegistrosPainel = ReturnType<typeof useRegistrosPainel>;
