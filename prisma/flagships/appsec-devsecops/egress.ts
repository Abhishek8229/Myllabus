import { lesson } from "./material.ts";

export const egress = [
  lesson({
    key: "ssrf",
    title: "Server-side request forgery: anatomy and impact",
    minutes: 78,
    summary:
      "Explain how URL-fetching features become proxies into internal networks and cloud metadata, recognize encoding and parser bypasses, and design an allowlist-first URL policy.",
    objectives: [
      "Trace an SSRF from a user-supplied URL to cloud metadata credentials and explain how IMDSv2 changes the attack",
      "Identify alternate IP encodings, userinfo tricks and parser differentials that defeat string-based URL checks",
      "Implement an exact-host allowlist URL policy in TypeScript that parses once with the WHATWG parser",
    ],
    notes: `
## Why this matters in production
Webhook delivery, link previews, PDF import and an AI agent's browse tool all fetch URLs from inside your network. Server-side request forgery (SSRF) lets an outside caller reach whatever that server can reach: cloud metadata credentials, admin ports and internal APIs that trust network location. In the 2019 Capital One breach, an SSRF reached the EC2 metadata service and returned role credentials that could read storage buckets.

## Anatomy of an SSRF
The attacker controls part of an outbound request, usually the whole URL, and the server connects from its own network position.

- **Basic SSRF** echoes the fetched body or error text back to the attacker.
- **Blind SSRF** returns nothing useful; the attacker infers success from timing, status codes or out-of-band callbacks to a host they control, such as \`attacker.example\`.

Metadata at \`169.254.169.254\` is the prize. Azure and GCP require a request header (a \`Metadata\` header set to true, or \`Metadata-Flavor\` set to Google) that a naive SSRF usually cannot add. AWS IMDSv1 answers a plain GET. IMDSv2 adds a session: a PUT with a TTL header returns a token that every GET must carry, so GET-only sinks fail. IMDSv2 also refuses token requests carrying \`X-Forwarded-For\`, and its default PUT response hop limit of 1 drops the token reply after one extra hop, such as a container bridge. Set \`HttpTokens=required\` everywhere.

~~~text
 attacker                 your service                    internal network
 --------                 ------------                    ----------------
 POST /webhooks  ----->  [ URL policy ] --fetch-->  partner host (intended)
 url = X                      |
                              +----- if policy is weak ---->  169.254.169.254 (metadata)
                              |                               127.0.0.1:6379  (Redis)
                              |                               10.0.4.12:8080  (admin API)
 response / timing  <---------+   basic SSRF: body echoed;  blind SSRF: timing, callbacks
~~~

## Bypass classes that defeat string checks
- **Alternate IPv4 encodings.** \`2852039166\` (decimal), \`0xA9FEA9FE\` (hex), \`0251.0376.0251.0376\` (octal) and \`169.254.43518\` (short form) all mean \`169.254.169.254\`. Node's WHATWG URL parser normalizes each to the dotted form, so a regex on the raw string misses them.
- **IPv6 forms.** \`[::ffff:169.254.169.254]\` is IPv4-mapped (Node prints \`[::ffff:a9fe:a9fe]\`); AWS also serves IMDS on \`fd00:ec2::254\`.
- **Userinfo.** In \`attacker.example@169.254.169.254\` the part before the at sign is credentials; the host is the metadata IP.
- **Parser differentials.** A validator and a fetcher using different parsers disagree on backslashes, at signs and percent-encoding. Parse once and pass that object to the fetcher.
- **DNS names and redirects** defeat any check on URL text; the next lesson checks at connect time.

## An allowlist-first URL policy
When destinations are known, allowlist exact hosts. Blocking private ranges is the fallback for open-ended fetchers. Call this function from the Zod schema's transform at the trust boundary so handlers only see approved URL objects.

~~~typescript
// Exact hostnames only: suffix matching would admit partner.example.attacker.example.
const ALLOWED_HOSTS = new Set(["hooks.partner.example", "api.billing.example"]);

export type UrlVerdict =
  | { ok: true; url: URL }
  | { ok: false; reason: "parse" | "scheme" | "credentials" | "port" | "host" };

export function checkOutboundUrl(raw: string): UrlVerdict {
  if (raw.length > 2048 || !URL.canParse(raw)) return { ok: false, reason: "parse" };
  const url = new URL(raw); // WHATWG, the same parser the fetcher uses
  // url.protocol carries a trailing colon; slice it off before comparing.
  if (url.protocol.slice(0, -1) !== "https") return { ok: false, reason: "scheme" };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: "credentials" };
  // WHATWG drops an explicit default port, so any non-empty port is non-standard.
  if (url.port !== "") return { ok: false, reason: "port" };
  // hostname is lowercased and IP encodings are already normalized here.
  const host = url.hostname.endsWith(".") ? url.hostname.slice(0, -1) : url.hostname;
  if (!ALLOWED_HOSTS.has(host)) return { ok: false, reason: "host" };
  url.hash = ""; // fragments are never sent; logs should show what was fetched
  return { ok: true, url };
}
~~~

| Control | Stops | Misses |
| --- | --- | --- |
| Exact host allowlist | Unknown hosts, encodings, userinfo tricks | Allowed hosts that redirect or resolve inward |
| Connect-time private-range blocking | Internal IPs, rebinding, mapped IPv6 | Public services that should stay internal |
| Isolated fetcher behind an egress proxy | Anything the network path forbids | Abuse of allowed public targets |
| IMDSv2 required, hop limit 1 | Credential theft through GET-only SSRF | Sinks that can send PUT with headers |

## Production failure modes
- **Regex validator, normalizing fetcher.** Symptom: a pentest reaches metadata via a decimal host. Root cause: the check ran on the raw string. Detection: encoding unit tests. Fix: validate the parsed hostname, then resolved addresses.
- **Automatic redirects.** Symptom: an allowed partner URL lands on an internal host. Root cause: the client follows redirects (WHATWG fetch follows up to 20). Detection: egress logs with a second destination. Fix: never auto-follow; re-validate every hop.
- **IMDSv1 left on.** Symptom: role credentials used from an unknown network. Root cause: an old launch template. Detection: cloud audit logs (on AWS, a GuardDuty finding for instance credentials used outside AWS). Fix: require IMDSv2 and give workloads narrow roles.
- **Verbose errors as an oracle.** Symptom: internal ports mapped by error text and latency. Fix: one generic error and a fixed response shape.

## Using the resource
The video is a complete guide to SSRF and how testers find it. Label each technique it shows as basic or blind, and name the control in the table that would have stopped it. Note every bypass that relies on a check running on text rather than on parsed or resolved values.

## Interview drill
"Customers configure a webhook URL in our SaaS. A pentester obtained AWS credentials through it. What probably happened, and what is your plan?"

**Strong answer.** The sender fetched an attacker-chosen URL from inside the VPC that reached \`169.254.169.254\` directly, through an encoding, DNS or a redirect, and IMDSv1 returned role credentials. First revoke active sessions for that role and review audit logs for their use. Then fix in layers: IMDSv2 with hop limit 1, one WHATWG parse, connect-time address checks, re-validated redirects, an isolated delivery worker behind an egress proxy, and a worker role with no data access.

**Weak answer.** "Block the string 169.254.169.254 in the URL field." Encoded, IPv6-mapped, DNS and redirect forms pass that check, and nothing revokes the stolen credentials.

## Lab
Write Vitest cases for \`checkOutboundUrl\` covering every encoding, IPv6, userinfo, port and trailing-dot input from these notes, plus one partner URL. Pass criterion: each bypass is rejected with the expected reason and the partner URL returns without its fragment.
`,
    quiz: [
      [
        "A validator rejects URLs whose text contains 169.254, yet a tester reached the metadata service with the host 2852039166. What explains this?",
        "The WHATWG parser in the fetcher normalized the decimal host to 169.254.169.254 after the text check passed.",
        [
          "The VPC resolver maps any all-digit hostname to the link-local metadata address when IMDSv1 is still enabled.",
          "The regex engine compared the digits as UTF-16 code units, so the 169.254 prefix never matched that input.",
          "Node routes all-digit hosts through the system proxy, which rewrites them to the nearest link-local address.",
        ],
        "The WHATWG URL parser normalizes decimal, hex, octal and short-form IPv4 hosts to dotted decimal, so checks must run on the parsed hostname, not the raw string.",
      ],
      [
        "What does the default IMDSv2 PUT response hop limit of 1 achieve?",
        "The token reply is dropped after one extra hop, so a process behind a container bridge cannot obtain a token.",
        [
          "Each token can be redeemed exactly once, so a stolen token expires after the first metadata GET request.",
          "Only one metadata request per second is answered, which slows credential harvesting to an easy-to-spot rate.",
          "Token requests must come from the primary network interface, so secondary interfaces are refused tokens.",
        ],
        "IMDSv2 sends the token response with an IP hop limit of 1 by default, so it cannot cross an additional hop such as a container bridge.",
      ],
      [
        "Which statement best captures the trade-off between an exact host allowlist and a private-range blocklist?",
        "An allowlist fails closed on unknown hosts but only suits features with a known set of destinations.",
        [
          "A blocklist fails closed on unknown hosts but cannot handle IPv6, so it only suits IPv4-only networks.",
          "An allowlist stops every redirect and DNS trick by itself, so connect-time checks become unnecessary.",
          "A blocklist is the stricter choice for partner webhooks because it also rejects unregistered public hosts.",
        ],
        "Exact host allowlists fail closed but fit only known destinations; open-ended fetchers fall back to blocking non-public addresses at connect time.",
      ],
      [
        "A link-preview endpoint never returns fetched content, but a tester reports SSRF. Which evidence best confirms a blind SSRF?",
        "A DNS lookup or connection from your fetcher's egress IP to a tester-controlled host such as attacker.example.",
        [
          "A 500 response from the preview endpoint whenever the tester submits a hostname that does not resolve.",
          "A higher p99 latency on the preview endpoint during the test window compared with the previous week.",
          "A WAF log entry showing that the tester's request body contained the string 169.254.169.254.",
        ],
        "Blind SSRF returns nothing to the caller, so it is confirmed through side effects such as out-of-band DNS or HTTP callbacks from the server to a host the tester controls.",
      ],
      [
        "For the input host string attacker.example@169.254.169.254 parsed by the WHATWG URL parser, which host will the client connect to?",
        "169.254.169.254, because the part before the at sign is parsed as userinfo.",
        [
          "attacker.example, because the parser reads the first label as the host.",
          "Neither, because WHATWG parsing rejects any URL that contains userinfo.",
          "Both in turn, because the client tries the userinfo host when the IP fails.",
        ],
        "In a URL with userinfo, everything before the at sign is credentials and the host follows it, so attacker.example@169.254.169.254 targets the metadata IP.",
      ],
    ],
  }),
  lesson({
    key: "dns-rebinding",
    title: "DNS rebinding and connect-time address validation",
    minutes: 43,
    summary:
      "Close the gap between checking a hostname and connecting to it by validating every resolved address inside the socket's own lookup, then re-checking each redirect hop.",
    objectives: [
      "Explain the time-of-check to time-of-use gap that DNS rebinding exploits",
      "List the IPv4 and IPv6 ranges a public-only fetcher must refuse",
      "Build a guarded HTTPS fetch in TypeScript with a custom lookup, redirect re-validation, timeouts and a body cap",
    ],
    notes: `
## Why this matters in production
The usual SSRF guard resolves the hostname, checks the IP, then calls the HTTP client, which resolves the name again. An attacker who controls DNS for \`attacker.example\` answers the first query with a public IP and the second with \`127.0.0.1\`. Every open-ended fetcher (link previews, RSS import, agent browse tools) is exposed until the check and the connection use the same answer.

## How rebinding works
DNS rebinding is a time-of-check to time-of-use (TOCTOU) bug. The attacker sets a TTL of 0 so no cache holds the first answer, or returns several A records with one internal address. Browsers face the same trick against local services, but in server code the fix is complete: resolve once, validate every answer, connect only to what you validated.

~~~text
  validator              DNS (attacker.example, TTL 0)         HTTP client
  lookup  -------------> answer 1: 203.0.113.7 (public)
  check: OK
  call client ------------------------------------------------> lookup again
                         answer 2: 127.0.0.1  <---------------- (new query)
                                                               connect 127.0.0.1  <-- TOCTOU

  fixed: connect --> guardedLookup --> resolve --> check ALL --> connect to checked IP
~~~

In Node.js, \`https.request\` accepts a \`lookup\` option that \`net.connect\` calls to resolve the host. Checking inside it closes the gap, and TLS still verifies the certificate against the original hostname. Two details matter: \`net.connect\` skips \`lookup\` for IP literals, so literals need their own check; and since Node 20 the default \`autoSelectFamily\` calls \`lookup\` with \`all: true\` and expects an array.

## Ranges to refuse
The lists below cover loopback, RFC 1918, CGNAT, link-local metadata, multicast and reserved space, plus IPv6 NAT64 (which can embed private IPv4) and ULA (which contains AWS \`fd00:ec2::254\`). Node's \`BlockList\` matches IPv4-mapped IPv6 against IPv4 rules (verified on Node 24); pin that with a test.

~~~typescript
import { lookup as dnsLookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

const blocked = new BlockList();
const V4: [string, number][] = [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
  ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]];
const V6: [string, number][] = [["::", 128], ["::1", 128], ["64:ff9b::", 96],
  ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32]];
for (const [net, bits] of V4) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of V6) blocked.addSubnet(net, bits, "ipv6");

export function isBlocked(address: string): boolean {
  const family = isIP(address);
  return family === 0 || blocked.check(address, family === 6 ? "ipv6" : "ipv4");
}

// Called by net.connect for every hostname; the socket connects only to what we return.
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true }, (err, addresses) => {
    if (err !== null) {
      callback(err, "");
      return;
    }
    const first = addresses[0];
    if (first === undefined || addresses.some((a) => isBlocked(a.address))) {
      // Reject if ANY answer is non-public: attackers mix one public and one internal record.
      callback(Object.assign(new Error("blocked: " + hostname), { code: "EBLOCKED" }), "");
    } else if (options.all === true) {
      callback(null, addresses); // the autoSelectFamily path expects an array
    } else {
      callback(null, first.address, first.family);
    }
  });
};
~~~

The fetch never follows redirects on its own, caps time and size, and re-checks every hop: scheme and credentials here, addresses again inside \`getOnce\` and the lookup.

~~~typescript
import { request } from "node:https";
import { isIP } from "node:net";
import { guardedLookup, isBlocked } from "./guarded-lookup.ts";

const MAX_BYTES = 5 * 1024 * 1024;
type Hop = { status: number; location: string | undefined; body: Buffer };

function getOnce(url: URL): Promise<Hop> {
  const host = url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname;
  // net.connect skips lookup for IP literals, so literals are checked here.
  if (isIP(host) !== 0 && isBlocked(host)) return Promise.reject(new Error("blocked literal"));
  const options = { lookup: guardedLookup, signal: AbortSignal.timeout(10_000) };
  return new Promise((resolve, reject) => {
    const req = request(url, options, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) req.destroy(new Error("body cap exceeded"));
        else chunks.push(chunk);
      });
      res.on("end", () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode ?? 0, location: res.headers.location, body });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

export async function fetchPublic(start: URL): Promise<Buffer> {
  let url = start;
  for (let hop = 0; hop <= 3; hop++) { // first request plus at most 3 redirects
    const res = await getOnce(url);
    if (res.status < 300 || res.status > 399) return res.body;
    if (res.location === undefined) throw new Error("redirect without location");
    url = new URL(res.location, url); // relative targets resolve against the current hop
    if (url.protocol.slice(0, -1) !== "https" || url.username !== "") throw new Error("bad hop");
  }
  throw new Error("too many redirects");
}
~~~

| Approach | Closes rebinding | Trade-off |
| --- | --- | --- |
| Resolve, check, then fetch by name | No | Two lookups, two answers |
| Custom \`lookup\` that checks every answer | Yes | Cheap; TLS keeps hostname verification |
| Connect to the IP and set \`servername\` | Yes | Easy to break SNI and certificate checks |
| Egress proxy that resolves and checks | Yes, for all clients | One more hop to run and scale |

## Production failure modes
- **Only the first A record checked.** Symptom: intermittent internal hits. Root cause: Happy Eyeballs connects to a later answer. Detection: egress logs. Fix: reject when any answer is blocked.
- **IP literal skipped.** Symptom: \`[::1]\` or \`10.0.0.5\` passes. Root cause: \`lookup\` never runs for literals. Fix: the literal check plus tests.
- **Proxy environment variables.** Symptom: guards pass yet internal hosts are reached. Root cause: a forward proxy resolved the name itself. Fix: validate at the proxy, or disable proxy use for the fetcher.
- **No body cap or timeout.** Symptom: memory spikes or hung jobs on slow-drip responses. Fix: the 10 second timeout and 5 MB cap, failing the job instead of retrying forever.

## Using the resource
The video describes a bug bounty report where DNS rebinding bypassed an SSRF filter. Find where the vulnerable code checked the address, where it connected, and how the DNS answers changed in between. Map that gap to the \`guardedLookup\` placement above.

## Interview drill
"Our link-preview service resolves the hostname, rejects private IPs, then calls fetch. A researcher still reached Redis on localhost. Explain and fix it."

**Strong answer.** DNS rebinding: the check and the fetch did separate lookups, and zero-TTL DNS returned a public IP first and \`127.0.0.1\` second. Move validation into the connection's own lookup, reject if any answer is non-public, check IP literals separately, re-validate each redirect hop, add a timeout and body cap, and back it with an egress NetworkPolicy.

**Weak answer.** "Cache the DNS result for a minute." The client may still resolve independently, proxies resolve again, and caching does nothing for redirects or literals.

## Lab
Run a local DNS stub (or mock \`dns.lookup\` in Vitest) that returns \`203.0.113.7\` on the first query and \`127.0.0.1\` on the second. Pass criterion: the naive resolve-then-fetch version connects to loopback, and \`fetchPublic\` rejects with \`EBLOCKED\` on the same sequence, including when the answer arrives through a redirect.
`,
    quiz: [
      [
        "A guard resolves the hostname, rejects private IPs, then calls the HTTP client. What does DNS rebinding exploit here?",
        "The client resolves the name again, and a zero-TTL record can return an internal IP on that second query.",
        [
          "The guard's resolver ignores AAAA records, so an IPv6 loopback answer is never compared to the blocklist.",
          "The TLS handshake resolves the certificate's subject name again, which the attacker points at loopback.",
          "The kernel caches the first answer for the socket, but the cache entry is replaced after the TLS handshake.",
        ],
        "DNS rebinding is a time-of-check to time-of-use gap: the check and the connection perform separate lookups, and a zero-TTL record can change between them.",
      ],
      [
        "Why must a custom lookup function in Node.js honor options.all?",
        "With autoSelectFamily on by default since Node 20, net.connect requests all addresses and expects an array.",
        [
          "Without options.all, dns.lookup returns only IPv6 answers, so IPv4 internal ranges would never be checked.",
          "The https module calls lookup twice, once with all set for TLS and once without it for the TCP socket.",
          "options.all tells the lookup to skip the system resolver cache, which is required to block rebinding.",
        ],
        "Since Node 20, autoSelectFamily is enabled by default and net.connect can call lookup with all set to true, expecting an array of addresses in the callback.",
      ],
      [
        "A fetcher with a guarded lookup still reached 10.0.0.5 when a user submitted that IP directly. Why?",
        "net.connect does not call lookup for IP literals, so literal hosts need their own address check.",
        [
          "BlockList does not support the 10.0.0.0/8 range, so private class A addresses need a manual comparison.",
          "The WHATWG parser rewrites private IP literals to hostnames, which bypasses the BlockList entirely.",
          "IP literals are sent through the proxy configured by environment variables, which skips the lookup hook.",
        ],
        "Node's net.connect skips the lookup function when the host is already an IP address, so literal hosts must be checked before the request is made.",
      ],
      [
        "Which trade-off is accurate when closing rebinding by connecting to the checked IP directly instead of using a custom lookup?",
        "It works, but you must set servername yourself or SNI and certificate checks against the hostname break.",
        [
          "It works, but it disables HTTP keep-alive for that agent, which roughly doubles connection setup costs.",
          "It fails, because TLS refuses any connection where the peer address differs from the first DNS answer.",
          "It fails, because the operating system resolves the IP again through reverse DNS before connecting.",
        ],
        "Connecting to a pinned IP closes rebinding but moves TLS details to you: SNI and certificate verification must still use the original hostname.",
      ],
      [
        "A public-only fetcher should refuse which range because it contains the AWS IPv6 metadata address fd00:ec2::254?",
        "fc00::/7, the unique local address range.",
        [
          "fe80::/10, the link-local unicast range.",
          "64:ff9b::/96, the NAT64 translation range.",
          "2001:db8::/32, the documentation range.",
        ],
        "AWS exposes IMDS over IPv6 at fd00:ec2::254, which sits inside the unique local range fc00::/7 that a public-only fetcher must block.",
      ],
    ],
  }),
  lesson({
    key: "egress-control",
    title: "Network egress control and outbound allowlisting",
    minutes: 60,
    summary:
      "Design default-deny egress for a Kubernetes workload with explicit DNS, a logging forward proxy, metadata blocking and an isolated fetcher, then detect exfiltration attempts.",
    objectives: [
      "Write default-deny Kubernetes NetworkPolicy egress rules that still allow cluster DNS and an egress proxy",
      "Explain what a forward proxy, DNS controls and metadata blocking each add beyond pod-level policy",
      "Diagnose common egress-policy failures such as non-enforcing CNIs and additive allow rules",
    ],
    notes: `
## Why this matters in production
Code-level SSRF guards eventually miss something: a new HTTP client, an XML parser that fetches external entities, a compromised dependency that posts environment variables to \`attacker.example\`. Default-deny egress turns those into blocked, logged connections, and it limits remote code execution to destinations you chose.

## Layers of egress control
- **Pod NetworkPolicy.** Deny all egress per namespace, then allow DNS and named destinations. NetworkPolicy works only when the CNI enforces it (Calico and Cilium do); without enforcement the objects are accepted and ignored. Policies are additive: if any policy selecting a pod allows a destination, it is open, and an \`except\` list in one rule never overrides another rule's allow.
- **Forward proxy.** Workloads reach the internet only through a proxy. For TLS the client sends \`CONNECT host:443\`; the proxy checks the host against an allowlist, or for open-ended fetchers resolves it and refuses non-public addresses itself. It logs workload identity, host, bytes and verdict without TLS interception. Stripe's open-source Smokescreen is one proxy built for this.
- **DNS.** Pods use only the cluster resolver, outbound port 53 elsewhere is blocked, and queries are logged. DNS exfiltration encodes stolen bytes in subdomain labels; long, high-entropy labels and bursts of unique names under one domain are the signal.
- **Metadata.** Exclude \`169.254.169.254/32\`, require IMDSv2 with hop limit 1, and give pods their own cloud identity (on AWS, IRSA or EKS Pod Identity) so the node role is never needed.
- **Separation.** Run the URL fetcher as its own deployment and namespace with no database credentials, egress only to the proxy.

~~~text
 namespace: fetchers (default deny)          namespace: egress
 +-------------------------+   TCP 3128     +----------------------+   TCP 443
 | url-fetcher pod         | -------------> | egress-proxy         | ---------> public internet
 |  no DB creds, no secrets|                |  allowlist / public- |            (non-public ranges
 +-----------+-------------+                |  only, audit log     |             excluded)
             | UDP/TCP 53                    +----------------------+
             v
     kube-dns (kube-system)        X  169.254.169.254   X  10.0.0.0/8   X  other namespaces
~~~

~~~yaml
# 1) Every pod in the namespace starts with no egress at all.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
"metadata":
  name: default-deny-egress
  namespace: fetchers
spec:
  podSelector: {}
  policyTypes: [Egress]
---
# 2) The fetcher may resolve names and reach the proxy; nothing else is open.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
"metadata":
  name: url-fetcher-egress
  namespace: fetchers
spec:
  podSelector:
    matchLabels:
      app: url-fetcher
  policyTypes: [Egress]
  egress:
    - to: # same rule entry, so namespace AND pod labels must both match
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
          podSelector:
            matchLabels:
              k8s-app: kube-dns
      ports:
        - { protocol: UDP, port: 53 }
        - { protocol: TCP, port: 53 } # large answers fall back to TCP
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: egress
          podSelector:
            matchLabels:
              app: egress-proxy
      ports:
        - { protocol: TCP, port: 3128 }
~~~

The proxy's own policy allows TCP 443 to \`0.0.0.0/0\` with an \`except\` list for RFC 1918, CGNAT, loopback and link-local ranges. The fetcher points its proxy setting at \`egress-proxy.egress.svc:3128\`, and because the proxy resolves names, the address checks from the previous lesson must run in the proxy.

| Control | Granularity | Strength | Weakness |
| --- | --- | --- | --- |
| NetworkPolicy | IP, port, labels | Cheap, enforced in the node datapath | No hostnames; depends on CNI |
| Forward proxy | Hostname, workload | Audit log and one choke point | Must be highly available and scaled |
| DNS controls | Query names | Catches tunneling and lookups of bad domains | Direct-IP traffic bypasses it |
| Cloud firewall or NAT rules | Subnet | Covers non-Kubernetes workloads | Too coarse to separate pods |

## Production failure modes
- **Policy never enforced.** Symptom: a test pod reaches denied hosts. Root cause: the CNI ignores NetworkPolicy. Detection: a CI smoke test from a labeled pod. Fix: an enforcing CNI or policy engine.
- **DNS outage after default deny.** Symptom: every lookup times out. Root cause: no DNS allow, or NodeLocal DNSCache at \`169.254.20.10\` hidden by a link-local exclusion. Fix: an explicit rule for the resolver the pods actually use.
- **Additive policy reopens egress.** Symptom: flow logs show the fetcher reaching the internet directly. Root cause: another policy with a broad allow selects the same labels. Fix: admission rules restricting egress policies in sensitive namespaces.
- **Exfiltration through an allowed host.** Symptom: large uploads to a generic storage or paste host. Root cause: a wildcard allowlist. Fix: exact hosts and byte-volume alerts per workload.

## Using the resource
The video covers firewall fundamentals: stateful filtering, rule order and default policies. Translate each idea into this setting: which layer above plays the stateful firewall, where default deny lives, and why outbound rules matter as much as inbound ones.

## Interview drill
"An image library in our URL fetcher had a remote code execution bug and was exploited. What should have limited the blast radius, and how would you know it worked?"

**Strong answer.** The fetcher runs in its own namespace with default-deny egress, may reach only DNS and the proxy, holds no database credentials or cloud role, and cannot reach metadata. The proxy logs show which hosts the attacker tried, denied flows show attempts to reach internal ranges, and DNS logs show tunneling. Containment means revoking the fetcher's few credentials and redeploying, not rotating everything.

**Weak answer.** "We have a WAF in front of the app." A WAF inspects inbound requests; it does nothing about outbound connections from a compromised pod.

## Lab
Apply both policies to a test cluster with an enforcing CNI, then run a pod labeled \`app=url-fetcher\` in the namespace. Pass criterion: \`nc -vz -w 3 169.254.169.254 80\` and a connection to any other namespace fail, while DNS lookups and \`nc -vz -w 3 egress-proxy.egress.svc 3128\` succeed.
`,
    quiz: [
      [
        "A team applied default-deny egress NetworkPolicies, but a test pod still reaches the internet directly. Nothing else selects the pod. What is the most likely cause?",
        "The cluster's CNI does not enforce NetworkPolicy, so the objects are accepted and ignored.",
        [
          "Default-deny egress only applies to new connections opened after the policy's next resync interval passes.",
          "NetworkPolicy egress rules cover only TCP, so the test pod's traffic must be using QUIC over UDP instead.",
          "Egress policies apply only to pods with a ServiceAccount token mounted, which the test pod did not have.",
        ],
        "Kubernetes NetworkPolicy is enforced by the CNI; on a CNI without enforcement the policies are stored but have no effect.",
      ],
      [
        "Policy A allows the fetcher TCP 443 to 0.0.0.0/0 except 10.0.0.0/8. Policy B, owned by another team, allows the same pods all egress to 10.0.0.0/8. What happens?",
        "Traffic to 10.0.0.0/8 is allowed, because policies are additive and B's allow is not affected by A's except list.",
        [
          "Traffic to 10.0.0.0/8 is denied, because an except list in any policy takes precedence over allow rules.",
          "The later policy by creation time wins, so the outcome depends on which team applied its policy last.",
          "Both policies are rejected at admission, because overlapping CIDR rules on one pod are invalid.",
        ],
        "NetworkPolicies are additive allows: if any policy selecting a pod permits a destination, it is open, and an except list in one rule never overrides another rule's allow.",
      ],
      [
        "After default-deny egress plus a DNS rule for kube-dns, lookups still time out on nodes that run NodeLocal DNSCache. Why?",
        "Pods query the node-local cache at a link-local address, which the rules never allowed.",
        [
          "NodeLocal DNSCache needs TCP 853 for DNS over TLS, and the rule allowed only port 53 to kube-dns.",
          "kube-dns rejects queries from pods in namespaces that are not labeled for cluster DNS access.",
          "The DNS rule needs a namespaceSelector for every namespace, not only kube-system, to match.",
        ],
        "NodeLocal DNSCache commonly listens on a link-local address such as 169.254.20.10, so a policy that only allows kube-dns or excludes link-local space breaks DNS.",
      ],
      [
        "What does a forward proxy add to egress control that NetworkPolicy alone cannot provide?",
        "Hostname-level allow decisions and an audit log of which workload reached which host.",
        [
          "TLS interception for every connection, which is required before any hostname can be checked.",
          "Kernel-level enforcement that keeps working even when the proxy pods are down or overloaded.",
          "Automatic blocking of DNS tunneling, since all lookups are forced through the proxy's resolver.",
        ],
        "A forward proxy sees the CONNECT host, so it can allow by hostname and log workload, host, bytes and verdict without TLS interception; NetworkPolicy only sees IPs and ports.",
      ],
      [
        "Which signal most specifically suggests DNS exfiltration from a compromised pod?",
        "Bursts of long, high-entropy subdomain labels under one domain from a single workload.",
        [
          "A rise in NXDOMAIN answers for internal service names after a deployment changed DNS config.",
          "Many A and AAAA queries for the same popular hostname, repeated each time a TTL expires.",
          "DNS response times above 100 ms from the cluster resolver during the busiest hour of traffic.",
        ],
        "DNS exfiltration encodes stolen bytes into subdomain labels, so long, high-entropy labels and bursts of unique names under one domain are the characteristic signal.",
      ],
    ],
  }),
  lesson({
    key: "hmac-wiki",
    title: "Reference: HMAC construction and verification",
    minutes: 40,
    summary:
      "Explain the HMAC construction, why keyed hashing as hash(key || message) is forgeable with Merkle-Damgard hashes, and how to choose keys, compare tags and truncate safely.",
    objectives: [
      "Derive HMAC from its definition with ipad, opad and the block-size key rule",
      "Explain the length-extension attack on SHA-256(key || message)",
      "Verify tags in constant time and reason about truncation with forgery probabilities",
    ],
    notes: `
## Why this matters in production
Webhook signatures, signed cookies, request signing and signed download links all rest on HMAC. Teams that hand-roll \`sha256(secret + body)\` or compare tags with \`===\` ship signatures that can be forged or probed. The construction is short enough to understand completely.

## The construction
HMAC(K, m) = H((K' xor opad) || H((K' xor ipad) || m))

- **Block size B:** 64 bytes for SHA-256, 128 bytes for SHA-512.
- **K':** if K is longer than B, K' = H(K); then K' is padded with zero bytes to B.
- **ipad** is the byte 0x36 repeated B times; **opad** is 0x5c repeated B times.
- The inner hash binds key and message. The outer hash, keyed again, hides the inner digest, so an attacker never sees a state they can extend.

~~~text
   K' xor ipad (64 B)      message m
   +----------------+----------------------+
   |                |                      |  --SHA-256-->  inner (32 B)
   +----------------+----------------------+
   K' xor opad (64 B)      inner
   +----------------+------------+
   |                |            |  --SHA-256-->  tag (32 B, may be truncated)
   +----------------+------------+
~~~

## Why hash(key || message) fails
SHA-256 is a Merkle-Damgard hash: its digest is the internal state after the last block. Given SHA-256(K || m) and a guess at the length of K, an attacker sets that state as the starting point and keeps hashing, producing SHA-256(K || m || padding || m2) without knowing K. If a server parses \`amount=10&to=alice\`, then the padding bytes, then \`&to=mallory\`, and the last parameter wins, the forged request verifies. SHA-384 and SHA-512/256 truncate the state and resist this; SHA-3 is a sponge and is not affected. HMAC is safe with SHA-256 because the outer keyed hash hides the state.

~~~typescript
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const B = 64; // SHA-256 block size in bytes

// Teaching version: matches createHmac byte for byte. Use createHmac in real code.
export function manualHmacSha256(key: Buffer, message: Buffer): Buffer {
  const k = key.length > B ? createHash("sha256").update(key).digest() : key;
  const padded = Buffer.alloc(B); // zero-filled, so short keys are zero-padded
  k.copy(padded);
  const inner = Buffer.alloc(B);
  const outer = Buffer.alloc(B);
  for (let i = 0; i < B; i++) {
    const byte = padded[i] ?? 0;
    inner[i] = byte ^ 0x36;
    outer[i] = byte ^ 0x5c;
  }
  const innerHash = createHash("sha256").update(inner).update(message).digest();
  return createHash("sha256").update(outer).update(innerHash).digest();
}

// Tags arrive as hex. Validate the format first: Buffer.from stops at the first bad character.
export function verifyHexTag(expected: Buffer, receivedHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(receivedHex) || receivedHex.length !== expected.length * 2) return false;
  // timingSafeEqual throws on unequal lengths; the length check above makes that impossible.
  return timingSafeEqual(Buffer.from(receivedHex, "hex"), expected);
}

const key = randomBytes(32); // random, at least the output length; never a human password
const message = Buffer.from("event=invoice.paid&id=42");
const ours = manualHmacSha256(key, message);
const lib = createHmac("sha256", key).update(message).digest();
console.log(timingSafeEqual(ours, lib)); // true
~~~

## Keys, comparison and truncation
- **Keys.** Use random bytes of at least the output length, 32 bytes for HMAC-SHA-256. Keys longer than B are hashed first, so beyond 64 bytes adds nothing. A low-entropy secret can be brute-forced offline from one captured tag. Derive separate keys per purpose (HKDF via \`hkdfSync\`) instead of reusing one key across protocols.
- **Comparison.** String \`===\` can return at the first differing byte, giving a timing oracle. Compare decoded bytes with \`timingSafeEqual\`, which also avoids false rejections when a provider sends uppercase hex.
- **Truncation.** A t-bit tag gives an attacker a 2^-t chance per guess. RFC 2104 recommends keeping at least half the output and at least 80 bits. A 32-bit tag has 4,294,967,296 values: at 1,000 guesses per second the full space takes about 49.7 days, and a success is expected in about half that.

| Scheme | Forgeable without key | Verifier can sign | Use when |
| --- | --- | --- | --- |
| SHA-256(key \\|\\| message) | Yes, by length extension | Yes | Never |
| HMAC-SHA-256, full 256-bit tag | No | Yes | Default for webhooks and tokens |
| HMAC-SHA-256 truncated to 128 bits | No, at 2^-128 per guess | Yes | Space-constrained tokens |
| Ed25519 signature | No | No, needs the private key | Many verifiers that must not sign |

## Production failure modes
- **Uppercase hex rejected.** Symptom: one provider's deliveries all fail. Root cause: string comparison of hex. Fix: decode and compare bytes.
- **500 on malformed headers.** Symptom: error spikes from scanners. Root cause: \`timingSafeEqual\` threw on a length mismatch. Fix: length and format checks first, then 401.
- **Weak shared secret.** Symptom: forged events after a log leak exposed one tag. Root cause: a guessable secret. Fix: 32 random bytes from the secret store, rotated.
- **One key, two protocols.** Symptom: a tag from one feature verifies in another. Root cause: key reuse. Fix: per-purpose keys from HKDF and a context prefix in the message.

## Using the resource
The Wikipedia article gives the formal definition, the ipad and opad constants and the security discussion. Check each line of \`manualHmacSha256\` against its definition, and read its explanation of why the nested structure prevents length extension.

## Interview drill
"A partner signs requests as SHA-256 of a shared secret concatenated with the query string. Is that acceptable?"

**Strong answer.** No. SHA-256 exposes its full internal state, so anyone who sees one signed request can append parameters and compute a valid signature without the secret. Move to HMAC-SHA-256 over a canonical request including a timestamp, compare in constant time, and use a random 32-byte secret per partner.

**Weak answer.** "It is fine because SHA-256 has no known collisions." Collision resistance is irrelevant to length extension, which needs no collision at all.

## Lab
Run the sample and confirm both implementations agree for keys of 16, 64 and 100 bytes. Pass criterion: all three print true, and \`verifyHexTag\` returns false without throwing for a 63-character, a non-hex and an empty tag.
`,
    quiz: [
      [
        "Why is SHA-256(secret || message) forgeable when HMAC-SHA-256 is not?",
        "The SHA-256 digest is its full internal state, so an attacker can continue hashing appended data without the key.",
        [
          "SHA-256 has practical collisions, so an attacker can find another message that produces the same digest.",
          "The secret sits before the message, so its bytes are dropped by padding when the message is long enough.",
          "SHA-256 accepts at most 64 bytes of input, so longer messages are silently truncated before being hashed.",
        ],
        "SHA-256 is a Merkle-Damgard hash whose digest equals its internal state, so SHA-256(key || message) allows length extension; HMAC's outer keyed hash hides that state.",
      ],
      [
        "In HMAC-SHA-256, what happens to a 100-byte key?",
        "It is hashed to 32 bytes first, then zero-padded to the 64-byte block size.",
        [
          "It is truncated to its first 64 bytes, and the remaining 36 bytes are ignored.",
          "It is split into two 50-byte halves that key the inner and outer hashes separately.",
          "It is rejected, because HMAC keys must be exactly one block of 64 bytes long.",
        ],
        "HMAC hashes keys longer than the block size B (64 bytes for SHA-256) and zero-pads shorter ones to B before applying ipad and opad.",
      ],
      [
        "A webhook endpoint returns 500 errors whenever scanners send short signature headers. What is the most likely cause?",
        "timingSafeEqual throws when its two buffers differ in length, and nothing checked length first.",
        [
          "Buffer.from with hex encoding throws on odd-length strings, which aborts the request handler.",
          "createHmac throws when the received tag is shorter than the configured digest output length.",
          "Express rejects headers shorter than 64 characters and converts that into an internal error.",
        ],
        "crypto.timingSafeEqual throws a RangeError on buffers of unequal length, so verification must check format and length first and answer 401.",
      ],
      [
        "A design truncates HMAC tags to 32 bits. At 1,000 online guesses per second with no lockout, roughly when is a forgery expected?",
        "After about 25 days, half of the 49.7 days needed to try every value.",
        [
          "After about 50 minutes, since 2^32 guesses at that rate take 4.3 million ms.",
          "After about 4 years, since each guess must also match the hidden inner digest.",
          "Never in practice, since HMAC tags cannot be checked without knowing the key.",
        ],
        "A 32-bit tag has 4,294,967,296 values; at 1,000 guesses per second the whole space takes about 49.7 days, so a success is expected in about half that time.",
      ],
      [
        "When is an Ed25519 signature a better choice than HMAC for authenticating messages?",
        "When many parties must verify messages but must not be able to create them.",
        [
          "When messages are short, because HMAC requires at least one full block of input.",
          "When the verifier needs constant-time comparison, which HMAC tags cannot support.",
          "When length extension is a concern, since HMAC with SHA-256 is still vulnerable.",
        ],
        "With HMAC every verifier holds the shared key and can also sign; an asymmetric signature such as Ed25519 lets many parties verify without the ability to forge.",
      ],
    ],
  }),
  lesson({
    key: "webhook-signatures",
    title: "Verifying webhook signatures safely",
    minutes: 42,
    summary:
      "Verify webhook HMAC signatures over the exact raw body, parse headers strictly, compare in constant time, rotate secrets without downtime and reject forgeries before parsing.",
    objectives: [
      "Implement an Express webhook handler that verifies a sha256= signature over the raw body before parsing",
      "Explain why re-serialized JSON breaks signature verification",
      "Plan a zero-downtime webhook secret rotation with multiple active secrets",
    ],
    notes: `
## Why this matters in production
A webhook endpoint is a public, unauthenticated URL that triggers privileged work: marking invoices paid, deploying code, provisioning accounts. The signature is its only authentication. Verifying the wrong bytes causes false rejections that teams "fix" by disabling verification, and verifying after parsing exposes the parser to anyone on the internet.

## What gets signed
Providers compute an HMAC over the exact bytes they sent. GitHub sends \`X-Hub-Signature-256\` as \`sha256=\` followed by the lowercase hex HMAC-SHA-256 of the raw body. Other schemes sign a string that also includes a timestamp and delivery ID (the next lesson relies on that).

Signing the raw body matters because JSON has many serializations of the same value. Key order, whitespace, escaped Unicode versus literal characters, and number formats such as \`1.0\` versus \`1\` all change bytes without changing meaning. If middleware parses the body and your handler calls \`JSON.stringify\` to recompute the HMAC, some payloads fail at random. The fix is to capture raw bytes on that route only: \`express.raw\` in Express, or \`await request.arrayBuffer()\` in a Next.js route handler.

~~~text
 provider                                 your endpoint
 --------                                 -------------
 body bytes --HMAC(secret)--> header      raw body (Buffer, size-capped)
            POST + header  ------------>      |
                                              v
                                      parse header strictly: sha256=<64 hex>
                                              |
                                      HMAC with each active secret, constant-time compare
                                        |                         |
                                    no match: 401            match: JSON.parse + schema
                                    (nothing parsed)          enqueue by delivery ID, 202
~~~

~~~typescript
import express from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { config } from "./config.ts";
import { enqueueGithubEvent } from "./queue.ts";

const SIGNATURE = /^sha256=([0-9a-f]{64})$/;
const PushEvent = z.object({ ref: z.string(), repository: z.object({ full_name: z.string() }) });

function verify(raw: Buffer, header: string | undefined): boolean {
  const hex = header === undefined ? undefined : SIGNATURE.exec(header)?.[1];
  if (hex === undefined) return false;
  const received = Buffer.from(hex, "hex"); // exactly 32 bytes after the regex
  let ok = false;
  // During rotation two secrets are active; check both with no early exit.
  for (const secret of config.githubWebhookSecrets) {
    const expected = createHmac("sha256", secret).update(raw).digest();
    ok = timingSafeEqual(expected, received) || ok;
  }
  return ok;
}

export const app = express();
app.post(
  "/webhooks/github",
  express.raw({ type: "application/json", limit: "1mb" }), // a Buffer, route-local
  async (req, res) => {
    const raw: unknown = req.body;
    if (!Buffer.isBuffer(raw) || !verify(raw, req.get("x-hub-signature-256"))) {
      res.status(401).end(); // forged or malformed: nothing has been parsed
      return;
    }
    const event = PushEvent.safeParse(JSON.parse(raw.toString("utf8")));
    const deliveryId = req.get("x-github-delivery");
    if (!event.success || deliveryId === undefined) {
      res.status(422).end();
      return;
    }
    await enqueueGithubEvent(deliveryId, event.data);
    res.status(202).end(); // respond fast; the worker does the real work
  },
);
~~~

Note that \`JSON.parse\` can throw on a signed but malformed body; Express 5 forwards the rejection to your error handler, which should map it to 400. The order matters more than the details: size cap, signature, then parsing and schema validation.

## Rotating secrets
GitHub allows one secret per webhook, so rotation needs an overlap on the receiver: add the new secret to the active list, change it at the provider, watch deliveries verify with the new one, then remove the old one. Some providers send several signatures during a roll; accept any that verifies. Store secrets in the secret store as random 32-byte values, one per webhook.

| Choice | Benefit | Cost |
| --- | --- | --- |
| Route-local raw body parser | Exact bytes for the HMAC | Global JSON middleware must skip this route |
| Several active secrets | Rotation without dropped events | Each request computes one HMAC per secret |
| Verify, enqueue, respond 202 | Fast replies, fewer provider timeouts | Needs a queue and idempotent workers |
| Verify after JSON parsing | Simpler code | Parser exposed to the internet; byte mismatches |

## Production failure modes
- **Random signature failures.** Symptom: payloads with non-ASCII text fail verification. Root cause: a global JSON parser plus re-serialization. Fix: a raw body parser on the webhook route.
- **Rotation outage.** Symptom: every delivery returns 401 after a secret change. Root cause: the receiver switched before the provider. Fix: an overlap window with both secrets.
- **Timeouts and duplicates.** Symptom: the provider marks deliveries failed and retries. Root cause: slow inline processing (GitHub expects a reply within 10 seconds). Fix: verify, enqueue, return 202.
- **Verification disabled "temporarily".** Symptom: the endpoint accepts anything. Detection: a CI test that posts an unsigned body and expects 401. Fix: make the test a merge gate.

## Using the resource
The video implements GitHub HMAC verification. Check where it obtains the raw body, how it parses the \`sha256=\` prefix and whether its comparison is constant time. Compare its handling of malformed headers with \`verify\` above.

## Interview drill
"Our Stripe-style webhook verification fails for about 2% of events, always ones with accented customer names. What is going on?"

**Strong answer.** The handler recomputes the HMAC over re-serialized JSON. Accented characters are a typical place where the provider's bytes and \`JSON.stringify\` output differ, for example escaped versus literal Unicode. Capture the raw body on that route, verify over those bytes, and add a regression test with a non-ASCII payload signed by the test secret.

**Weak answer.** "Disable verification for those events" or "normalize the strings first." The first removes authentication; the second still hashes different bytes from the ones the provider signed.

## Lab
Sign three payloads with \`createHmac\`: plain ASCII, accented names, and pretty-printed JSON. Pass criterion: all three verify through the handler, an unsigned post gets 401, a 63-hex-character signature gets 401 without an exception, and a body over 1 MB is rejected before verification.
`,
    quiz: [
      [
        "Signature verification fails only for events containing accented names. The handler uses a global JSON parser and recomputes the HMAC from JSON.stringify(req.body). What is the fix?",
        "Capture the raw request bytes on that route and compute the HMAC over exactly those bytes.",
        [
          "Normalize every string in the parsed body to Unicode NFC before calling JSON.stringify on it again.",
          "Switch the HMAC from SHA-256 to SHA-512, which handles multi-byte UTF-8 characters correctly.",
          "Lowercase the received hex signature before comparing it with the recomputed signature string.",
        ],
        "Providers sign the exact bytes they send; re-serialized JSON can differ in key order, whitespace and Unicode escaping, so the HMAC must be computed over the raw body.",
      ],
      [
        "Why should the handler verify the signature before calling JSON.parse?",
        "An unverified sender should not reach the parser, its CPU cost or any parsing bugs.",
        [
          "JSON.parse modifies the Buffer in place, so the signature can no longer be computed after it.",
          "The schema validation step needs the signature result to decide which event type to expect.",
          "Express clears req.body after the first parse, so verification would see an empty Buffer.",
        ],
        "Verifying first means a forged request is rejected with 401 before any parsing, so the parser and its costs are only exposed to authenticated senders.",
      ],
      [
        "You must rotate a GitHub webhook secret without dropping deliveries. Which sequence works?",
        "Add the new secret to the receiver's active list, update GitHub, confirm, then remove the old one.",
        [
          "Update GitHub first, then deploy the receiver with the new secret as soon as deliveries start failing.",
          "Deploy the receiver with only the new secret, then update GitHub during a low-traffic window.",
          "Disable signature checks for an hour, update both sides, then re-enable verification afterwards.",
        ],
        "Because GitHub holds one secret per webhook, rotation needs an overlap on the receiver: accept both secrets, switch the provider, confirm, then retire the old secret.",
      ],
      [
        "Why does the verify function compare against every active secret instead of returning on the first match?",
        "Running every comparison keeps timing independent of which secret matched.",
        [
          "timingSafeEqual must be called an even number of times to stay constant time.",
          "Returning early would skip logging which secret matched for the rotation audit.",
          "GitHub requires the receiver to prove every active secret on each delivery.",
        ],
        "Checking each active secret with no early exit keeps verification time independent of which secret matched during a rotation.",
      ],
      [
        "Deliveries are retried and duplicated because processing takes about 15 seconds inline. What is the best change?",
        "Verify, enqueue the event keyed by delivery ID, return 202, and process in a worker.",
        [
          "Raise the server timeout to 30 seconds so the provider waits for processing to finish.",
          "Return 200 before verifying the signature, then verify and process asynchronously.",
          "Disable provider retries in its settings and rely on a nightly reconciliation job.",
        ],
        "Webhook handlers should verify, enqueue and respond quickly (GitHub expects a reply within 10 seconds), leaving slow work to an idempotent worker.",
      ],
    ],
  }),
  lesson({
    key: "replay-protection",
    title: "Replay protection with timestamps, nonces and idempotency",
    minutes: 36,
    summary:
      "Stop replayed webhooks and requests with signed timestamps, a Redis nonce cache sized to the tolerance window, and idempotency keys that make side effects safe under at-least-once delivery.",
    objectives: [
      "Size a timestamp tolerance window and nonce TTL correctly, including clock skew",
      "Implement replay checks with Redis SET NX EX in TypeScript",
      "Make webhook side effects idempotent under retries and out-of-order delivery",
    ],
    notes: `
## Why this matters in production
A valid signature proves who sent a message, not when. Anyone who captures one signed "invoice paid" or "grant credits" delivery (from a log, a proxy or a misrouted request) can send it again, and the signature still verifies. Providers also redeliver on their own, so even honest traffic arrives more than once. Replay defense and idempotency solve the two halves of the same problem.

## Timestamps, nonces and windows
- **Signed timestamp.** The timestamp must be inside the signed content; an unsigned timestamp header can simply be refreshed. Schemes such as Standard Webhooks sign \`id.timestamp.body\`.
- **Tolerance window.** Accept when the timestamp is within 300 seconds of the receiver's clock in either direction. Five minutes absorbs normal skew and queueing; a tighter window rejects honest retries, a looser one lengthens the replay window. Run NTP everywhere.
- **Nonce cache.** Inside the window, remember each delivery ID. A message stamped t stays acceptable until the receiver's clock reaches t + 300, and the earliest it can first arrive is t - 300, so a TTL of 600 seconds covers every case.
- **GitHub caveat.** GitHub signs only the body; \`X-GitHub-Delivery\` and the timestamp are not signed. A replayed GitHub body with a fresh delivery ID verifies, so GitHub handlers must dedupe on IDs inside the payload and make effects idempotent.

~~~text
        t - 300 s                  t (signed)                   t + 300 s
  -------[==========================|===========================]------->  receiver clock
         earliest first arrival                       last accepted arrival
         nonce key set here ------------ TTL 600 s ------------> key expires: no gap
~~~

~~~typescript
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Redis } from "ioredis";

const TOLERANCE_SECONDS = 300;
const DELIVERY_ID = /^[A-Za-z0-9_-]{1,64}$/; // bounded before it becomes a Redis key
export type Verdict = "accept" | "bad-signature" | "stale" | "replay";

export async function admitDelivery(
  redis: Redis,
  secret: Buffer,
  raw: Buffer,
  headers: { id: string; timestamp: string; signature: string },
  nowMs = Date.now(),
): Promise<Verdict> {
  const { id, timestamp, signature } = headers;
  if (!DELIVERY_ID.test(id)) return "bad-signature";
  // ID and timestamp are inside the signed content, so neither can be refreshed.
  const signed = Buffer.concat([Buffer.from(id + "." + timestamp + "."), raw]);
  const expected = createHmac("sha256", secret).update(signed).digest();
  const received = Buffer.from(signature, "base64");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return "bad-signature";
  }
  const sentAt = Number(timestamp);
  if (!Number.isInteger(sentAt) || Math.abs(nowMs / 1000 - sentAt) > TOLERANCE_SECONDS) {
    return "stale"; // outside the window in either direction
  }
  // NX: only the first delivery of this ID wins. EX 600 covers the whole window.
  const first = await redis.set("webhook:seen:" + id, "1", "EX", 2 * TOLERANCE_SECONDS, "NX");
  return first === "OK" ? "accept" : "replay";
}
~~~

## Idempotency for side effects
The Redis check drops replays cheaply, but it is not an exactly-once guarantee. If the process crashes after \`SET\` and before enqueueing, the provider's legitimate retry is rejected as a replay. Delete the key when enqueueing fails, answer 200 to true duplicates so providers stop retrying, and make the durable guarantee a database unique constraint on (provider, event ID) written in the same transaction as the side effect. Client-facing APIs use the same idea with an \`Idempotency-Key\` header that maps to the stored first response.

Delivery is at-least-once and unordered: \`subscription.updated\` can arrive before \`subscription.created\`. Compare a version or timestamp in the payload against stored state and ignore older events, or refetch current state from the provider's API.

| Mechanism | Stops | Misses | Cost |
| --- | --- | --- | --- |
| Signed timestamp window | Old captured messages | Replays inside the window | Clock sync |
| Nonce cache in Redis | Replays inside the window | Crashes between check and effect | One SET per delivery |
| Unique constraint on event ID | Duplicate side effects | Out-of-order updates | One index row per event |
| Version check on state | Stale updates applied late | Exact duplicates | Version field in payload |

## Production failure modes
- **Stale spikes.** Symptom: many \`stale\` verdicts from one region. Root cause: clock drift, not attack. Detection: compare against NTP offset metrics. Fix: fix time sync before widening the window.
- **Lost events after a crash.** Symptom: a paid invoice never marked paid. Root cause: the nonce key was set but the job never enqueued. Fix: delete the key on enqueue failure and rely on the unique constraint.
- **Replays through GitHub.** Symptom: one push processed twice with different delivery IDs. Root cause: the delivery ID is unsigned. Fix: dedupe on payload-intrinsic IDs.
- **Silent replays.** Symptom: none until an audit. Fix: count verdicts, alert on \`replay\` from new source IPs.

## Using the resource
The video defines replay attacks for the Security+ exam with network examples. Map each example to a control above and decide which ones a timestamp window alone would miss.

## Interview drill
"A partner's 'credits granted' webhook was replayed 40 times within two minutes, and every copy verified. What failed, and what do you change?"

**Strong answer.** The signature proves origin, not freshness. Within two minutes a 300-second window accepts every copy, so a nonce cache on the signed delivery ID is needed, plus a unique constraint on the grant's event ID in the same transaction as the credit insert. Then alert on replay verdicts and investigate where the signed body leaked.

**Weak answer.** "Shrink the window to 10 seconds." That breaks honest retries and still admits replays inside 10 seconds.

## Lab
Drive \`admitDelivery\` with a fake clock against a real Redis. Pass criterion: a fresh delivery is accepted, the same delivery a second later returns \`replay\`, a delivery stamped 301 seconds in the past or future returns \`stale\`, and an altered timestamp returns \`bad-signature\`.
`,
    quiz: [
      [
        "With a 300-second tolerance in both directions, what is the shortest nonce TTL that never lets a replay through after the key expires?",
        "600 seconds, since first arrival can be at t - 300 and acceptance lasts until t + 300.",
        [
          "300 seconds, since any message older than the tolerance is already rejected as stale.",
          "150 seconds, since a replay must arrive within half of the window to pass the check.",
          "900 seconds, since the provider's retry schedule adds a third 300-second period.",
        ],
        "A message stamped t is acceptable until the receiver's clock reaches t + 300 and can first arrive as early as t - 300, so a 600-second nonce TTL covers the whole window.",
      ],
      [
        "Why must the timestamp be part of the signed content?",
        "An unsigned timestamp header can be replaced with a fresh value on a replayed message.",
        [
          "Providers reject receivers that read timestamps from headers outside of the signature.",
          "HMAC needs a changing input each time, or it outputs the same tag for every single body.",
          "Redis requires the timestamp inside the key so that SET NX can compare the values.",
        ],
        "A timestamp only limits replays if it is covered by the signature; otherwise an attacker refreshes it on a captured message.",
      ],
      [
        "A GitHub push event was processed twice with two different X-GitHub-Delivery values, and both signatures verified. What explains this?",
        "GitHub signs only the body, so a replayed body with a new unsigned delivery ID still verifies.",
        [
          "GitHub signs the delivery ID with a separate per-delivery key that the receiver never checks.",
          "The two deliveries were signed with the old and new secrets during a rotation overlap window.",
          "X-GitHub-Delivery is derived from the body hash, so identical bodies always share one ID value.",
        ],
        "GitHub's signature covers only the request body; the delivery ID header is unsigned, so dedupe must use IDs inside the payload and idempotent side effects.",
      ],
      [
        "The worker crashed after the Redis SET NX succeeded but before the job was enqueued. What happens to the provider's retry, and what is the fix?",
        "It is rejected as a replay; delete the key when enqueueing fails and rely on a database unique constraint.",
        [
          "It is accepted, because SET NX keys are dropped when the client connection that wrote them closes.",
          "It is rejected as stale, so the fix is to widen the tolerance window to cover crash recovery time.",
          "It is accepted, because the retry carries a new timestamp, which produces a different signature.",
        ],
        "A nonce cache alone is not exactly-once: if a crash happens between SET and enqueue, the retry looks like a replay, so delete the key on failure and enforce uniqueness in the database transaction.",
      ],
      [
        "Many deliveries from one region start returning stale while others are fine. What should you check first?",
        "Clock drift on the receiving hosts in that region, using NTP offset metrics.",
        [
          "A replay attack from that region, so block its IP ranges at the load balancer.",
          "An expired webhook secret for that region, so rotate the secret immediately.",
          "Redis eviction in that region, so raise maxmemory before the cache fills up.",
        ],
        "A burst of stale verdicts from one region usually means clock drift rather than an attack, so check time synchronization before widening the tolerance window.",
      ],
    ],
  }),
];
