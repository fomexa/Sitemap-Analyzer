// Cloudflare Worker entry.
// - Static files (the Vite build in ./dist) are served by Workers Static Assets.
// - Requests to /api/* run this Worker first (see run_worker_first in wrangler.jsonc)
//   and are handled by the same Express app used locally.
import { httpServerHandler } from "cloudflare:node";
import axios from "axios";
import { createApp } from "./server/app";

// Workers have no raw TCP sockets for axios' Node http adapter; use fetch instead.
axios.defaults.adapter = "fetch";

const app = createApp();

export default httpServerHandler(app.listen(8080));
