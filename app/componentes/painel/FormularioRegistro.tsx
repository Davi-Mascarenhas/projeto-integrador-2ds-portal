"use client";

import { configuracaoPainel } from "../../conteudo/campos-painel";
import type { TipoConteudo } from "../../conteudo/tipos";
import { areaRestrita, areasPainel } from "../../lib/cargos";
import AjusteFotoEquipe from "../AjusteFotoEquipe";
import CamposCargoEquipe from "../CamposCargoEquipe";
import CamposContatoEquipe from "../CamposContatoEquipe";
import CamposMidiaChapa from "../CamposMidiaChapa";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import FotoEquipe from "../FotoEquipe";
import PeriodoGestao from "../PeriodoGestao";
import CampoFormulario, { type ValorCampo } from "./CampoFormulario";
import type { FormularioRegistroAberto } from "./useFormularioRegistro";

// monta os campos do cadastro conforme a seção
export default function FormularioRegistro({
  tipo,
  cargo,
  equipeAberta,
  anoAtual,
  formulario,
  registro,
  salvando,
  setSalvando,
  setConteudoSujo,
}: {
  tipo: TipoConteudo;
  cargo: string;
  equipeAberta: boolean;
  anoAtual: number;
  formulario: Record<string, ValorCampo>;
  registro: Omit<FormularioRegistroAberto, "formulario">;
  salvando: boolean;
  setSalvando: (salvando: boolean) => void;
  setConteudoSujo: (sujo: boolean) => void;
}) {
  const {
    contatosEquipe,
    setContatosEquipe,
    enquadramentoFoto,
    setEnquadramentoFoto,
    setSenhaProximaGestao,
    fotosChapa,
    setFotosChapa,
    linksChapa,
    setLinksChapa,
    idEditando,
    publicado,
    setPublicado,
    noticiaJaPublicada,
    salvar,
    enviarArquivo,
    mudarFormulario,
    fecharFormulario,
  } = registro;
  const configuracao = configuracaoPainel[tipo];
  return (
    <form
      className={tipo === "noticias" ? "formulario-painel formulario-noticia" : "formulario-painel"}
      onChangeCapture={(evento) => {
        if (!["membros", "chapas"].includes(tipo) || evento.currentTarget.contains(evento.target))
          setConteudoSujo(true);
      }}
      onSubmit={salvar}
    >
      {/* título do formulário */}
      <div className="titulo-formulario-painel">
        <div>
          <small>{idEditando ? "EDITANDO" : "NOVO REGISTRO"}</small>
          <h2>
            {idEditando ? "Atualizar" : "Adicionar"} {configuracao.singular}
          </h2>
        </div>
        <button type="button" onClick={fecharFormulario} disabled={salvando}>
          Fechar
        </button>
      </div>
      {/* campos configurados para a seção */}
      <div className="grade-campos-painel">
        {["noticias", "projetos", "documentos", "agenda", "cardapios"].includes(tipo) && (
          <label className="campo-largo">
            <span>Área responsável</span>
            {areaRestrita(cargo) ? (
              <input
                value={areasPainel.find((area) => area.chave === areaRestrita(cargo))?.nome || ""}
                readOnly
              />
            ) : (
              <select
                value={String(formulario.areaResponsavel || "geral")}
                onChange={(evento) => void mudarFormulario("areaResponsavel", evento.target.value)}
              >
                {areasPainel.map((area) => (
                  <option key={area.chave} value={area.chave}>
                    {area.nome}
                  </option>
                ))}
              </select>
            )}
            <small>
              A área define quem pode editar esta publicação. Use Colégio e comunidade escolar para
              assuntos do CEP que afetam os estudantes. Comunicação e acesso geral acompanham todas
              as áreas.
            </small>
          </label>
        )}

        {configuracao.campos
          .filter(
            (campo) =>
              (tipo !== "membros" || campo.chave !== "diretoria") &&
              (!campo.dependeDe || Boolean(formulario[campo.dependeDe])),
          )
          .map((campo) =>
            equipeAberta && campo.chave === "ano" ? (
              <PeriodoGestao
                key={campo.chave}
                ano={Number(formulario.ano)}
                alterar={(ano, senha) => {
                  setSenhaProximaGestao(senha);
                  void mudarFormulario("ano", ano);
                }}
              />
            ) : tipo === "membros" && campo.chave === "cargo" ? (
              <CamposCargoEquipe key={campo.chave} dados={formulario} mudar={mudarFormulario} />
            ) : (
              <CampoFormulario
                campo={campo}
                valor={formulario[campo.chave]}
                mudar={(valor) => mudarFormulario(campo.chave, valor)}
                enviarArquivo={(arquivo) => enviarArquivo(campo.chave, arquivo)}
                anoLimite={tipo === "movimentos" && campo.chave === "data" ? anoAtual : undefined}
                key={campo.chave}
              />
            ),
          )}
        {tipo === "membros" && Boolean(formulario.fotoUrl) && (
          <AjusteFotoEquipe
            key={String(formulario.fotoUrl)}
            foto={String(formulario.fotoUrl)}
            ajuste={enquadramentoFoto}
            aplicar={(valor) => {
              setEnquadramentoFoto(valor);
              setConteudoSujo(true);
            }}
          />
        )}
        {tipo === "membros" && (
          <CamposContatoEquipe
            contatos={contatosEquipe}
            desabilitado={salvando}
            alterar={(contatos) => {
              setContatosEquipe(contatos);
              setConteudoSujo(true);
            }}
          />
        )}
        {tipo === "chapas" && Boolean(formulario.logoUrl) && (
          <div className="campo-largo previa-logo-chapa">
            <FotoEquipe
              foto={String(formulario.logoUrl)}
              descricao="Prévia da logo da chapa"
              inteira
            />
          </div>
        )}
        {tipo === "chapas" && (
          <CamposMidiaChapa
            fotos={fotosChapa}
            links={linksChapa}
            alterarFotos={(valor) => {
              setFotosChapa(valor);
              setConteudoSujo(true);
            }}
            alterarLinks={(valor) => {
              setLinksChapa(valor);
              setConteudoSujo(true);
            }}
            aoOcupar={setSalvando}
          />
        )}
        {tipo !== "noticias" && (
          <label className="campo-publicado">
            <CheckboxComAjuda
              checked={publicado}
              onChange={(evento) => {
                setPublicado(evento.target.checked);
                setConteudoSujo(true);
              }}
              explicacao={descricaoCheckbox("publicado")}
              aria-label={"Publicar este registro no portal"}
            />
            <span>Publicar este registro no portal</span>
          </label>
        )}
      </div>
      {tipo === "noticias" && (
        <p className="ajuda-busca">
          Ao publicar, a notícia entra no portal e passa a fazer parte do histórico da gestão.
        </p>
      )}
      {/* botões do formulário */}
      <div className="acoes-formulario-painel">
        <button type="button" onClick={fecharFormulario} disabled={salvando}>
          Cancelar
        </button>
        {tipo === "noticias" && !noticiaJaPublicada && (
          <button type="submit" name="acao" value="rascunho" formNoValidate disabled={salvando}>
            Salvar em rascunho
          </button>
        )}
        <button type="submit" name="acao" value="publicar" disabled={salvando}>
          {salvando
            ? "Salvando…"
            : tipo === "noticias" || publicado
              ? "Salvar e publicar"
              : noticiaJaPublicada
                ? "Salvar fora do público"
                : "Salvar rascunho"}
        </button>
      </div>
    </form>
  );
}
