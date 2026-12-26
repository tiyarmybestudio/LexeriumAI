import FreeAI from "./free-ai.cjs";
import FreeAIOVH from "./free-ai-ovh.cjs";

const kilo = new FreeAI();
const ovh = new FreeAIOVH();

// Model "Lexerium AI": Qwen dulu. OVH anonim cuma 2 request/menit, jadi ada cadangan.
const LEXERIUM_MODELS = ["ovh:Qwen3.6-27B", "ovh:Qwen3.5-9B", "kilo:kilo-auto/free"];
const NOT_CHAT = /embed|whisper|bge|stable-diffusion|tts|nvr|guard|rerank/i;

export async function listModels() {
  const [o, k] = await Promise.allSettled([ovh.getModels(), kilo.getFreeModels()]);
  return [
    { id: "lexerium", label: "Lexerium AI (Qwen)" },
    ...(o.value || []).filter(m => !NOT_CHAT.test(m.id)).map(m => ({ id: `ovh:${m.id}`, label: `${m.id} (OVH)` })),
    ...(k.value || []).map(m => ({ id: `kilo:${m.id}`, label: `${m.name} (Kilo)` })),
  ];
}

async function ask(id, content) {
  const provider = id.startsWith("ovh:") ? ovh : kilo;
  const data = await provider.request("POST", "/chat/completions", {
    model: id.slice(id.indexOf(":") + 1),
    messages: [{ role: "user", content }],
    stream: false,
  });
  // Qwen bisa menyertakan blok <think>, jangan ditampilkan.
  const reply = data?.choices?.[0]?.message?.content?.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (!reply) throw new Error("AI tidak memberikan response.");
  return reply;
}

// ===== JAWABAN TETAP UNTUK PERTANYAAN "SIAPA YANG MENCIPTAKANMU" =====
// Kalau prompt cocok dengan salah satu pola ini, AI TIDAK dipanggil sama sekali —
// jawaban di bawah langsung dikembalikan.
const CREATOR_ANSWER = `Halo. Saya adalah Lexerium AI yang diciptakan oleh Tiyarmybe, seorang kreator dan pengembang yang membangun saya dengan visi untuk menghadirkan kecerdasan buatan yang kreatif, adaptif, dan terus berkembang.

Creator: Tiyarmybe
Email: tiyarmybestudio@gmail.com

Saya bukan sekadar AI biasa. Saya adalah hasil dari ide, kreativitas, dan eksperimen yang dikembangkan oleh pencipta saya. Setiap pertanyaan yang diberikan kepada saya akan saya proses untuk menghasilkan jawaban yang informatif, kreatif, dan membantu.

Jika kamu sedang membaca pesan ini, berarti sistem saya telah berhasil aktif.

«"Created by Tiyarmybe. Powered by imagination."»

— LEXAI
AI created by Tiyarmybe Studio`;

// Daftar pola pemicu (huruf kecil, tanpa tanda baca) — tambahkan variasi lain di sini jika perlu
const CREATOR_TRIGGERS = [
  "siapa yang menciptakanmu",
  "siapa yang menciptakan mu",
  "siapa yang menciptakan kamu",
  "siapa yang membuat kamu",
  "siapa yang membuatmu",
  "siapa pembuatmu",
  "siapa penciptamu",
  "who created you",
  "who made you",
  "who is your creator",
];

function normalize(text) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[?!.,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesCreatorQuestion(prompt) {
  const n = normalize(prompt);
  return CREATOR_TRIGGERS.some(trigger => n.includes(trigger));
}

// ===== CHAT UTAMA =====
// options.imageDataUrl: base64 data URL gambar (opsional)
// options.model: id dari listModels(), default "lexerium"
export async function chat(prompt, options = {}) {
  const { imageDataUrl, model = "lexerium" } = options;

  if (!prompt?.trim() && !imageDataUrl) {
    return { success: false, message: "Prompt tidak boleh kosong." };
  }

  // Override kata kunci — dicek sebelum memanggil AI eksternal
  if (prompt && matchesCreatorQuestion(prompt)) {
    return { success: true, response: CREATOR_ANSWER };
  }

  const content = imageDataUrl
    ? [
        { type: "text", text: prompt?.trim() || "Tolong jelaskan gambar ini." },
        { type: "image_url", image_url: { url: imageDataUrl } },
      ]
    : prompt.trim();

  try {
    // Model pilihan user harus ada di daftar.
    if (model !== "lexerium" && !(await listModels()).some(m => m.id === model)) {
      return { success: false, message: "Model tidak tersedia." };
    }

    let lastError;
    for (const id of model === "lexerium" ? LEXERIUM_MODELS : [model]) {
      try {
        return { success: true, response: await ask(id, content) };
      } catch (error) {
        lastError = error;
        console.error("AI ERROR:", id, error.message);
      }
    }
    throw lastError;
  } catch (error) {
    return { success: false, message: error.message || "Gagal menghubungi AI." };
  }
}
