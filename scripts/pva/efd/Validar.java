import br.gov.serpro.comum.progresso.IMostrarProgresso;
import br.gov.serpro.sped.fiscal.nucleo.leitorescrituracao.LeitorArquivoHierarquicoInputStreamFiscal;
import br.gov.serpro.sped.fiscalpva.dominio.constantes.EnumEstadoEscrituracao;
import br.gov.serpro.sped.fiscalpva.dominio.entidades.EscrituracaoFiscal;
import br.gov.serpro.sped.fiscalpva.nucleo.controle.escrituracaofiscal.ControleEscrituracaoFiscal;
import br.gov.serpro.sped.fiscalpva.nucleo.controle.fabrica.FabricaControle;
import br.gov.serpro.sped.fiscalpva.nucleo.controle.importacao.escrituracao.IControleImportacaoExportacaoEscrituracao;
import br.gov.serpro.sped.fiscalpva.nucleo.controle.interacaousuario.IInteracaoImportacaoEscrituracao;
import br.gov.serpro.sped.fiscalpva.nucleo.init.InicializacaoSistemaSPEDFiscalPVA;
import br.gov.serpro.sped.fiscalpva.persistencia.PersistenciaFiscalPVA;
import br.gov.serpro.sped.fiscalpva.nucleo.util.arquivo.ArquivoDeEscrituracao;
import br.gov.serpro.sped.fiscalpva.validador.fachada.FachadaValidadorSPEDFiscal;
import br.gov.serpro.sped.fiscalpva.validador.resultado.ResultadoValidacao;
import br.gov.serpro.vepxml.nucleo.sessao.SessaoVep;
import br.gov.serpro.vepxml.validador.resultado.Inconsistencia;
import java.io.*;
import java.lang.reflect.Proxy;
import java.util.*;

/** Imports and validates SPED files with the PVA's own engine, no GUI. */
public class Validar {
  static IMostrarProgresso prog = new IMostrarProgresso() {
    public void exibir() {}
    public void setProgresso(Object o, int i) {}
    public boolean foiCanceladoOuFechado() { return false; }
    public void fechar() {}
    public void setTituloAcao(String s) {}
    public void setTitulo(String s) {}
  };

  static void dump(String fase, ResultadoValidacao r) {
    System.out.println("## " + fase + " importado=" + r.isImportado() + " valido=" + r.isValido());
    if (r.getMapErros() == null) return;
    for (Map.Entry<String, List<Inconsistencia>> e : r.getMapErros().entrySet())
      for (Inconsistencia i : e.getValue())
        System.out.println(String.join("\t", String.valueOf(i.getTipo()), String.valueOf(i.getLinhaArquivo()),
          String.valueOf(i.getNomeRegistro()), String.valueOf(i.getIdentificadorCampo()), String.valueOf(i.getValorCampo()),
          String.valueOf(i.getIdentificador()), String.valueOf(i.getParametrosMensagem()), String.valueOf(i.getValorEsperado())));
  }

