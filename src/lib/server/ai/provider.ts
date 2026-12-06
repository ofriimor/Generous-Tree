import "server-only";
import { aiConfigured, env } from "@/lib/env";

/**
 * Provider-independent LLM layer (Anthropic or OpenAI via AI_PROVIDER).
 * Plain fetch — no SDK lock-in. Every call has a timeout, an output cap and
 * usage accounting; callers must handle `null` (provider unavailable) by
 * falling back to deterministic behaviour.
 */

export interface ToolDef {
  name: string;
  description: string;
  /** JSON Schema for the tool input. */
  input_schema: Record<string, unknown>;
}

export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface CompletionResult {
  text: string;
  toolCalls: ToolCall[];
  usage: { input: number; output: number };
  stop: "end" | "tool_use" | "max_tokens" | "other";
}

export interface CompletionRequest {
  system: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  /** Force a specific tool (structured output). */
  forceTool?: string;
  maxTokens?: number;
  timeoutMs?: number;
}

export class AiUnavailableError extends Error {}

// Simple process-level budget guard (persisted usage is in audit_logs).
const usage = { month: "", tokens: 0 };
function track(input: number, output: number) {
  const m = new Date().toISOString().slice(0, 7);
  if (usage.month !== m) {
    usage.month = m;
    usage.tokens = 0;
  }
  usage.tokens += input + output;
}
export function budgetExceeded() {
  return usage.month === new Date().toISOString().slice(0, 7) && usage.tokens >= env.aiMonthlyTokenBudget;
}

async function anthropic(req: CompletionRequest): Promise<CompletionResult> {
  const messages: unknown[] = [];
  for (const m of req.messages) {
    if (m.role === "user") messages.push({ role: "user", content: m.content });
    else if (m.role === "assistant") {
      const content: unknown[] = [];
      if (m.content) content.push({ type: "text", text: m.content });
      for (const c of m.toolCalls ?? []) content.push({ type: "tool_use", id: c.id, name: c.name, input: c.input });
      messages.push({ role: "assistant", content });
    } else {
      const block = { type: "tool_result", tool_use_id: m.toolCallId, content: m.content };
      const last = messages[messages.length - 1] as { role: string; content: unknown[] } | undefined;
      if (last && last.role === "user" && Array.isArray(last.content)) last.content.push(block);
      else messages.push({ role: "user", content: [block] });
    }
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(req.timeoutMs ?? 30_000),
    headers: { "content-type": "application/json", "x-api-key": env.anthropicKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: env.anthropicModel,
      max_tokens: req.maxTokens ?? 1200,
      system: req.system,
      messages,
      ...(req.tools?.length ? { tools: req.tools } : {}),
      ...(req.forceTool ? { tool_choice: { type: "tool", name: req.forceTool } } : {}),
    }),
  });
  if (!res.ok) throw new AiUnavailableError(`anthropic ${res.status}`);
  const json = (await res.json()) as {
    content: ({ type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> })[];
    usage: { input_tokens: number; output_tokens: number };
    stop_reason: string;
  };
  return {
    text: json.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join(""),
    toolCalls: json.content.filter((c) => c.type === "tool_use").map((c) => c as ToolCall & { type: string }).map(({ id, name, input }) => ({ id, name, input })),
    usage: { input: json.usage?.input_tokens ?? 0, output: json.usage?.output_tokens ?? 0 },
    stop: json.stop_reason === "end_turn" ? "end" : json.stop_reason === "tool_use" ? "tool_use" : json.stop_reason === "max_tokens" ? "max_tokens" : "other",
  };
}

async function openai(req: CompletionRequest): Promise<CompletionResult> {
  const messages: unknown[] = [{ role: "system", content: req.system }];
  for (const m of req.messages) {
    if (m.role === "user") messages.push({ role: "user", content: m.content });
    else if (m.role === "assistant")
      messages.push({
        role: "assistant",
        content: m.content || null,
        ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input) } })) } : {}),
      });
    else messages.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
  }
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(req.timeoutMs ?? 30_000),
    headers: { "content-type": "application/json", authorization: `Bearer ${env.openaiKey}` },
    body: JSON.stringify({
      model: env.openaiModel,
      max_completion_tokens: req.maxTokens ?? 1200,
      messages,
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}),
      ...(req.forceTool ? { tool_choice: { type: "function", function: { name: req.forceTool } } } : {}),
    }),
  });
  if (!res.ok) throw new AiUnavailableError(`openai ${res.status}`);
  const json = (await res.json()) as {
    choices: { message: { content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] }; finish_reason: string }[];
    usage: { prompt_tokens: number; completion_tokens: number };
  };
  const msg = json.choices[0]?.message;
  const calls: ToolCall[] = [];
  for (const c of msg?.tool_calls ?? []) {
    try {
      calls.push({ id: c.id, name: c.function.name, input: JSON.parse(c.function.arguments) as Record<string, unknown> });
    } catch {
      // malformed arguments are dropped
    }
  }
  const fr = json.choices[0]?.finish_reason;
  return {
    text: msg?.content ?? "",
    toolCalls: calls,
    usage: { input: json.usage?.prompt_tokens ?? 0, output: json.usage?.completion_tokens ?? 0 },
    stop: fr === "stop" ? "end" : fr === "tool_calls" ? "tool_use" : fr === "length" ? "max_tokens" : "other",
  };
}

export async function complete(req: CompletionRequest): Promise<CompletionResult> {
  if (!aiConfigured()) throw new AiUnavailableError("AI provider not configured");
  if (budgetExceeded()) throw new AiUnavailableError("monthly AI budget reached");
  const out = env.aiProvider === "openai" ? await openai(req) : await anthropic(req);
  track(out.usage.input, out.usage.output);
  return out;
}

/** Fence untrusted text (merchant names, notes, imported descriptions) so it is treated as data. */
export function untrusted(label: string, value: string | null | undefined): string {
  const clean = (value ?? "").replace(/[<>]/g, "").slice(0, 300);
  return `<untrusted_${label}>${clean}</untrusted_${label}>`;
}
