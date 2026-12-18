export type Headers = Record<string, string>;

// The key as the config gives it: the text itself, or the name of the variable that holds it.
export function resolveKey(id: string, apiKey: string | { env: string } | undefined): string | undefined {
  if (apiKey === undefined || typeof apiKey === "string") return apiKey || undefined;
  const value = process.env[apiKey.env];
  if (!value) throw new Error(`${id}: the environment variable ${apiKey.env} is not set`);
  return value;
}

export function bearer(id: string, apiKey: string | { env: string } | undefined): Headers {
  const key = resolveKey(id, apiKey);
  return key ? { authorization: `Bearer ${key}` } : {};
}

// What a server says about an error, whatever the shape: {"error": "..."}, {"error": {"message": "..."}}, {"message": "..."}.
function detail(text: string): string {
  try {
    const parsed = JSON.parse(text);
    const found = parsed?.error?.message ?? parsed?.error ?? parsed?.message;
    if (typeof found === "string" && found) return found;
  } catch {}
  return text.trim().slice(0, 300) || "empty response";
}

export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const reason = (err: any): string => err?.cause?.code ?? err?.cause?.message ?? err?.message ?? "unknown error";

export async function request(
  provider: string,
  url: string,
  options: { method?: string; headers?: Headers; body?: unknown; signal?: AbortSignal },
): Promise<Response> {
  const { method = options.body === undefined ? "GET" : "POST", headers = {}, body, signal } = options;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err: any) {
    if (signal?.aborted) throw err;
    throw new Error(`${provider}: cannot reach ${new URL(url).origin} (${reason(err)})`);
  }
  if (!response.ok) throw new HttpError(`${provider}: ${detail(await response.text().catch(() => ""))} (HTTP ${response.status})`, response.status);
  return response;
}

// Servers that speak the same API differ in the optional parameters they accept. A parameter the server names in a
// rejection (a 400 or 422) is dropped and the call repeated: the model still answers, without that refinement.
export async function requestDroppingRejected(
  provider: string,
  url: string,
  options: Parameters<typeof request>[2] & { body: Record<string, unknown> },
  optional: string[],
): Promise<Response> {
  const body = { ...options.body };
  for (;;) {
    try {
      return await request(provider, url, { ...options, body });
    } catch (err: any) {
      const rejected = optional.find((name) => name in body && new RegExp(name.replace(/_/g, "[_ ]?"), "i").test(err.message));
      if (!(err instanceof HttpError) || ![400, 422].includes(err.status) || !rejected || options.signal?.aborted) throw err;
      delete body[rejected];
    }
  }
}

export const requestJson = async (provider: string, url: string, options: Parameters<typeof request>[2] = {}): Promise<any> =>
  await (await request(provider, url, options)).json();

export const trimSlash = (url: string): string => url.replace(/\/+$/, "");

export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\./.test(host);
  } catch {
    return false;
  }
}
