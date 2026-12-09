const BASE = "https://animepahe.ng";
const MEGAPLAY_BASE = "https://megaplay.buzz";
const MAX_SEARCH_PAGES = 5;
const MAX_EPISODE_PAGES = 50;

const SOURCE_ENC_KEY = "i?LMTAx0Q6,:}50U";
const SOURCE_ENC_IV = "W0;27ToaUpl_P%'c";
const CDN_TOKEN_SECRET = "MpCdnT0k3n!9f2K#xQ7vL5mR8wN1pY4s";
const CDN_TOKEN_TTL_SEC = 90;

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/json,*/*",
  "Referer": BASE + "/"
};

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
let lastSeriesCache = { url: "", html: "" };

/**
 * Normalizes outbound HTTP calls across Sora/AnymeX fetchv2 builds and fetch fallback.
 */
async function soraFetch(url, extra = {}, method = "GET", body = null) {
  const headers = Object.assign({}, HEADERS, extra);
  let res = null;

  try {
    if (typeof fetchv2 === "function") {
      res = await fetchv2(url, headers, method, body);
    } else if (typeof fetch === "function") {
      res = await fetch(url, { method, headers, body });
    }
  } catch (e) {
    console.log("[Golden AnimePahe] Request error:", String(e));
    return null;
  }

  if (res === null || res === undefined) return null;

  if (typeof res === "string") {
    const raw = res;
    return {
      text: async () => raw,
      json: async () => JSON.parse(raw)
    };
  }

  if (typeof res === "object") {
    if (typeof res.text === "function") {
      return {
        ok: res.ok,
        status: res.status,
        text: async () => await res.text(),
        json: async () => {
          if (typeof res.json === "function") {
            try {
              return await res.json();
            } catch (_) {
              return JSON.parse(await res.text());
            }
          }
          return JSON.parse(await res.text());
        }
      };
    }

    const rawBody = res._data !== undefined
      ? res._data
      : res.body !== undefined
        ? res.body
        : res.data;

    if (rawBody !== undefined) {
      const textVal = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody);
      return {
        ok: res.ok,
        status: res.status,
        text: async () => textVal,
        json: async () => (typeof rawBody === "object" && rawBody !== null ? rawBody : JSON.parse(textVal))
      };
    }
  }

  return null;
}

async function getText(url, extra = {}) {
  const response = await soraFetch(url, extra, "GET", null);
  if (!response) return "";
  try {
    return String((await response.text()) || "");
  } catch (e) {
    return "";
  }
}

async function getJson(url, extra = {}, method = "GET", body = null) {
  const response = await soraFetch(url, extra, method, body);
  if (!response) return null;
  try {
    return await response.json();
  } catch (e) {
    return null;
  }
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&ndash;/g, "-")
    .replace(/&mdash;/g, "-")
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&hellip;/g, "...")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return isNaN(code) ? "" : String.fromCharCode(code);
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return isNaN(code) ? "" : String.fromCharCode(code);
    });
}

