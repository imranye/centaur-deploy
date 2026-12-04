import { handle, type Env } from "./app";
import { D1Store } from "./store";

interface WorkerEnv extends Env {
  DB: D1Database;
}

export default {
  fetch(req: Request, env: WorkerEnv, ctx: ExecutionContext) {
    return handle(req, {
      env,
      store: new D1Store(env.DB),
      fetch: (input, init) => fetch(input, init),
      now: () => new Date(),
      waitUntil: (p) => ctx.waitUntil(p),
    });
  },
} satisfies ExportedHandler<WorkerEnv>;
