import br.gov.serpro.comum.progresso.IMostrarProgresso;
import br.gov.serpro.sped.piscofinspva.dominio.entidade.Escrituracao;
import br.gov.serpro.sped.piscofinspva.infra.persistencia.PersistenciaEscrituracao;
import br.gov.serpro.sped.piscofinspva.infra.versao.controle.FabricaControle;
import br.gov.serpro.sped.piscofinspva.nucleo.controle.escrituracao.importar.IControleImportarEscrituracao;
import br.gov.serpro.sped.piscofinspva.nucleo.init.InicializacaoSistema;
import br.gov.serpro.sped.piscofinspva.nucleo.interacaousuario.IInteracaoImportacaoEscrituracao;
import br.gov.serpro.vepxml.nucleo.leitorescrituracao.coordenador.configuracao.ConfiguracoesCoordenador;
import br.gov.serpro.vepxml.nucleo.sessao.SessaoVep;
import br.gov.serpro.vepxml.validador.coordenador.CoordenadorValidacaoDefault;
import br.gov.serpro.vepxml.validador.fachada.FachadaVepModuloValidador;
import br.gov.serpro.vepxml.validador.resultado.Inconsistencia;
import java.lang.reflect.Proxy;
import java.util.*;

/** EFD-Contribuições: imports (the PVA validates after it) and lists the findings. */
public class Validar {
  static IMostrarProgresso prog = new IMostrarProgresso() {
    public void exibir() {}
    public void setProgresso(Object o, int i) {}
    public boolean foiCanceladoOuFechado() { return false; }
    public void fechar() {}
    public void setTituloAcao(String s) {}
    public void setTitulo(String s) {}
  };

  public static void main(String[] args) throws Exception {
    InicializacaoSistema.getSingleton().iniciarPVA();
    IInteracaoImportacaoEscrituracao inter = (IInteracaoImportacaoEscrituracao) Proxy.newProxyInstance(
      Validar.class.getClassLoader(), new Class<?>[] {IInteracaoImportacaoEscrituracao.class},
      (p, m, a) -> {
        System.out.println("[interacao] " + m.getName() + " " + (a == null ? "" : Arrays.toString(a)));
        return m.getReturnType() == boolean.class ? Boolean.TRUE : null;
      });
    IControleImportarEscrituracao ctl = FabricaControle.getSingleton().getServico(IControleImportarEscrituracao.class);
    for (String caminho : args) {
      System.out.println("# " + caminho);
      try {
        Escrituracao e = ctl.importarEscrituracao(caminho, inter, prog, 1000, 1000, false);
        if (e == null || e.getNomeBD() == null) { System.out.println("## importacao falhou"); continue; }
        CoordenadorValidacaoDefault coord = new CoordenadorValidacaoDefault(new ConfiguracoesCoordenador(
          FachadaVepModuloValidador.class.getResourceAsStream("/vep/coordenador/coordenador-validacao.xml")));
        Map<String, List<Inconsistencia>> mapa = FachadaVepModuloValidador.validarEscrituracaoNoBanco(
          e.getNomeBD(), e.getCaminhoXmlQueries(), e.getDescritor(), coord, 1000, 1000,
          PersistenciaEscrituracao.getConfiguracaoCamadaPersistenciaVep(e), prog, new SessaoVep());
        boolean erro = false;
        for (List<Inconsistencia> l : mapa.values())
          for (Inconsistencia i : l) {
            erro |= String.valueOf(i.getTipo()).equals("ERRO");
            System.out.println(String.join("\t", String.valueOf(i.getTipo()), String.valueOf(i.getLinhaArquivo()),
              String.valueOf(i.getNomeRegistro()), String.valueOf(i.getIdentificadorCampo()), String.valueOf(i.getValorCampo()),
              String.valueOf(i.getIdentificador()), String.valueOf(i.getParametrosMensagem()), String.valueOf(i.getValorEsperado())));
          }
        System.out.println("## validacao valido=" + !erro);
      } catch (Throwable t) {
        System.out.println("## falha " + t);
        t.printStackTrace(System.out);
      }
    }
    System.exit(0);
  }
}
