import { randomUUID } from "node:crypto";
import { z } from "zod";
import OpenAI from "openai";

const BASE_URL = "https://api.infrai.cc";

export const workOrderSchema = z.object({
  workOrderId: z.string().min(1),
  technicianId: z.string().min(1),
  dispatchStatus: z.enum(["assigned", "en_route", "on_site", "complete"]),
  photoPdf: z.string().min(1),
  followUpRequested: z.boolean()
});

export type WorkOrder = z.infer<typeof workOrderSchema>;

type Envelope<T> = {
  ok: boolean;
  data?: T;
  error?: { code?: string; message?: string };
  metadata?: Record<string, unknown>;
};

export class InfraiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "InfraiError";
    this.code = code;
    this.status = status;
  }
}

function apiKey(): string {
  const key = process.env.INFRAI_API_KEY;
  if (!key) throw new Error("INFRAI_API_KEY is required");
  return key;
}

async function request<T>(path: string, body: unknown, write = false): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        "Content-Type": "application/json",
        ...(write ? { "X-Idempotency-Key": randomUUID() } : {})
      },
      body: JSON.stringify(body)
    });
    const envelope = await response.json() as Envelope<T>;
    if (!envelope.ok) {
      if (response.status === 429 && attempt < 3) {
        const retryAfter = Number(response.headers.get("retry-after") ?? "");
        const delay = Number.isFinite(retryAfter) ? retryAfter * 1000 : 250 * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      throw new InfraiError(envelope.error?.code ?? "REQUEST_REJECTED", envelope.error?.message ?? "Request rejected", response.status);
    }
    if (response.status >= 400) throw new InfraiError("HTTP_REJECTED", "Request rejected", response.status);
    return envelope.data as T;
  }
  throw new InfraiError("REQUEST_REJECTED", "Request rejected", 429);
}

async function embed(text: string): Promise<number[]> {
  const client = new OpenAI({ apiKey: apiKey(), baseURL: BASE_URL });
  const result = await client.embeddings.create({ model: "text-embedding-3-small", input: text });
  return result.data[0]?.embedding ?? [];
}

export function decideFollowUp(order: WorkOrder): "follow_up" | "archive" {
  return order.followUpRequested || order.dispatchStatus === "on_site" ? "follow_up" : "archive";
}

export async function processWorkOrder(input: unknown): Promise<{ workOrderId: string; decision: string; text: string; matches: unknown }> {
  const order = workOrderSchema.parse(input);
  const ocr = await request<{ text?: string }>("/v1/pdf/ocr", { pdf: order.photoPdf, lang: "eng", quality: "balanced" });
  const text = ocr.text ?? "";
  const vector = await embed(text);
  const matches = await request<unknown>("/v1/vector/query", {
    collection: "field-service-work-orders",
    embedding: vector,
    top_k: 5,
    include_metadata: true
  });
  return { workOrderId: order.workOrderId, decision: decideFollowUp(order), text, matches };
}
