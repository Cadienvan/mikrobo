import * as http from "node:http";
import * as https from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip } from "node:zlib";
import { isPublicAddress, publicLookup } from "./public-address.js";

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 3 * 1024 * 1024;
const TEXT_TYPES = /^(text\/|application\/([\w.-]+\+)?(json|xml)\b|application\/javascript\b)/i;

export type Page = { status: number; contentType: string; body: string; cut: boolean } | { redirect: string };

export function parsePublicUrl(value: string, base?: string): URL {
  if (!URL.canParse(value, base)) throw new Error(`URL non valido: ${value}`);
  const url = new URL(value, base);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Sono ammessi solo URL http e https");
  if (url.username || url.password) throw new Error("L'URL non può contenere credenziali");
  // Un IP scritto nell'URL non passa dal DNS, quindi nemmeno dal controllo di publicLookup.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new Error(`"${host}" è un indirizzo locale o privato`);
  url.hash = "";
  return url;
}

function decompress(res: http.IncomingMessage): Readable {
  const encoding = (res.headers["content-encoding"] ?? "identity").toLowerCase();
  if (encoding === "identity") return res;
  if (encoding !== "gzip" && encoding !== "br") throw new Error(`Codifica non supportata: ${encoding}`);
  const decoder = encoding === "gzip" ? createGunzip() : createBrotliDecompress();
  res.on("error", (err) => decoder.destroy(err));
  return res.pipe(decoder);
}

async function readText(res: http.IncomingMessage, contentType: string): Promise<{ body: string; cut: boolean }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of decompress(res)) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > MAX_BYTES) break;
  }
  const bytes = Buffer.concat(chunks).subarray(0, MAX_BYTES);
  const charset =
    contentType.match(/charset=["']?([\w-]+)/i)?.[1] ?? bytes.subarray(0, 2048).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  let decoder = new TextDecoder();
  try {
    if (charset) decoder = new TextDecoder(charset);
  } catch {}
  return { body: decoder.decode(bytes), cut: size > MAX_BYTES };
}

// Una sola richiesta: i redirect tornano al chiamante, che deve poter chiedere l'approvazione per un altro dominio.
export async function getPage(url: URL, stop: AbortSignal): Promise<Page> {
  const signal = AbortSignal.any([stop, AbortSignal.timeout(TIMEOUT_MS)]);
  let response: http.IncomingMessage | undefined;
  try {
    response = await new Promise<http.IncomingMessage>((resolve, reject) => {
      const { request } = url.protocol === "https:" ? https : http;
      request(url, {
        agent: false,
        lookup: publicLookup,
        signal,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; web-fetch)",
          accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.5",
          "accept-encoding": "gzip, br",
        },
      }, resolve).on("error", reject).end();
    });
    const status = response.statusCode ?? 0;
    const { location } = response.headers;
    if (status >= 300 && status < 400 && location) return { redirect: location };

    const contentType = response.headers["content-type"] ?? "text/plain";
    if (!TEXT_TYPES.test(contentType)) throw new Error(`Contenuto non testuale: ${contentType}`);
    return { status, contentType, ...(await readText(response, contentType)) };
  } catch (err) {
    if (signal.aborted && !stop.aborted) throw new Error(`Nessuna risposta completa entro ${TIMEOUT_MS / 1000} secondi`);
    throw err;
  } finally {
    response?.destroy();
  }
}
