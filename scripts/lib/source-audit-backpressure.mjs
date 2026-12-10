import { parseRetryAfter } from "./ncbi-fetch.mjs";

// A terminal upstream refusal stays visible through the audit test subprocess so the
// enclosing CI runner can stop retrying the failed check without changing its verdict.
class SourceAuditDeferred extends Error {
  constructor(message) {
    super(message);
    this.name = "SourceAuditDeferred";
  }
}

export function detectCloudflareChallenge({ status, headers, body }) {
  const text = String(body ?? "");
  const markers = [];
  if (String(headers?.get?.("cf-mitigated") ?? "").toLowerCase() === "challenge") markers.push("cf-mitigated header");
  if (/<title>\s*Just a moment\.\.\.\s*<\/title>/i.test(text)) markers.push("challenge title");
  if (text.includes("challenges.cloudflare.com")) markers.push("challenge script origin");
  if (/<title>\s*(?:Attention Required! \| Cloudflare|Access denied \| [^<]* used Cloudflare to restrict access)\s*<\/title>/i.test(text)) {
    markers.push("block page title");
  }
  if (text.includes('id="cf-error-details"')) markers.push("block page details");
  const served = [];
  if (String(headers?.get?.("server") ?? "").toLowerCase() === "cloudflare" || headers?.get?.("cf-ray")) {
    served.push("served by Cloudflare");
  }
  const signals = [...markers, ...served];
  const challenged = [403, 429, 503].includes(status) && markers.length >= 1 && signals.length >= 2;
  return { challenged, signals };
}

// Release a failed HTTP response and identify an explicit access block.
export async function checkSourceResponse(response, label, maxDelayMs, lastAttempt) {
  let blocked = response.status === 403 || response.status === 429;
  if (response.status === 503) {
    const body = await response.text().catch(() => "");
    blocked = detectCloudflareChallenge({ status: response.status, headers: response.headers, body }).challenged
      || /suspected abusive bot traffic/i.test(body);
  } else {
    await response.body?.cancel?.();
  }
  const waitMs = parseRetryAfter(response.headers.get("retry-after"), Date.now());
  if (blocked || (waitMs !== null && (waitMs > maxDelayMs || (lastAttempt && waitMs > 0)))) {
    const wait = waitMs === null ? "" : `; Retry-After requests ${waitMs} ms`;
    throw new SourceAuditDeferred(`${label}: HTTP ${response.status}${wait}; source verification deferred`);
  }
}

export function sourceRetryDelayMs(response, attempt, baseDelayMs, maxDelayMs) {
  const requested = parseRetryAfter(response?.headers?.get("retry-after"), Date.now());
  return Math.max(requested ?? 0, Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs));
}
