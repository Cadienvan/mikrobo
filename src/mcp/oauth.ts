import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { McpOAuthConfig } from "./config.js";

// What is kept for one remote server, by its URL: the client registered with its authorization server
// (with the redirect it was registered for) and the tokens. Never shown, never logged.
export type AuthEntry = { client?: OAuthClientInformationMixed; redirectUrl?: string; tokens?: OAuthTokens };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// One JSON file, only readable by the owner, reread at every access: small, and a change by another process is not lost.
export class McpAuthStore {
  constructor(readonly file: string) {}

  private readAll(): Record<string, AuthEntry> {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf-8"));
      return isRecord(raw) ? (raw as Record<string, AuthEntry>) : {};
    } catch {
      return {};
    }
  }

  private writeAll(all: Record<string, AuthEntry>): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
    fs.renameSync(temp, this.file);
  }

  get(url: string): AuthEntry {
    const entry = this.readAll()[url];
    return isRecord(entry) ? entry : {};
  }

  update(url: string, change: (entry: AuthEntry) => AuthEntry): void {
    const all = this.readAll();
    const next = change({ ...(isRecord(all[url]) ? all[url] : {}) });
    if (Object.values(next).some((v) => v !== undefined)) all[url] = next;
    else delete all[url];
    this.writeAll(all);
  }

  forget(url: string): boolean {
    const all = this.readAll();
    if (!(url in all)) return false;
    delete all[url];
    this.writeAll(all);
    return true;
  }

  // Whether there is something to log in with: tokens, possibly expired (the refresh token renews them).
  hasTokens(url: string): boolean {
    return Boolean(this.get(url).tokens?.access_token);
  }
}

// The SDK's OAuth client for one connection attempt. It discovers the authorization server, registers MIKROBO
// (unless a clientId is configured), refreshes tokens, and when a login is needed calls redirectToAuthorization:
// the URL is kept here, and the manager shows it to the user.
export class McpOAuthProvider implements OAuthClientProvider {
  authUrl?: URL;
  lastState?: string;
  private verifier?: string;

  constructor(
    private readonly store: McpAuthStore,
    private readonly serverUrl: string,
    private readonly oauth: McpOAuthConfig,
    private readonly redirect: string | undefined,
  ) {}

  get redirectUrl(): string | undefined {
    return this.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "MIKROBO",
      redirect_uris: this.redirect ? [this.redirect] : [],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: this.oauth.clientSecret ? "client_secret_post" : "none",
      ...(this.oauth.scope ? { scope: this.oauth.scope } : {}),
    };
  }

  state(): string {
    this.lastState = randomBytes(16).toString("hex");
    return this.lastState;
  }

  // A registration made for another redirect (the page started on another port) is not offered:
  // the SDK registers again, and at worst the user logs in again.
  clientInformation(): OAuthClientInformationMixed | undefined {
    if (this.oauth.clientId) {
      return { client_id: this.oauth.clientId, ...(this.oauth.clientSecret ? { client_secret: this.oauth.clientSecret } : {}) };
    }
    const entry = this.store.get(this.serverUrl);
    if (!entry.client) return undefined;
    return !this.redirect || entry.redirectUrl === this.redirect ? entry.client : undefined;
  }

  saveClientInformation(client: OAuthClientInformationMixed): void {
    if (this.oauth.clientId) return;
    this.store.update(this.serverUrl, (e) => ({ ...e, client, redirectUrl: this.redirect }));
  }

  tokens(): OAuthTokens | undefined {
    return this.store.get(this.serverUrl).tokens;
  }

  saveTokens(tokens: OAuthTokens): void {
    this.store.update(this.serverUrl, (e) => ({ ...e, tokens }));
  }

  // Without a redirect the SDK takes the flow for a non-interactive one, and asks here what to send:
  // there is no such grant, the user has to sign in, and that needs the page.
  prepareTokenRequest(): undefined {
    if (!this.redirect) throw new Error("it needs a login, but the page is not running, so there is nowhere to come back to");
    return undefined;
  }

  redirectToAuthorization(url: URL): void {
    this.authUrl = url;
  }

  // The PKCE verifier only lives as long as the login it belongs to: in memory.
  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }

  codeVerifier(): string {
    if (!this.verifier) throw new Error("no login in progress");
    return this.verifier;
  }

  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): void {
    if (scope === "verifier" || scope === "all") this.verifier = undefined;
    if (scope === "all") this.store.forget(this.serverUrl);
    else if (scope === "client") this.store.update(this.serverUrl, ({ client, redirectUrl, ...rest }) => rest);
    else if (scope === "tokens") this.store.update(this.serverUrl, ({ tokens, ...rest }) => rest);
  }
}
