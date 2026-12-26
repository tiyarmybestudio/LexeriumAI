/*
 * Creator: Nazz Dev
 * Source: https://oai.endpoints.kepler.ai.cloud.ovh.net/v1 (OVHcloud AI Endpoints)
 *
 * Note: Snippet Free AI anonymous (2 RPM/IP/model) dengan auto-fallback antar model saat kena 429
 * Usage:
 *   node free-ai-ovh.js "Apa itu REST API?"
 *   node free-ai-ovh.js "Jelasin singkat" --model="Meta-Llama-3_3-70B-Instruct" --system="Jawab santai"
 *   node free-ai-ovh.js --models
 */

const https = require("https");

const BASE_HOST = "oai.endpoints.kepler.ai.cloud.ovh.net";
const BASE_PATH = "/v1";
const DEFAULT_MODEL = "gpt-oss-120b";
const MODEL_CACHE_TTL = 3600 * 1000; // 1 jam

const FALLBACK_MODELS = [
  "gpt-oss-120b",
  "Meta-Llama-3_3-70B-Instruct",
  "Qwen3.6-27B",
  "Mistral-Small-3.2-24B-Instruct-2506",
  "gpt-oss-20b",
  "Qwen3.5-9B",
];

const UA =
  "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36";

const modelsCache = { at: 0, data: null };

class FreeAIOVH {
  constructor(options = {}) {
    this.defaultModel = options.model || DEFAULT_MODEL;
    this.apiKey = options.apiKey || process.env.OVH_AI_ENDPOINTS_ACCESS_TOKEN || null;
  }

  request(method, path, body = null, timeout = 45000) {
    return new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : null;
      const headers = {
        "User-Agent": UA,
        Accept: "application/json",
      };

      // Anonymous tidak butuh header Authorization; isi env/option jika punya token OVH
      if (this.apiKey) {
        headers.Authorization = `Bearer ${this.apiKey}`;
      }
      if (payload) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = Buffer.byteLength(payload);
      }

      const req = https.request(
        {
          hostname: BASE_HOST,
          path: `${BASE_PATH}${path}`,
          method,
          timeout,
          headers,
        },
        (res) => {
          let raw = "";
          res.on("data", (chunk) => (raw += chunk));
          res.on("end", () => {
            let parsed;
            try {
              parsed = JSON.parse(raw);
            } catch {
              const snippet = raw.replace(/\s+/g, " ").slice(0, 180);
              const err = new Error(`Invalid JSON (HTTP ${res.statusCode}): ${snippet}`);
              err.statusCode = res.statusCode;
              return reject(err);
            }

            if (res.statusCode >= 400) {
              const msg =
                parsed?.error?.message ||
                parsed?.message ||
                parsed?.error ||
                `HTTP Error ${res.statusCode}`;
              const err = new Error(msg);
              err.statusCode = res.statusCode;
              return reject(err);
            }

            resolve(parsed);
          });
        }
      );

      req.on("timeout", () => {
        req.destroy(new Error(`Request timeout setelah ${timeout} ms`));
      });
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  async getModels(forceRefresh = false) {
    if (
      !forceRefresh &&
      modelsCache.data &&
      Date.now() - modelsCache.at < MODEL_CACHE_TTL
    ) {
      return modelsCache.data;
    }

    const res = await this.request("GET", "/models");
    const list = Array.isArray(res?.data) ? res.data : [];
    const models = list.map((m) => ({
      id: m.id,
      owned_by: m.owned_by || null,
    }));

    modelsCache.data = models;
    modelsCache.at = Date.now();
    return models;
  }

  async chat(prompt, options = {}) {
    const text = String(prompt || "").trim();
    if (!text) throw new Error("Prompt tidak boleh kosong");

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

    const requested = options.model || this.defaultModel;
    const candidates = options.model
      ? [requested]
      : [requested, ...FALLBACK_MODELS.filter((m) => m !== requested)];

    let lastErr = null;
    for (const model of candidates) {
      const body = { model, messages, stream: false };
      if (typeof options.temperature === "number") body.temperature = options.temperature;
      if (typeof options.max_tokens === "number") body.max_tokens = options.max_tokens;

      try {
        const res = await this.request("POST", "/chat/completions", body);
        const choice = res?.choices?.[0];
        const reply = choice?.message?.content;

        if (!reply) {
          lastErr = new Error(`Respons kosong dari model ${model}`);
          continue;
        }

        return {
          model: res?.model || model,
          answer: String(reply).trim(),
          finish_reason: choice?.finish_reason || null,
          usage: res?.usage || null,
        };
      } catch (err) {
        lastErr = err;
        // Lanjut fallback jika rate limit (429) atau model tidak tersedia (404/503)
        if (![429, 404, 502, 503].includes(err.statusCode)) {
          throw err;
        }
      }
    }

    throw lastErr || new Error("Semua model fallback gagal merespons");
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
  const ai = new FreeAIOVH();

  if (!args.listModels && !args.prompt) {
    console.error(
      JSON.stringify(
        {
          status: false,
          creator: "Nazz Dev",
          message:
            'Usage: node free-ai-ovh.js "pertanyaan" [--model=gpt-oss-120b] [--system="..."] | node free-ai-ovh.js --models',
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
      ? { total: 0, models: await ai.getModels() }
      : await ai.chat(args.prompt, {
          model: args.model || undefined,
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
  module.exports = FreeAIOVH;
}
