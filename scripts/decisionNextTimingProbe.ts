import http from "http";
import util from "util";
import express, { type Request, type Response } from "express";
import axios from "axios";

import { createApp } from "../src/app.js";

type ScenarioResult = {
  name: string;
  ok: boolean;
  elapsedMs: number;
  code?: string;
  stage?: string;
  message?: string;
};

const PORT = 4100;
const TIMEOUT_MS = 15000;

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
    .map((arg) => {
      if (typeof arg === "string") return arg;
      return util.inspect(arg, {
        depth: 6,
        breakLength: 140,
        maxArrayLength: 20,
        colors: false,
        compact: true,
      });
    })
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

function attachDecisionProbe(app: express.Express): void {
  app.use((req: Request, res: Response, next) => {
    if (req.method !== "POST" || req.path !== "/decision/next") {
      next();
      return;
    }

    const requestStartMs = nowMs();
    const delayHeader = req.header("x-probe-delay-ms");
    const responseDelayMs = delayHeader ? Number(delayHeader) : 0;
    const originalJson = res.json.bind(res);
    let jsonCalled = false;

    console.log("[PROBE] request-start", {
      method: req.method,
      path: req.path,
      responseDelayMs,
    });

    req.on("aborted", () => {
      console.warn("[PROBE] request-aborted", {
        elapsedMs: elapsedFrom(requestStartMs),
      });
    });

    res.on("finish", () => {
      console.log("[PROBE] response-finish", {
        elapsedMs: elapsedFrom(requestStartMs),
        statusCode: res.statusCode,
        headersSent: res.headersSent,
        writableEnded: res.writableEnded,
        writableFinished: res.writableFinished,
      });
    });

    res.on("close", () => {
      console.log("[PROBE] response-close", {
        elapsedMs: elapsedFrom(requestStartMs),
        statusCode: res.statusCode,
        headersSent: res.headersSent,
        writableEnded: res.writableEnded,
        writableFinished: res.writableFinished,
        destroyed: res.destroyed,
        jsonCalled,
      });
    });

    res.json = ((body: unknown) => {
      jsonCalled = true;
      const bodyText = JSON.stringify(body);
      const payloadBytes = Buffer.byteLength(bodyText, "utf8");
      console.log("[PROBE] res.json-called", {
        elapsedMs: elapsedFrom(requestStartMs),
        payloadBytes,
        statusCode: res.statusCode,
      });

      if (responseDelayMs > 0) {
        setTimeout(() => {
          console.log("[PROBE] delayed-send-attempt", {
            elapsedMs: elapsedFrom(requestStartMs),
            responseDelayMs,
            destroyed: res.destroyed,
            writableEnded: res.writableEnded,
          });

          if (res.destroyed || res.writableEnded) {
            console.warn("[PROBE] delayed-send-skipped", {
              elapsedMs: elapsedFrom(requestStartMs),
            });
            return;
          }

          originalJson(body);
        }, responseDelayMs);
        return res;
      }

      return originalJson(body);
    }) as Response["json"];

    next();
  });
}

async function startServer(): Promise<http.Server> {
  const wrappedApp = express();
  attachDecisionProbe(wrappedApp);
  wrappedApp.use(createApp());

  const server = http.createServer(wrappedApp);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, () => resolve());
  });

  console.log("[PROBE] server-listening", { port: PORT });
  return server;
}

async function runScenario(name: string, text: string, responseDelayMs: number): Promise<ScenarioResult> {
  const sessionId = `${name}_${Date.now()}`;
  const startMs = nowMs();

  console.log("[CLIENT] VOICE API OUT", {
    name,
    sessionId,
    text,
    timeoutMs: TIMEOUT_MS,
    responseDelayMs,
  });

  try {
    const response = await axios.post(
      `http://127.0.0.1:${PORT}/decision/next`,
      { text, sessionId },
      {
        timeout: TIMEOUT_MS,
        headers: {
          "Content-Type": "application/json",
          ...(responseDelayMs > 0 ? { "x-probe-delay-ms": String(responseDelayMs) } : {}),
        },
        validateStatus: () => true,
      },
    );

    const elapsedMs = elapsedFrom(startMs);
    console.log("[CLIENT] VOICE API IN", {
      name,
      elapsedMs,
      status: response.status,
      stage: response.data?.stage,
      message: response.data?.message,
      audioBase64Length: typeof response.data?.audioBase64 === "string" ? response.data.audioBase64.length : 0,
    });

    return {
      name,
      ok: true,
      elapsedMs,
      stage: response.data?.stage,
      message: response.data?.message,
    };
  } catch (error) {
    const elapsedMs = elapsedFrom(startMs);
    if (axios.isAxiosError(error)) {
      console.error("[CLIENT] VOICE API ERROR", {
        name,
        elapsedMs,
        code: error.code,
        message: error.message,
        responseStatus: error.response?.status,
      });

      return {
        name,
        ok: false,
        elapsedMs,
        code: error.code,
      };
    }

    console.error("[CLIENT] VOICE API ERROR", {
      name,
      elapsedMs,
      error,
    });

    return {
      name,
      ok: false,
      elapsedMs,
      code: "UNKNOWN",
    };
  }
}

async function main(): Promise<void> {
  const server = await startServer();

  try {
    const results: ScenarioResult[] = [];

    results.push(await runScenario("actual-tts", "بدي احجز موعد", 0));
    results.push(await runScenario("threshold-14800", "مرحبا", 14800));
    results.push(await runScenario("threshold-14900", "مرحبا", 14900));
    results.push(await runScenario("threshold-15000", "مرحبا", 15000));
    results.push(await runScenario("threshold-15100", "مرحبا", 15100));

    console.log("[SUMMARY]", results);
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
