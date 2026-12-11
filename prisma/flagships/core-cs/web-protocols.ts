import { lesson } from "./material.ts";

export const webProtocols = [
  lesson({
    key: "url-dns",
    title: "From URL to origin: DNS delegation, TTL, and request tracing",
    minutes: 49,
    summary:
      "Trace a cold navigation and explain why a regional DNS cutover produces mixed observations.",
    objectives: [
      "Trace recursive DNS, cache lifetimes, and the request lifecycle",
      "Measure DNS, connection, TLS, and server time separately",
    ],
    model: `
~~~text
URL -> browser cache/service worker? -> stub -> recursive resolver
                              cache miss -> root -> TLD -> authority
address -> transport + TLS -> edge -> origin -> response -> render
~~~

A recursive resolver follows delegations and caches answers. A and AAAA return IPv4 and IPv6 addresses; CNAME introduces an alias; records in the chain can have distinct TTLs. Negative answers can also be cached. Browser, OS, resolver and intermediary caching can each affect the observable path.
`,
    trace: `
1. Parse scheme, authority, path and query; the fragment stays client-side in an ordinary navigation. Check whether local cache or security policy alters the path. Resolve records, pick an address and reuse a suitable connection or perform the setup.
2. At t=0 a resolver caches an old address for 300 s. At t=60 authority switches to a new address with TTL 20. Absent early eviction or special policies, the first resolver can keep the old address until t=300. Lowering the new TTL cannot shorten the previous grant.
3. Compare dig at two authorized resolvers and authoritative answers, A/AAAA timing, curl -v connection output and trace spans for edge and origin. A reused connection can independently prolong traffic to the old address.
`,
    tradeoffs: `
| Observation | Experiment |
| --- | --- |
| One resolver sees old, another new | Inspect answer TTLs and authority |
| DNS fast; first HTTPS connection slow | Split dial, TLS and time-to-first-byte |
| Browser differs from command line | Inspect cache, resolver mode and reuse |
`,
    interview: `
**Question.** Users in one region still hit the old edge after the TTL was lowered. Explain.

**Weak.** Flush DNS everywhere. **Strong.** Compare the cached record's remaining TTL, negative caching and existing connection reuse, then verify authority and roll out a bounded migration with overlap.
`,
    quiz: [
      [
        "Who usually follows DNS delegations on a cache miss?",
        "A recursive resolver",
        [
          "The HTTP server after parsing content",
          "The TCP client after FIN",
          "The switch by ARP",
        ],
        "The recursive resolver resolves names by using cached data or following DNS delegations.",
      ],
      [
        "When can the old cached address expire in the given trace?",
        "t=300",
        ["t=80", "t=20", "t=360"],
        "Its original 300-second TTL began at t=0.",
      ],
      [
        "Does an ordinary URL fragment go to the origin in the HTTP request?",
        "No, it stays client-side",
        ["Yes, as a DNS record", "Yes, in the TCP port", "Only for HTTP/2"],
        "An ordinary HTTP navigation does not send the URL fragment to the server.",
      ],
      [
        "What can keep traffic on an old address after DNS changes?",
        "A reused connection",
        [
          "An expired unrelated certificate alone",
          "A window partition",
          "A filesystem hard link",
        ],
        "Existing connections can outlive a DNS cache entry.",
      ],
      [
        "Which phases best isolate this complaint?",
        "DNS, dial, TLS, and response timing",
        ["Only total time", "Only origin CPU average", "Only DNS answer count"],
        "Breaking down connection and response phases isolates the source of latency.",
      ],
    ],
  }),
  lesson({
    key: "tls",
    title: "TLS 1.3 handshakes, certificates, and resumption",
    minutes: 48,
    summary:
      "Read a handshake timeline and distinguish authentication failures from latency and replay risks.",
    objectives: [
      "Trace key agreement and server authentication",
      "Validate certificate identity and explain early-data restrictions",
    ],
    model: `
~~~text
client hello: versions, key share, SNI, ALPN
server hello: selection + key share
encrypted server flight: parameters, certificate, certificate verify, finished
client finished -> protected application data
~~~

In full certificate-authenticated TLS 1.3, ephemeral key agreement derives shared secret material. The server demonstrates private-key possession through CertificateVerify and authenticates the handshake transcript. Finished binds the transcript to derived keys. A certificate chain links the endpoint identity to a trust anchor; trust and identity verification are client responsibilities. TLS normally protects content after negotiation, while some metadata remains observable.
`,
    trace: `
1. Compare a healthy first handshake with a cold trace that has a HelloRetryRequest. Check key-share and group negotiation, packet loss, session reuse and termination location.
2. For a failed handshake, record hostname, SNI, chain, validity, endpoint identity and trust store. Certificate subject alternative name and time matter. If the edge terminates TLS and starts another connection, independently validate upstream identity.
3. A resumed TLS session can reduce work. If 0-RTT is enabled it carries replay risk. Reject early data for state-changing checkout and exercise pre- and post-rotation clients.
`,
    tradeoffs: `
| Symptom | Check |
| --- | --- |
| Unknown issuer | Missing intermediate or trust configuration |
| Name mismatch | SAN, SNI, and which edge answered |
| Tight bursts of handshake latency | Loss, retry, CPU, or poor reuse |
`,
    interview: `
**Question.** The certificate chains to a trusted issuer, but clients reject it only on the canary hostname. Why?

**Weak.** Disable certificate verification. **Strong.** Compare SAN against the requested name, verify SNI and chain, and inspect the terminating edge. Fix the certificate or routing and verify the upstream leg separately.
`,
    quiz: [
      [
        "What authenticates the transcript and confirms derived keys?",
        "Finished messages",
        ["DNS TTL", "Only TCP ACK numbers", "An HTTP cookie"],
        "TLS Finished authenticates the transcript with handshake-derived key material.",
      ],
      [
        "What should be checked after a hostname-specific certificate error?",
        "SAN and the edge selected by SNI",
        [
          "Only application heap size",
          "Only TCP payload length",
          "The request's SQL sort order",
        ],
        "Certificate verification includes endpoint identity and the selected server certificate.",
      ],
      [
        "Which action is appropriate for checkout early data?",
        "Reject it or wait for handshake confirmation",
        [
          "Allow all state changes because encryption blocks replays",
          "Cache all requests as public",
          "Disable TLS on checkout",
        ],
        "TLS early data can be replayed and requires an application policy.",
      ],
      [
        "What changes if a proxy starts new TLS upstream?",
        "The upstream hop needs its own certificate verification",
        [
          "The client certificate automatically verifies the origin",
          "The proxy forwards the same encrypted byte stream while terminating it",
          "Only DNS TTL changes",
        ],
        "Termination creates separate transport security boundaries.",
      ],
      [
        "What can distinguish extra negotiation from application time?",
        "Handshake message timing or phase spans",
        [
          "HTTP body byte count alone",
          "WAL size",
          "The DB tuple visibility map",
        ],
        "Handshake-specific timing isolates work before application exchange.",
      ],
    ],
  }),
  lesson({
    key: "http-versions",
    title: "HTTP/1.1, HTTP/2, and HTTP/3 under load",
    minutes: 45,
    summary:
      "Explain how protocol version, method semantics, and proxies change the latency and correctness story.",
    objectives: [
      "Compare multiplexing and connection behavior",
      "Apply method and caching semantics consistently",
    ],
    model: `
~~~text
HTTP/1.1: text messages on connections, typically reuse without pipelining
HTTP/2:   binary frames + multiplexed streams over TCP
HTTP/3:   HTTP streams over QUIC
~~~

HTTP methods and status semantics persist across versions. HTTP/1.1 typically amortizes setup with persistent connections; limited concurrency often means multiple connections. HTTP/2 multiplexes binary streams and uses HPACK. HTTP/3 maps streams onto QUIC with QPACK. ALPN helps negotiate application protocols inside TLS.
`,
    trace: `
1. Trace one HTML response and six subresources over two HTTP/1.1 connections, one HTTP/2 connection and HTTP/3 under packet loss. Compare both setup and the dependencies that can delay streams. Observe that an origin behind an HTTP/3 edge may still speak HTTP/1.1.
2. Distinguish safe methods from idempotent methods and semantic retries. GET should be safe; PUT is generally idempotent by HTTP semantics; a POST requires a contract such as a durable idempotency key to retry a mutation safely.
3. Compare public caching for a static asset against a customer-specific checkout response. Cache keys and Vary matter, and sensitive responses typically need restrictive caching.
`,
    tradeoffs: `
| Case | Design control |
| --- | --- |
| Protocol downgrade at one hop | Collect negotiated version per hop |
| Retried POST after timeout | Stable key, request equivalence, reconciliation |
| Incorrect response shared across tenants | Fix cache policy and key boundary |
`,
    interview: `
**Question.** Switching the browser leg to HTTP/3 barely changed p99. What next?

**Weak.** Upgrade was useless. **Strong.** Break out transport establishment and loss from edge queues and backend SQL. Compare negotiated version separately on the browser and upstream connections.
`,
    quiz: [
      [
        "What protocol multiplexes HTTP streams over TCP?",
        "HTTP/2",
        ["HTTP/3", "HTTP/1.0", "UDP with no application protocol"],
        "HTTP/2 streams share a TCP connection.",
      ],
      [
        "What should a retried checkout POST require?",
        "A durable idempotency contract",
        [
          "A second different payment identifier unconditionally",
          "Only an increased TCP window",
          "A public shared cache",
        ],
        "POST mutation retries need an application-level idempotency contract.",
      ],
      [
        "What helps select HTTP/2 during TLS establishment?",
        "ALPN",
        ["ARP", "A CTE", "A filesystem journal"],
        "ALPN negotiates an application protocol for a connection.",
      ],
      [
        "What does switching the browser leg to HTTP/3 prove about upstream?",
        "Nothing by itself; measure upstream negotiation separately",
        [
          "The edge must also use HTTP/3 upstream",
          "The database uses QUIC",
          "All existing requests inherit the new transport",
        ],
        "Proxy hops can use different HTTP versions.",
      ],
      [
        "What should personalized checkout caching prevent?",
        "Shared reuse across customers",
        [
          "Only cache misses",
          "TCP retransmissions",
          "Any server response code",
        ],
        "Sensitive responses must not be accidentally shared between customers.",
      ],
    ],
  }),
  lesson({
    key: "edge-streams",
    title: "L4 and L7 proxies, WebSockets, and SSE",
    minutes: 50,
    summary:
      "Design an edge that preserves streaming, request budgets, and session isolation during failures.",
    objectives: [
      "Distinguish connection- and application-layer routing",
      "Choose WebSockets or SSE and test reconnect behavior",
    ],
    model: `
~~~text
client -> L4 connection steering -> target
client -> L7 HTTP proxy -> route on host/path -> upstream pool
                         -> stream keepalive and backpressure
~~~

L4 decisions mostly use connection and transport information. L7 proxies understand application messages and may terminate TLS, route by host/path and change buffering. WebSockets support bidirectional messages over a persistent connection; SSE sends server-to-client event records over HTTP, commonly with reconnect and Last-Event-ID support.
`,
    trace: `
1. Design order-status updates over SSE. Use durable event IDs and resume from the last seen ID. Decide what to do if the cursor expired and issue a consistent state snapshot. Bound slow-client queues.
2. In a collaboration flow requiring symmetric messages, choose WebSocket handshaking, per-message validation and heartbeat policy. Establish expiration, reconnect and authentication behavior under an idle proxy timeout.
3. Compare a proxy that buffers until 8 KiB against events emitted every 15 seconds. Measure time until the first rendered event and disconnect at each hop. For streaming responses, review controlled disabling of buffering and tune idle timeouts to the actual heartbeat.
`,
    tradeoffs: `
| Choice | Strength | Cost |
| --- | --- | --- |
| L4 | Simpler steering, possible TLS passthrough | No ordinary path-aware routing |
| L7 | Per-route policy and protocol controls | Trust and buffering complexity |
| SSE | Straightforward outbound updates | Client sends via a separate request |
| WebSocket | Full duplex | Connection state and reconnect logic |

Trust forwarded client identity headers only at the known proxy boundary. Configure drain behavior before releasing persistent connections.
`,
    interview: `
**Question.** SSE works locally but events arrive in bursts in production. Why?

**Weak.** Replace SSE with WebSockets immediately. **Strong.** Compare flush timestamps end to end, locate buffering or compression behavior, and verify proxy timeouts, heartbeats and resume semantics.
`,
    quiz: [
      [
        "Which proxy normally routes by HTTP path?",
        "L7",
        [
          "A plain L4 forwarder",
          "The local Ethernet switch",
          "A filesystem journal",
        ],
        "Path-based decisions require application-layer information.",
      ],
      [
        "Which transport fits one-way order updates over HTTP?",
        "SSE",
        [
          "A bare UDP datagram protocol by default",
          "A local mutex",
          "A TLS certificate",
        ],
        "SSE streams server-to-client events over HTTP.",
      ],
      [
        "What enables resumed SSE delivery from a known position?",
        "A stable event identifier and retained history",
        [
          "An arbitrary wall-clock string only",
          "Reopening with no position",
          "A larger TCP buffer only",
        ],
        "A resume cursor connects the new stream to durable event ordering.",
      ],
      [
        "What can explain arrival in batches despite frequent writes?",
        "An intermediary buffers the response",
        [
          "The TCP SYN contains the event payload",
          "The browser disabled DNS",
          "The database has a different table name",
        ],
        "Proxy buffering can delay otherwise timely writes.",
      ],
      [
        "What must a server do for very slow clients?",
        "Define bounded queues and a fallback or disconnect policy",
        [
          "Buffer without limit",
          "Repeat every event indefinitely",
          "Remove all authentication checks",
        ],
        "Slow consumers need backpressure and a bounded recovery policy.",
      ],
    ],
  }),
];
