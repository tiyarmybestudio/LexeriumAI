// Install ke layar utama: manifest, service worker, dan ikon (logo yang sama dengan website).
const ICON_URL = "https://files.catbox.moe/21fkob.png";
let icon;

async function getIcon() {
  if (icon) return icon;
  const res = await fetch(ICON_URL, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Icon HTTP ${res.status}`);
  return (icon = Buffer.from(await res.arrayBuffer()));
}

// Ukuran asli dibaca dari header PNG, karena Chrome menolak ukuran yang tidak cocok.
export const pngSize = png => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;

export async function servePwa(path, res) {
  const send = (type, body) => {
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "public, max-age=86400" });
    res.end(body);
  };
  // Tanpa cache: service worker hanya supaya website bisa di-install.
  if (path === "/sw.js") return send("text/javascript", 'self.addEventListener("fetch", () => {});');
  if (path === "/icon.png" || path === "/favicon.ico") return send("image/png", await getIcon());
  send("application/manifest+json", JSON.stringify({
    name: "Lexerium AI",
    short_name: "Lexerium",
    start_url: "/",
    display: "standalone",
    background_color: "#05060b",
    theme_color: "#05060b",
    icons: [{ src: "/icon.png", sizes: pngSize(await getIcon()), type: "image/png" }],
  }));
}
