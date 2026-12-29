import express, { type Express } from "express";
import fs from "fs";
import { type Server } from "http";
import { nanoid } from "nanoid";
import path from "path";
import { createServer as createViteServer } from "vite";
import viteConfig from "../../vite.config";

export async function setupVite(app: Express, server: Server) {
  const projectRoot = path.dirname(viteConfig.root);
  const browserRoots = [viteConfig.root, path.join(projectRoot, "shared"), path.join(projectRoot, "node_modules")];
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: ["gestaocampo-gowifi.sytes.net"],
    fs: { strict: true, allow: browserRoots },
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    server: serverOptions,
    appType: "custom",
  });

  // Reject requests for server files before Vite can broadcast a load error over HMR.
  app.use((req, res, next) => {
    let requestPath: string;
    try {
      requestPath = decodeURIComponent(req.path);
    } catch {
      return res.sendStatus(400);
    }
    // Vite receives the original URL. Reject ambiguous paths instead of checking a different, normalized one.
    if (requestPath.includes("\\") || requestPath.includes("\0") || path.posix.normalize(requestPath) !== requestPath) {
      return res.sendStatus(400);
    }
    if (/(?:^|\/)\.env(?:\.|\/|$)/i.test(requestPath) || /^\/vite\.config\.[cm]?[jt]s$/i.test(requestPath)) {
      return res.sendStatus(404);
    }
    if (requestPath.startsWith("/@fs/")) {
      const file = path.resolve("/", requestPath.slice("/@fs/".length));
      if (!browserRoots.some(root => file.startsWith(root + path.sep))) return res.sendStatus(404);
    } else if (!/^\/(?:src\/|@vite\/|@id\/|@react-refresh$|node_modules\/|favicon_gowifi\.ico$|GOWifi_Final-02\.png$|index\.html$)/.test(requestPath)) {
      // Only application navigation should reach the HTML fallback.
      if (requestPath !== "/" && (!req.accepts("html") || requestPath.includes(".") || requestPath.startsWith("/@"))) {
        return res.sendStatus(404);
      }
      return next();
    }
    return vite.middlewares(req, res, next);
  });

  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "../..",
        "client",
        "index.html"
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`
      );
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html", "Cache-Control": "no-cache" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath =
    process.env.NODE_ENV === "development"
      ? path.resolve(import.meta.dirname, "../..", "dist", "public")
      : path.resolve(import.meta.dirname, "public");
  if (!fs.existsSync(distPath)) {
    console.error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }

  app.use(express.static(distPath));

  // fall through to index.html if the file doesn't exist
  app.use("*", (_req, res) => {
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
