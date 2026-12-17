import { auth } from "@gestor-financeiro/auth";
import type { Context as HonoContext } from "hono";

export type CreateContextOptions = {
  context: HonoContext;
};

export async function createContext({ context }: CreateContextOptions) {
  const session = await auth.api.getSession({
    headers: context.req.raw.headers,
  });
  return {
    auth: null,
    session,
    // For the few handlers that call Better Auth as the signed-in person.
    // A plain record: a Headers type would not survive declaration emit.
    headers: Object.fromEntries(context.req.raw.headers) as Record<
      string,
      string
    >,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
