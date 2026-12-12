import { protectedProcedure } from "../../index";
import { AuthService } from "./service";

export const authModule = protectedProcedure.handler(({ context }) =>
  AuthService.privateData(context),
);
