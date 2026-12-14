import { defineConfig, mergeConfig } from "vite";
import { demoResponse } from "./demo-data";
import base from "./vite.config";

const port = 3003;
process.env.VITE_SERVER_URL = `http://localhost:${port}`;

export default mergeConfig(
  base,
  defineConfig({
    server: { host: "localhost", port, strictPort: true },
    plugins: [
      {
        name: "konto-local-demo",
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            const path = req.url?.split("?")[0] ?? "";
            if (!path.startsWith("/api/auth/") && !path.startsWith("/rpc/"))
              return next();
            let body = "";
            for await (const chunk of req) body += chunk;
            let input: Parameters<typeof demoResponse>[1];
            try {
              input = body ? JSON.parse(body)?.json : undefined;
            } catch {
              res.statusCode = 400;
              return res.end();
            }
            const result = demoResponse(path, input);
            res.setHeader("Content-Type", "application/json");
            if (result === undefined) res.statusCode = 403;
            res.end(
              JSON.stringify(
                result ?? { message: "Demonstração somente para consulta." },
              ),
            );
          });
        },
      },
    ],
  }),
);
