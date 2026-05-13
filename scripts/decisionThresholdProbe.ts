import http from "http";
import util from "util";
import express, { type Request, type Response } from "express";
import axios from "axios";

import { createApp } from "../src/app.js";

const PORT = 4101;
const TIMEOUT_MS = 15000;
const DELAYS = [14970, 14975, 14980, 14985, 14990, 14995, 15000];

const baseConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
};

function stamp(): string {
  return `[${new Date().toISOString()}]`;
}

function renderArgs(args: unknown[]): string {
  return args
    .map((arg) => (typeof arg === "string" ? arg : util.inspect(arg, { depth: 6, colors: false, compact: true, breakLength: 140 })))
    .join(" ");
}

console.log = (...args: unknown[]) => baseConsole.log(`${stamp()} ${renderArgs(args)}`);
console.warn = (...args: unknown[]) => baseConsole.warn(`${stamp()} ${renderArgs(args)}`);
console.error = (...args: unknown[]) => baseConsole.error(`${stamp()} ${renderArgs(args)}`);

function nowMs(): number {
  return Number(process.hrtime.bigint() / 1000000n);
}

function elapsedFrom(startMs: number): number {
  return nowMs() - startMs;
}

function attachProbe(app: express.Express): void {
  app.use((req: Request, res: Response, next) => {
    if (req.method !== "POST" || req.path !== "/decision/next") {
      next();
      return;
    }

    const requestStartMs = nowMs();
    const responseDelayMs = Number(req.header("x-probe-delay-ms") ?? 0);
    const originalJson = res.json.bind(res);

    console.log("[PROBE] request-start", { responseDelayMs });

    res.on("finish", () => {
      console.log("[PROBE] response-finish", {
        responseDelayMs,
        elapsedMs: elapsedFrom(requestStartMs),
        headersSent: res.headersSent,
        writableEnded: res.writableEnded,
      });
    });

    res.on("close", () => {
      console.log("[PROBE] response-close", {
        responseDelayMs,
        elapsedMs: elapsedFrom(requestStartMs),
        headersSent: res.headersSent,
        writableEnded: res.writableEnded,
        destroyed: res.destroyed,
      });
    });

    res.json = ((body: unknown) => {
      console.log("[PROBE] res.json-called", {
        responseDelayMs,
        elapsedMs: elapsedFrom(requestStartMs),
      });

      setTimeout(() => {
        console.log("[PROBE] delayed-send-attempt", {
          responseDelayMs,
          elapsedMs: elapsedFrom(requestStartMs),
          destroyed: res.destroyed,
          writableEnded: res.writableEnded,
        });

        if (res.destroyed || res.writableEnded) {
          console.warn("[PROBE] delayed-send-skipped", {
            responseDelayMs,
            elapsedMs: elapsedFrom(requestStartMs),
          });
          return;
        }

        originalJson(body);
      }, responseDelayMs);

      return res;
    }) as Response["json"];

    next();
  });
}

async function startServer(): Promise<http.Server> {
  const wrappedApp = express();
  attachProbe(wrappedApp);
  wrappedApp.use(createApp());

  const server = http.createServer(wrappedApp);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, () => resolve());
  });

  console.log("[PROBE] server-listening", { port: PORT });
  return server;
}

async function runDelay(responseDelayMs: number): Promise<void> {
  const startMs = nowMs();
  const sessionId = `threshold_${responseDelayMs}_${Date.now()}`;
  console.log("[CLIENT] OUT", { responseDelayMs, sessionId, timeoutMs: TIMEOUT_MS });

  try {
    await axios.post(
      `http://127.0.0.1:${PORT}/decision/next`,
      { text: "مرحبا", sessionId },
      {
        timeout: TIMEOUT_MS,
        headers: {
          "x-probe-delay-ms": String(responseDelayMs),
        },
      },
    );

    console.log("[CLIENT] IN", {
      responseDelayMs,
      elapsedMs: elapsedFrom(startMs),
      outcome: "success",
    });
  } catch (error) {
    if (axios.isAxiosError(error)) {
      console.error("[CLIENT] ERROR", {
        responseDelayMs,
        elapsedMs: elapsedFrom(startMs),
        code: error.code,
        message: error.message,
      });
      return;
    }

    console.error("[CLIENT] ERROR", { responseDelayMs, elapsedMs: elapsedFrom(startMs), error });
  }
}

async function main(): Promise<void> {
  const server = await startServer();
  try {
    for (const delay of DELAYS) {
      await runDelay(delay);
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
    console.log("[PROBE] server-closed");
  }
}

main().catch((error) => {
  console.error("[PROBE] fatal", error);
  process.exitCode = 1;
});
