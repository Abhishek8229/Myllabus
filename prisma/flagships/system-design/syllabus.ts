export const syllabus = [
  [
    "1. Interview fundamentals and the request path",
    [
      ["interview", "Run a system design interview", 40],
      ["estimation", "Back-of-the-envelope capacity estimation", 45],
      ["latency-lab", "Latency and bandwidth estimation lab", 30],
      ["network", "Networking, TLS and HTTP transport", 40],
      ["dns", "DNS resolution and global routing", 30],
      ["edge", "CDNs, origin protection and cache keys", 35],
      ["balance", "Layer 4 and Layer 7 load balancing", 35],
      ["api-contracts", "API contracts, gateways and idempotency", 55],
      ["architecture-primer", "Read and critique a system architecture", 35],
    ],
  ],
  [
    "2. Storage, query performance and caches",
    [
      ["storage-models", "SQL, NoSQL and storage selection", 40],
      ["indexes", "Indexes and query access paths", 45],
      ["pagination-qa", "Keyset pagination under concurrent writes", 35],
      ["transactions", "ACID, isolation and concurrency control", 45],
      ["caching", "Caching, invalidation and freshness", 60],
      ["eviction", "Eviction policy, cache skew and overload", 35],
    ],
  ],
  [
    "3. Distributed data and correctness",
    [
      ["replication", "Replication, read routing and failover", 40],
      ["partitioning", "Partitioning, sharding and hot keys", 45],
      ["hash-ring", "Consistent hashing and rebalancing", 45],
      ["consistency", "CAP, quorums and consistency guarantees", 45],
      ["cap-wiki", "PACELC and per-operation decisions", 35],
      ["dynamo-paper", "Dynamo paper review: AP key-value storage", 75],
      ["consensus", "Consensus with Raft and Paxos", 50],
      ["raft-paper", "Raft paper review: log safety", 80],
      ["raft-lab", "Consensus failure and recovery simulation", 40],
    ],
  ],
  [
    "4. Messaging, workflow and traffic control",
    [
      ["broker", "Kafka, queues and event stream semantics", 75],
      ["event-workflows", "Outbox, sagas and event-driven workflows", 50],
      ["limits", "Rate limiting algorithms and admission control", 40],
      ["ids", "Distributed IDs, clocks and ordering", 45],
    ],
  ],
  [
    "5. Production reliability and regional architecture",
    [
      ["observability", "Observability, tail latency and SLOs", 65],
      ["sre-reading", "Monitoring distributed systems with golden signals", 40],
      ["resiliency", "Resilience, degradation and overload isolation", 75],
      ["retry-reading", "Design a retry and deadline policy", 40],
      [
        "multi-region",
        "Multi-region placement, failover and disaster recovery",
        50,
      ],
    ],
  ],
  [
    "6. Interview cases: latency and fan-out",
    [
      ["shortener", "Design a URL shortener", 90],
      ["limiter-design", "Design a distributed rate limiter", 85],
      ["cache-design", "Design a distributed cache", 70],
      ["chat", "Design real-time chat like WhatsApp", 70],
      ["feed", "Design a social feed and timeline", 65],
      ["notify", "Design a notification engine", 65],
    ],
  ],
  [
    "7. Interview cases: throughput, coordination and money",
    [
      ["streaming", "Design video streaming like YouTube", 85],
      ["rides", "Design ride-hailing like Uber", 105],
      ["crawl", "Design a polite distributed web crawler", 105],
      ["ledger", "Design a distributed payment system and ledger", 75],
    ],
  ],
  [
    "8. Capstone project: a multi-region ticket marketplace",
    [
      [
        "cap-overview",
        "Milestone 1: scope and capacity for a global ticket sale",
        125,
      ],
      ["cap-contracts", "Milestone 2: inventory, API and ledger design", 110],
      [
        "cap-events",
        "Milestone 3: cache, waiting room and event pipelines",
        120,
      ],
      [
        "cap-failover",
        "Milestone 4: regional failover and operational readiness",
        110,
      ],
      [
        "cap-defense",
        "Milestone 5: architecture defense and capstone review",
        100,
      ],
    ],
  ],
] as const;

export type LessonKey = (typeof syllabus)[number][1][number][0];
