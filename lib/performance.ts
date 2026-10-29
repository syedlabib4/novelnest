import { updateState } from "./storage";
type MetricName = "book-open" | "upload" | "scroll" | "chat" | "search-index";
interface Metric { name: MetricName; at: number; durationMs: number; success?: boolean; firstTextMs?: number; stalls?: number; maxFrameMs?: number; provider?: string }
const providers = ["Gemini", "Groq", "OpenRouter", "Mistral", "Cloudflare"];
export function recordMetric(name: MetricName, duration: number, options: { success?: boolean; firstTextMs?: number; stalls?: number; maxFrameMs?: number; provider?: string } = {}) {
  if (!["book-open", "upload", "scroll", "chat", "search-index"].includes(name)) return;
  const numeric = (value?: number) => Number.isFinite(value) ? Math.max(0, Math.round(value!)) : undefined;
  // Construct an allowlisted record. Never copy prompts, book IDs/text or errors.
  const metric: Metric = { name, at: Date.now(), durationMs: numeric(duration) ?? 0, success: options.success, firstTextMs: numeric(options.firstTextMs), stalls: numeric(options.stalls), maxFrameMs: numeric(options.maxFrameMs), provider: providers.includes(options.provider ?? "") ? options.provider : undefined };
  void updateState<Metric[]>("performance-v1", old => [...(old ?? []).slice(-99), metric]).catch(() => {});
}
const opening = new Map<string, number>();
export function startBookOpen(id: string, started = performance.now()) { opening.clear(); opening.set(id, started); }
export function completeBookOpen(id: string) { const started = opening.get(id); if (started !== undefined) { opening.delete(id); recordMetric("book-open", performance.now() - started); } }
