import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { defineConfig, type Connect, type Plugin } from "vite";
import {
  EVENT_FEED_URL,
  getEventPagePath,
  injectEventPageHead,
  parsePublicEventsFeed,
  type PublicRunEventWithIdentity,
} from "./src/event-data";
import { injectRaceDirectoryPage } from "./src/race-directory";

const pageEntries = {
  home: "index.html",
  privacy: "privacy-policy/index.html",
  terms: "terms-of-service/index.html",
  app: "app/index.html",
  tracker: "app/tracker/index.html",
  explore: "app/explore/index.html",
  connect: "app/connect/index.html",
  event: "event.html",
  races: "races/index.html",
  notFound: "404.html",
};

const associationPath = "/.well-known/apple-app-site-association";

const setAssociationContentType: Connect.NextHandleFunction = (req, res, next) => {
  if ((req.method === "GET" || req.method === "HEAD") && req.url?.split("?")[0] === associationPath) {
    res.setHeader("Content-Type", "application/json");
  }

  next();
};

function eventDataError(message: string, cause?: unknown): Error {
  return new Error(`PaceMatcher event page build stopped: ${message}`, { cause });
}

async function loadPublicEvents(): Promise<PublicRunEventWithIdentity[]> {
  const fixturePath = process.env.PACEMATCHER_EVENTS_FIXTURE?.trim();
  let payload: string;
  let source: string;

  if (fixturePath) {
    source = `fixture ${fixturePath}`;
    try {
      payload = await readFile(path.resolve(fixturePath), "utf8");
    } catch (error) {
      throw eventDataError(`Could not read the event fixture at ${fixturePath}.`, error);
    }
  } else {
    source = EVENT_FEED_URL;
    let response: Response;
    try {
      response = await fetch(EVENT_FEED_URL, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      throw eventDataError(`Could not fetch the public events feed at ${EVENT_FEED_URL}.`, error);
    }
    if (!response.ok) {
      throw eventDataError(
        `The public events feed returned HTTP ${response.status} from ${EVENT_FEED_URL}.`,
      );
    }
    payload = await response.text();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch (error) {
    throw eventDataError(`The response from ${source} was not valid JSON.`, error);
  }

  try {
    const events = parsePublicEventsFeed(parsed);
    console.log(`PaceMatcher loaded ${events.length} event pages from ${source}.`);
    return events;
  } catch (error) {
    throw eventDataError(error instanceof Error ? error.message : String(error), error);
  }
}

function sendEventJson(
  req: Connect.IncomingMessage,
  res: import("node:http").ServerResponse,
  event: PublicRunEventWithIdentity,
) {
  const body = `${JSON.stringify(event, null, 2)}\n`;
  res.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

function serveGeneratedEventRoutes(): Plugin {
  let command: "build" | "serve" = "serve";
  let root = "";
  let eventsBySlug: Map<string, PublicRunEventWithIdentity> | undefined;
  let eventsPromise: Promise<PublicRunEventWithIdentity[]> | undefined;

  const getEvents = () => {
    eventsPromise ??= loadPublicEvents()
      .then((events) => {
        eventsBySlug = new Map(events.map((event) => [event.slug, event]));
        return events;
      })
      .catch((error: unknown) => {
        eventsPromise = undefined;
        throw error;
      });
    return eventsPromise;
  };

  const assertNoLegacyRouteCollisions = async (events: PublicRunEventWithIdentity[]) => {
    let entries;
    try {
      entries = await readdir(path.join(root, "public", "r"), { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }

    const legacyRoutes = new Set(entries.map((entry) => entry.name));
    const collisions = events
      .map((event) => event.slug)
      .filter((slug) => legacyRoutes.has(slug));
    if (collisions.length > 0) {
      throw eventDataError(
        `Generated event route collides with preserved legacy assets: ${collisions.join(", ")}.`,
      );
    }
  };

  return {
    name: "pacematcher-generated-event-routes",
    configResolved(config) {
      command = config.command;
      root = config.root;
    },
    async buildStart() {
      if (command === "build") {
        const events = await getEvents();
        await assertNoLegacyRouteCollisions(events);
      }
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          next();
          return;
        }

        let pathname: string;
        try {
          pathname = new URL(req.url ?? "/", "http://localhost").pathname;
        } catch {
          next();
          return;
        }

        const dataMatch = pathname.match(/^\/r\/([a-z0-9-]+)\/event\.json$/);
        const pageMatch = pathname.match(/^\/r\/([a-z0-9-]+)\/?$/);
        const raceDirectoryMatch = /^\/races\/?$/.test(pathname);
        if (!dataMatch && !pageMatch && !raceDirectoryMatch) {
          next();
          return;
        }

        if (dataMatch) {
          try {
            await access(path.join(root, "public", "r", dataMatch[1], "event.json"));
            next();
            return;
          } catch {
            // A feed-backed event data route can be served from memory below.
          }
        }

        let events: PublicRunEventWithIdentity[];
        try {
          events = await getEvents();
        } catch (error) {
          if (raceDirectoryMatch) {
            next(error);
            return;
          }
          // Static legacy event data remains available when the live feed is offline.
          next();
          return;
        }

        if (raceDirectoryMatch) {
          try {
            const template = await readFile(
              path.resolve(server.config.root, pageEntries.races),
              "utf8",
            );
            const html = await server.transformIndexHtml(
              "/races/",
              injectRaceDirectoryPage(template, events),
            );
            res.writeHead(200, {
              "Cache-Control": "no-store",
              "Content-Length": Buffer.byteLength(html),
              "Content-Type": "text/html; charset=utf-8",
            });
            res.end(req.method === "HEAD" ? undefined : html);
          } catch (error) {
            next(error);
          }
          return;
        }

        if (dataMatch) {
          const event = eventsBySlug?.get(dataMatch[1]);
          if (event) sendEventJson(req, res, event);
          else next();
          return;
        }

        if (!pageMatch) return;
        const event = eventsBySlug?.get(pageMatch[1]);
        if (!event) {
          next();
          return;
        }

        try {
          const template = await readFile(path.resolve(server.config.root, "event.html"), "utf8");
          const html = await server.transformIndexHtml(
            getEventPagePath(event.slug),
            injectEventPageHead(template, event),
          );
          res.writeHead(200, {
            "Cache-Control": "no-store",
            "Content-Length": Buffer.byteLength(html),
            "Content-Type": "text/html; charset=utf-8",
          });
          res.end(req.method === "HEAD" ? undefined : html);
        } catch (error) {
          next(error);
        }
      });
    },
    generateBundle: {
      order: "post",
      async handler(_outputOptions, bundle) {
        if (command !== "build") return;
        const events = await getEvents();
        const templateAsset = bundle["event.html"];
        if (!templateAsset || templateAsset.type !== "asset") {
          throw eventDataError("The Vite build did not emit the event page template.");
        }

        const template =
          typeof templateAsset.source === "string"
            ? templateAsset.source
            : Buffer.from(templateAsset.source).toString("utf8");
        const raceTemplateAsset = bundle[pageEntries.races];
        if (!raceTemplateAsset || raceTemplateAsset.type !== "asset") {
          throw eventDataError("The Vite build did not emit the race directory template.");
        }
        const raceTemplate =
          typeof raceTemplateAsset.source === "string"
            ? raceTemplateAsset.source
            : Buffer.from(raceTemplateAsset.source).toString("utf8");
        const renderedPages = events.map((event) => ({
          event,
          html: injectEventPageHead(template, event),
          json: `${JSON.stringify(event, null, 2)}\n`,
        }));
        delete bundle["event.html"];
        delete bundle[pageEntries.races];

        for (const page of renderedPages) {
          this.emitFile({
            type: "asset",
            fileName: `r/${page.event.slug}/index.html`,
            source: page.html,
          });
          this.emitFile({
            type: "asset",
            fileName: `r/${page.event.slug}/event.json`,
            source: page.json,
          });
        }

        this.emitFile({
          type: "asset",
          fileName: "races/index.html",
          source: injectRaceDirectoryPage(raceTemplate, events),
        });
      },
    },
  };
}

function servePublicPages(): Plugin {
  const pages = new Set(Object.values(pageEntries).map((entry) => `/${entry}`));
  const middleware = (loadPage: () => Promise<string>): Connect.NextHandleFunction => (req, res, next) => {
    const url = req.url ?? "/";
    const pathname = url.split("?")[0];
    if (
      (req.method !== "GET" && req.method !== "HEAD") ||
      (req.headers.accept && !/text\/html|\*\/\*/.test(req.headers.accept)) ||
      pages.has(pathname)
    ) {
      next();
      return;
    }

    const directoryIndex = `${pathname}/index.html`;
    if (pages.has(directoryIndex)) {
      req.url = directoryIndex + url.slice(pathname.length);
      next();
      return;
    }

    void loadPage().then((html) => {
      res.writeHead(404, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(html),
      });
      res.end(req.method === "HEAD" ? undefined : html);
    }, next);
  };

  return {
    name: "pacematcher-public-pages",
    async generateBundle() {
      // Cloudways can rewrite the extensionless URL to this copy to serve JSON.
      const fileName = associationPath.slice(1);
      const source = await readFile(path.resolve(__dirname, "public", fileName));
      this.emitFile({ type: "asset", fileName: `${fileName}.json`, source });
    },
    configureServer(server) {
      server.middlewares.use(setAssociationContentType);
      return () => server.middlewares.use(middleware(async () => {
        const html = await readFile(path.join(server.config.root, pageEntries.notFound), "utf8");
        return server.transformIndexHtml("/404.html", html);
      }));
    },
    configurePreviewServer(server) {
      server.middlewares.use(setAssociationContentType);
      const { root, build } = server.config;
      server.middlewares.use(async (req, _res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          next();
          return;
        }

        let pathname: string;
        try {
          pathname = new URL(req.url ?? "/", "http://localhost").pathname;
        } catch {
          next();
          return;
        }
        if (!pathname.startsWith("/") || pathname.includes("..")) {
          next();
          return;
        }

        const directoryIndex = `${pathname.replace(/\/$/, "")}/index.html`;
        try {
          await access(path.resolve(root, build.outDir, directoryIndex.slice(1)));
          req.url = directoryIndex + (req.url?.slice(pathname.length) ?? "");
        } catch {
          // Let the normal static and 404 handlers process this request.
        }
        next();
      });
      return () => server.middlewares.use(middleware(
        () => readFile(path.resolve(root, build.outDir, pageEntries.notFound), "utf8"),
      ));
    },
  };
}

export default defineConfig({
  appType: "mpa",
  plugins: [react(), tailwindcss(), serveGeneratedEventRoutes(), servePublicPages()],
  build: {
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      input: Object.fromEntries(
        Object.entries(pageEntries).map(([name, entry]) => [name, path.resolve(__dirname, entry)]),
      ),
    },
  },
});
