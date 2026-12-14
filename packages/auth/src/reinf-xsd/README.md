Official EFD-Reinf schemas, used by `reinf-xsd.test.ts` and `reinf.test.ts`.

- `R-*.xsd`: "XSD EFD-Reinf v2.1.2 - 23092026" (leiaute 2.1.2 after NT 02/2026
  and NT 03/2026), from
  https://www.gov.br/sped/pt-br/assuntos/escrituracoes-digitais/efd-reinf/documento-tecnicos/versao-atual/esquemas-xsd
  (zip SHA-256 ff878035d2b80fe435bb5bb48a8e863d44685aff7ffc9d88b7ba11bc207c2559).
- `xmldsig-core-schema.xsd`: a stub for the W3C schema (events go out unsigned).

When the Receita republishes the package, replace these files and run the tests.

The tests run `xmllint` (libxml2): macOS ships it, Debian/Ubuntu need
`apt-get install libxml2-utils`. Without it they are skipped locally, but
fail when `CI` is set.
