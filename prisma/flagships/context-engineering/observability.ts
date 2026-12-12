import { lesson } from "./material.ts";

export const observability = [
  lesson({
    key: "otel-foundations",
    title: "OpenTelemetry foundations: traces, metrics, logs and context",
    minutes: 99,
    summary:
      "Model a request as spans with attributes, events and status, propagate W3C trace context across process boundaries, and route telemetry through a Collector with a deliberate sampling choice.",
    objectives: [
      "Explain trace IDs, span IDs, parent-child links, attributes, events, status and resources",
      "Propagate W3C traceparent context across a queue boundary and prove one trace results",
      "Choose between head sampling in the SDK and tail sampling in the Collector",
    ],
    notes: `
## Why this matters in production
One LLM request touches an API, a retriever, a reranker, a model provider and often a queue worker. When latency doubles or answers go wrong, you need one connected record of that request across every hop, plus metrics to alert on. OpenTelemetry (OTel) provides both, vendor neutral.

## The data model
- **Trace:** all work for one request, with a 16-byte trace ID.
- **Span:** one timed operation with an 8-byte span ID, a parent span ID (absent on the root), a name and a kind (SERVER, CLIENT, INTERNAL, PRODUCER, CONSUMER).
- **Attributes and events:** typed key-values on a span, and timestamped annotations such as a recorded exception.
- **Status:** Unset, Ok or Error. Instrumentation sets Error on failure and leaves Unset on success; Ok is for application code that has validated success, and once set it is final.
- **Resource:** attributes of the emitting process (service.name, service.version, deployment.environment.name), carried by all its telemetry.

Metrics use instruments such as Counter, UpDownCounter, Histogram and Gauge. Each unique attribute combination on a metric is a new time series, so user IDs belong on spans, not metrics. Logs correlate with traces when each record carries the active trace ID and span ID.

## Context propagation
Inside a process, the active span lives in a context object (contextvars in Python, AsyncLocalStorage in Node.js). Across processes, a propagator writes it into a carrier such as HTTP or message headers; SDKs default to W3C Trace Context and Baggage. A traceparent value looks like 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01: version, trace ID, parent span ID and flags. Baggage reaches every downstream service, so it must never hold secrets or personal data.

~~~text
 client             api process                      queue          worker process
   | POST /ask --> [A] SERVER root                     |                  |
   |                |-- [B] retrieve  INTERNAL         |                  |
   |                |-- [C] send      PRODUCER ------> | traceparent=T,C  |
   |                                                   | ---------------> [D] CONSUMER, parent C
   |                                                                      |-- [E] chat  CLIENT
   |
   all spans share trace ID T and are exported over OTLP
                                   |
        +--------------------------v----------------------------+
        |  Collector: receivers --> processors --> exporters    |
        +-------------------------------------------------------+
~~~

The Collector (here otel-collector:4317) runs pipelines per signal: receivers accept OTLP (4317 for gRPC, 4318 for HTTP), processors run in the listed order, and exporters send to backends. Order processors memory_limiter first (refuse data before running out of memory), then filtering and sampling, then batch.

## Code: propagating across a queue

~~~python
from opentelemetry import propagate, trace
from opentelemetry.trace import SpanKind, Status, StatusCode

tracer = trace.get_tracer("atlas.api", "1.4.0")

def enqueue_research_job(queue, question_id: str) -> None:
    with tracer.start_as_current_span("send research-jobs", kind=SpanKind.PRODUCER) as span:
        span.set_attribute("messaging.destination.name", "research-jobs")  # messaging conventions
        span.set_attribute("app.question_id", question_id)  # an ID, never raw question text
        carrier: dict[str, str] = {}
        propagate.inject(carrier)          # writes traceparent (and baggage) for the active span
        queue.publish({"question_id": question_id, "otel": carrier})

def handle_research_job(message: dict, run_pipeline) -> None:
    parent = propagate.extract(message.get("otel", {}))  # rebuild the remote parent context
    with tracer.start_as_current_span(
        "process research-jobs", context=parent, kind=SpanKind.CONSUMER
    ) as span:
        try:
            used = run_pipeline(message["question_id"])
            span.add_event("pipeline.done", {"app.chunks_used": used})
        except TimeoutError as exc:
            span.record_exception(exc)     # adds an "exception" event with type and message
            span.set_status(Status(StatusCode.ERROR, "retriever timeout"))
            raise
~~~

## Sampling
Head sampling happens in the SDK when the root span starts. ParentBased(TraceIdRatioBased(0.1)) keeps 10 percent of traces, and children follow the parent's sampled flag. The decision is made before anything fails, so errors are dropped at the same rate as successes. Tail sampling in the Collector waits for complete traces, then keeps errors and slow traces plus a baseline share. The tail_sampling processor buffers spans for decision_wait (30 s by default) and needs every span of a trace on one instance, so multi-instance tiers front it with a loadbalancing exporter keyed on trace ID.

| Choice | Cost | What you lose | Use when |
| --- | --- | --- | --- |
| Head, AlwaysOn | Highest export and storage | Nothing | Low traffic, early development |
| Head, parent-based 10 percent | Low, decided at the root | 90 percent of errors and slow traces | High volume with uniform traffic |
| Tail sampling in the Collector | Memory, trace-ID routing | Spans that arrive after the decision wait | Every error and slow trace must be kept |

## Production failure modes
- **Broken traces:** worker spans appear as separate roots. Root cause: the message never carried traceparent. Detection: parentless CONSUMER spans. Fix: inject and extract at every async boundary, with a test.
- **Cardinality explosion:** the metrics bill jumps. Root cause: user IDs as metric attributes. Detection: series count per metric. Fix: keep them on spans.
- **Collector out of memory:** Root cause: no memory_limiter, or oversized tail-sampling buffers. Detection: restarts and refused-span metrics. Fix: memory_limiter first, sized buffers.
- **Baggage leak:** a tenant email in baggage reaches a third-party API. Fix: allowlist baggage keys.

## Using the resource
The freeCodeCamp course instruments services and inspects their traces. Map each concept it shows onto the data model above, and at every process boundary name the propagator that carries the context.

## Interview drill
"Your RAG API and its async worker both export traces, but every worker execution shows up as its own trace. How do you fix it and prove it stays fixed?"

**Strong answer.** Context is lost at the queue. Wrap the enqueue in a PRODUCER span, inject traceparent into the message, extract it in the worker and start a CONSUMER span with that parent (or span links when one consumer span processes a batch of messages from many traces). Keep ParentBased sampling so the worker honors the sampled flag, and add an integration test asserting one trace ID across both processes.

**Weak answer.** Raise sampling to 100 percent. Sampling chooses which traces are kept; it cannot connect spans whose context was never propagated.

## Lab
Build an HTTP handler and a queue worker in Python that export to a local Collector's debug exporter. Pass criterion: one trace ID spans both processes, the worker span's parent is the PRODUCER span, and a forced timeout yields Error status with an exception event.
`,
    quiz: [
      [
        "Worker spans keep appearing as new root traces even though the API propagates context over HTTP. What is the most likely cause?",
        "The consumer started its span without extracting the traceparent carried in the message.",
        [
          "The batch span processor strips parent span IDs from spans that are exported after a delay.",
          "Head sampling assigns a fresh trace ID to every asynchronous job that it has not seen yet.",
          "The Collector rewrites trace IDs whenever spans of one trace arrive from different hosts.",
        ],
        "Across an async boundary the producer must inject traceparent into the message and the consumer must extract it and start its span with that context, otherwise the worker span becomes a new root trace.",
      ],
      [
        "In a traceparent value such as 00-<32 hex>-<16 hex>-01, what do the two hex fields and the trailing 01 represent?",
        "The trace ID, the parent span ID and a sampled flag.",
        [
          "The span ID, the trace ID and the retry count.",
          "The tenant ID, the request ID and the protocol version.",
          "The trace ID, a service name hash and an error flag.",
        ],
        "The W3C traceparent header carries version, a 16-byte trace ID, an 8-byte parent span ID and trace flags, where 01 marks the trace as sampled.",
      ],
      [
        "A team must keep every error trace but can afford to store only about 10 percent of normal traffic. Which setup fits?",
        "Tail sampling in the Collector that keeps errors and slow traces plus a baseline share.",
        [
          "Parent-based head sampling at 10 percent, configured identically in every service's SDK.",
          "AlwaysOff sampling in every service, with exceptions written only to application logs.",
          "Head sampling at 100 percent in the SDK, with a shorter export batch delay to save memory.",
        ],
        "Head sampling decides at the root and drops errors at the same rate as successes, while tail sampling buffers complete traces in the Collector and can keep all errors and slow traces.",
      ],
      [
        "Metrics costs rose tenfold after a release added user_id as an attribute on a latency histogram. What is the right fix?",
        "Keep user_id on spans only and use low-cardinality attributes on metrics.",
        [
          "Convert the histogram into a counter so that each series stores fewer data points.",
          "Lower the metric export interval from 60 seconds to 10 seconds to shrink each batch.",
          "Hash user_id so each attribute value takes fewer bytes in the metrics backend.",
        ],
        "Every unique attribute combination on a metric creates a new time series, so high-cardinality values such as user IDs belong on spans, not on metric attributes.",
      ],
      [
        "Where should service.name and deployment.environment.name be defined?",
        "On the Resource, so every span, metric point and log record carries them.",
        [
          "On each span as attributes, set inside every request handler of the service.",
          "In baggage, so downstream services receive them as headers on every request.",
          "Only in the Collector, because the SDKs offer no way to set process attributes.",
        ],
        "A Resource describes the emitting process, such as service.name, service.version and deployment.environment.name, and is attached to all telemetry from that process.",
      ],
    ],
  }),
  lesson({
    key: "otel-python",
    title: "Instrumenting a Python AI service with OpenTelemetry",
    minutes: 45,
    summary:
      "Configure a Python TracerProvider with a Resource, batch export over OTLP and FastAPI and httpx auto-instrumentation, then add manual spans for retrieval, assembly and generation that survive async code.",
    objectives: [
      "Configure TracerProvider, Resource, BatchSpanProcessor and an OTLP exporter from the environment",
      "Add manual spans for retrieval, context assembly and generation that keep their parents across async code",
      "Flush telemetry on shutdown so spans are not lost during deploys",
    ],
    notes: `
## Why this matters in production
Auto-instrumentation gives you server and HTTP client spans for free, but the steps that explain an LLM answer (retrieval, packing, generation) are application code no library knows about. A careless setup also loses spans exactly when you need them: during a rolling deploy, or under load when the export queue overflows.

## The setup pieces
- **Resource:** Resource.create merges OTEL_SERVICE_NAME and OTEL_RESOURCE_ATTRIBUTES with values set in code, so one image runs everywhere.
- **Sampler:** OTEL_TRACES_SAMPLER=parentbased_traceidratio with OTEL_TRACES_SAMPLER_ARG=0.2 keeps 20 percent.
- **BatchSpanProcessor:** exports ended spans on a background thread. Defaults: a 2,048-span queue, 512-span batches, a 5,000 ms delay and a 30,000 ms export timeout (OTEL_BSP_* variables). A full queue drops new spans instead of blocking. SimpleSpanProcessor exports synchronously on span end, adding a network round trip per request; keep it for tests.
- **OTLP exporter:** built without arguments, it reads OTEL_EXPORTER_OTLP_ENDPOINT or the signal-specific OTEL_EXPORTER_OTLP_TRACES_ENDPOINT. The specification defines the value as a URL whose scheme selects TLS; this course writes host:port, such as otel-collector:4317, with the scheme supplied by the deployment's config store. Over OTLP/HTTP (4318) the generic variable gets /v1/traces appended while the signal-specific one is used verbatim, a classic source of 404s. OTEL_EXPORTER_OTLP_INSECURE=true suits only a plaintext hop on a private network.
- **Instrumentors:** FastAPIInstrumentor creates a SERVER span per route; HTTPXClientInstrumentor creates CLIENT spans and injects traceparent on outbound calls, including model provider calls.

## Async context in Python
OTel Python keeps the active span in contextvars. asyncio.create_task and asyncio.gather copy the context when each task is created, so child tasks get the right parent. loop.run_in_executor does not copy contextvars, so CPU-bound work submitted there (tokenization, a local reranker) produces orphan root spans; asyncio.to_thread copies the context.

~~~text
POST /ask                       SERVER    FastAPIInstrumentor
 |-- retrieve                   INTERNAL  manual: app.retrieval.candidates
 |    |-- POST (vector store)   CLIENT    HTTPXClientInstrumentor
 |-- assemble_context           INTERNAL  manual, runs in asyncio.to_thread
 |-- chat gpt-4o-mini           CLIENT    manual, GenAI attributes
      |-- POST (provider)       CLIENT    HTTPXClientInstrumentor

span.end() --> queue (2048) --> batch (512) every 5 s --> OTLP gRPC --> otel-collector:4317
~~~

## Code: a FastAPI service with manual pipeline spans

~~~python
import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from pydantic import BaseModel

from atlas.pipeline import bm25, generate, knn, pack  # application code

provider = TracerProvider(resource=Resource.create({"service.version": "1.4.0"}))
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))  # endpoint from env
trace.set_tracer_provider(provider)
HTTPXClientInstrumentor().instrument()       # CLIENT spans plus traceparent on outbound calls
tracer = trace.get_tracer("atlas.api")

class Ask(BaseModel):
    q: str

@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    provider.shutdown()                      # flush queued spans before the process exits

app = FastAPI(lifespan=lifespan)
FastAPIInstrumentor.instrument_app(app, excluded_urls="health,ready")  # skip probe noise

@app.post("/ask")
async def ask(body: Ask) -> dict:
    with tracer.start_as_current_span("retrieve") as span:
        lexical, dense = await asyncio.gather(bm25(body.q), knn(body.q))  # tasks copy context
        span.set_attribute("app.retrieval.candidates", len(lexical) + len(dense))
    with tracer.start_as_current_span("assemble_context") as span:
        packed = await asyncio.to_thread(pack, lexical, dense, 6000)  # to_thread copies context
        span.set_attribute("app.context.tokens_used", packed.tokens)
    with tracer.start_as_current_span("chat gpt-4o-mini", kind=trace.SpanKind.CLIENT) as span:
        span.set_attributes({"gen_ai.operation.name": "chat", "gen_ai.provider.name": "openai",
                             "gen_ai.request.model": "gpt-4o-mini"})  # names from Lesson 50
        answer = await generate(packed)
        span.set_attributes({"gen_ai.usage.input_tokens": answer.input_tokens,
                             "gen_ai.usage.output_tokens": answer.output_tokens})
    return {"answer": answer.text}
~~~

Pre-fork servers such as gunicorn should create the provider in each worker (a post_fork hook), because the export thread and gRPC channel created before the fork are not reliable in the children.

| Setup style | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Zero-code (opentelemetry-instrument wrapper) | No code changes, driven by env vars | Hard to add custom samplers or redacting exporters | Fast adoption across many plain services |
| Programmatic SDK setup | Full control of processors, samplers, resources | More code to own and test | AI services that need redaction and manual spans |
| Manual spans without instrumentors | Fewest dependencies | No SERVER or HTTP spans, propagation must be hand-written | Rarely; shared libraries use the API only |

## Production failure modes
- **Spans missing around deploys:** Root cause: no provider.shutdown(), so queued spans die with the pod. Detection: request logs without traces at rollout times. Fix: flush in the lifespan, with a grace period longer than the export timeout.
- **Orphan CPU spans:** assemble_context appears as its own root. Root cause: run_in_executor. Detection: root spans that are not routes. Fix: asyncio.to_thread or explicit context passing.
- **Dropped spans under load:** Root cause: the queue fills faster than export drains it. Detection: SDK warnings, fewer root spans than requests. Fix: a nearby Collector, sampling, then a larger queue.
- **Duplicate SERVER spans:** Root cause: the zero-code wrapper and instrument_app both instrumented the app. Fix: choose one.

## Using the resource
The FastAPI tutorial wires OpenTelemetry into a FastAPI app. Note where the provider is created, which spans come from instrumentation and which from code, and how the exporter is configured.

## Interview drill
"After moving reranking into a thread pool, rerank spans in your FastAPI service appear as separate traces, and the last few seconds of traces before every deploy are missing. Explain both and fix them."

**Strong answer.** The thread pool runs work without the caller's contextvars, so spans started there have no parent; switch to asyncio.to_thread or capture and attach the context explicitly. The missing traces are spans still queued in the BatchSpanProcessor when the pod is killed; call provider.shutdown() in the FastAPI lifespan and make the grace period exceed the export timeout. Add a test asserting one root span per request.

**Weak answer.** Switch to SimpleSpanProcessor so spans export immediately. That adds an export round trip to every request, does nothing for the orphaned thread-pool spans, and still loses spans if the exporter is slow during shutdown.

## Lab
Instrument a FastAPI endpoint as above with the Collector debug exporter. Pass criterion: every request yields one trace whose only root is the route span, with retrieve, assemble_context and chat as children, and sending SIGTERM while requests are in flight still exports their final spans.
`,
    quiz: [
      [
        "Spans created inside work submitted with loop.run_in_executor appear as separate root traces. Why?",
        "run_in_executor does not copy contextvars, so the thread has no active parent span.",
        [
          "Thread pools use a separate TracerProvider instance that has no span exporter configured.",
          "ParentBased samplers always drop spans that are started on threads other than the main one.",
          "The OTLP exporter cannot serialize spans that were ended on a thread other than their own.",
        ],
        "OTel Python keeps the active span in contextvars; asyncio tasks copy that context at creation, but loop.run_in_executor does not, while asyncio.to_thread does.",
      ],
      [
        "Traces from the final seconds before every rolling deploy are missing. What is the most likely cause?",
        "Queued spans were never flushed because the provider was not shut down.",
        [
          "The Collector drops spans whose resource carries a service.version it has not seen yet.",
          "FastAPIInstrumentor stops creating SERVER spans as soon as the process receives SIGTERM.",
          "Head sampling switches to AlwaysOff while the deployment controller replaces the pods.",
        ],
        "The BatchSpanProcessor holds ended spans in a queue, so the service must call provider.shutdown() on exit, with a grace period longer than the export timeout, or queued spans are lost.",
      ],
      [
        "With default BatchSpanProcessor settings, what happens when spans end much faster than the exporter can send them?",
        "Spans beyond the 2,048-span queue are dropped instead of blocking requests.",
        [
          "Request threads block until the exporter has drained the queue below 512 spans.",
          "The processor switches to synchronous export for each new span until the queue drains.",
          "Overflowing spans spill into a local disk buffer and are exported once load falls.",
        ],
        "BatchSpanProcessor defaults to a 2,048-span queue, 512-span batches, a 5,000 ms schedule delay and a 30,000 ms export timeout, and it drops new spans when the queue is full.",
      ],
      [
        "Why is SimpleSpanProcessor a poor choice for a production API?",
        "It exports synchronously on span end, adding a network round trip to requests.",
        [
          "It cannot export over OTLP at all and only writes finished spans to the console.",
          "It ignores the sampler and records every span regardless of the sampled flag set.",
          "It removes span attributes before export to keep each request's payload small.",
        ],
        "SimpleSpanProcessor exports each span synchronously when it ends, which adds network latency to requests, so production services use BatchSpanProcessor.",
      ],
      [
        "Why construct OTLPSpanExporter() without arguments in application code?",
        "It reads OTEL_EXPORTER_OTLP_ENDPOINT, so one image works in every environment.",
        [
          "Constructor arguments are ignored by the exporter once a Resource has been configured.",
          "Without arguments it discovers the nearest Collector through a DNS broadcast at startup.",
          "Passing an endpoint in code disables the batching that the exporter performs itself.",
        ],
        "An OTLP exporter built without arguments reads OTEL_EXPORTER_OTLP_ENDPOINT or the signal-specific variable, so the same image runs in every environment while the deployment config supplies the endpoint, scheme and TLS settings.",
      ],
    ],
  }),
  lesson({
    key: "otel-api-sdk-qa",
    title: "Q&A workshop: OpenTelemetry API versus SDK",
    minutes: 35,
    summary:
      "Decide which OpenTelemetry packages a shared AI library may depend on, explain no-op behavior when no SDK is installed, and avoid version mismatches that silently drop spans.",
    objectives: [
      "State which OpenTelemetry packages belong in a library and which in an application",
      "Explain no-op tracer behavior and guard expensive attribute work with isRecording",
      "Diagnose missing library spans caused by duplicate or incompatible API copies",
    ],
    notes: `
## Why this matters in production
A platform team ships a shared retrieval or LLM-client library to ten services. If the library configures its own SDK and exporter, it fights each application's sampling and redaction and can send prompts to the wrong backend. If it resolves an incompatible API copy, its spans silently vanish.

## The split
- **API** (opentelemetry-api, @opentelemetry/api): interfaces plus a global registry for tracers, meters, context and propagation, with a built-in no-op implementation.
- **SDK** (opentelemetry-sdk, @opentelemetry/sdk-node and friends): providers, samplers, processors, exporters, resources and views.
- **Rule:** libraries depend on the API only, in npm preferably as a peerDependency so the application supplies one shared copy. Applications configure the SDK once, at startup.

## No-op behavior
With no SDK registered, the API hands out non-recording spans: setAttribute and addEvent succeed almost for free, isRecording() returns false, and nothing is exported. In Python the global provider is a proxy, so a library calling get_tracer at import time still gets real spans once the application sets its provider. No-op calls still evaluate their arguments, so guard derived work such as prompt hashing behind isRecording().

## Version alignment
In JavaScript, the API registers its globals under a versioned key and checks compatibility. A library that resolves an API copy incompatible with the SDK's registered copy (a different major, or a newer minor than the registered copy) gets no-op implementations, visible only through a diag logger. In Python, the API and SDK release in lockstep, and contrib instrumentations ship paired 0.N beta versions with pinned API and semconv ranges, so mixed upgrades surface as resolver conflicts or import errors. GenAI attribute constants live in incubating semconv modules that can change between minor releases, so many teams copy the strings into their own constants file.

~~~text
+------------------------- application process --------------------------+
|  bootstrap: NodeSDK / TracerProvider (SDK)  -- registers global once    |
|                    |                                                    |
|                    v                                                    |
|   @opentelemetry/api global registry  <-- library A (API, peer dep)     |
|                    ^                  <-- library B (API, peer dep)     |
|                    |                                                    |
|   library C bundles an incompatible API copy --> NoopTracer, no spans   |
+------------------------------------------------------------------------+
                     | only the SDK's exporter decides where telemetry goes
                     v
              otel-collector:4317
~~~

## Code: an API-only library
~~~typescript
// packages/retriever/src/search.ts: a shared library that depends on the API only.
import { SpanStatusCode, trace, type Span } from "@opentelemetry/api";

// Name and version identify the instrumentation scope, not the service.
const tracer = trace.getTracer("@acme/retriever", "2.3.0");

export interface Hit {
  chunkId: string;
  score: number;
}

export async function hybridSearch(
  query: string,
  k: number,
  search: (q: string, k: number) => Promise<Hit[]>,
): Promise<Hit[]> {
  return tracer.startActiveSpan("retrieve", async (span: Span) => {
    try {
      span.setAttribute("app.retrieval.k", k); // cheap even when no SDK is registered
      const hits = await search(query, k); // the raw query is never recorded by the library
      if (span.isRecording()) {
        // Pay for derived attributes only when someone is recording.
        span.setAttribute("app.retrieval.chunk_ids", hits.map((h) => h.chunkId));
        span.setAttribute("app.retrieval.top_score", hits[0]?.score ?? 0);
      }
      return hits;
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw err;
    } finally {
      span.end(); // startActiveSpan does not end the span for you
    }
  });
}
~~~

The application, not the library, owns the SDK:

~~~typescript
// apps/api/src/telemetry.ts: loaded first (with node --import under ESM) so patches apply.
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-grpc";

// The exporter reads OTEL_EXPORTER_OTLP_ENDPOINT, for example otel-collector:4317.
new NodeSDK({ traceExporter: new OTLPTraceExporter() }).start();
~~~

| Package | In a library | In an application | Why |
| --- | --- | --- | --- |
| API | Yes, as a peer dependency | Yes | One shared global registry |
| SDK | No | Yes, configured once | Owns sampling, processors and resource |
| Exporters | No | Yes | The destination is a deployment decision |
| Instrumentation packages | No, document them | Yes | The application chooses what to patch |

## Production failure modes
- **Library spans missing in one service:** Root cause: a second, incompatible API copy in that service's dependency tree. Detection: npm ls @opentelemetry/api shows two versions. Fix: peerDependency range and deduplication.
- **Duplicate or misrouted export:** Root cause: the library constructs its own provider and exporter. Detection: spans in two backends, or without the app's service.name. Fix: remove the SDK from the library.
- **Import errors after an upgrade:** Root cause: SDK and instrumentations upgraded separately. Fix: one constraints file.
- **Expensive no-op:** Root cause: unconditional prompt serialization. Fix: an isRecording() guard.

## Using the resource
The accepted answer explains why the API and SDK are separate packages. Read it with your own shared AI library in mind, list which imports would be API-only, and check its account of no-op behavior against the code above.

## Interview drill
"Your platform team publishes an internal LLM client package. One consuming service reports that none of the package's chat spans appear, although its own HTTP spans do. Walk through the diagnosis."

**Strong answer.** Confirm the package depends only on the API as a peer dependency, then look for a second API copy in the service's dependency tree and enable the diag logger to surface a version mismatch. Check that the SDK starts before instrumented modules load. Deduplicate the API and add a package contract test that registers an in-memory exporter and asserts the chat span exists.

**Weak answer.** Make the package create its own NodeSDK with an exporter so it always emits. That duplicates exports, ignores the service's sampling and redaction, and can send prompt content to an unapproved backend.

## Lab
Write a tiny API-only library. Pass criterion: with an in-memory exporter registered, a test asserts the library's span and attributes; without any SDK, the same calls run without errors and isRecording() returns false.
`,
    quiz: [
      [
        "Which OpenTelemetry dependency should a shared retrieval library declare?",
        "Only the API, so the application's SDK decides sampling and export.",
        [
          "The SDK and an OTLP exporter, so spans are emitted in every service.",
          "Only an exporter, because the API is already bundled with Node.js.",
          "The SDK alone, since the API is a test-only package.",
        ],
        "Libraries depend on the OpenTelemetry API only, ideally as a peer dependency, while applications install and configure the SDK, exporters and instrumentations once at startup.",
      ],
      [
        "A library calls startActiveSpan, but the application never registers an SDK. What happens?",
        "It receives non-recording spans, so calls succeed and nothing is exported.",
        [
          "The call throws an error until an SDK is registered on the global provider.",
          "Spans are buffered in memory until an SDK appears, then exported.",
          "The API falls back to printing every span to standard output.",
        ],
        "Without a registered SDK the API returns non-recording spans: attribute calls succeed cheaply, isRecording() returns false, and nothing is exported.",
      ],
      [
        "One service shows its own HTTP spans but none of a library's spans, and npm ls lists two @opentelemetry/api versions. What explains it?",
        "The library resolved an API copy incompatible with the one the SDK registered.",
        [
          "The SDK only exports spans from instrumentation scopes whose name matches the service.",
          "Two API copies always double every span, so the backend discards both of the copies.",
          "HTTP instrumentation disables library tracers to avoid duplicate spans.",
        ],
        "A JavaScript library that resolves an API copy incompatible with the SDK's registered copy gets no-op implementations, and only a diag logger reveals the mismatch.",
      ],
      [
        "What does guarding derived attributes with isRecording() buy a library?",
        "No CPU is spent hashing or serializing when nobody records the span.",
        [
          "It forces the sampler to keep every span that carries derived attributes.",
          "It prevents the SDK from exporting attributes that contain content.",
          "It makes attribute values immutable after the span has started.",
        ],
        "No-op calls still evaluate their arguments, so expensive derived work such as prompt hashing or token counting should run only when span.isRecording() is true.",
      ],
      [
        "Why should a Python service upgrade opentelemetry-sdk and its contrib instrumentation packages together?",
        "They ship as paired versions, and mixing them causes resolver conflicts or import errors.",
        [
          "The SDK refuses to start unless every package carries an identical version string.",
          "Instrumentation packages contain their own SDK copy, which must match the app's exactly.",
          "Mismatched packages export every span twice to the same Collector endpoint.",
        ],
        "In Python the API and SDK release in lockstep and contrib instrumentations ship paired beta versions with pinned API and semconv ranges, so upgrades go through one constraints file.",
      ],
    ],
  }),
  lesson({
    key: "genai-semconv",
    title: "Specification lab: OpenTelemetry GenAI semantic conventions",
    minutes: 55,
    summary:
      "Name and attribute GenAI spans and metrics with the OpenTelemetry semantic conventions, keep content capture opt-in, and manage their in-development stability status deliberately.",
    objectives: [
      "Name chat, embeddings, tool and agent spans and set their key gen_ai attributes",
      "Record gen_ai.client.token.usage and gen_ai.client.operation.duration with correct dimensions",
      "Plan for attribute renames while the conventions are still in development",
    ],
    notes: `
## Why this matters in production
If each service invents its own names (llm.model, model_name, modelId), you cannot build one dashboard of token spend or one alert on truncated answers across teams and vendors. The OpenTelemetry GenAI semantic conventions define shared names for spans, attributes and metrics. They are still marked as in development, names have already changed between versions (gen_ai.system was replaced by gen_ai.provider.name), so you must pin a version and opt in deliberately.

## Spans
- **Name:** "{gen_ai.operation.name} {gen_ai.request.model}", for example "chat gpt-4o-mini". Tool spans are named "execute_tool {gen_ai.tool.name}", agent spans "invoke_agent {gen_ai.agent.name}" or "create_agent {gen_ai.agent.name}".
- **Operation names:** chat, text_completion, generate_content, embeddings, execute_tool, invoke_agent and create_agent.
- **Kind:** CLIENT for calls to a remote model; INTERNAL for in-process tool execution; agent invocation is CLIENT for a remote agent service and INTERNAL in-process.
- **Core attributes:** gen_ai.operation.name and gen_ai.provider.name (values such as openai, anthropic, aws.bedrock, gcp.vertex_ai) are required; gen_ai.request.model is required when known, and error.type when the call fails.
- **Recommended attributes:** gen_ai.response.model, gen_ai.response.id, gen_ai.response.finish_reasons (an array), gen_ai.usage.input_tokens, gen_ai.usage.output_tokens, request parameters such as gen_ai.request.max_tokens, server.address and server.port, and gen_ai.conversation.id. Tool spans add gen_ai.tool.name, gen_ai.tool.call.id and gen_ai.tool.type; gen_ai.tool.call.arguments and gen_ai.tool.call.result are opt-in content, like messages.
- **Request versus response model:** a change in the response model for a fixed request model reveals a silent provider upgrade.

~~~text
invoke_agent atlas               INTERNAL  gen_ai.agent.name=atlas
 |-- chat gpt-4o-mini            CLIENT    finish_reasons=[tool_calls]
 |-- execute_tool search_corpus  INTERNAL  gen_ai.tool.call.id=call_Q2x9
 |-- chat gpt-4o-mini            CLIENT    finish_reasons=[stop]

per chat span, the client also records:
  gen_ai.client.token.usage        {gen_ai.token.type=input}   3120
  gen_ai.client.token.usage        {gen_ai.token.type=output}    46
  gen_ai.client.operation.duration                            1.84 s
~~~

## Annotated span attributes
~~~json
[
  {
    "name": "chat gpt-4o-mini",
    "kind": "CLIENT",
    "attributes": {
      "gen_ai.operation.name": "chat",
      "gen_ai.provider.name": "openai",
      "gen_ai.request.model": "gpt-4o-mini",
      "gen_ai.request.max_tokens": 800,
      "gen_ai.request.temperature": 0.2,
      "gen_ai.response.model": "gpt-4o-mini-2024-07-18",
      "gen_ai.response.id": "chatcmpl-7f3a",
      "gen_ai.response.finish_reasons": ["tool_calls"],
      "gen_ai.usage.input_tokens": 3120,
      "gen_ai.usage.output_tokens": 46,
      "gen_ai.conversation.id": "conv-01JD8Q",
      "server.address": "llm-gateway.internal",
      "server.port": 443,
      "app.prompt.version": "research-answer@14"
    }
  },
  {
    "name": "execute_tool search_corpus",
    "kind": "INTERNAL",
    "attributes": {
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": "search_corpus",
      "gen_ai.tool.call.id": "call_Q2x9",
      "gen_ai.tool.type": "function",
      "app.tool.result_tokens": 1830
    }
  }
]
~~~

How to read it:
- The finish reason tool_calls says the model stopped to request a tool; the next span is the execute_tool span whose gen_ai.tool.call.id matches the call in the response.
- finish_reasons is an array because one response can hold several choices. Values come from the provider unless the instrumentation maps them: OpenAI reports length and tool_calls, Anthropic reports max_tokens and tool_use.
- Anything the conventions do not define (prompt version, result size) goes in your own app.* namespace.

## Metrics
- **gen_ai.client.token.usage:** a histogram with unit {token}, split by gen_ai.token.type (input or output). The recommended bucket boundaries grow by powers of 4 from 1 to 67,108,864.
- **gen_ai.client.operation.duration:** a histogram in seconds with recommended boundaries doubling from 0.01 to 81.92.
- **Server metrics** for model servers you run: gen_ai.server.request.duration, gen_ai.server.time_to_first_token and gen_ai.server.time_per_output_token.
- **Dimensions:** operation, provider, request and response model, server.address and server.port; error.type is defined on the duration metric, not on token usage. Conversation IDs stay on spans because they would explode metric cardinality.

## Content capture and stability
Prompts, completions, system instructions and tool definitions are opt-in. Recent versions define them as opt-in attributes (gen_ai.input.messages, gen_ai.output.messages, gen_ai.system_instructions); earlier versions emitted per-message events. Instrumentations keep content off by default; the Python OpenAI instrumentation, for example, reads OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT. Because the conventions are in development, instrumentations keep emitting the version they shipped with unless you set OTEL_SEMCONV_STABILITY_OPT_IN=gen_ai_latest_experimental.

| Content setting | Debug value | Risk | Use when |
| --- | --- | --- | --- |
| Off (default) | Tokens, models, finish reasons, IDs | Lowest | Production default |
| On, redacted before export | Masked prompts and outputs | Detectors miss some values | Regulated production with short retention |
| On, sampled into a separate pipeline | Full content on a small share | The content store becomes sensitive | Debugging and eval curation |
| On everywhere, unredacted | Maximum | Secrets and personal data in every backend | Never in production |

## Production failure modes
- **Dashboard drops to zero after an upgrade:** Root cause: the instrumentation now emits gen_ai.provider.name instead of gen_ai.system. Detection: a contract test on emitted attribute names. Fix: pin versions and query both names during migration.
- **Truncated answers unnoticed:** Root cause: nobody watches finish_reasons. Detection: share of spans with a truncation reason (length, max_tokens) per model. Fix: alert, then raise max tokens or shrink the output.
- **Silent model change:** Root cause: an alias now points to a new snapshot. Detection: distinct gen_ai.response.model per gen_ai.request.model. Fix: pin snapshots and rerun the Module 7 regression suite.
- **Metric cardinality spike:** Root cause: conversation IDs on metrics. Fix: keep them on spans.

## Using the resource
The specification pages define GenAI spans, metrics and events with requirement levels per attribute. Check every attribute in the JSON above against the inference span definition, then read the metrics page for units and buckets. Note each page's stability badge.

## Interview drill
"Three teams call OpenAI, Anthropic models through Bedrock, and a self-hosted model. Finance wants daily token spend by team and model, and on-call wants an alert when answers get truncated. Design the telemetry."

**Strong answer.** Emit convention spans and both client metrics from every team, with gen_ai.provider.name distinguishing openai, aws.bedrock and the self-hosted server, and the team on the Resource. Finance sums gen_ai.client.token.usage by token type and model, pricing it downstream from a versioned price table. On-call alerts on the share of spans whose finish reasons include a mapped truncation value (length for OpenAI, max_tokens for Anthropic). Pin the convention version and keep content off.

**Weak answer.** Log every prompt and response as JSON and compute spend with log queries. That ships content everywhere, depends on each vendor's field names, and has no histograms for latency or tokens.

## Lab
Emit one LLM call as a convention-conformant span plus both client metrics. Pass criterion: an in-memory exporter test asserts the span name format, the core attributes, that finish reasons is an array, and that no gen_ai.input.messages attribute exists while content capture is off.
`,
    quiz: [
      [
        "What is the convention span name for a chat call whose request model is gpt-4o-mini?",
        "chat gpt-4o-mini",
        [
          "gpt-4o-mini.chat",
          "openai chat completion",
          "llm.request gpt-4o-mini",
        ],
        "GenAI inference spans are named with the operation name followed by the request model, so a chat call to gpt-4o-mini is named chat gpt-4o-mini.",
      ],
      [
        "After upgrading an instrumentation library, a dashboard grouped by gen_ai.system drops to zero while traffic is normal. What happened?",
        "The library now emits gen_ai.provider.name, which replaced gen_ai.system.",
        [
          "The Collector began rejecting spans whose provider value is not on its allowlist.",
          "The new library samples GenAI spans at 1 percent by default to cut export volume.",
          "Metrics moved to a new unit, so the dashboard's queries fail.",
        ],
        "The GenAI conventions are still in development and have renamed attributes, for example gen_ai.system was replaced by gen_ai.provider.name, so versions must be pinned and migrations tested.",
      ],
      [
        "How do gen_ai.request.model and gen_ai.response.model differ?",
        "One is the model you asked for; the other is the model that actually served the call.",
        [
          "One is the embedding model, and the other is the chat model used within the same call.",
          "One applies to streaming responses and the other to non-streaming ones.",
          "They always hold the same value and exist only for backward compatibility.",
        ],
        "gen_ai.request.model is the model you asked for, often an alias, while gen_ai.response.model is the model that actually served the call, often a dated snapshot.",
      ],
      [
        "Debugging needs prompts, but security forbids personal data in the general APM backend. Which content setting fits?",
        "Capture on a sampled share routed to a separate, redacted, short-retention pipeline.",
        [
          "Capture on everywhere, with engineers asked not to open sensitive traces.",
          "Capture off, with prompts reconstructed later from token counts alone.",
          "Capture on in staging only, since staging traffic reproduces the same failures as production.",
        ],
        "Content capture is opt-in; when it is needed, enabling it on a sampled share routed to a separate redacted pipeline with short retention limits exposure while keeping debug value.",
      ],
      [
        "Which metric and attribute separate input from output token volume?",
        "gen_ai.client.token.usage with gen_ai.token.type set to input or output.",
        [
          "gen_ai.client.operation.duration with a direction attribute set per call.",
          "gen_ai.usage.input_tokens recorded as a counter with a type suffix.",
          "gen_ai.server.time_per_output_token divided by the request duration.",
        ],
        "gen_ai.client.token.usage is a histogram with unit {token} split by gen_ai.token.type, whose recommended buckets grow by powers of 4 from 1 to 67,108,864.",
      ],
    ],
  }),
  lesson({
    key: "otel-genai-article",
    title: "Article: OpenTelemetry for generative AI",
    minutes: 40,
    summary:
      "Adopt vendor-neutral GenAI telemetry incrementally in an existing OpenTelemetry deployment, with LLM client instrumentation, opt-in content capture and a Collector pipeline that keeps prompts out of general backends.",
    objectives: [
      "Explain why GenAI telemetry should share the trace and conventions of the rest of the system",
      "Plan an incremental adoption that starts with metadata only",
      "Configure Collector pipelines that strip content by default and redact a sampled content stream",
    ],
    notes: `
## Why this matters in production
Many teams run OpenTelemetry for HTTP services, then add LLM calls through a vendor SDK with proprietary tracing. The result is two disconnected traces per request, two access-control models, and prompts stored by a third party. Vendor-neutral GenAI telemetry makes the model call one more span in the trace you already have.

## The argument in brief
- LLM client telemetry should follow shared semantic conventions so dashboards and alerts work across providers.
- Instrumentation libraries emit those spans and metrics without hand-written code: the OpenTelemetry Python contrib repository has opentelemetry-instrumentation-openai-v2, and community packages cover other providers (see the openllmetry-repo lesson).
- Prompts and completions are large and sensitive, so they are captured separately from span metadata and only when enabled.

## Incremental adoption plan
1. **Metadata only:** install the instrumentation with content off. Spans join existing traces through the HTTP context already propagated.
2. **Metrics:** token usage and duration histograms into the existing metrics backend.
3. **Pipeline spans:** manual spans for retrieval, assembly, tools and agents.
4. **Narrow content capture:** one environment or a sampled share, through a separate redacting Collector pipeline with short retention.
5. **Quality signals:** attach eval scores and feedback to traces (next lessons).

~~~text
 services (SDK, content capture enabled)
        | OTLP gRPC to otel-collector:4317
 +------v--------------------------- Collector ---------------------------------+
 | receiver: otlp                                                               |
 |   traces/default: memory_limiter -> strip content attrs -> batch --> APM     |
 |   traces/content: memory_limiter -> keep GenAI spans -> sample 5% -> redact  |
 |                   -> batch --> restricted content store (short retention)    |
 +------------------------------------------------------------------------------+
~~~

## Code: two pipelines, one receiver
The default pipeline guarantees that content never reaches the general APM backend, even if a service enables capture. The content pipeline keeps a 5 percent sample of GenAI spans and masks email addresses. Exporter endpoints are host:port values; TLS settings and any scheme come from the deployment's config store.

~~~yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317

processors:
  memory_limiter:            # first in every pipeline: refuse data before the process OOMs
    check_interval: 1s
    limit_percentage: 80
    spike_limit_percentage: 20
  batch: {}
  attributes/strip_content:  # default pipeline: metadata only
    actions:
      - key: gen_ai.input.messages
        action: delete
      - key: gen_ai.output.messages
        action: delete
      - key: gen_ai.system_instructions
        action: delete
      - key: gen_ai.tool.call.arguments
        action: delete
      - key: gen_ai.tool.call.result
        action: delete
  filter/genai_only:         # drops spans that match, so this keeps only GenAI spans
    error_mode: ignore
    traces:
      span:
        - attributes["gen_ai.operation.name"] == nil
  probabilistic_sampler/content:
    sampling_percentage: 5   # decided by trace ID, so a kept trace keeps all its GenAI spans
  transform/redact:
    error_mode: ignore
    trace_statements:
      - context: span
        statements:
          - replace_pattern(attributes["gen_ai.input.messages"], "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+", "<email>")
          - replace_pattern(attributes["gen_ai.output.messages"], "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+", "<email>")

exporters:
  otlp/apm:
    endpoint: apm-gateway:4317
  otlp/content:
    endpoint: content-store:4317

service:
  pipelines:
    traces/default:
      receivers: [otlp]
      processors: [memory_limiter, attributes/strip_content, batch]
      exporters: [otlp/apm]
    traces/content:
      receivers: [otlp]
      processors: [memory_limiter, filter/genai_only, probabilistic_sampler/content, transform/redact, batch]
      exporters: [otlp/content]
~~~

Regex redaction in the Collector only works on string values. If your instrumentation records messages as structured values, redact in the SDK before export instead: keep raw capture off and record your own redacted copy, or wrap the exporter in a redacting exporter that rewrites attributes on copies of the spans. A Python span processor cannot rewrite an ended span, because on_end receives a read-only span. Keep the Collector rule as a second layer. The attributes processor also covers span attributes only: instrumentations on older convention versions emit content as log events, one per message, so the logs pipeline needs the same strip or content bypasses it.

| Approach | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Vendor SDK tracing alone | Fast, rich LLM UI | Second trace, lock-in, separate access control | Short prototypes |
| OTel instrumentation plus existing Collector | One trace, any backend | Conventions in development, renames on upgrade | Teams already running OTel |
| OTel data sent to an LLM-observability backend over OTLP | LLM views and evals on standard data | Attribute mapping must be checked | You want both APM and LLM tooling |
| Manual spans only | Full control of names and content | Maintenance per provider SDK | Unsupported clients, in-house gateways |

## Production failure modes
- **Prompts appear in the APM backend:** Root cause: capture enabled with no strip processor in the default pipeline, or content emitted as log events that only a traces rule covers. Detection: a scheduled query for gen_ai.input.messages and gen_ai message events in APM. Fix: strip in every default pipeline and at the SDK.
- **Redaction silently does nothing:** Root cause: messages are structured values. Detection: a fixture span with a known email checked at the exporter. Fix: SDK-side redaction.
- **Two traces per request:** Root cause: the vendor SDK's tracing is not OTel-based. Detection: LLM traces with no parent HTTP span. Fix: OTel instrumentation.
- **Collector cost spike after enabling content:** Root cause: multi-kilobyte attributes. Detection: exporter byte rates. Fix: sample content and set OTEL_ATTRIBUTE_VALUE_LENGTH_LIMIT.

## Using the resource
The article from the OpenTelemetry project explains why GenAI telemetry should be vendor neutral and introduces LLM client instrumentation with opt-in content. Map each recommendation onto a step of the adoption plan above.

## Interview drill
"Security has blocked prompt capture, but the ML team says it cannot debug hallucinations without seeing prompts. Propose a design both teams accept."

**Strong answer.** Default to metadata only and record IDs that answer most questions without content: prompt version, packed chunk IDs, context hash, finish reasons. Enable content for a sampled share and for flagged conversations, redact in an SDK processor, route it through a separate Collector pipeline to a restricted store with short retention and audited access, and strip content from the default pipeline as a second layer. Prove it with a test that no secret fixture reaches the general exporter.

**Weak answer.** Turn capture on in staging only. Staging traffic does not reproduce production failures, so the ML team still cannot debug.

## Lab
Run the Collector configuration with debug exporters in place of both backends and send a span whose gen_ai.input.messages contains an email. Pass criterion: the default output has no content attributes, the content output (sampling forced to 100 percent) shows the email masked, and no non-GenAI span reaches it.
`,
    quiz: [
      [
        "A service enabled prompt capture and prompts now appear in the general APM backend. What was missing?",
        "A processor in the default pipeline that deletes content attributes before export.",
        [
          "A batch processor, because spans that are not batched skip attribute processing entirely.",
          "A second receiver, because one receiver cannot feed two pipelines.",
          "A higher memory limit, because content spans bypass the limiter.",
        ],
        "A default Collector pipeline that deletes gen_ai.input.messages, gen_ai.output.messages and gen_ai.system_instructions keeps content out of general backends even when a service enables capture.",
      ],
      [
        "A regex redaction rule in the Collector passes review, yet emails still reach the content store. What is a likely cause?",
        "Messages are recorded as structured values, and regex rules only touch strings.",
        [
          "The transform processor runs only in metrics pipelines unless it is enabled for traces.",
          "Regex rules apply only to resource attributes, not to span attributes.",
          "The probabilistic sampler restores original values after redaction.",
        ],
        "Regex redaction in the Collector only works on string values, so structured message attributes must be redacted in the SDK before export, for example by a redacting exporter wrapper.",
      ],
      [
        "What is the safest first step when adding GenAI telemetry to an existing OTel deployment?",
        "Install the LLM client instrumentation with content capture off.",
        [
          "Enable full content capture so that the first traces are maximally useful for debugging.",
          "Replace the existing Collector with a GenAI-specific collector.",
          "Write manual spans for every provider before enabling any metrics.",
        ],
        "Incremental adoption starts with metadata-only instrumentation, then metrics, then pipeline spans, and only then narrow, redacted content capture.",
      ],
      [
        "What is the main cost of OTel GenAI instrumentation compared with a vendor's proprietary tracing SDK?",
        "The conventions are in development, so upgrades can rename attributes.",
        [
          "It cannot join LLM spans to the existing HTTP trace that the request already carries.",
          "It requires sending prompts to the instrumentation vendor's servers.",
          "It records no token usage, so spend must be computed from logs.",
        ],
        "OTel GenAI instrumentation puts the model call in the existing trace and works with any backend, at the cost of tracking convention changes while they are in development.",
      ],
      [
        "In the content pipeline, what does the filter/genai_only condition that tests gen_ai.operation.name == nil do?",
        "It drops spans with no GenAI operation name, so only GenAI spans continue.",
        [
          "It keeps only the spans whose operation name is missing, and drops the GenAI spans.",
          "It sets the operation name to nil before the spans are exported.",
          "It marks spans without an operation name as errors for alerting.",
        ],
        "The filter processor drops spans that match its condition, so a nil check on gen_ai.operation.name removes non-GenAI spans from the content pipeline.",
      ],
    ],
  }),
  lesson({
    key: "llm-trace-ui",
    title: "Reading LLM traces: spans across retrieval, tools and generation",
    minutes: 41,
    summary:
      "Read the span tree of one agent turn, decide what each span must record, and link eval scores, sessions and users to traces in an LLM-observability backend fed by OpenTelemetry.",
    objectives: [
      "Lay out the span tree of an agent turn from invoke_agent down to tool calls",
      "Choose the attributes each span needs to separate retrieval, assembly and generation failures",
      "Link eval scores, sessions and users to traces by ID",
    ],
    notes: `
## Why this matters in production
When a user reports a wrong answer, on-call has minutes. A well-shaped trace shows what retrieval returned, what was packed, which prompt version ran, whether a tool failed and what the judge scored. A badly shaped trace is forty spans named POST with no budgets or IDs.

## The span tree of one agent turn
~~~text
invoke_agent atlas            conversation.id, user hash, prompt version
 |-- retrieve                 k=50, candidates=96, empty=false, cache_hit=false
 |    |-- bm25 / knn          per-retriever latency and result counts
 |-- rerank                   input=96, top_k=8, fallback_used=false
 |-- assemble_context         tokens_used=5840 of budget 6000, chunk_ids, dropped=3
 |-- chat gpt-4o-mini         usage tokens, finish_reasons=[tool_calls]
 |-- execute_tool calculator  tool.call.id, status, result tokens
 |-- chat gpt-4o-mini         finish_reasons=[stop], output tokens
 |-- validate_output          schema_valid=true, unknown_citation_ids=0
 '-- score (attached later)   groundedness=0, judge=groundedness-v3
~~~

Read the tree top-down, one question per span: did retrieval return anything, did reranking run or fall back, did the needed chunk survive packing, did the model cite only packed IDs?

## What each span must record
| Span | Must record | Diagnoses | Avoid |
| --- | --- | --- | --- |
| invoke_agent | conversation ID, prompt version, pseudonymous user ID | Sessions, prompt rollbacks | Emails |
| retrieve | candidate count, tenant scope, empty flag, cache hit | Empty or mis-scoped retrieval | Chunk text |
| rerank | top_k, timed out, fallback used | Silent fallback to fused order | All pair scores |
| assemble_context | tokens per section, budget, packed chunk IDs, dropped | Starvation, truncation | Full prompt |
| chat | GenAI convention attributes | Cost, truncation, model drift | Content unless opted in |
| execute_tool | tool name, call ID, status, result tokens | Tool failure and bloat | Secret arguments |
| validate_output | schema valid, unknown citation IDs | Invented citations | Whole output |

## Sessions, users and scores
Backends group traces into sessions by conversation ID and into users by user ID. Use gen_ai.conversation.id and a user ID hashed with a secret salt, never an email; some backends expect their own attribute names, so check their OpenTelemetry mapping. Scores attach by trace ID, so you can filter for groundedness 0 on prompt version 14. Langfuse and similar backends accept OTLP and map gen_ai attributes to generations with token and cost views; Langfuse's endpoint takes OTLP over HTTP rather than gRPC at the time of writing, so the Collector uses an otlphttp exporter and stays the single egress.

## Code: a step wrapper for a turn
~~~typescript
import { SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import type { Answer, Deps, Turn } from "./types.ts";

const tracer = trace.getTracer("atlas.agent", "3.2.0");

// One wrapper: every step nests under the active span, records errors and always ends.
function step<T>(name: string, fn: (span: Span) => Promise<T>): Promise<T> {
  return tracer.startActiveSpan(name, async (span) => {
    try {
      return await fn(span);
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw err;
    } finally {
      span.end();
    }
  });
}

export function runTurn(turn: Turn, deps: Deps): Promise<Answer> {
  return step("invoke_agent atlas", async (root) => {
    root.setAttributes({
      "gen_ai.operation.name": "invoke_agent",
      "gen_ai.agent.name": "atlas",
      "gen_ai.conversation.id": turn.conversationId,
      "app.user.hash": turn.userHash, // salted hash, never an email
      "app.prompt.version": deps.promptVersion,
    });
    const hits = await step("retrieve", async (s) => {
      const found = await deps.retrieve(turn.question, 50);
      s.setAttributes({ "app.retrieval.candidates": found.length, "app.retrieval.empty": found.length === 0 });
      return found;
    });
    const ranked = await step("rerank", async (s) => {
      const out = await deps.rerank(turn.question, hits, 300); // 300 ms timeout
      s.setAttribute("app.rerank.fallback_used", out.fallbackUsed); // a silent fallback becomes visible
      return out.items;
    });
    const packed = await step("assemble_context", async (s) => {
      const p = deps.pack(ranked, 6000);
      s.setAttribute("app.context.chunk_ids", p.chunkIds); // IDs, not chunk text
      return p;
    });
    return deps.chatLoop(packed); // emits chat and execute_tool spans with GenAI attributes
  });
}
~~~

## Production failure modes
- **Flat traces:** every step is its own root. Root cause: the parent was started with startSpan, which does not make it active, so later spans find no parent. Detection: several roots per request. Fix: startActiveSpan or explicit context.
- **Scores that cannot be joined:** Root cause: the eval record never stored the trace ID. Fix: persist it and post scores by it.
- **Oversized spans dropped:** Root cause: chunk text in attributes. Detection: exporter size errors. Fix: chunk IDs only, plus attribute length limits.
- **Sessions split per request:** Root cause: the client regenerates the conversation ID on reload. Fix: a server-issued ID.

## Using the resource
The Langfuse walkthrough shows traces with nested observations, sessions, scores and prompt management. Find where a trace links to a prompt version and where scores appear, and compare its trace tree with the span tree above.

## Interview drill
"A user reports that Atlas cited a document that does not support the claim. You have the trace ID. Walk through the trace and say what evidence separates a retrieval problem from a generation problem."

**Strong answer.** Check validate_output first: a cited ID missing from the packed chunk IDs means an invented citation that validation failed to block. If it is packed, read rerank for a fallback flag and retrieve for scope and candidate counts, then compare the cited chunk with the claim. A supporting chunk retrieved but dropped during packing is a budget problem; a packed supporting chunk with a wrong answer is generation. Each conclusion becomes a golden-set row.

**Weak answer.** Rerun the question and see whether it happens again. Output varies run to run, so a clean rerun proves nothing, and the trace already holds the evidence.

## Lab
Instrument one turn with the step wrapper, export to a local LLM-observability backend or the Collector debug exporter, and post a score keyed by trace ID. Pass criterion: one trace shows the prompt version, packed chunk IDs, budget use, each tool call ID and the score, with exactly one root span.
`,
    quiz: [
      [
        "A trace shows that the chunk ID cited in an answer is absent from assemble_context's packed chunk IDs. What does that indicate?",
        "The model cited an ID it was never given, and output validation missed it.",
        [
          "The reranker reordered chunks after packing, which reassigns their chunk IDs.",
          "Retrieval returned too few candidates, so packing duplicated an ID to fill space.",
          "The judge attached its score to the wrong trace, so the packed list is unrelated.",
        ],
        "If a cited chunk ID is not among the packed chunk IDs, the model invented the citation, and validate_output should have rejected it.",
      ],
      [
        "Groundedness scores drop sharply, and the affected traces show app.rerank.fallback_used=true. Where is the problem?",
        "The reranker is timing out and the pipeline silently uses fused order.",
        [
          "Packing exceeded its budget and dropped the system instructions from the prompt.",
          "The chat model began ignoring the citation instructions in its system prompt.",
          "The retriever's tenant filter was removed, so candidates come from other tenants.",
        ],
        "Recording a fallback flag on the rerank span makes a silent fallback to unreranked, fused order visible as the cause of quality drops.",
      ],
      [
        "How should an online judge's score be linked to the request it evaluated?",
        "By the trace ID, stored with the eval record and posted with the score.",
        [
          "By matching the request text, since prompts are unique for each request sent.",
          "By timestamp, since scores always arrive within a second of their request.",
          "By user email, since each user has at most one request in flight at a time.",
        ],
        "Eval scores from judges, code graders and user feedback attach to a trace by its trace ID, which allows filtering such as groundedness 0 on one prompt version.",
      ],
      [
        "Why record packed chunk IDs on assemble_context instead of the chunk text?",
        "IDs keep spans small and free of content while still proving what was packed.",
        [
          "Chunk text cannot be stored, because span attributes accept only numeric values.",
          "IDs are required by the GenAI conventions on every span type that touches data.",
          "Text attributes break trace context propagation when spans cross services.",
        ],
        "Recording packed chunk IDs instead of chunk text keeps spans small and free of content, avoids exporter size limits, and still proves exactly what the model received.",
      ],
      [
        "Every pipeline step of a request shows up as its own root span. What is the likely cause in TypeScript?",
        "The parent was started with startSpan, which does not make it active for later spans.",
        [
          "The sampler assigns each pipeline step its own trace ID to spread the export load evenly.",
          "The backend splits traces that contain more than one GenAI span.",
          "Async functions always reset the OpenTelemetry context to empty after each await.",
        ],
        "startSpan does not make a span active, so spans that should nest under it need startActiveSpan or explicit context passing to find their parent.",
      ],
    ],
  }),
  lesson({
    key: "openllmetry-repo",
    title: "Repository lab: OpenTelemetry instrumentations for LLM clients",
    minutes: 50,
    summary:
      "Review OpenLLMetry's per-provider auto-instrumentation as a dependency, check what it emits against the GenAI conventions, control content capture, and write manual spans where it stops.",
    objectives: [
      "Describe how per-provider instrumentation packages patch LLM clients and what they emit",
      "Integrate instrumentors with an existing SDK setup while keeping content capture off",
      "Write contract tests and manual spans for the steps auto-instrumentation does not cover",
    ],
    notes: `
## Why this matters in production
Auto-instrumentation for LLM clients removes boilerplate across many providers, but it patches SDKs inside every request and may record prompts by default. Adopt it like any dependency: pinned, reviewed, tested against the conventions, and understood where it stops.

## What the repository contains
- **Instrumentation packages:** one OpenTelemetry instrumentor per provider or framework, for example opentelemetry-instrumentation-openai, -anthropic, -bedrock and -langchain, plus vector databases. Each wraps client methods and creates spans around calls.
- **traceloop-sdk:** Traceloop.init configures an SDK and exporter, enables installed instrumentations and offers decorators (workflow, task, agent, tool) for manual spans.
- **License:** check the LICENSE file at the exact version you pin, plus release cadence and open issues for your providers.
- **Mapping to the conventions:** the packages emit gen_ai attributes, but older releases used pre-convention names such as indexed prompt attributes (gen_ai.prompt.0.content), llm.usage keys and gen_ai.usage.prompt_tokens and completion_tokens, which the conventions later renamed to input_tokens and output_tokens. Because the conventions are still in development, verify what your pinned version emits with a test.

## Two ways to adopt
1. **Instrumentors with your own SDK:** install only the packages you need and call each Instrumentor().instrument(tracer_provider=provider) after your provider exists. You keep your sampler, redacting exporter and export pipeline.
2. **Traceloop.init:** faster, but it may set up its own provider and exporter alongside yours, which recreates the library-versus-application conflict from the API and SDK lesson.

Content capture is on by default in OpenLLMetry; TRACELOOP_TRACE_CONTENT=false in the deployment keeps prompts and completions out of spans. Per-call overhead is small next to a model call of hundreds of milliseconds, but content capture serializes large payloads and streaming wrappers hold chunks to compute usage, so measure under load.

~~~text
 your code --> client.chat.completions.create(model, messages)
                  ^ wrapped by OpenAIInstrumentor
                  |  span: request model, usage, finish reasons
                  |  content attributes only when capture is enabled
 your code --> rerank(), pack(), validate()   <-- nothing to patch: manual spans
                  |
 your TracerProvider --> BatchSpanProcessor --> redacting exporter --> otel-collector:4317
~~~

## Code: instrumentors plus a manual span
~~~python
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.openai import OpenAIInstrumentor
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

# Our SDK, sampler and exporter; the endpoint comes from OTEL_EXPORTER_OTLP_ENDPOINT.
provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
trace.set_tracer_provider(provider)

# The deployment sets TRACELOOP_TRACE_CONTENT=false until redaction is proven.
OpenAIInstrumentor().instrument(tracer_provider=provider)
tracer = trace.get_tracer("atlas.pipeline")

def rerank_with_fallback(query: str, hits: list[dict], rerank, timeout_s: float = 0.3) -> list[dict]:
    # No instrumentation exists for the in-house reranker, so we own this span.
    with tracer.start_as_current_span("rerank") as span:
        span.set_attribute("app.rerank.input_count", len(hits))
        try:
            ranked = rerank(query, hits, timeout=timeout_s)
            span.set_attribute("app.rerank.fallback_used", False)
        except TimeoutError:
            ranked = hits  # fused order is still usable, but must be visible
            span.set_attribute("app.rerank.fallback_used", True)
            span.add_event("rerank.timeout", {"app.rerank.timeout_s": timeout_s})
        return ranked[:8]
~~~

A contract test pins what the instrumentation emits, so an upgrade that renames attributes fails in CI instead of on a dashboard:

~~~python
def test_chat_span_matches_conventions(memory_exporter, mocked_openai_client):
    mocked_openai_client.chat.completions.create(
        model="gpt-4o-mini", messages=[{"role": "user", "content": "ping"}]
    )
    span = next(s for s in memory_exporter.get_finished_spans() if "chat" in s.name)
    assert span.attributes["gen_ai.request.model"] == "gpt-4o-mini"
    assert "gen_ai.usage.input_tokens" in span.attributes  # fails on pre-convention names
    assert not any(k.startswith(("gen_ai.prompt", "gen_ai.input")) for k in span.attributes)  # content off
~~~

| Option | Coverage | Control | Main risk |
| --- | --- | --- | --- |
| OpenLLMetry instrumentors with your SDK | Many providers and frameworks | Full: your sampler and processors | Provider SDK upgrades can break patching |
| Traceloop.init | Same, plus decorators | Lower | Competing provider setup, content on by default |
| OTel contrib OpenAI instrumentation | OpenAI client only | Full | Narrower coverage |
| Manual spans | Exactly what you write | Full | Maintenance for every provider change |

## Production failure modes
- **LLM spans vanish after a provider SDK upgrade:** Root cause: the instrumentor's supported range excludes the new SDK, or the wrapped method moved. Detection: the contract test. Fix: pin both and upgrade together.
- **Prompts in production traces:** Root cause: content capture left at its default. Fix: TRACELOOP_TRACE_CONTENT=false plus a Collector strip rule.
- **Streaming spans without usage:** Root cause: some providers send usage on streams only when asked, such as OpenAI's include_usage stream option. Fix: request usage and assert it in a test.
- **Duplicate chat spans:** Root cause: two instrumentations patch the same client, typically OpenLLMetry's opentelemetry-instrumentation-openai next to the contrib opentelemetry-instrumentation-openai-v2. Fix: one per client.

## Using the resource
Browse the repository README and packages directory. Open one package your stack needs, find where it sets span attributes, compare those names with the genai-semconv lesson, and check the license and release history before pinning.

## Interview drill
"Your team wants to add OpenLLMetry to a service that already runs OpenTelemetry with a custom redacting exporter. What do you check before merging, and how do you integrate it?"

**Strong answer.** Use only the instrumentor packages and pass the existing provider so sampling and redaction still apply. Set content capture off in the deployment, add a contract test for emitted attribute names, pin instrumentor and provider SDK versions together, and measure overhead on streaming paths. Review the license and lockfile hashes, keep a Collector strip rule as a second layer, and write manual spans for the in-house reranker and validator.

**Weak answer.** Call Traceloop.init at startup because it just works. It may configure a second provider and exporter that bypass the redacting exporter, and with content capture on by default, prompts reach the backend on the first request.

## Lab
Install one OpenLLMetry instrumentor in a small service with your own provider. Pass criterion: a pytest with an in-memory exporter and a mocked provider HTTP layer proves the chat span carries gen_ai.request.model and usage attributes, no prompt content attribute exists with capture off, and a forced reranker timeout sets app.rerank.fallback_used to true.
`,
    quiz: [
      [
        "After upgrading the provider's Python SDK, chat spans disappear while HTTP spans remain. What is the likely cause?",
        "The instrumentor no longer matches the SDK's version range or wrapped methods.",
        [
          "The provider SDK now exports its own spans directly to the backend, bypassing OTel.",
          "BatchSpanProcessor drops spans from packages it has not seen before.",
          "The Collector filters spans whose scope name changed after upgrades.",
        ],
        "Instrumentors wrap specific client methods within a supported version range, so provider SDK and instrumentor versions are pinned and upgraded together behind a contract test.",
      ],
      [
        "A service already has OTel with a redacting exporter. How should OpenLLMetry be integrated?",
        "Install the needed instrumentors and pass the existing tracer provider.",
        [
          "Call Traceloop.init so that it replaces the service's provider and exporter entirely.",
          "Run OpenLLMetry in a sidecar that reads the service's memory.",
          "Remove the redacting exporter, since instrumentors redact by default.",
        ],
        "Using OpenLLMetry instrumentors with the application's own tracer provider keeps its sampler, redacting exporter and export pipeline in control.",
      ],
      [
        "What does OpenLLMetry record about prompts and completions unless configured otherwise?",
        "It captures them by default; TRACELOOP_TRACE_CONTENT=false turns that off.",
        [
          "It never captures them, and no configuration setting exists to enable that capture.",
          "It captures only their token counts, never their text.",
          "It captures them only for spans that end with an error status.",
        ],
        "OpenLLMetry captures prompt and completion content by default, so deployments set TRACELOOP_TRACE_CONTENT=false until redaction is proven.",
      ],
      [
        "Streaming chat spans show no output token counts while non-streaming spans do. What is the fix?",
        "Ask the provider to include usage in streams and assert it in a test.",
        [
          "Count words in the streamed text and record that count as the output token total.",
          "Disable streaming, since conventions forbid usage on streamed calls.",
          "Raise the batch processor's export timeout so usage arrives in time.",
        ],
        "Some providers send usage on streamed responses only when asked, for example OpenAI's include_usage stream option, so streaming spans can lack token counts until it is requested.",
      ],
      [
        "Which part of an LLM pipeline usually needs manual spans even with full auto-instrumentation?",
        "In-house steps such as reranking, packing and output validation.",
        [
          "Calls to the model provider's chat completion endpoint through its official SDK.",
          "Outbound HTTP requests made with an instrumented client.",
          "Vector database queries made with a supported client library.",
        ],
        "Auto-instrumentation stops at libraries it can patch, so in-house steps such as a reranker with fallback, context packing and validation need manual spans with app attributes.",
      ],
    ],
  }),
  lesson({
    key: "latency-metrics",
    title: "TTFT, token throughput and latency budgets",
    minutes: 64,
    summary:
      "Measure time to first token, time per output token and end-to-end latency with correctly bucketed OpenTelemetry histograms, read percentiles honestly, and track token utilization and cache hit rate.",
    objectives: [
      "Decompose end-to-end latency into TTFT and per-token decode time and compute it",
      "Instrument streaming calls with seconds-bucketed histograms that include cancelled streams",
      "Separate client-side from server-side latency and aggregate percentiles correctly",
    ],
    notes: `
## Why this matters in production
Users judge a streaming assistant by how quickly the first words appear and how smoothly the rest arrives. A healthy p50 can hide a p99 of 30 seconds. Without the right histograms you cannot tell prefill problems from decode or network problems.

## The latency decomposition
- **Time to first token (TTFT):** request sent to first output token. It covers network, queueing and prefill, which processes all input tokens in parallel, is mostly compute bound and grows with input length.
- **Time per output token (TPOT):** decode emits one token per step, each reading the weights and KV cache, so it is mostly memory-bandwidth bound.
- **End-to-end:** about TTFT + TPOT x (N - 1) for N output tokens.

Worked example: TTFT 0.4 s, TPOT 20 ms, N = 500 gives 0.4 + 0.02 x 499 = 10.38 s. Halving the answer to 250 tokens gives 0.4 + 0.02 x 249 = 5.38 s. Per-stream throughput is 1 / 0.020 = 50 tokens per second, so for long answers output length is the largest lever.

~~~text
 t0 client sends   t1 server receives      t2 first token            t3 last token
  |----network-----|----queue + prefill-----|---decode: (N-1) x TPOT---|
  |<----------- client TTFT --------------->|                          |
                   |<--- server TTFT ------>|                          |
  |<---------------------- client end-to-end -------------------------->|
~~~

## Client side versus server side
Client-side measurements (gen_ai.client.operation.duration and a client TTFT you record) include network, TLS, gateways and provider queues: what users feel. Server metrics from model servers you run (gen_ai.server.time_to_first_token, gen_ai.server.time_per_output_token and gen_ai.server.request.duration, in conventions still in development) exclude the network, so the gap is network plus gateway time. Not every convention version defines a client TTFT metric, so the sample uses an app name.

## Histograms and percentiles
Histogram percentiles are estimated within bucket boundaries. The SDK default boundaries (0, 5, 10, 25 up to 10,000) assume milliseconds, so every seconds value up to 5 lands in one bucket and p95 is just a position inside it: about 4.75 s with linear interpolation, or 5 s where the backend reports the bucket bound. Use the convention's seconds boundaries, doubling from 0.01 to 81.92, through a View (recent SDKs also accept advisory boundaries when the instrument is created), or a base-2 exponential histogram. Never average p95 values across pods; merge bucket counts first.

Token utilization ratio is input tokens used over the input budget: 5,840 / 6,000 = 0.973 means truncation is close, while a steady 0.3 means an over-reserved budget. Cache hit rate is cached input tokens over total input tokens, from provider usage fields (Module 9). Recent convention versions add cache token attributes; check yours or use app names.

## Code: streaming instrumentation
~~~python
import time

from opentelemetry import metrics
from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import OTLPMetricExporter
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.metrics.view import ExplicitBucketHistogramAggregation, View

SECONDS = [0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12, 10.24, 20.48, 40.96, 81.92]
seconds_view = ExplicitBucketHistogramAggregation(SECONDS)  # default buckets assume ms
metrics.set_meter_provider(MeterProvider(
    metric_readers=[PeriodicExportingMetricReader(OTLPMetricExporter())],
    views=[View(instrument_name="gen_ai.client.operation.duration", aggregation=seconds_view),
           View(instrument_name="app.client.time_to_first_token", aggregation=seconds_view)],
))
meter = metrics.get_meter("atlas.llm")
duration = meter.create_histogram("gen_ai.client.operation.duration", unit="s")
ttft = meter.create_histogram("app.client.time_to_first_token", unit="s")

async def stream_chat(client, model: str, messages: list[dict]):
    attrs = {"gen_ai.operation.name": "chat", "gen_ai.provider.name": "openai",
             "gen_ai.request.model": model}  # low cardinality: no user or conversation IDs
    start = time.perf_counter()              # monotonic clock, immune to wall-clock jumps
    first_seen = False
    outcome = {}
    try:
        stream = await client.chat.completions.create(
            model=model, messages=messages, stream=True, stream_options={"include_usage": True})
        async for chunk in stream:
            if not first_seen and chunk.choices and chunk.choices[0].delta.content:  # text only
                first_seen = True
                ttft.record(time.perf_counter() - start, attrs)
            yield chunk
    except BaseException as exc:             # includes cancellation when the user disconnects
        outcome = {"error.type": type(exc).__name__}
        raise
    finally:                                 # cancelled streams still count toward p99
        duration.record(time.perf_counter() - start, {**attrs, **outcome})
~~~

| Measurement | Captures | Misses | Use for |
| --- | --- | --- | --- |
| Client TTFT histogram | Network, queues, prefill | Decode speed | Responsiveness SLO |
| Server TTFT and TPOT | Queue, prefill, decode on your servers | Network, gateway | Capacity and batching |
| Client end-to-end histogram | Full wait, including cancellations | Where time went | Tail SLO, burn-rate alerts |
| Mean latency | One report number | The tail | Never for alerting |

## Production failure modes
- **p95 pinned near 5 s:** Root cause: default millisecond buckets for seconds. Detection: percentiles that sit on or just under a bucket edge whatever the traffic. Fix: a seconds View.
- **p99 better than user reports:** Root cause: duration recorded after the loop, so cancelled streams never count. Detection: requests outnumber histogram samples. Fix: record in finally with error.type.
- **TTFT rises after adding documents:** Root cause: prefill grows with input. Detection: TTFT by input-token bins. Fix: tighter packing and prefix caching.
- **Wrong fleet p95:** Root cause: per-pod p95 values averaged. Fix: merge buckets first.

## Using the resource
Mark Moyou's talk covers inference optimization from theory to cost-effective deployment. Note which levers (batching, quantization, KV cache management) move TTFT versus per-token latency, map each to a row in the table above, and note where it trades throughput for latency.

## Interview drill
"Your streaming assistant's p50 end-to-end latency is 3 s but p99 is 28 s, and users complain about freezes before anything appears. How do you instrument and diagnose this?"

**Strong answer.** Split TTFT from end-to-end and compare their tails. If TTFT p99 is high, slice it by input-token bins and compare client with server TTFT to separate prefill, provider queueing and network, and look for hidden client retries after 429s. If TTFT is fine but end-to-end is not, slice by output tokens and cap outputs.

**Weak answer.** Add replicas and watch average latency. Averages hide the tail, and API replicas do not change provider prefill or decode time.

## Lab
Instrument a streaming endpoint as above and send 50 requests, cancelling 10 midway. Pass criterion: the duration histogram count is 50, cancelled requests carry error.type, and the bucketed p95 TTFT falls in the same bucket as the raw p95.
`,
    quiz: [
      [
        "TTFT is 0.4 s, time per output token is 20 ms and the answer has 500 tokens. What is the approximate end-to-end latency?",
        "About 10.4 seconds.",
        ["About 20.4 seconds.", "About 0.9 seconds.", "About 5.4 seconds."],
        "End-to-end latency is about TTFT + TPOT x (N - 1), so 0.4 s + 0.02 s x 499 = 10.38 s for a 500-token answer.",
      ],
      [
        "A duration histogram recorded in seconds reports p95 between 4.7 and 5 s for weeks, whatever the traffic. Why?",
        "Default boundaries assume milliseconds, so most requests share one bucket.",
        [
          "The exporter rounds every recorded value to the nearest five seconds before export.",
          "The provider caps every call at five seconds and retries the rest.",
          "Percentiles are computed only over the last five seconds of data.",
        ],
        "SDK default histogram boundaries assume milliseconds, so seconds values under 5 land in one bucket; a View with seconds boundaries from 0.01 to 81.92 fixes it.",
      ],
      [
        "Client TTFT p95 is 1.9 s while server TTFT p95 on your model servers is 0.6 s. What does the gap measure?",
        "Network, TLS and gateway time between the client and the model server.",
        [
          "Decode time for the first fifty tokens, which only the client-side metric includes.",
          "Time spent by the SDK batching spans before export.",
          "Prefill time, which only client-side measurements include.",
        ],
        "Client-side latency includes network, TLS, gateways and queues while server-side metrics exclude the network, so the gap between client and server TTFT is network plus gateway time.",
      ],
      [
        "Users report long waits, yet p99 end-to-end looks healthy. Duration is recorded after the stream loop. What is wrong?",
        "Cancelled streams never reach the recording line, so the tail is undercounted.",
        [
          "Streaming responses are excluded from duration histograms by the GenAI conventions.",
          "The p99 of a histogram is always lower than the true p99.",
          "Recording after the loop doubles each value in the histogram.",
        ],
        "Recording duration in a finally block, with error.type for failures and cancellations, keeps cancelled streams in the latency histogram so the tail is not biased low.",
      ],
      [
        "How should a fleet-wide p95 be computed from 12 pods that each export a latency histogram?",
        "Merge the bucket counts from all pods, then compute the percentile.",
        [
          "Average the twelve per-pod p95 values, weighting each by its request count.",
          "Take the highest per-pod p95 value as the fleet p95.",
          "Compute p95 from each pod's mean latency across the window.",
        ],
        "Percentiles cannot be averaged across instances, so fleet percentiles come from merging histogram bucket counts first and computing the percentile afterwards.",
      ],
    ],
  }),
  lesson({
    key: "failure-clustering",
    title: "Online monitoring and semantic failure clustering",
    minutes: 36,
    summary:
      "Run online evaluators on sampled traffic, combine them with feedback signals, cluster failing traces by embedding to discover new failure slices, and turn growing clusters into golden-dataset rows.",
    objectives: [
      "Design an online evaluation mix of code graders, sampled judges and feedback with a cost estimate",
      "Cluster failing traces by embedding and alert on cluster growth",
      "Promote a confirmed cluster into a golden-dataset slice with a CI gate",
    ],
    notes: `
## Why this matters in production
Offline evals only test known failures. Production users find new ones, such as a newly launched product missing from the index. Online monitoring turns failing traces into discovered slices and feeds them back into the Module 6 golden datasets.

## Online evaluators
- **Code graders on all traffic:** schema validity, citation membership and empty-retrieval flags are pure functions over trace attributes and cost almost nothing.
- **LLM judges on a sample:** for example groundedness on 5 percent of turns plus every thumbs-down turn. At illustrative prices of $0.15 and $0.60 per million input and output tokens, 200,000 turns a day at 5 percent is 10,000 judge calls; at 2,500 input and 150 output tokens each, that is 25 million input tokens ($3.75) and 1.5 million output tokens ($0.90), or $4.65 a day.
- **Versioned judges:** scores record the judge version, calibrated against human labels (G-Eval lesson).

## Feedback signals
Explicit feedback (thumbs, reports) is sparse and skews negative. Implicit signals are noisier but plentiful: regenerate clicks, quick rephrasing, abandonment, escalation. A practical failure definition combines judge fail, grader fail, thumbs down and rapid rephrase.

## Semantic clustering
1. Collect failing traces from a window such as 24 hours.
2. Embed the redacted user query and failure reason, never the shared prompt template.
3. Assign each failure to the nearest centroid above a cosine threshold, or start a new cluster. Cosine scales differ by embedding model, so treat 0.82 as a starting point and pick the value that best separates labeled same-cause from different-cause pairs.
4. Label clusters from ten sampled members with a reviewed model call.
5. Alert when a cluster's share of today's failures far exceeds its 7-day share.
6. Promote a confirmed cluster into a golden slice of 20 to 50 rows with a CI gate.

~~~text
 traces --> code graders (100%) ------------+
   |                                        |
   +--> sampled judge (5% + thumbs down) ---+--> failing traces (24 h)
   +--> feedback, implicit signals ---------+          |
                                                       v
                             embed redacted query, assign to centroid (cos >= 0.82)
                                                       |
                       +-------------------------------+--------------------+
                       v                                                    v
        growth alert (today vs 7-day share)           triage -> golden slice -> CI gate
~~~

## Code: greedy clustering and growth detection
~~~python
from dataclasses import dataclass, field

import numpy as np

@dataclass
class Cluster:
    cluster_id: str
    centroid: np.ndarray                     # unit vector
    trace_ids: list[str] = field(default_factory=list)

def assign(failures: list[tuple[str, np.ndarray]], clusters: list[Cluster],
           threshold: float = 0.82) -> list[Cluster]:
    """Deterministic, O(failures x clusters)."""
    for trace_id, vec in failures:
        v = vec / np.linalg.norm(vec)        # cosine similarity becomes a dot product
        best, best_sim = None, threshold
        for c in clusters:
            sim = float(c.centroid @ v)
            if sim >= best_sim:
                best, best_sim = c, sim
        if best is None:                     # nothing close enough: a candidate new slice
            clusters.append(Cluster(f"c{len(clusters)}", v, [trace_id]))
            continue
        best.trace_ids.append(trace_id)
        n = len(best.trace_ids)
        merged = best.centroid * (n - 1) + v  # approximate running mean keeps centroids stable
        best.centroid = merged / np.linalg.norm(merged)
    return clusters

def growing(today: dict[str, int], baseline_share: dict[str, float], min_size: int = 15) -> list[str]:
    """Flag clusters whose share of today's failures is at least 3x their 7-day share."""
    total = max(sum(today.values()), 1)
    flagged = []
    for cid, count in today.items():
        share = count / total
        if count >= min_size and share >= 3 * baseline_share.get(cid, 0.01):
            flagged.append(cid)              # min_size stops tiny clusters from paging anyone
    return flagged
~~~

| Method | Strength | Weakness | Use when |
| --- | --- | --- | --- |
| Greedy cosine threshold | Deterministic, streaming, cheap | Order-dependent, needs threshold tuning | Daily batches, first version |
| HDBSCAN | Finds cluster count, labels noise | Batch only, labels shift between runs | Weekly deep dives |
| k-means | Simple and fast | Fixed k, every point forced into a cluster | Known taxonomies |
| LLM tagging into a taxonomy | Readable labels | Cost, misses novel classes | Routing to known slices |

## Production failure modes
- **Every cluster grows at once:** Root cause: the judge prompt or model changed, not the product. Detection: judge version on scores. Fix: compare growth within one judge version and recalibrate.
- **One giant cluster:** Root cause: embeddings included the shared prompt template, or the threshold is too low. Fix: embed only query and reason; tune the threshold on labeled pairs.
- **Personal data in cluster labels:** Root cause: raw queries embedded. Fix: redact first and restrict access.
- **Clusters never become tests:** Root cause: no triage owner. Fix: weekly triage with a deadline.

## Using the resource
The LangSmith overview shows tracing, datasets, evaluators and monitoring as one workflow. Note how online evaluation rules and feedback attach to runs and how runs become dataset rows; the pipeline above plugs into those hooks in any backend that stores traces and scores by ID.

## Interview drill
"Thumbs-down rate is flat, but sales says customers complain about wrong answers about a product launched last week. How would you have caught this, and what do you set up so it is caught next time?"

**Strong answer.** Explicit feedback is sparse, so a flat thumbs-down rate proves little. Run a sampled groundedness judge and code graders on everything, cluster failing traces daily and alert on growth; a cluster of launch-product queries with empty-retrieval flags would have appeared within a day. Fix the stale index, then promote the cluster into a golden slice gated in CI.

**Weak answer.** Ask users to click thumbs down more and add the product name to the system prompt. Detection stays tied to sparse feedback, and missing evidence becomes a wording problem.

## Lab
Mark 60 of 300 synthetic queries as failing across three hidden themes, tripling one theme on the last day. Pass criterion: each theme maps to one dominant cluster holding at least 80 percent of its members, and growing() flags only the tripled theme.
`,
    quiz: [
      [
        "A service handles 200,000 turns a day and judges a 5 percent sample. How many judge calls run per day?",
        "10,000 judge calls.",
        ["1,000 judge calls.", "40,000 judge calls.", "100,000 judge calls."],
        "Sampling 5 percent of 200,000 daily turns gives 10,000 judge calls, which at illustrative prices of $0.15 and $0.60 per million input and output tokens costs about $4.65 a day.",
      ],
      [
        "Thumbs-down rate is flat while customers complain about wrong answers on a new product. What monitoring would have caught it?",
        "A sampled groundedness judge with daily clustering of failing traces.",
        [
          "A higher sampling rate for traces that already received a thumbs-down rating.",
          "A weekly review of the average thumbs-down rate per model.",
          "A latency alert on the p99 of the chat operation duration.",
        ],
        "Explicit feedback is sparse and skews negative, so online judges on sampled traffic plus clustering of failing traces catch silent failures that users never report.",
      ],
      [
        "Overnight, every failure cluster grows at once. What should be checked first?",
        "Whether the judge's prompt or model version changed.",
        [
          "Whether the embedding threshold should be lowered further.",
          "Whether user traffic doubled across every product area.",
          "Whether the Collector dropped spans from passing traces.",
        ],
        "When all clusters grow together, the judge itself often changed, so scores record the judge version and growth is compared within one judge version.",
      ],
      [
        "Why might a team start with greedy cosine-threshold clustering instead of HDBSCAN?",
        "It is deterministic and streams daily batches, though it needs threshold tuning.",
        [
          "It discovers the number of clusters and labels noise points without any tuning step.",
          "It never depends on the order in which failures are processed.",
          "It needs no embeddings because it compares raw query strings.",
        ],
        "Greedy cosine-threshold clustering is deterministic, cheap and streams daily batches but depends on order and threshold tuning, while HDBSCAN finds the cluster count in batch runs.",
      ],
      [
        "Almost all failing traces fall into one giant cluster. What is a likely cause?",
        "The embeddings included the shared prompt template, not just the query.",
        [
          "The growth alert's minimum size was set too high for the volume of failures.",
          "The judge sample rate was too low to separate the failures.",
          "The centroid update used a running mean instead of a median.",
        ],
        "Embedding the shared prompt template makes every failure look similar, so clustering embeds only the redacted query and failure reason with a threshold tuned on labeled pairs.",
      ],
    ],
  }),
];
