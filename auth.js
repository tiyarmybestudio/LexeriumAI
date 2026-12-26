import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import User from "./models/User.js";

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

export const SESSION_COOKIE = "lx_session";
export const GUEST_COUNT_COOKIE = "lx_guest_count";
export const FREE_MESSAGE_LIMIT = 3;

// Verifikasi credential (ID token) dari Google Identity Services di frontend,
// lalu cari atau buat user baru di MongoDB.
export async function verifyGoogleCredential(credential) {
  const ticket = await googleClient.verifyIdToken({
    idToken: credential,
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  const payload = ticket.getPayload();

  let user = await User.findOne({ googleId: payload.sub });
  if (!user && payload.email_verified) {
    // Akun yang dibuat lewat link email dipakai lagi, bukan diduplikat.
    user = await User.findOneAndUpdate(
      { googleId: `email:${payload.email.toLowerCase()}` },
      { googleId: payload.sub },
      { new: true }
    );
  }
  if (!user) {
    user = await User.create({
      googleId: payload.sub,
      email: payload.email,
      name: payload.name,
      avatar: payload.picture,
    });
  }
  return user;
}

export function createSessionToken(userId) {
  return jwt.sign({ uid: userId }, process.env.JWT_SECRET, { expiresIn: "30d" });
}

// Mengembalikan user dari cookie sesi, atau null kalau tidak login/tidak valid
export async function getUserFromSession(cookies) {
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.uid);
    return user || null;
  } catch (err) {
    return null;
  }
}

export function toPublicUser(user) {
  return { id: user._id, name: user.name, email: user.email, avatar: user.avatar };
}

// Menghapus cookie sesi (dipakai untuk logout maupun setelah hapus akun)
export function clearSessionCookie(res) {
  const expired = `${SESSION_COOKIE}=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax`;
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", [expired]);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, expired]);
  } else {
    res.setHeader("Set-Cookie", [existing, expired]);
  }
}

// ===== LOGIN LEWAT LINK EMAIL =====
export function createEmailToken(email) {
  return jwt.sign({ email, purpose: "email-login" }, process.env.JWT_SECRET, { expiresIn: "15m" });
}

// Melempar error kalau token tidak valid, kedaluwarsa, atau bukan token login email.
export function readEmailToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  if (decoded.purpose !== "email-login") throw new Error("Token bukan untuk login email");
  return decoded.email;
}

export async function findOrCreateEmailUser(email) {
  return (
    (await User.findOne({ email })) ||
    (await User.create({ googleId: `email:${email}`, email, name: email.split("@")[0] }))
  );
}

// Kirim link lewat Brevo (HTTP API, tanpa dependency tambahan).
export async function sendLoginEmail(email, link) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      sender: { name: "Lexerium AI", email: process.env.EMAIL_FROM },
      to: [{ email }],
      subject: "Link login Lexerium AI",
      textContent: `Klik link ini untuk login (berlaku 15 menit):\n\n${link}\n\nAbaikan email ini kalau kamu tidak memintanya.`,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Brevo HTTP ${res.status}: ${await res.text()}`);
}
