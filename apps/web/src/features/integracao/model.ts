export function apiBase(server: string) {
  return `${server.replace(/\/+$/, "")}/api/v1`;
}
