/**
 * Encryption at rest for tokens and secrets (AES-256-GCM, Web Crypto, works in every runtime).
 * The key lives only in the TOKEN_ENC_KEY environment variable on Vercel, never in the database,
 * so a leaked database alone gives away nothing usable.
 */
const PREFIX = "enc1:";
const enc = new TextEncoder();
const dec = new TextDecoder();
let keyPromise: Promise<CryptoKey> | null = null;

function b64(buf: Uint8Array): string {
  let s = "";
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

function key(): Promise<CryptoKey> {
  if (!keyPromise) {
    const raw = process.env.TOKEN_ENC_KEY;
    if (!raw) throw new Error("TOKEN_ENC_KEY is not set; refusing to store secrets unencrypted.");
    const bytes = unb64(raw.trim().replace(/-/g, "+").replace(/_/g, "/"));
    if (bytes.length !== 32) throw new Error("TOKEN_ENC_KEY must be 32 random bytes, base64-encoded.");
    keyPromise = crypto.subtle.importKey("raw", bytes as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  return keyPromise;
}

export function isEncrypted(v: string): boolean {
  return v.startsWith(PREFIX);
}

export async function seal(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), enc.encode(plain)));
  return `${PREFIX}${b64(iv)}:${b64(ct)}`;
}

/** Values written before encryption was switched on are returned as they are. */
export async function open(value: string): Promise<string> {
  if (!isEncrypted(value)) return value;
  const [iv, ct] = value.slice(PREFIX.length).split(":");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) as BufferSource }, await key(), unb64(ct) as BufferSource);
  return dec.decode(pt);
}