function clean(value) {
  return decodeEntities(
    String(value || "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function absoluteUrl(url, origin = BASE) {
  const raw = decodeEntities(String(url || "")).replace(/\s+/g, "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return "https:" + raw;
  return origin + (raw.startsWith("/") ? "" : "/") + raw;
}

function extractFirst(text, regex) {
  const m = String(text || "").match(regex);
  return m && m[1] ? m[1] : "";
}

function extractOrigin(url) {
  const m = String(url || "").match(/^(https?:\/\/[^/]+)/i);
  return m ? m[1] : BASE;
}

function parseQueryParam(url, name) {
  const re = new RegExp("[?&]" + name + "=([^&#]+)", "i");
  const m = String(url || "").match(re);
  if (!m) return "";
  try {
    return decodeURIComponent(m[1].replace(/\+/g, " "));
  } catch (e) {
    return m[1];
  }
}

/* ---------- Pure-JS UTF-8, Base64, AES-256-CBC, and HMAC-SHA256 ---------- */

function utf8ToBytes(str) {
  const s = String(str || "");
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const c2 = s.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function bytesToUtf8(bytes) {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if ((b1 & 0xe0) === 0xc0 && i < bytes.length) {
      const b2 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if ((b1 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else if ((b1 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const b4 = bytes[i++];
      let cp = ((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function base64DecodeBytes(input) {
  let s = String(input || "").replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+/=]/g, "");
  while (s.length % 4 !== 0) s += "=";
  const out = [];
  for (let i = 0; i < s.length; i += 4) {
    const e1 = B64_CHARS.indexOf(s.charAt(i));
    const e2 = B64_CHARS.indexOf(s.charAt(i + 1));
    const c3 = s.charAt(i + 2);
    const c4 = s.charAt(i + 3);
    const e3 = c3 === "=" ? 0 : B64_CHARS.indexOf(c3);
    const e4 = c4 === "=" ? 0 : B64_CHARS.indexOf(c4);
    if (e1 < 0 || e2 < 0) break;
    out.push((e1 << 2) | (e2 >> 4));
    if (c3 !== "=" && e3 >= 0) out.push(((e2 & 15) << 4) | (e3 >> 2));
    if (c4 !== "=" && e4 >= 0) out.push(((e3 & 3) << 6) | e4);
  }
  return new Uint8Array(out);
}

function base64DecodeUtf8(input) {
  return bytesToUtf8(base64DecodeBytes(input));
}

function base64UrlEncodeBytes(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const hasB2 = i + 1 < bytes.length;
    const hasB3 = i + 2 < bytes.length;
    const b2 = hasB2 ? bytes[i + 1] : 0;
    const b3 = hasB3 ? bytes[i + 2] : 0;
    out += B64_CHARS.charAt(b1 >> 2);
    out += B64_CHARS.charAt(((b1 & 3) << 4) | (b2 >> 4));
    if (hasB2) out += B64_CHARS.charAt(((b2 & 15) << 2) | (b3 >> 6));
    if (hasB3) out += B64_CHARS.charAt(b3 & 63);
  }
  return out.replace(/\+/g, "-").replace(/\//g, "_");
}

function padKeyBytes(str, length) {
  const src = utf8ToBytes(str);
  const out = new Uint8Array(length);
  for (let i = 0; i < Math.min(length, src.length); i++) out[i] = src[i];
  return out;
}

const AES_SBOX = new Uint8Array([
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
]);

const AES_INV_SBOX = (() => {
  const inv = new Uint8Array(256);
  for (let i = 0; i < 256; i++) inv[AES_SBOX[i]] = i;
  return inv;
})();

const AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

function gmul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    const hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return p;
}

function aes256ExpandKey(key) {
  const w = new Uint8Array(240);
  w.set(key.subarray(0, 32), 0);
  let bytesGenerated = 32;
  let rconIter = 0;
  const temp = new Uint8Array(4);
  while (bytesGenerated < 240) {
    for (let i = 0; i < 4; i++) temp[i] = w[bytesGenerated - 4 + i];
    if (bytesGenerated % 32 === 0) {
      const t = temp[0];
      temp[0] = AES_SBOX[temp[1]] ^ AES_RCON[rconIter++];
      temp[1] = AES_SBOX[temp[2]];
      temp[2] = AES_SBOX[temp[3]];
      temp[3] = AES_SBOX[t];
    } else if (bytesGenerated % 32 === 16) {
      for (let i = 0; i < 4; i++) temp[i] = AES_SBOX[temp[i]];
    }
    for (let i = 0; i < 4; i++) {
      w[bytesGenerated] = w[bytesGenerated - 32] ^ temp[i];
      bytesGenerated++;
    }
  }
  return w;
}

function aes256DecryptBlock(block, roundKeys) {
  const s = new Uint8Array(block);
  const addRoundKey = (round) => {
    const off = round * 16;
    for (let i = 0; i < 16; i++) s[i] ^= roundKeys[off + i];
  };
  const invShiftRows = () => {
    let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
    t = s[2]; s[2] = s[10]; s[10] = t;
    t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
  };
  const invSubBytes = () => {
    for (let i = 0; i < 16; i++) s[i] = AES_INV_SBOX[s[i]];
  };
  const invMixColumns = () => {
    for (let c = 0; c < 4; c++) {
      const i = c * 4;
      const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
      s[i] = gmul(a0, 14) ^ gmul(a1, 11) ^ gmul(a2, 13) ^ gmul(a3, 9);
      s[i + 1] = gmul(a0, 9) ^ gmul(a1, 14) ^ gmul(a2, 11) ^ gmul(a3, 13);
      s[i + 2] = gmul(a0, 13) ^ gmul(a1, 9) ^ gmul(a2, 14) ^ gmul(a3, 11);
      s[i + 3] = gmul(a0, 11) ^ gmul(a1, 13) ^ gmul(a2, 9) ^ gmul(a3, 14);
    }
  };

  addRoundKey(14);
  for (let round = 13; round >= 1; round--) {
    invShiftRows();
    invSubBytes();
    addRoundKey(round);
    invMixColumns();
  }
  invShiftRows();
  invSubBytes();
  addRoundKey(0);
  return s;
}

function aes256CbcDecrypt(cipherBytes, keyBytes, ivBytes) {
  if (!cipherBytes || cipherBytes.length === 0 || cipherBytes.length % 16 !== 0) return null;
  const roundKeys = aes256ExpandKey(keyBytes);
  const out = new Uint8Array(cipherBytes.length);
  let prev = ivBytes;
  for (let off = 0; off < cipherBytes.length; off += 16) {
    const block = cipherBytes.subarray(off, off + 16);
    const dec = aes256DecryptBlock(block, roundKeys);
    for (let i = 0; i < 16; i++) out[off + i] = dec[i] ^ prev[i];
    prev = block;
  }
  const pad = out[out.length - 1];
  if (pad < 1 || pad > 16) return null;
  for (let i = out.length - pad; i < out.length; i++) {
    if (out[i] !== pad) return null;
  }
  return out.subarray(0, out.length - pad);
}

const SHA256_K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
];

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(msg) {
  const len = msg.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const blocks = Math.ceil((len + 9) / 64);
  const buf = new Uint8Array(blocks * 64);
  buf.set(msg, 0);
  buf[len] = 0x80;
  const end = buf.length;
  buf[end - 8] = (bitLenHi >>> 24) & 0xff;
  buf[end - 7] = (bitLenHi >>> 16) & 0xff;
  buf[end - 6] = (bitLenHi >>> 8) & 0xff;
  buf[end - 5] = bitLenHi & 0xff;
  buf[end - 4] = (bitLenLo >>> 24) & 0xff;
  buf[end - 3] = (bitLenLo >>> 16) & 0xff;
  buf[end - 2] = (bitLenLo >>> 8) & 0xff;
  buf[end - 1] = bitLenLo & 0xff;

  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];
  const w = new Array(64);

  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = H[0], b = H[1], c = H[2], d = H[3];
    let e = H[4], f = H[5], g = H[6], h = H[7];

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    out[i * 4] = (H[i] >>> 24) & 0xff;
    out[i * 4 + 1] = (H[i] >>> 16) & 0xff;
    out[i * 4 + 2] = (H[i] >>> 8) & 0xff;
    out[i * 4 + 3] = H[i] & 0xff;
  }
  return out;
}

function hmacSha256(keyBytes, msgBytes) {
  let k = keyBytes;
  if (k.length > 64) k = sha256Bytes(k);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const b = i < k.length ? k[i] : 0;
    ipad[i] = b ^ 0x36;
    opad[i] = b ^ 0x5c;
  }
  const inner = new Uint8Array(64 + msgBytes.length);
  inner.set(ipad, 0);
  inner.set(msgBytes, 64);
  const innerHash = sha256Bytes(inner);
  const outer = new Uint8Array(64 + 32);
  outer.set(opad, 0);
  outer.set(innerHash, 64);
  return sha256Bytes(outer);
}

/* ---------- Search ---------- */

function parseSearchArticles(html, seen) {
  const results = [];
  const articleRe = /<article\b[^>]*>[\s\S]*?<\/article>/gi;
  let match;
  while ((match = articleRe.exec(html)) !== null) {
    const block = match[0];
    const href = absoluteUrl(extractFirst(block, /<a[^>]+href=["']([^"']+)["']/i));
    if (!href || seen[href]) continue;

    const headline = extractFirst(block, /<h2[^>]*itemprop=["']headline["'][^>]*>([\s\S]*?)<\/h2>/i)
      || extractFirst(block, /<h2[^>]*>([\s\S]*?)<\/h2>/i)
      || extractFirst(block, /<a[^>]+title=["']([^"']+)["']/i);
    const title = clean(headline);
    if (!title) continue;

    const imageRaw = extractFirst(block, /<img[^>]+src=["']([^"']+)["']/i)
      || extractFirst(block, /<img[^>]+data-src=["']([^"']+)["']/i)
      || extractFirst(block, /<img[^>]+data-lazy-src=["']([^"']+)["']/i);

    seen[href] = true;
    results.push({
      title: title,
      image: absoluteUrl(imageRaw),
      href: href
    });
  }
  return results;
}

function getNextSearchUrl(html, currentPage) {
  const pag = extractFirst(html, /(<div[^>]*class=["'][^"']*pagination[^"']*["'][^>]*>[\s\S]*?<\/div>)/i);
  if (!pag) return "";
  const nextHref = extractFirst(pag, /<a[^>]+class=["'][^"']*next[^"']*["'][^>]+href=["']([^"']+)["']/i)
    || extractFirst(pag, /<a[^>]+href=["']([^"']+)["'][^>]+class=["'][^"']*next[^"']*["']/i);
  if (nextHref) return absoluteUrl(nextHref);

  const pageRe = new RegExp('<a[^>]+href=["\']([^"\']*\\/page\\/' + (currentPage + 1) + '\\/[^"\']*)["\']', "i");
  const fallbackHref = extractFirst(pag, pageRe);
  return fallbackHref ? absoluteUrl(fallbackHref) : "";
}

async function searchHtmlPages(query) {
  const seen = {};
  const all = [];
  let nextUrl = BASE + "/?s=" + encodeURIComponent(query);

  for (let page = 1; page <= MAX_SEARCH_PAGES && nextUrl; page++) {
    const html = await getText(nextUrl);
    if (!html) break;
    const pageItems = parseSearchArticles(html, seen);
    if (pageItems.length === 0) break;
    for (let i = 0; i < pageItems.length; i++) all.push(pageItems[i]);
    nextUrl = getNextSearchUrl(html, page);
  }
  return all;
}

async function searchAjaxFallback(query) {
  const data = await getJson(
    BASE + "/wp-admin/admin-ajax.php",
    {
      "Accept": "application/json, */*",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest"
    },
    "POST",
    "action=ts_ac_do_search&ts_ac_query=" + encodeURIComponent(query)
  );
  if (!data || !Array.isArray(data.series)) return [];

  const results = [];
  const seen = {};
  for (const group of data.series) {
    if (!group || !Array.isArray(group.all)) continue;
    for (const item of group.all) {
      const href = absoluteUrl(item.post_link);
      const title = clean(item.post_title);
      if (!href || !title || seen[href]) continue;
      seen[href] = true;
      results.push({
        title: title,
        image: absoluteUrl(item.post_image),
        href: href
      });
    }
  }
  return results;
}

async function searchResults(keyword) {
  try {
    const query = String(keyword || "").trim();
    if (!query) return JSON.stringify([]);

    const htmlResults = await searchHtmlPages(query);
    if (htmlResults.length > 0) return JSON.stringify(htmlResults);

    const ajaxResults = await searchAjaxFallback(query);
    return JSON.stringify(ajaxResults);
  } catch (e) {
    console.log("[Golden AnimePahe] Search error:", String(e));
    return JSON.stringify([]);
  }
}

/* ---------- Series Resolution, Details, and Episodes ---------- */

async function resolveSeriesHtml(url) {
  const targetUrl = absoluteUrl(url);
  if (!targetUrl) return { url: "", html: "" };

  if (lastSeriesCache.url === targetUrl && lastSeriesCache.html) {
    return { url: targetUrl, html: lastSeriesCache.html };
  }

  let html = await getText(targetUrl);
  if (!html) return { url: targetUrl, html: "" };

  const looksLikeSeries = /\/series\//i.test(targetUrl) || /class=["'][^"']*eplister/i.test(html);
  if (!looksLikeSeries) {
    const seriesHref = extractFirst(html, /<div[^>]*class=["'][^"']*nvsc[^"']*["'][^>]*>[\s\S]*?<a[^>]+href=["']([^"']+)["']/i)
      || extractFirst(html, /<a[^>]+href=["'](https?:\/\/[^"']+\/series\/[^"']+)["'][^>]*>[\s\S]*?All Episodes/i)
      || extractFirst(html, /href=["'](https?:\/\/[^"']+\/series\/[^"']+\/)["']/i);
    const resolvedUrl = absoluteUrl(seriesHref);
    if (resolvedUrl && resolvedUrl !== targetUrl) {
      const seriesHtml = await getText(resolvedUrl);
      if (seriesHtml) {
        lastSeriesCache = { url: resolvedUrl, html: seriesHtml };
        return { url: resolvedUrl, html: seriesHtml };
      }
    }
  }

  if (looksLikeSeries) {
    lastSeriesCache = { url: targetUrl, html: html };
  }
  return { url: targetUrl, html: html };
}

async function extractDetails(url) {
  try {
    const { html } = await resolveSeriesHtml(url);
    if (!html) {
      return JSON.stringify([{
        description: "No description available",
        aliases: "",
        airdate: ""
      }]);
    }

    const synpBlock = extractFirst(
      html,
      /<div[^>]*class=["'][^"']*bixbox[^"']*synp[^"']*["'][^>]*>[\s\S]*?<div[^>]*class=["'][^"']*entry-content[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/i
    ) || extractFirst(
      html,
      /<div[^>]*itemprop=["']description["'][^>]*>([\s\S]*?)<\/div>/i
    );

    const metaDesc = extractFirst(
      html,
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i
    );

    const description = clean(synpBlock || metaDesc) || "No description available";

    const aliases = clean(
      extractFirst(html, /<span[^>]*class=["']alter["'][^>]*>([\s\S]*?)<\/span>/i)
    );

    const airdate = clean(
      extractFirst(html, /<b>\s*Released:\s*<\/b>\s*([^<]+)/i)
      || extractFirst(html, /<b>\s*Released on:\s*<\/b>\s*<time[^>]*>([\s\S]*?)<\/time>/i)
    );

    return JSON.stringify([{
      description: description,
      aliases: aliases,
      airdate: airdate
    }]);
  } catch (e) {
    console.log("[Golden AnimePahe] Details error:", String(e));
    return JSON.stringify([{
      description: "No description available",
      aliases: "",
      airdate: ""
    }]);
  }
}

function parseEpisodeNumber(numText, titleText, href) {
  const rawNum = clean(numText);
  if (/^\d+(?:\.\d+)?$/.test(rawNum)) {
    return parseFloat(rawNum);
  }
  const numFromText = rawNum.match(/(\d+(?:\.\d+)?)/);
  if (numFromText) return parseFloat(numFromText[1]);

  const titleMatch = clean(titleText).match(/(?:Episode|Ep\.?)\s*(\d+(?:\.\d+)?)/i);
  if (titleMatch) return parseFloat(titleMatch[1]);

  const hrefMatch = String(href || "").match(/-episode-(\d+(?:\.\d+)?)/i);
  if (hrefMatch) return parseFloat(hrefMatch[1]);

  return NaN;
}

function parseEpisodesFromHtml(html, episodes, seenHrefs, seenNumbers) {
  const listSection = extractFirst(
    html,
    /<div[^>]*class=["'][^"']*eplister[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i
  ) || html;

  const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let liMatch;
  let added = 0;

  while ((liMatch = liRe.exec(listSection)) !== null) {
    const item = liMatch[1];
    const href = absoluteUrl(extractFirst(item, /<a[^>]+href=["']([^"']+)["']/i));
    if (!href || seenHrefs[href]) continue;

    const numText = extractFirst(item, /<div[^>]*class=["'][^"']*epl-num[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const titleText = extractFirst(item, /<div[^>]*class=["'][^"']*epl-title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const number = parseEpisodeNumber(numText, titleText, href);
    if (isNaN(number)) continue;

    // Keep the first (latest/Full HD) upload when eplister contains duplicate entries for the same episode number.
    const numKey = String(number);
    if (seenNumbers[numKey]) continue;

    seenHrefs[href] = true;
    seenNumbers[numKey] = true;
    episodes.push({ href: href, number: number });
    added++;
  }

  return added;
}

function getNextEpisodePageUrl(html) {
  const eplIdx = html.search(/class=["'][^"']*eplister/i);
  if (eplIdx < 0) return "";
  const afterEpl = html.slice(eplIdx, eplIdx + 100000);
  const ulEnd = afterEpl.indexOf("</ul>");
  if (ulEnd < 0) return "";
  const tail = afterEpl.slice(ulEnd, ulEnd + 2000);
  const nextHref = extractFirst(tail, /<a[^>]+class=["'][^"']*(?:next|r)[^"']*["'][^>]+href=["']([^"']+)["']/i)
    || extractFirst(tail, /<a[^>]+href=["']([^"']+)["'][^>]+class=["'][^"']*(?:next|r)[^"']*["']/i);
  return nextHref ? absoluteUrl(nextHref) : "";
}

async function extractEpisodes(url) {
  try {
    const resolved = await resolveSeriesHtml(url);
    if (!resolved.html) return JSON.stringify([]);

    const episodes = [];
    const seenHrefs = {};
    const seenNumbers = {};
    const visitedPages = {};
    let currentUrl = resolved.url;
    let currentHtml = resolved.html;

    for (let page = 1; page <= MAX_EPISODE_PAGES && currentHtml; page++) {
      if (currentUrl) visitedPages[currentUrl] = true;
      const added = parseEpisodesFromHtml(currentHtml, episodes, seenHrefs, seenNumbers);
      const nextUrl = getNextEpisodePageUrl(currentHtml);
      if (!nextUrl || visitedPages[nextUrl] || added === 0) break;
      currentUrl = nextUrl;
      currentHtml = await getText(nextUrl);
    }

    episodes.sort((a, b) => a.number - b.number);
    console.log("[Golden AnimePahe] Episodes found:", episodes.length);
    return JSON.stringify(episodes);
  } catch (e) {
    console.log("[Golden AnimePahe] Episodes error:", String(e));
    return JSON.stringify([]);
  }
}

/* ---------- Stream Resolution ---------- */

function collectEmbedUrls(html) {
  const embeds = [];
  const seen = {};

  function pushEmbed(rawUrl, label) {
    const cleanUrl = absoluteUrl(rawUrl);
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl) || seen[cleanUrl]) return;
    seen[cleanUrl] = true;
    embeds.push({ url: cleanUrl, label: clean(label) });
  }

  const selectBlock = extractFirst(html, /(<select[^>]*class=["'][^"']*mirror[^"']*["'][^>]*>[\s\S]*?<\/select>)/i);
  if (selectBlock) {
    const optRe = /<option[^>]*value=["']([^"']*)["'][^>]*>([\s\S]*?)<\/option>/gi;
    let optMatch;
    while ((optMatch = optRe.exec(selectBlock)) !== null) {
      const b64Val = optMatch[1];
      const label = optMatch[2];
      if (!b64Val) continue;
      const decodedHtml = base64DecodeUtf8(b64Val);
      const src = extractFirst(decodedHtml, /<iframe[^>]+src=["']([^"']+)["']/i);
      if (src) pushEmbed(src, label);
    }
  }

  const pembedBlock = extractFirst(html, /(<div[^>]*id=["']pembed["'][^>]*>[\s\S]*?<\/div>)/i)
    || extractFirst(html, /(<div[^>]*class=["'][^"']*player-embed[^"']*["'][^>]*>[\s\S]*?<\/div>)/i);
  if (pembedBlock) {
    const src = extractFirst(pembedBlock, /<iframe[^>]+src=["']([^"']+)["']/i);
    if (src) pushEmbed(src, "");
  }

  return embeds;
}

function decryptMegaPlayEnc(enc) {
  const cipherBytes = base64DecodeBytes(enc);
  const keyBytes = padKeyBytes(SOURCE_ENC_KEY, 32);
  const ivBytes = padKeyBytes(SOURCE_ENC_IV, 16);
  const plainBytes = aes256CbcDecrypt(cipherBytes, keyBytes, ivBytes);
  if (!plainBytes) return null;
  try {
    return JSON.parse(bytesToUtf8(plainBytes));
  } catch (e) {
    return null;
  }
}

function signMegaPlayCdnUrl(streamUrl, audioType) {
  let url = String(streamUrl || "");
  if (!url) return "";

  const normalizedType = audioType === "hsub" ? "sub" : audioType;
  if ((normalizedType === "sub" || normalizedType === "dub")
    && /\/master\.m3u8(?:\?|$)/i.test(url)
    && !/[?&]t=/i.test(url)) {
    url += (url.indexOf("?") >= 0 ? "&" : "?") + "t=" + encodeURIComponent(normalizedType);
  }

  if (/[?&]token=/i.test(url)) return url;

  const pk = url.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
  if (!pk) return url;

  const pathKey = pk[1].toLowerCase() + "/" + pk[2].toLowerCase();
  const exp = Math.floor(Date.now() / 1000) + CDN_TOKEN_TTL_SEC;
  const msg = String(exp) + "|" + pathKey;
  const msgBytes = utf8ToBytes(msg);
  const sigBytes = hmacSha256(utf8ToBytes(CDN_TOKEN_SECRET), msgBytes);
  const token = base64UrlEncodeBytes(msgBytes) + "." + base64UrlEncodeBytes(sigBytes);

  return url + (url.indexOf("?") >= 0 ? "&" : "?") + "token=" + encodeURIComponent(token);
}

async function resolveMegaPlay(embedUrl) {
  // megacloud.bloggy.click is a parked mirror whose stream IDs live on megaplay.buzz.
  let targetUrl = embedUrl.replace(/^https?:\/\/megacloud\.bloggy\.click\/stream\/s-\d+\//i, MEGAPLAY_BASE + "/stream/s-2/");
  const origin = extractOrigin(targetUrl);

  const embedHtml = await getText(targetUrl, { "Referer": BASE + "/" });
  const dataId = extractFirst(embedHtml, /data-id=["'](\d+)["']/i)
    || extractFirst(targetUrl, /\/stream\/s-\d+\/(\d+)/i);
  if (!dataId) return { streams: [], subtitles: [] };

  const audioType = (
    extractFirst(embedHtml, /type\s*:\s*["'](sub|dub|hsub)["']/i)
    || extractFirst(targetUrl, /\/(sub|dub)(?:[?#]|$)/i)
    || "sub"
  ).toLowerCase();

  const sourcesUrl = origin + "/stream/getSources?id=" + encodeURIComponent(dataId) + "&platform=OTHER&st=other";
  const data = await getJson(sourcesUrl, {
    "Accept": "application/json, */*",
    "Referer": targetUrl,
    "X-Requested-With": "XMLHttpRequest"
  });
  if (!data || data.error) return { streams: [], subtitles: [] };

  const subtitles = [];
  if (Array.isArray(data.tracks)) {
    for (const track of data.tracks) {
      if (!track || !track.file) continue;
      if (track.kind === "thumbnails") continue;
      if (track.kind === "captions" || track.kind === "subtitles" || /\.(?:vtt|srt|ass)(?:[?#]|$)/i.test(track.file)) {
        subtitles.push({
          url: track.file,
          label: track.label || "English",
          headers: { "Referer": origin + "/" }
        });
      }
    }
  }

  let sourceList = [];
  if (data.enc) {
    const dec = decryptMegaPlayEnc(data.enc);
    if (dec && dec.file) sourceList.push(dec);
    else if (Array.isArray(dec)) sourceList = dec;
  } else if (Array.isArray(data.sources)) {
    sourceList = data.sources;
  } else if (data.sources && data.sources.file) {
    sourceList = [data.sources];
  }

  const streams = [];
  for (const src of sourceList) {
    const rawFile = typeof src === "string" ? src : (src && src.file);
    if (!rawFile || !/^https?:\/\//i.test(rawFile)) continue;
    const signedUrl = signMegaPlayCdnUrl(rawFile, audioType);
    streams.push({
      title: "MegaPlay (" + audioType.toUpperCase() + ")",
      streamUrl: signedUrl,
      headers: {
        "Referer": origin + "/",
        "Origin": origin
      }
    });
  }

  return { streams, subtitles };
}

async function resolveBlogger(embedUrl) {
  const html = await getText(embedUrl, { "Referer": BASE + "/" });
  if (!html) return [];

  const decoded = html
    .replace(/\\u003d/gi, "=")
    .replace(/\\u0026/gi, "&")
    .replace(/&quot;/g, '"');

  const itagLabels = { 37: "1080p", 22: "720p", 18: "360p" };
  const itagRank = { 37: 0, 22: 1, 18: 2 };
  const found = [];
  const seen = {};

  const re = /"(https:\/\/[^"]*googlevideo\.com\/videoplayback[^"]+)",\[(\d+)\]/g;
  let m;
  while ((m = re.exec(decoded)) !== null) {
    const url = m[1];
    const itag = parseInt(m[2], 10);
    if (!url || seen[url]) continue;
    seen[url] = true;
    const quality = itagLabels[itag] || ("itag " + itag);
    found.push({
      rank: Object.prototype.hasOwnProperty.call(itagRank, itag) ? itagRank[itag] : 9,
      stream: {
        title: "Blogger " + quality + " (MP4)",
        streamUrl: url,
        headers: { "User-Agent": HEADERS["User-Agent"] }
      }
    });
  }

  found.sort((a, b) => a.rank - b.rank);
  return found.map(x => x.stream);
}

function resolveQueryPlayer(embedUrl) {
  const m3u8 = parseQueryParam(embedUrl, "m3u8");
  const sub = parseQueryParam(embedUrl, "subtitle");
  const streams = [];
  const subtitles = [];
  const origin = extractOrigin(embedUrl);

  if (m3u8 && /^https?:\/\//i.test(m3u8)) {
    streams.push({
      title: "HLS Mirror",
      streamUrl: m3u8,
      headers: { "Referer": origin + "/" }
    });
  }
  if (sub && /^https?:\/\//i.test(sub)) {
    subtitles.push({
      url: sub,
      label: "English",
      headers: { "Referer": origin + "/" }
    });
  }
  return { streams, subtitles };
}

async function resolveGenericEmbed(embedUrl, label) {
  const html = await getText(embedUrl, { "Referer": BASE + "/" });
  if (!html) return [];

  const streams = [];
  const seen = {};
  const origin = extractOrigin(embedUrl);
  const re = /(https?:\/\/[^\s"'<>\\]+\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?)/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const link = decodeEntities(m[1]);
    if (seen[link]) continue;
    seen[link] = true;
    streams.push({
      title: label || "Auto",
      streamUrl: link,
      headers: { "Referer": origin + "/" }
    });
  }
  return streams;
}

async function extractStreamUrl(url) {
  try {
    const html = await getText(absoluteUrl(url));
    if (!html) {
      return JSON.stringify({ streams: [], subtitle: "", subtitles: [], allSubtitles: [] });
    }

    const streams = [];
    const seenStreams = {};
    const subtitleTracks = [];
    const seenSubUrls = {};

    function addStream(st) {
      if (!st || !st.streamUrl || seenStreams[st.streamUrl]) return;
      seenStreams[st.streamUrl] = true;
      streams.push(st);
    }

    function addSub(sub) {
      if (!sub || !sub.url || seenSubUrls[sub.url]) return;
      seenSubUrls[sub.url] = true;
      subtitleTracks.push(sub);
    }

    const embeds = collectEmbedUrls(html);
    for (const embed of embeds) {
      const embedUrl = embed.url;
      try {
        if (/megaplay\.buzz\/stream\/|megacloud\.bloggy\.click\/stream\//i.test(embedUrl)) {
          const mp = await resolveMegaPlay(embedUrl);
          mp.streams.forEach(addStream);
          mp.subtitles.forEach(addSub);
        } else if (/blogger\.com\/video\.g/i.test(embedUrl)) {
          const bg = await resolveBlogger(embedUrl);
          bg.forEach(addStream);
        } else if (/[?&]m3u8=/i.test(embedUrl)) {
          const qp = resolveQueryPlayer(embedUrl);
          qp.streams.forEach(addStream);
          qp.subtitles.forEach(addSub);
        } else {
          const generic = await resolveGenericEmbed(embedUrl, embed.label);
          generic.forEach(addStream);
        }
      } catch (innerErr) {
        console.log("[Golden AnimePahe] Embed error:", String(innerErr));
      }
    }

    // Fallback scan for direct media URLs on the episode page itself.
    if (streams.length === 0) {
      const directRe = /["'](?:file|src|hls|url)["']\s*:\s*["'](https?:[^"']+\.(?:m3u8|mp4)(?:\?[^"']*)?)["']/gi;
      let m;
      while ((m = directRe.exec(html)) !== null) {
        addStream({
          title: "Auto",
          streamUrl: decodeEntities(m[1]),
          headers: { "Referer": BASE + "/" }
        });
      }
    }

    const englishSub = subtitleTracks.find(t => /eng/i.test(t.label)) || subtitleTracks[0];
    const primarySubtitle = englishSub ? englishSub.url : "";
    if (primarySubtitle) {
      for (const st of streams) {
        if (!st.subtitle) st.subtitle = primarySubtitle;
      }
    }

    const subtitlePairs = [];
    for (const t of subtitleTracks) {
      subtitlePairs.push(t.label || "English", t.url);
    }

    const allSubtitles = subtitleTracks.map(t => ({
      url: t.url,
      label: t.label || "English",
      kind: "subtitles",
      headers: t.headers || {}
    }));

    const subtitleHeaders = englishSub && englishSub.headers ? englishSub.headers : {};

    return JSON.stringify({
      streams: streams,
      subtitle: primarySubtitle,
      subtitleHeaders: subtitleHeaders,
      subtitles: subtitlePairs.length >= 2 ? subtitlePairs : [],
      subtitlesHeaders: subtitleHeaders,
      allSubtitles: allSubtitles
    });
  } catch (e) {
    console.log("[Golden AnimePahe] Stream error:", String(e));
    return JSON.stringify({
      streams: [],
      subtitle: "",
      subtitleHeaders: {},
      subtitles: [],
      subtitlesHeaders: {},
      allSubtitles: []
    });
  }
}
