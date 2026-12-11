import { lesson } from "./material.ts";

export const transport = [
  lesson({
    key: "packet-path",
    title: "Packet lifecycle, layered models, and ARP",
    minutes: 43,
    summary:
      "Follow a request across two Ethernet hops and identify whether a stalled request reached the router.",
    objectives: [
      "Map encapsulation across OSI and TCP/IP models",
      "Trace ARP and next-hop forwarding",
    ],
    model: `
~~~text
HTTP data -> transport unit -> IP packet -> Ethernet frame
client MAC -> router MAC | router egress MAC -> next-hop MAC
client IP  ---------------------------> destination IP (before NAT)
~~~

OSI's seven conceptual layers separate physical, link, network, transport, session, presentation and application functions. The Internet stack usually groups the upper responsibilities at the application layer. A switch forwards by link-layer destination, a router forwards by IP, and the two models are useful descriptions rather than universal software boundaries.
`,
    trace: `
1. Client 192.0.2.10/24 sends to 198.51.100.20. Its destination is off subnet, so it resolves its default gateway's IPv4 address via ARP and places the gateway's MAC in the local frame.
2. The router removes the incoming frame, checks the destination IP, decrements TTL, chooses an egress next hop and builds a new link frame. Its next hop may need its own ARP lookup. IPv6 uses Neighbor Discovery over ICMPv6 rather than ARP.
3. Compare a trace with repeated unanswered ARP requests, one with TCP SYN at the router but absent farther down the path, and one with successful transport but an HTTP error. Identify the first confirmed failure boundary.
`,
    tradeoffs: `
| Observation | Candidate layer |
| --- | --- |
| Local gateway unresolved | Link adjacency, VLAN or neighbor cache |
| Reachable gateway but no route | IP routing or policy |
| Valid HTTP response with failure status | Application or proxy decision |

Packet capture placement matters. A client capture does not prove a packet arrived at the server. Correlate two views with timestamps and headers.
`,
    interview: `
**Question.** Why does the client use the router's MAC when requesting a public IP?

**Weak.** It changes the IP to the router. **Strong.** It keeps the final IP destination while addressing the local Ethernet frame to the next hop. The router rebuilds the link encapsulation on forwarding.
`,
    quiz: [
      [
        "Whose MAC is used for an off-subnet destination?",
        "The next-hop gateway's MAC",
        [
          "The remote server MAC learned by broadcast across routers",
          "The local sender's MAC as destination",
          "The DNS resolver MAC for all traffic",
        ],
        "Layer-two delivery targets the next hop on the local network.",
      ],
      [
        "What changes at a normal router hop?",
        "Link addresses and IP TTL or hop limit",
        [
          "The TCP application message",
          "The final destination IP under all conditions",
          "The client process ID",
        ],
        "The router rebuilds the frame and decrements TTL or hop limit.",
      ],
      [
        "What replaces IPv4 ARP for IPv6 neighbor discovery?",
        "ICMPv6 Neighbor Discovery",
        ["TCP ACK", "HTTP CONNECT", "DNS CNAME"],
        "IPv6 uses Neighbor Discovery messages to resolve neighbors.",
      ],
      [
        "Which observation best isolates a local-link problem?",
        "Repeated ARP for the gateway without a reply",
        [
          "An HTTP 401 from the origin",
          "An application retries a query",
          "Slow rendering after HTTP completes",
        ],
        "Unanswered gateway ARP shows unresolved local next-hop reachability.",
      ],
      [
        "What should a capture at only the sender establish?",
        "The packet was observed at that capture point",
        [
          "The remote service received it",
          "The receiver's application consumed it",
          "Every hop used the same Ethernet frame",
        ],
        "Capture placement defines what delivery can actually be proven.",
      ],
    ],
  }),
  lesson({
    key: "addressing",
    title: "CIDR, IPv4 and IPv6 routing, and NAT",
    minutes: 43,
    summary:
      "Compute an address range and follow competing route entries and NAT state to diagnose misrouting.",
    objectives: [
      "Apply longest-prefix match",
      "Calculate CIDR ranges",
      "Separate translation from routing",
    ],
    model: `
~~~text
10.12.1.66/26 -> block 10.12.1.64 through 10.12.1.127
inside tuple -> NAT state -> outside tuple
~~~

CIDR prefix length is the number of fixed leading bits. Ordinary IPv4 LAN subnetting reserves network and broadcast addresses with exceptions such as point-to-point /31 links. IPv6 uses 128-bit addresses and has no broadcast. IPv6 link-local addresses have interface scope, and routed IPv6 deployments often use /64 subnets.
`,
    trace: `
1. For 10.12.1.66/26, six host bits give 64 addresses. The block is .64–.127 and the ordinary host range is .65–.126. A destination .90 matches 10.12.0.0/16 and 10.12.1.64/26; choose the /26 route unless a separate routing policy selects another table first.
2. Follow an inside source address and port translated to a public source tuple. Return traffic needs usable state and a consistent path. Map the reverse transformation separately from the route lookup.
3. Compare dual-stack connection attempts for AAAA and A. Test a working IPv4 path and a broken IPv6 path with independent timers before assuming DNS returned the wrong data.
`,
    tradeoffs: `
| Option | Value | Failure mode |
| --- | --- | --- |
| Aggregate prefix | Smaller routing table | Overbroad or black-holed range |
| More-specific prefix | Precise steerage | Overrides aggregates unexpectedly |
| Source NAT | Shares outside addresses | Translation and ephemeral-port capacity limits |

NAT does not replace an explicit access policy. Distinguish address scarcity on the host from exhaustion of translations at an intermediary.
`,
    interview: `
**Question.** One subnet regressed immediately after a route change. Prove where.

**Weak.** DNS must be stale. **Strong.** Show which route wins for the exact destination, verify return path and NAT state, and compare the affected prefix with a neighboring control.
`,
    quiz: [
      [
        "How many addresses are in an IPv4 /26?",
        "64",
        ["26", "62", "128"],
        "Six variable bits yield 64 total addresses.",
      ],
      [
        "Which route wins for .90 in the example?",
        "The /26",
        ["The /16", "Both are equally preferred", "Only the default route"],
        "Longest-prefix matching prefers the most specific matching route.",
      ],
      [
        "What must returning traffic have at a stateful NAT?",
        "A usable reverse translation",
        [
          "A newly generated IPv6 broadcast",
          "A different connection every packet",
          "No matching flow information",
        ],
        "The translator needs state to rewrite return traffic back to the inside tuple.",
      ],
      [
        "How does IPv6 handle broadcast?",
        "IPv6 has no broadcast",
        [
          "Every /64 ends in a broadcast address",
          "Broadcast is carried over TCP",
          "All IPv6 messages use NAT",
        ],
        "IPv6 uses mechanisms such as multicast rather than broadcast.",
      ],
      [
        "Which comparison helps diagnose a single broken address family?",
        "Independent IPv4 and IPv6 dial timings",
        [
          "Total application worker count",
          "Average log size",
          "Only the value of HTTP Content-Length",
        ],
        "Separate timings distinguish dual-stack reachability from general service failure.",
      ],
    ],
  }),
  lesson({
    key: "tcp-lifecycle",
    title: "TCP and UDP, handshakes, and connection teardown",
    minutes: 46,
    summary:
      "Read a TCP trace and distinguish unreachable peers, graceful shutdown, and port pressure.",
    objectives: [
      "Trace SYN, ACK, FIN, and TIME_WAIT",
      "Choose TCP or UDP from delivery requirements",
    ],
    model: `
~~~text
C -> SYN x       S
C <- SYN y, ACK x+1
C -> ACK y+1
C -> FIN         S -> ACK; later S -> FIN; C -> ACK
~~~

TCP provides a reliable ordered byte stream; applications still implement framing and can observe half-closes. UDP provides datagrams without TCP's built-in ordering, delivery or congestion guarantees. A UDP-based application still needs responsible network behavior. TCP setup synchronizes sequence spaces, and each direction of a connection can close independently.
`,
    trace: `
1. A SYN retransmits three times without a SYN-ACK. Local capture proves attempted sends, while a second capture and listener telemetry distinguish routing/firewall gaps from a full backlog or absent listener.
2. A client actively closes after every successful request. Its successful FIN exchange leaves connections in TIME_WAIT. CLOSE_WAIT elsewhere means the local application has received the peer's FIN and has yet to close.
3. Compare retransmitted SYN, reset, established but idle, and read timeout after a partial response. Test bounded connection reuse while keeping freshness, idle expiry and retry semantics explicit.
`,
    tradeoffs: `
| Transport | Benefit | Application obligation |
| --- | --- | --- |
| TCP | Ordered, reliable stream | Framing, deadlines and semantic retries |
| UDP | Datagram boundaries and flexible recovery | Loss, congestion, ordering and security policy |
| Long-lived pooled TCP | Fewer setups | Stale connections and bounded leases |

TIME_WAIT is usually normal. Treat it as material only when connect errors and tuple utilization support the hypothesis.
`,
    interview: `
**Question.** Does an ACK mean the checkout was committed?

**Weak.** The server acknowledged it, so yes. **Strong.** A TCP ACK confirms transport receipt of bytes; only the service contract, durable commit and an application response or reconciliation establish checkout outcome.
`,
    quiz: [
      [
        "What does the third segment acknowledge?",
        "The server's SYN plus one sequence unit",
        [
          "The server's final HTTP status",
          "A durable database commit",
          "The DNS TTL",
        ],
        "The final handshake ACK acknowledges the server's initial sequence number plus one.",
      ],
      [
        "Can one TCP direction close while the other still sends?",
        "Yes, TCP supports half-close",
        [
          "No, FIN stops both ends immediately",
          "Only with HTTP/3",
          "Only for an idle UDP flow",
        ],
        "TCP is full duplex and a FIN closes one direction.",
      ],
      [
        "What does CLOSE_WAIT commonly indicate?",
        "The local application has yet to close after peer FIN",
        [
          "No listener accepted the SYN",
          "The local side awaits DNS",
          "The socket has already fully closed",
        ],
        "CLOSE_WAIT follows peer FIN while the local endpoint remains open.",
      ],
      [
        "Why use TCP pooling?",
        "To avoid repeated connection setup for eligible requests",
        [
          "To guarantee every request will succeed",
          "To make UDP reliable",
          "To remove application message boundaries",
        ],
        "Reusing a live connection amortizes setup.",
      ],
      [
        "Which protocol preserves datagram boundaries?",
        "UDP",
        ["TCP", "ARP handling inside TCP", "A byte stream with no framing"],
        "UDP delivers datagrams, while TCP provides a stream.",
      ],
    ],
  }),
  lesson({
    key: "congestion",
    title: "TCP flow control, congestion, and loss recovery",
    minutes: 49,
    summary:
      "Calculate a path's bandwidth-delay product and identify whether a slow stream is receiver-limited or network-limited.",
    objectives: [
      "Compare rwnd with cwnd",
      "Explain Slow Start and AIMD",
      "Trace acknowledgment and loss signals",
    ],
    model: `
~~~text
flight size <= min(receiver advertised window, congestion window)
receiver window: buffer capacity | congestion window: network capacity estimate
~~~

Receiver flow control protects the receiver's buffer. Congestion control limits load placed on the path. Slow Start grows congestion allowance rapidly as acknowledgments arrive, roughly doubling each RTT in the idealized case. Classic Reno's congestion avoidance uses additive increase and multiplicative decrease. Production algorithms such as CUBIC and BBR use different signals and growth rules.
`,
    trace: `
1. At 100 Mb/s and 40 ms RTT, bandwidth-delay product is 4 Mb, about 500 kB. A 128 KiB effective window limits ideal throughput to about 26 Mb/s. Compare observed window, retransmissions and sent-but-unacknowledged bytes.
2. In a simplified trace with cwnd 10 segments and no loss, mark rounds at roughly 10, 20, 40 in Slow Start. Then model Reno congestion avoidance and a multiplicative decrease as the path signals congestion. Do not assume every loss corresponds to the same exact response.
3. Compare a zero advertised window and persist behavior with scattered loss plus shrinking cwnd. A bandwidth test without queueing delay or retransmission counts cannot distinguish these cases.
`,
    tradeoffs: `
| Signal | Hypothesis |
| --- | --- |
| Small advertised window | Receiver reads or buffers too slowly |
| Loss or ECN plus shrinking flight limit | Congestion feedback |
| High RTT under load | Queue buildup or changed path |

Acknowledgments are cumulative in TCP; selective acknowledgment can report additional received ranges. An ACK clock does not certify application progress.
`,
    interview: `
**Question.** The link is 100 Mb/s but the flow tops out at 26 Mb/s. Where do you look?

**Weak.** Shard the service. **Strong.** Calculate the window needed at this RTT, measure rwnd and cwnd, and compare packet behavior with receiver consumption and competing traffic.
`,
    quiz: [
      [
        "What is the 100 Mb/s path's bandwidth-delay product at 40 ms?",
        "About 500 kB",
        ["About 5 kB", "About 128 KiB", "About 5 MB"],
        "100 million bits per second times 0.04 seconds is 4 million bits.",
      ],
      [
        "Which window reflects receiver capacity?",
        "rwnd",
        ["cwnd", "The DNS TTL", "The SYN retry timer"],
        "The receive window advertises how much additional data the receiver can accept.",
      ],
      [
        "What behavior describes classic congestion avoidance?",
        "Additive increase and multiplicative decrease",
        [
          "Constant increase without loss response",
          "Multiplicative increase after every loss",
          "Receiver-only pacing",
        ],
        "AIMD describes classic Reno-style congestion avoidance.",
      ],
      [
        "What can a zero receive window indicate?",
        "The receiver currently has no available advertised buffer",
        [
          "The sender completed all application work",
          "The route no longer exists",
          "The peer changed its hostname",
        ],
        "A zero window is receiver flow-control feedback.",
      ],
      [
        "Why measure loss and RTT alongside throughput?",
        "Different bottlenecks can produce the same rate",
        [
          "Throughput reports the congestion algorithm exactly",
          "RTT directly equals packet size",
          "Loss proves the receiver never saw any byte",
        ],
        "Correlated metrics distinguish receiver pressure, path congestion and delay.",
      ],
    ],
  }),
  lesson({
    key: "quic",
    title: "Transport head-of-line blocking and QUIC streams",
    minutes: 46,
    summary:
      "Explain what QUIC changes under loss and when HTTP/3 still needs fallback or capacity tuning.",
    objectives: [
      "Compare TCP connection-wide and QUIC stream-local ordering",
      "Explain connection IDs, TLS, and shared congestion",
    ],
    model: `
~~~text
TCP: missing byte in shared stream -> subsequent bytes wait
QUIC: loss on stream A -> A waits; acknowledged bytes on B may proceed
                      both share path congestion and connection budgets
~~~

QUIC runs over UDP with its own reliable streams, loss recovery, congestion control and TLS integration. It avoids TCP's cross-stream ordered-delivery dependency by carrying independent streams. Loss still consumes path capacity and can affect many streams if a datagram carried several frames; flow control and QPACK can also create delays.
`,
    trace: `
1. Send messages on streams A and B; lose an A packet. Under HTTP/2 over TCP, later TCP bytes wait behind the gap. Under QUIC, B can progress if its data and protocol dependencies are available.
2. A client moves from Wi-Fi to mobile. Trace connection IDs and path validation. Support depends on negotiated configuration and deployment; migration does not remove policy checks or authorization.
3. Compare healthy HTTP/3, a UDP-blocked network with HTTP/2 fallback, and a lossy path. Measure handshake, goodput, per-stream latency and fallback behavior. Treat replayable 0-RTT as unsuitable for checkout mutations.
`,
    tradeoffs: `
| Option | Advantage | Caveat |
| --- | --- | --- |
| HTTP/2 over TCP | Widely reachable multiplexing | Shared stream loss recovery can block delivery |
| HTTP/3 over QUIC | Independent stream ordering | UDP reachability, operational and CPU overhead |
| 0-RTT where supported | Lower setup delay | Replay risk and policy constraints |
`,
    interview: `
**Question.** Does HTTP/3 eliminate all head-of-line effects?

**Weak.** Yes, because UDP never blocks. **Strong.** QUIC removes TCP stream ordering between streams. Individual stream gaps, shared congestion, protocol dependencies and server queues can still delay work.
`,
    quiz: [
      [
        "How can B proceed while A has missing data?",
        "QUIC delivers ordered bytes independently per stream",
        [
          "UDP universally guarantees no loss",
          "The client skips TLS",
          "The path has a dedicated link per stream",
        ],
        "Independent stream offsets remove shared TCP byte ordering.",
      ],
      [
        "What remains shared across QUIC streams on one path?",
        "Congestion constraints",
        [
          "All ordered stream bytes",
          "TCP sequence space",
          "One application record offset",
        ],
        "Streams on a connection still compete for path congestion budget.",
      ],
      [
        "Why are connection IDs useful?",
        "They can support continuity across address changes with path validation",
        [
          "They replace authorization",
          "They force a fixed IP",
          "They prevent packet loss",
        ],
        "QUIC connection IDs can decouple the connection from one fixed network tuple.",
      ],
      [
        "What should happen when UDP is blocked?",
        "Exercise a supported fallback and measure its cost",
        [
          "Pretend the connection was established",
          "Turn off TLS validation",
          "Retry UDP forever",
        ],
        "Fallback to a supported alternate transport preserves availability when UDP fails.",
      ],
      [
        "Which request should avoid replayable early data?",
        "A checkout mutation",
        [
          "A deliberately idempotent static asset read permitted by policy",
          "An offline trace replay",
          "A TCP SYN segment",
        ],
        "Replayable early data is inappropriate for an unprotected state-changing operation.",
      ],
    ],
  }),
];
