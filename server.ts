import app from "./api/index.ts";
import path from "node:path";
export default app;
const PORT = Number(process.env.PORT || 3000);
async function start() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer } = await import("vite");
    const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const { default: express } = await import("express");
    const dist = path.resolve("dist/client");
    app.use(express.static(dist));
    app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }
  app.listen(PORT, "0.0.0.0", () => console.log("FinX listening on " + PORT));
}
if (!process.env.VERCEL && process.env.FINX_NO_LISTEN !== "true") void start();
