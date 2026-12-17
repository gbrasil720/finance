// Client-safe: partner (QSA) helpers, shared by the server and the web app.

/** Administrador and Sócio-Administrador suggest admin; anyone else, leitor. */
export const perfilSugerido = (qualificacao: string | null) =>
  /administrador/i.test(qualificacao ?? "")
    ? ("admin" as const)
    : ("leitor" as const);