  public static void main(String[] args) throws Exception {
    br.gov.serpro.sped.fiscalpva.nucleo.util.VersaoCorrenteAplicativo.setVersao(br.gov.serpro.sped.fiscalpva.versao.VersaoAplicativo.getVersaoProduto());
    br.gov.serpro.sped.fiscalpva.nucleo.util.VersaoCorrenteAplicativo.setNomeProduto(br.gov.serpro.sped.fiscalpva.versao.VersaoAplicativo.getNomeProduto());
    InicializacaoSistemaSPEDFiscalPVA.getSingleton().iniciarSPEDFiscalPVA();
    IInteracaoImportacaoEscrituracao inter = (IInteracaoImportacaoEscrituracao) Proxy.newProxyInstance(
      Validar.class.getClassLoader(), new Class<?>[] {IInteracaoImportacaoEscrituracao.class},
      (p, m, a) -> {
        System.out.println("[interacao] " + m.getName() + " " + (a == null ? "" : Arrays.toString(a)));
        return m.getReturnType() == boolean.class ? Boolean.TRUE : null;
      });
    IControleImportacaoExportacaoEscrituracao ctl = FabricaControle.getSingleton().getServico(IControleImportacaoExportacaoEscrituracao.class);
    for (String caminho : args) {
      System.out.println("# " + caminho);
      try {
        ArquivoDeEscrituracao arq = new ArquivoDeEscrituracao(caminho);
        EscrituracaoFiscal e = ControleEscrituracaoFiscal.getSingleton().getEscrituracaoFiscal(arq);
        EscrituracaoFiscal velha = ControleEscrituracaoFiscal.getSingleton().obterEscrituracaoComMesmoIdentificador(e);
        if (velha != null) ControleEscrituracaoFiscal.getSingleton().apagarEscrituracaoBanco(velha);
        e.setTamanhoSemAssinatura(arq.length());
        LeitorArquivoHierarquicoInputStreamFiscal leitor = new LeitorArquivoHierarquicoInputStreamFiscal(new FileInputStream(e.getLocalizacaoArquivo()), e.getDescritor(), 0L);
        ResultadoValidacao r = FachadaValidadorSPEDFiscal.importarEscrituracao(leitor, e, prog, 1000, 1000, new SessaoVep());
        dump("importacao", r);
        if (!r.isImportado()) continue;
        e.setNomeBD(r.getNomePersistencia());
        e.setHashArquivo(leitor.getHashSha1());
        e.setEstado(EnumEstadoEscrituracao.IMPORTADA);
        e.setHash(0L);
        PersistenciaFiscalPVA.getSingleton().getFabricaDaoMaster().getDaoEscrituracaoFiscal().inserirObjeto(e);
        // The PVA's own flow first: updates the external tables (needs network) and validates.
        ResultadoValidacao gui = ctl.validarEscrituracao(e, inter, prog, 1000, 1000);
        System.out.println("## validacao-pva valido=" + (gui != null && gui.isValido()));
        // Same as FachadaValidadorSPEDFiscal.validarEscrituracaoFiscal, keeping the map it drops.
        br.gov.serpro.sped.fiscalpva.dominio.tabelasexternas.TabelasUtilizadasNaValidacao.getsingleton().limpar();
        br.gov.serpro.vepxml.validador.coordenador.CoordenadorValidacaoDefault coord = new br.gov.serpro.vepxml.validador.coordenador.CoordenadorValidacaoDefault(
          new br.gov.serpro.vepxml.nucleo.leitorescrituracao.coordenador.configuracao.ConfiguracoesCoordenador(
            br.gov.serpro.vepxml.validador.fachada.FachadaVepModuloValidador.class.getResourceAsStream("/vep/coordenador/coordenador-validacao.xml")));
        Map<String, List<Inconsistencia>> mapa = br.gov.serpro.vepxml.validador.fachada.FachadaVepModuloValidador.validarEscrituracaoNoBancoSemLock(
          e.getNomeBD(), e.GetCaminhoXmlQueries(), e.getDescritor(), coord, 1000, 1000,
          br.gov.serpro.sped.fiscalpva.persistencia.PersistenciaEscrituracaoFiscal.getConfiguracaoCamadaPersistenciaVep(e), prog, new SessaoVep(), true);
        ResultadoValidacao v = new ResultadoValidacao();
        v.setMapErros(mapa);
        v.setValido(mapa.values().stream().flatMap(List::stream).noneMatch(i -> i.getTipo() == br.gov.serpro.vepxml.validador.resultado.EnumTipoInconsistencia.ERRO));
        dump("validacao", v);
      } catch (Throwable t) {
        System.out.println("## falha " + t);
        t.printStackTrace(System.out);
      }
    }
    InicializacaoSistemaSPEDFiscalPVA.getSingleton().encerrarSPEDFiscalPVA();
    System.exit(0);
  }
}
