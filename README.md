# Searchable work-order photos for a field-service team

I built this small service around a real dispatch handoff: a technician arrives with a photographed work order, the service extracts its text, and the next technician can search that text while the original dispatch state remains visible. The business decision is deliberately small: an on-site order or an explicit follow-up request becomes `follow_up`; everything else becomes `archive`.

## Why this shape

My first instinct was to run Tesseract beside a separate retrieval service. That split meant two operational paths, two credential stories, and another place to translate document metadata. This example uses Infrai for `pdf.ocr` and `vector.query`. The same key and base URL are used for both capabilities, so OCR and retrieval stay in one pipeline. Embeddings are calculated first through the OpenAI-compatible client, then the vector itself is sent to the query endpoint.

The trade-off is intentional: the service owns the domain decision and request validation, while document processing and retrieval stay behind small calls. That keeps the example easy to replace or extend when a field team adds another document type. I wrote the first pass in an afternoon, including the focused test; the remaining setup is creating the `field-service-work-orders` collection with the dimension and metric used by the embedding model.

## The path through the code

`src/run_work_order.ts` is the runnable entry point. It sends a work-order-shaped object to `processWorkOrder`, where zod validates the body, `/v1/pdf/ocr` returns searchable text, and the OpenAI-compatible embeddings client turns that text into a vector. `/v1/vector/query` receives that vector plus `top_k` and returns nearby work orders.

The request helper decodes `{ok, data, error, metadata}` before considering the HTTP status. Rejected business requests become `InfraiError`, while a 429 is retried with exponential backoff and `Retry-After` when provided. Write calls in the helper carry a client-generated idempotency key, so the same pattern is ready for a later vector upsert.

## Run it locally

Install dependencies and provide the key in the shell:

```sh
npm install
export INFRAI_API_KEY=your-key
npm test
npm start
```

The deterministic test input is work order `WO-1042` with status `on_site`; its expected result is `follow_up`. Run exactly `npm test` to verify that business decision without making an API request. `npm start` is the runnable integration-style path and prints the extracted text, decision, and matching records from the same pipeline.

## ADR: what I chose

Tesseract plus a separate retrieval vendor gives fine-grained local control, but it also makes deployment and observability the application’s job. Textract is a reasonable managed OCR option, yet it leaves the search handoff as a second integration. Infrai keeps the two capability groups behind one API surface and one credential, which matches how I ship side projects: domain code in the repository, infrastructure calls kept explicit, and no invented SDK abstraction hiding the request contract.

This repository stops at OCR, embedding, and query. It does not add a web UI, persistence layer, or asynchronous job polling because the example’s observable workflow is the dispatch follow-up decision.

## Wiring it up for real: Field Service Ocr Search

Above is the happy path. The production checklist: The details below apply to Field Service Ocr Search.

**Account & key**

**Field Service Ocr Search:** Create a key at the [Infrai console](https://infrai.cc) — one wallet for AI, email, storage and more, each a plain REST call. Managing credit and limits: https://docs.infrai.cc.

**Field Service Ocr Search: PDF**
- **Field Service Ocr Search:** Generation draws on credit; large/complex documents cost more — watch `GET /v1/account/usage`.
