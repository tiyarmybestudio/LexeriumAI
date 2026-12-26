/*
 * Creator: Nazz Dev
 * Source: https://api.kilo.ai/api/gateway (Kilo Gateway - Keyless Free Lane)
 *
 * Note: Snippet Free AI tanpa API key, support list model gratis live & custom system prompt
 * Usage:
 *   node free-ai.js "Apa itu REST API?"
 *   node free-ai.js "Jelasin singkat" --model="kilo-auto/free" --system="Jawab pakai bahasa gaul"
 *   node free-ai.js --models
 */

const https = require("https");

const BASE_HOST = "api.kilo.ai";
const BASE_PATH = "/api/gateway";
const DEFAULT_MODEL = "kilo-auto/free";
const MODEL_CACHE_TTL = 3600 * 1000; // 1 jam

const UA =
  "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36";

const modelsCache = { at: 0, data: null };

class FreeAI {
  constructor(defaultModel = DEFAULT_MODEL) {
    this.defaultModel = defaultModel;
  }

  request(method, path, body = null, timeout = 45000) {
    return new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : null;
      const options = {
        hostname: BASE_HOST,
        path: `${BASE_PATH}${path}`,
        method,
        timeout,
        headers: {
          "User-Agent": UA,
          Accept: "application/json",
        },
      };

      if (payload) {
        options.headers["Content-Type"] = "application/json";
        options.headers["Content-Length"] = Buffer.byteLength(payload);
      }

      const req = https.request(options, (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(raw);
          } catch {
            const snippet = raw.replace(/\s+/g, " ").slice(0, 180);
            return reject(
              new Error(`Invalid JSON (HTTP ${res.statusCode}): ${snippet}`)
            );
          }

          if (res.statusCode >= 400) {
            const msg =
              parsed?.error?.message ||
              parsed?.message ||
              parsed?.error ||
              `HTTP Error ${res.statusCode}`;
            return reject(new Error(msg));
          }

          resolve(parsed);
        });
      });

      req.on("timeout", () => {
        req.destroy(new Error(`Request timeout setelah ${timeout} ms`));
      });
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  async getFreeModels(forceRefresh = false) {
    if (
      !forceRefresh &&
      modelsCache.data &&
      Date.now() - modelsCache.at < MODEL_CACHE_TTL
    ) {
      return modelsCache.data;
    }

    const res = await this.request("GET", "/models");
    const list = Array.isArray(res?.data) ? res.data : [];

    const free = list
      .filter((m) => {
        const id = String(m?.id || "");
        if (m?.isFree === true || m?.is_free === true) return true;
        return (
          id === "kilo-auto/free" ||
          id === "openrouter/free" ||
          id.endsWith(":free") ||
          id.endsWith("-free")
        );
      })
      .map((m) => ({
        id: m.id,
        name: m.name || m.id,
        context_length: m.context_length || null,
      }));

    modelsCache.data = free;
    modelsCache.at = Date.now();
    return free;
  }

  async chat(prompt, options = {}) {
    const text = String(prompt || "").trim();
    if (!text) throw new Error("Prompt tidak boleh kosong");

    const model = options.model || this.defaultModel;
    const system = options.system ? String(options.system).trim() : null;
    const messages = [];

    if (system) messages.push({ role: "system", content: system });
    if (Array.isArray(options.history)) {
      for (const h of options.history) {
        if (h?.role && h?.content) {
          messages.push({ role: h.role, content: String(h.content) });
        }
      }
    }
    messages.push({ role: "user", content: text });

    const body = {
      model,
      messages,
      stream: false,
    };
    if (typeof options.temperature === "number") {
      body.temperature = options.temperature;
    }
    if (typeof options.max_tokens === "number") {
      body.max_tokens = options.max_tokens;
    }

    const res = await this.request("POST", "/chat/completions", body);
    const choice = res?.choices?.[0];
    const reply = choice?.message?.content;

    if (!reply) {
      throw new Error("Respons AI kosong atau format tidak sesuai");
    }

    return {
      model: res?.model || model,
      answer: String(reply).trim(),
      finish_reason: choice?.finish_reason || null,
      usage: res?.usage || null,
    };
  }
}

function parseArgs(argv) {
  const out = { prompt: [], model: null, system: null, listModels: false };
  for (const arg of argv) {
    if (arg === "--models") out.listModels = true;
    else if (arg.startsWith("--model=")) out.model = arg.slice(8);
    else if (arg.startsWith("--system=")) out.system = arg.slice(9);
    else out.prompt.push(arg);
  }
  return { ...out, prompt: out.prompt.join(" ").trim() };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const ai = new FreeAI();

  if (!args.listModels && !args.prompt) {
    console.error(
      JSON.stringify(
        {
          status: false,
          creator: "Nazz Dev",
          message:
            'Usage: node free-ai.js "pertanyaan" [--model=kilo-auto/free] [--system="..."] | node free-ai.js --models',
        },
        null,
        2
      )
    );
    process.exit(1);
  }

  try {
    const start = Date.now();
    const result = args.listModels
      ? { total: 0, models: await ai.getFreeModels() }
      : await ai.chat(args.prompt, {
          model: args.model || DEFAULT_MODEL,
          system: args.system,
        });

    if (args.listModels) result.total = result.models.length;

    console.log(
      JSON.stringify(
        {
          status: true,
          creator: "Nazz Dev",
          result,
          runtime: `${Date.now() - start} ms`,
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error(
      JSON.stringify(
        {
          status: false,
          creator: "Nazz Dev",
          message: err.message,
        },
        null,
        2
      )
    );
    process.exit(1);
  }
}

if (require.main === module) {
  main();
} else {
  module.exports = FreeAI;
}
