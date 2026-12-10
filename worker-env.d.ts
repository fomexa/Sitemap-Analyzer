// Types for the Cloudflare-only module used in worker.ts.
declare module "cloudflare:node" {
  export function httpServerHandler(serverOrOptions: unknown): ExportedHandler;
  type ExportedHandler = { fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> };
}
