import { lesson } from "./material.ts";

export const identity = [
  lesson({
    key: "oauth-oidc",
    title: "OAuth 2.x and OpenID Connect: delegation versus authentication",
    minutes: 93,
    summary:
      "Separate OAuth delegation from OpenID Connect authentication, run the authorization code flow correctly, and validate issuer, audience, type and scope on every token your API accepts.",
    objectives: [
      "Name the four OAuth roles and the purpose and audience of ID, access and refresh tokens",
      "Explain what the OAuth 2.1 draft removes or tightens compared with classic OAuth 2.0",
      "Implement resource-server token validation with issuer, audience, algorithm and scope checks",
    ],
    notes: `
## Why this matters in production
OAuth answers "may this client call this API on the user's behalf?" OpenID Connect (OIDC) adds "who is the user, and when did they authenticate?" Mixing the two causes real incidents: an API that accepts an ID token as a bearer credential, a login that trusts an access token minted for another app, or an API that accepts any token from the shared identity provider regardless of audience.

## Roles and tokens
The four roles are the **resource owner** (the user who grants access), the **client** (web app, SPA, mobile app or CLI), the **authorization server (AS)**, which authenticates the user and issues tokens, and the **resource server (RS)**, the API that accepts access tokens.

| Token | Audience | Purpose | Typical lifetime |
| --- | --- | --- | --- |
| ID token (OIDC, always a JWT) | The client (aud = client_id) | Proves who authenticated, when and how | Minutes; used once at login |
| Access token | The API (aud = API identifier) | Authorizes calls within granted scopes | 5 to 60 minutes |
| Refresh token | The AS only | Obtains new access tokens | Hours to weeks; rotated or sender-constrained |

**Scopes versus claims.** Scopes are permissions the client requests and the user consents to, such as invoices:read. Claims are statements about the subject, such as sub, email or tenant_id. A scope never authorizes a specific object: invoices:read does not mean "any invoice in the database" (lesson 13).

## The authorization code flow
~~~text
 browser          client (app backend)        authorization server        API (RS)
    | 1 GET /login  |                                  |                      |
    |-------------->| create state, nonce, PKCE pair   |                      |
    |<-- 302 to /authorize?response_type=code&client_id&redirect_uri         |
    |      &scope=openid invoices:read&state&nonce&code_challenge(S256)       |
    |------------------------------------------------->| 2 user signs in,     |
    |                                                  |   consents           |
    |<-- 302 to redirect_uri?code=...&state=... -------|                      |
    |-------------->| 3 check state matches session    |                      |
    |               |-- POST /token code + code_verifier + client auth ------>|
    |               |<-- id_token, access_token, refresh_token ---------------|
    |               | 4 validate ID token: iss, aud, exp, nonce, signature    |
    |               |-- 5 Authorization: Bearer access_token ---------------->|
    |               |                                  |  validate iss, aud,  |
    |               |                                  |  exp, typ, scope     |
~~~

The code travels through the browser, so treat it as exposed; tokens travel only on the back channel.

## OAuth 2.1 consolidation
The OAuth 2.1 draft folds a decade of security guidance into the core specification, and RFC 9700 (OAuth 2.0 Security Best Current Practice, January 2025) applies the same rules to 2.0 deployments:

- PKCE for the authorization code flow: required for public clients and recommended for all, so in practice use it everywhere (lesson 8).
- The implicit grant and the resource owner password credentials grant are removed.
- Redirect URIs are compared by exact string match (native apps may vary the loopback port).
- Bearer tokens must not be sent in URL query strings, where logs and referrers capture them.
- Refresh tokens for public clients must be sender-constrained or rotated on every use.

## Validating tokens at the resource server
The API validates every access token itself rather than trusting a gateway header.

~~~typescript
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { config } from "./config.ts";

// JWKS keys are fetched from the issuer and cached; the location comes from config.
const jwks = createRemoteJWKSet(new URL(config.oidc.jwksUri));

interface AccessClaims extends JWTPayload {
  scope?: string;
  tenant_id?: string;
}

export async function verifyAccessToken(
  token: string,
  requiredScope: string,
): Promise<AccessClaims> {
  const { payload } = await jwtVerify<AccessClaims>(token, jwks, {
    issuer: config.oidc.issuer, // exact match: tokens from other issuers fail
    audience: config.oidc.apiAudience, // this API, never the client_id
    algorithms: ["RS256", "ES256"], // allowlist: no "none", no HMAC with a public key
    typ: "at+jwt", // RFC 9068 access tokens; rejects ID tokens used as bearers
    clockTolerance: 30, // seconds of skew
    requiredClaims: ["exp", "sub"],
  });
  const scopes = (payload.scope ?? "").split(" ");
  if (!scopes.includes(requiredScope)) {
    throw new Error("insufficient_scope"); // map to 403 with WWW-Authenticate
  }
  return payload;
}
~~~

The typ check works only if your AS issues RFC 9068 access tokens; otherwise the audience check is what separates access tokens from ID tokens. The client validates ID tokens separately: issuer, aud containing its client_id, exp, the nonce it stored, and azp when several audiences are present.

| Grant or pattern | Use for | Avoid because |
| --- | --- | --- |
| Authorization code + PKCE | Every app with a user | Nothing; this is the default |
| Client credentials | Service-to-service, no user | Cannot represent a user's consent |
| Device authorization grant | TVs, CLIs without a browser | Phishable if users approve unknown codes |
| Implicit or password grant | Nothing new | Removed in OAuth 2.1; tokens in URLs or raw passwords |

## Production failure modes
- **Missing audience check:** a token issued for the reporting API works against the billing API. Fix: require the API's own identifier in aud.
- **Token substitution at login:** an app logs users in by calling a userinfo-style API with any access token, so a token obtained by another app logs in as its victim. Fix: authenticate with a validated ID token whose aud is your client_id.
- **Loose redirect matching:** prefix or wildcard redirect URIs let an attacker receive codes on a lookalike path. Fix: exact comparison.
- **Scope as object authorization:** invoices:read lets any user read any invoice. Fix: object-level checks in the domain layer.

## Using the resource
The video explains OAuth 2.0 and OIDC in plain language. Map every term it uses onto the roles and tokens above, and redraw its flow with state, nonce and PKCE added.

## Interview drill
"Design authentication for a new React SPA and its API. Where do tokens live, and what does the API validate?"

**Strong answer.** Use the authorization code flow with PKCE, ideally through a backend-for-frontend that holds tokens server-side and gives the browser an HttpOnly, Secure, SameSite session cookie, so XSS cannot read tokens. The API validates signature with an algorithm allowlist, issuer, audience, expiry and scope on every request, then applies object-level authorization. Refresh tokens are rotated with reuse detection.

**Weak answer.** Use the implicit flow and store the ID token in localStorage, sending it to the API. That uses a removed grant, exposes tokens to XSS, and sends a token whose audience is the client to an API.

## Lab
Register a test client in a local identity provider such as a Keycloak container. Run the code flow, decode the ID and access tokens and list iss, aud, exp and scope. Pass criterion: your resource-server function rejects the ID token, a token with a wrong audience and an expired token, and accepts the correct access token.
`,
    quiz: [
      [
        "An API accepts any valid JWT signed by the company identity provider, and a token issued for a different internal API works against it. Which check is missing?",
        "Audience validation: the API must require its own identifier in the aud claim.",
        [
          "Issuer validation, since tokens for another API always carry a different iss value from the same provider.",
          "Signature validation, since tokens for another API are signed with that API's own private signing key.",
          "Expiry validation, since tokens minted for other APIs have longer lifetimes than this API allows.",
        ],
        "A resource server must require its own identifier in the aud claim; otherwise any token from the shared issuer, including one minted for another API, is accepted.",
      ],
      [
        "What is an OpenID Connect ID token for?",
        "Telling the client who authenticated and when; it is addressed to the client, not to APIs.",
        [
          "Calling the resource server on the user's behalf, since it carries the user's identity claims.",
          "Obtaining new access tokens at the token endpoint after the current access token has expired.",
          "Proving to downstream services that the client holds the scopes the user granted at consent.",
        ],
        "The ID token is a JWT whose audience is the client; it proves who authenticated and when, and it should never be sent to an API as a bearer credential.",
      ],
      [
        "Which change does the OAuth 2.1 draft make relative to classic OAuth 2.0?",
        "It removes the implicit and password grants and requires exact redirect URI matching.",
        [
          "It removes the authorization code grant and replaces it with the device authorization grant.",
          "It requires every access token to be a JWT so that resource servers can validate them offline.",
          "It allows wildcard redirect URIs as long as the client also uses PKCE with the S256 method.",
        ],
        "The OAuth 2.1 draft removes the implicit and resource owner password grants, requires exact redirect URI matching and PKCE for the code flow, and forbids bearer tokens in query strings.",
      ],
      [
        "A token carries scope invoices:read, and its user requests invoice 42, which belongs to another tenant. What should the API do?",
        "Deny: the scope allows reading invoices in general, and object access still needs a tenant check.",
        [
          "Allow: the scope was consented by the user, so it authorizes reading any invoice that the API stores.",
          "Allow only if the token's iat is recent, since a fresh token proves the user still holds access rights.",
          "Deny only if the token lacks the openid scope, since that scope carries the tenant membership claims.",
        ],
        "Scopes are coarse permissions consented by the user; they never authorize a specific object, so object-level and tenant checks are still required.",
      ],
      [
        "For a browser SPA calling its own API, why do many teams prefer a backend-for-frontend over keeping tokens in the browser?",
        "Tokens stay server-side behind an HttpOnly session cookie, so XSS cannot read and exfiltrate them.",
        [
          "A backend-for-frontend removes the need for PKCE, since confidential clients are immune to code interception.",
          "Browsers block third-party JWT signatures, so an SPA cannot validate ID tokens without a server component.",
          "A backend-for-frontend lets the SPA use the implicit grant safely, because tokens pass through a proxy first.",
        ],
        "A backend-for-frontend keeps OAuth tokens on the server and gives the browser only an HttpOnly session cookie, so script injected by XSS cannot read the tokens.",
      ],
    ],
  }),
  lesson({
    key: "pkce",
    title: "PKCE and the authorization code flow",
    minutes: 40,
    summary:
      "Generate and verify PKCE values correctly with node:crypto, explain the attacks PKCE, state and nonce each stop, and use PKCE for confidential clients as well as public ones.",
    objectives: [
      "Generate a compliant code_verifier and S256 code_challenge in TypeScript",
      "Distinguish the roles of PKCE, state and nonce in one login flow",
      "Explain why confidential clients still need PKCE against code injection",
    ],
    notes: `
## Why this matters in production
An authorization code passes through the browser, the operating system and sometimes logs and referrers. Without PKCE, anyone who obtains a code within its short lifetime may be able to redeem it, or inject it into another user's session. PKCE (RFC 7636) binds the code to the client instance that started the flow, at the cost of one hash.

## How PKCE works
1. The client generates a **code_verifier**: a high-entropy string of 43 to 128 characters from the unreserved set (A-Z, a-z, 0-9, hyphen, period, underscore, tilde). Base64url-encoding 32 random bytes gives exactly 43 characters, because 256 bits divided by 6 bits per character is 42.7, rounded up, with no padding.
2. It derives the **code_challenge** = BASE64URL(SHA-256(ASCII(code_verifier))), another 43 characters, and sends it with code_challenge_method=S256 in the authorization request.
3. The AS stores the challenge with the issued code.
4. At the token endpoint the client sends the verifier. The AS recomputes the hash and compares. A mismatch returns invalid_grant.

The plain method (challenge equals verifier) exists only for clients that cannot hash. Refuse it.

~~~text
 client                                   authorization server
   | verifier = random(32 bytes)                 |
   | challenge = b64url(sha256(verifier))        |
   |-- /authorize ... code_challenge, S256 ----->|  store {code -> challenge}
   |<-- redirect_uri ? code -------- (exposed) --|
   |-- /token code + verifier ------------------>|  b64url(sha256(verifier)) == challenge ?
   |<-- tokens, or 400 invalid_grant ------------|  code is single use, short lived
~~~

## PKCE, state and nonce do different jobs
| Value | Binds | Checked by | Attack stopped |
| --- | --- | --- | --- |
| state | The authorization response to the browser session that started it | Client, on the callback | Login CSRF and response injection |
| nonce | The ID token to the client session | Client, inside the validated ID token | ID token replay or injection |
| PKCE verifier | The code to the client instance that requested it | AS, at the token endpoint | Code interception and code injection |

RFC 9700 lets clients rely on PKCE for CSRF protection once they know the AS enforces PKCE, but state remains useful for carrying application state and costs nothing.

## Confidential clients need PKCE too
A client secret proves which client is redeeming a code. It does not prove which flow the code belongs to. In a code injection attack, the attacker steals a victim's code and pastes it into their own callback at the legitimate client. The legitimate client redeems it with its own secret and logs the attacker in as the victim. With PKCE, the attacker's session holds a different verifier, the hash does not match the victim's challenge, and the redemption fails.

## Generating and verifying in TypeScript
~~~typescript
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config.ts";

const VERIFIER_SHAPE = /^[A-Za-z0-9._~-]{43,128}$/;

export function s256(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

// Client side. Store verifier, state and nonce in the server-side session only.
export function startLogin(session: Map<string, string>): string {
  const verifier = randomBytes(32).toString("base64url"); // 43 chars, 256 bits
  const state = randomBytes(16).toString("base64url");
  const nonce = randomBytes(16).toString("base64url");
  session.set("pkce_verifier", verifier);
  session.set("oauth_state", state);
  session.set("oidc_nonce", nonce);
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: "openid invoices:read",
    state,
    nonce,
    code_challenge: s256(verifier),
    code_challenge_method: "S256",
  });
  return config.authorizeEndpoint + "?" + params.toString();
}

// Authorization server side, at the token endpoint.
export function verifyPkce(
  stored: { challenge: string | null; method: string | null },
  verifier: string | undefined,
): boolean {
  // Downgrade guard: no challenge stored means a verifier must not be accepted.
  if (stored.challenge === null || verifier === undefined) return false;
  if (stored.method !== "S256" || !VERIFIER_SHAPE.test(verifier)) return false;
  const a = Buffer.from(s256(verifier));
  const b = Buffer.from(stored.challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}
~~~

The challenge is public, so a constant-time comparison is not strictly required here. It costs nothing and keeps one comparison habit across the codebase.

## Production failure modes
- **Predictable verifier:** verifiers built with Math.random or a timestamp. Detection: code review or a lint rule. Fix: randomBytes from node:crypto or the Web Crypto API.
- **PKCE downgrade:** the AS accepts a token request with a verifier although the authorization request carried no challenge, so a code obtained without PKCE can be injected into a victim's flow. Fix: reject verifiers when no challenge was stored, and require PKCE per client registration.
- **Static or unbound state:** the same state value for every login, or one not tied to the session. Detection: identical state values in callback logs. Fix: a fresh random state per flow, compared against the session.
- **Verifier in localStorage:** an SPA keeps the verifier where injected script can read it. Fix: keep the flow in a backend-for-frontend, or in memory for the few seconds it lives.

## Using the resource
The video explains PKCE step by step. As it walks through the flow, label each value it shows as verifier, challenge, state or nonce, and note who generates and who checks it. Then compare its explanation of the threat with the code injection scenario above.

## Interview drill
"Our web app is a confidential client with a client secret. A colleague says PKCE is only for mobile apps. Do you agree?"

**Strong answer.** No. The secret authenticates the client but does not bind the code to the flow, so code injection still works against a confidential client. PKCE closes it, and RFC 9700 and the OAuth 2.1 draft expect PKCE for all clients. It also protects against codes leaking through logs or referrers, and it is one hash per login.

**Weak answer.** Agree, because confidential clients keep their secret on the server. This ignores that the attacker uses the legitimate client to redeem the stolen code.

## Lab
Implement startLogin and verifyPkce above, then write tests. Pass criterion: a correct verifier passes; a wrong verifier, a 42-character verifier, the plain method and a verifier sent when no challenge was stored all fail.
`,
    quiz: [
      [
        "How many base64url characters does a verifier made from 32 random bytes have, and does it meet RFC 7636?",
        "43 characters, which is exactly the minimum length allowed.",
        [
          "32 characters, below the 43-character minimum, so it needs padding.",
          "44 characters including one padding sign, inside the allowed range.",
          "64 characters, since base64url doubles the byte count of its input.",
        ],
        "Base64url-encoding 32 random bytes yields 43 characters without padding, since 256 bits at 6 bits per character rounds up to 43, the minimum verifier length.",
      ],
      [
        "With the S256 method, what does the authorization server compare at the token endpoint?",
        "BASE64URL(SHA-256(code_verifier)) against the code_challenge stored with the code.",
        [
          "SHA-256 of the code_challenge against a code_verifier saved in the client's registration.",
          "The code_verifier against the client secret, to prove that the client is a confidential one.",
          "An HMAC of the code keyed with the code_verifier against the state value from the redirect.",
        ],
        "With S256 the authorization server hashes the presented code_verifier with SHA-256, base64url-encodes it and compares the result with the code_challenge stored for that code.",
      ],
      [
        "A confidential client with a secret skips PKCE. An attacker injects a victim's stolen code into their own callback at that client. Why does the secret not help?",
        "The real client redeems the code with its own secret; only PKCE ties a code to the flow that began it.",
        [
          "Client secrets are checked only for refresh token grants, never during the authorization code exchange.",
          "The attacker also learns the client secret from the redirect, since it travels inside the code parameter.",
          "The client secret is valid only for the client credentials grant, which does not involve any user codes.",
        ],
        "In code injection the legitimate client redeems the stolen code with its own secret, so only PKCE, which binds the code to the verifier of the flow that started it, stops the attack.",
      ],
      [
        "Which value protects against an ID token being replayed into a different client session?",
        "The nonce, which the client stores and then requires inside the ID token.",
        [
          "The state, which the authorization server copies into the access token claims.",
          "The code_challenge, which the client checks against the ID token's signature.",
          "The redirect URI, which the ID token includes as the value of its audience claim.",
        ],
        "The nonce binds the ID token to the client session that requested it; the client checks that the validated ID token carries the nonce it stored.",
      ],
      [
        "An authorization server accepts a code_verifier even when the authorization request had no code_challenge. What is the risk?",
        "A downgrade: a code issued without a challenge can be injected into a victim's flow and still redeem.",
        [
          "Replay: the verifier becomes reusable across sessions, so one leaked verifier unlocks every later code.",
          "Exposure: the server then logs the verifier in plain text, revealing the client secret derived from it.",
          "Denial of service: hashing verifiers without a stored challenge exhausts the token endpoint's CPU.",
        ],
        "To prevent PKCE downgrade, an authorization server must reject a token request that carries a code_verifier when no code_challenge was stored for that code.",
      ],
    ],
  }),
  lesson({
    key: "pkce-qa",
    title: "Q&A workshop: what PKCE actually protects",
    minutes: 40,
    summary:
      "Model the code interception attack on public clients, explain why an attacker cannot derive the verifier, and state precisely which threats PKCE leaves to other controls.",
    objectives: [
      "Describe the custom URI scheme hijack against a native app step by step",
      "Explain the cryptographic reason an intercepted code is useless without the verifier",
      "List threats PKCE does not address and the control that does",
    ],
    notes: `
## Why this matters in production
PKCE is often described as "security for mobile apps", which leads teams to overestimate it. It solves one specific problem: a stolen authorization code. It does nothing for stolen tokens, script running in your origin or a user typing credentials into a phishing page. Knowing that boundary is a frequent interview probe and a common source of false confidence.

## The attack PKCE was designed for
On mobile platforms, an app registers a custom URI scheme (for example the reverse-domain scheme com.example.app) to receive the OAuth redirect. Nothing stops a second app from registering the same scheme. When the AS redirects, the operating system may deliver the code to the malicious app.

~~~text
 legit app --(1) open system browser: /authorize ... code_challenge --> AS
                                                                        |
                                (2) user signs in, AS redirects to      |
                                    custom scheme with ?code=...        v
 operating system  <---------------------------------------------- redirect
      |                       \\
      | (3a) delivered to      \\ (3b) delivered to malicious app that
      v      legit app          v      registered the same scheme
 legit app: POST /token         malicious app: POST /token code, no verifier
   code + verifier -> tokens      -> 400 invalid_grant
~~~

Native apps are public clients: any secret compiled into the binary can be extracted, so client authentication does not stop the malicious app. Before PKCE, step 3b would succeed.

## Why the attacker cannot compute the verifier
The verifier never leaves the legitimate app until it is sent over TLS to the token endpoint. The attacker may see the code and, if it can observe the authorization request, the challenge. Deriving the verifier from the challenge means inverting SHA-256, which is preimage resistant. Guessing is hopeless too: a 32-byte random verifier has 2^256 possible values. The code itself is short-lived (minutes) and single use, so the window is small even before PKCE.

This is also why the plain method is weak: with plain, the challenge is the verifier, so anyone who sees the authorization request learns it.

## Reproducing the defense in a lab
Against your own local authorization server (for example a test realm in a Keycloak container), a captured code fails without the matching verifier.

~~~bash
#!/usr/bin/env bash
# Lab only: run against your own local identity provider, never a third party.
set -euo pipefail
: "\${TOKEN_ENDPOINT:?set from your dev IdP configuration}"
: "\${CLIENT_ID:?}" "\${REDIRECT_URI:?}"
CODE="$1" # code captured from the redirect during the lab

redeem() { # $1 = verifier, or empty to omit it
  local args=(-d grant_type=authorization_code -d client_id="$CLIENT_ID"
    -d redirect_uri="$REDIRECT_URI" -d code="$CODE")
  if [[ -n "$1" ]]; then args+=(-d code_verifier="$1"); fi
  curl -sS -o /tmp/pkce-resp.json -w '%{http_code}' -X POST "$TOKEN_ENDPOINT" "\${args[@]}"
}

# A fresh random verifier: what an attacker would have to guess.
WRONG="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"

status="$(redeem "$WRONG")"
echo "wrong verifier: HTTP $status $(jq -r '.error' /tmp/pkce-resp.json)" # expect 400 invalid_grant

status="$(redeem "")"
echo "no verifier:    HTTP $status $(jq -r '.error' /tmp/pkce-resp.json)" # expect 400 invalid_grant
~~~

Some servers also invalidate a code after a failed redemption. Check what yours does and record it in the lab notes.

## What PKCE does not protect
| Threat | Does PKCE help? | Control that does |
| --- | --- | --- |
| Code intercepted by another app | Yes | PKCE, plus claimed HTTPS redirects (app links, universal links) |
| Access or refresh token stolen after issuance | No | Short lifetimes, rotation, sender-constrained tokens (DPoP, mTLS) |
| XSS in the SPA | No | Output encoding, strict CSP, a backend-for-frontend holding tokens |
| Real-time phishing of the login | No | Phishing-resistant authenticators (passkeys bound to the origin) |
| Malicious app registered as its own client | No | Consent screens, publisher verification, admin consent policies |
| Mix-up between authorization servers | No | The iss response parameter (RFC 9207) and per-AS redirect URIs |

XSS deserves a precise explanation: injected script runs in your origin, so it can start its own flow with its own verifier, or read tokens from memory and storage. PKCE protects the code in transit, not the origin.

RFC 8252 (OAuth for native apps) says to use the system browser rather than embedded web views, and prefers claimed HTTPS redirects where the platform supports them, because the operating system verifies that the app owns the domain.

## Production failure modes
- **"We use PKCE, so XSS is fine":** a review approves tokens in localStorage. Fix: treat XSS as full account compromise and keep tokens out of script reach.
- **Embedded web view login:** the app renders the AS page inside its own view and can read the user's password. Detection: mobile code review. Fix: system browser or platform authentication sessions only.
- **Long-lived refresh tokens without rotation:** a token copied from a backup works for months. Fix: rotation with reuse detection (lesson 10) or sender-constrained tokens.
- **Plain method allowed:** the AS accepts plain, so a logged authorization request reveals the verifier. Fix: S256 only.

## Using the resource
The accepted answer on Information Security Stack Exchange explains what PKCE protects. Read it with the table above open and check which rows it covers. If it describes the interception scenario, map each actor to the diagram.

## Interview drill
"A pen test report says your SPA is vulnerable to token theft via XSS. The developer replies that the app uses authorization code with PKCE. How do you respond?"

**Strong answer.** PKCE prevents a stolen code from being redeemed, but XSS runs as the app in its own origin. Script can read tokens wherever JavaScript can reach them, or start a new flow with its own verifier. Fix the XSS, add a strict CSP, and move tokens behind a backend-for-frontend with an HttpOnly session cookie so script never holds them.

**Weak answer.** PKCE makes the tokens safe, so the finding is a false positive. This confuses protecting the code exchange with protecting the origin.

## Lab
Run the script above against a local IdP with a captured code. Pass criterion: both attempts return 400 with invalid_grant, and a third run with the real verifier before the code expires either returns 200 or, if your server invalidates codes after a failed attempt, returns invalid_grant, and you can explain which behavior your server has.
`,
    quiz: [
      [
        "On mobile, a malicious app registers the same custom URI scheme and receives the code. Why can it not redeem the code when PKCE is used?",
        "It lacks the code_verifier, which never left the real app, and the challenge cannot be inverted.",
        [
          "The token endpoint checks the app's signing certificate and rejects codes sent from a different app.",
          "The code is encrypted with the legitimate app's public key, so the malicious app cannot read it at all.",
          "The authorization server binds the code to the device IP address, which differs for each installed app.",
        ],
        "In the interception attack the malicious app gets the code but not the code_verifier, which stays inside the legitimate app and cannot be derived from the SHA-256 challenge.",
      ],
      [
        "Why can an attacker who saw the code_challenge in the authorization request still not compute the verifier?",
        "SHA-256 is preimage resistant, and a 32-byte random verifier has 2^256 possible values.",
        [
          "The challenge is encrypted with the server's key, so only the authorization server can open it.",
          "The verifier is derived from the client secret, which the attacker never sees in the request.",
          "The challenge changes every second, so any captured value is stale before it can be tried.",
        ],
        "Recovering the verifier would require inverting SHA-256 or guessing among 2^256 values for a 32-byte random verifier, so the challenge is safe to expose with S256.",
      ],
      [
        "An SPA uses the authorization code flow with PKCE but has an XSS bug. What does PKCE do about it?",
        "Nothing: injected script runs in the app's origin and can start its own flow or read tokens.",
        [
          "It blocks the attack, because injected script cannot read a verifier kept in sessionStorage.",
          "It limits the damage to one token, since each verifier is valid for a single refresh only.",
          "It forces a new login, because the server detects a challenge that was computed by a script.",
        ],
        "PKCE protects the code exchange, not the origin; script injected through XSS runs as the app, so it can read reachable tokens or run its own flow with its own verifier.",
      ],
      [
        "Which control addresses real-time phishing of the user's login, which PKCE cannot stop?",
        "Phishing-resistant authenticators, such as passkeys bound to the real origin.",
        [
          "A longer code_verifier of 128 characters, which raises the cost of relaying a login session.",
          "Switching code_challenge_method to plain, so the server can compare the verifier directly.",
          "Rotating the client secret daily, so phishing kits cannot reuse it when they redeem codes.",
        ],
        "PKCE does not stop a user from authenticating on a phishing proxy; phishing-resistant authenticators such as passkeys bound to the legitimate origin do.",
      ],
      [
        "Besides PKCE, what does RFC 8252 recommend for native app logins to reduce code interception?",
        "The system browser, with claimed HTTPS redirects where the platform supports them.",
        [
          "Embedded web views, so that the app reads the redirect directly without using any external browser.",
          "Client secrets compiled into the app binary, so that the token endpoint can authenticate each app.",
          "Implicit grant redirects, so that tokens arrive directly and no authorization code exists to steal.",
        ],
        "RFC 8252 says native apps should use the system browser rather than embedded web views and prefers claimed HTTPS redirects, which the operating system ties to the app that owns the domain.",
      ],
    ],
  }),
  lesson({
    key: "sessions-tokens",
    title: "Sessions, short-lived JWTs and opaque tokens",
    minutes: 37,
    summary:
      "Choose between opaque sessions and JWTs with revocation in mind, avoid the classic JWT validation bugs, set hardened cookies, and implement refresh token rotation with reuse detection.",
    objectives: [
      "Compare opaque session IDs and self-contained JWTs on revocation, latency and exposure",
      "Identify JWT validation pitfalls including algorithm confusion and kid injection",
      "Implement refresh token rotation that revokes a token family on reuse",
    ],
    notes: `
## Why this matters in production
Session design decides how fast you can cut off a stolen credential. Deleting one opaque session row logs the attacker out; a 24-hour JWT keeps working until expiry unless you built a revocation path. Most JWT incidents are validation bugs, not cryptographic breaks.

## Opaque sessions versus JWTs
- **Opaque session ID:** a random value of at least 128 bits, looked up in a server store (Redis, PostgreSQL) on every request. Revocation is a delete. The cost is one store read per request.
- **Self-contained JWT:** signed claims verified with a key and no lookup. Fast and easy to share across services, but revocation needs extra machinery: short lifetimes (5 to 15 minutes), a jti denylist, or a per-user token version checked against a cache.

| Design | Revocation | Per-request cost | Main risk |
| --- | --- | --- | --- |
| Opaque session in a store | Immediate | One store lookup | Store outage blocks all requests |
| JWT, 24-hour lifetime | None until expiry | Signature check only | Stolen token usable for a day |
| JWT, 10 minutes + rotated refresh token | Within 10 minutes | Signature check, refresh every 10 minutes | Refresh token theft, handled by reuse detection |
| JWT + jti denylist | Immediate | Signature check plus cache lookup | Back to stateful, with JWT complexity |

## JWT validation pitfalls
- **alg none:** a library that honors the header accepts unsigned tokens. Always pass an algorithm allowlist.
- **Algorithm confusion:** a verifier configured with an RSA public key that trusts the header's alg will accept an HS256 token whose MAC was computed with the public key as the secret. The public key is public, so anyone can forge.
- **Missing claim checks:** no aud, iss or exp validation means tokens for other services, other issuers or last year still pass.
- **kid injection:** the kid header selects a key; if it is used in a file path or SQL query, it becomes path traversal or injection. Look kid up in a fixed JWKS map only. Ignore jku and x5u headers that point to attacker-hosted keys.
- **Long lifetimes and localStorage:** a week-long token in localStorage is readable by any XSS.

## Cookie attributes
For browser sessions set: HttpOnly (script cannot read it), Secure (sent only over HTTPS), SameSite=Lax or Strict (not sent on most cross-site requests), and the __Host- prefix. A __Host- cookie must be Secure, have Path=/ and have no Domain attribute, so a sibling subdomain cannot set or overwrite it. A typical header value is __Host-sid=<random>; Path=/; Secure; HttpOnly; SameSite=Lax.

## Refresh token rotation with reuse detection
Every refresh returns a new refresh token and marks the old one used. If a used token is presented again, either the client or an attacker holds a copy, and you cannot tell which. Revoke the whole family.

~~~text
 t0  login        -> RT1 (family F)
 t1  client uses RT1 -> RT2, RT1 marked used
 t2  attacker replays stolen RT1 -> used! -> revoke family F (RT2 dies too)
 t3  client uses RT2 -> invalid -> user signs in again; alert raised
~~~

~~~typescript
import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type Row = { id: string; family_id: string; user_id: string; used_at: Date | null;
  revoked_at: Date | null; expires_at: Date };

export async function rotateRefreshToken(db: Pool, presented: string) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // Only hashes are stored, so a database leak does not leak usable tokens.
    const { rows } = await client.query<Row>(
      "SELECT id, family_id, user_id, used_at, revoked_at, expires_at" +
        " FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE",
      [sha256(presented)],
    );
    const row = rows[0];
    if (!row || row.revoked_at || row.expires_at.getTime() < Date.now()) {
      await client.query("ROLLBACK");
      return { ok: false as const, reason: "invalid" };
    }
    if (row.used_at) {
      // Reuse means a copy exists elsewhere: kill every token in the family.
      await client.query("UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1",
        [row.family_id]);
      await client.query("COMMIT");
      return { ok: false as const, reason: "reuse_detected", userId: row.user_id };
    }
    await client.query("UPDATE refresh_tokens SET used_at = now() WHERE id = $1", [row.id]);
    const next = randomBytes(32).toString("base64url");
    await client.query(
      "INSERT INTO refresh_tokens (token_hash, family_id, user_id, expires_at)" +
        " VALUES ($1, $2, $3, now() + interval '30 days')",
      [sha256(next), row.family_id, row.user_id],
    );
    await client.query("COMMIT");
    return { ok: true as const, refreshToken: next, userId: row.user_id };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
~~~

The FOR UPDATE lock serializes two concurrent refreshes of the same token. Some teams allow a grace period of a few seconds for a legitimate client that retried after a lost response; keep it short and log it.

**Sender-constrained tokens** go further. DPoP (RFC 9449) binds a token to a client key pair, and each request carries a signed proof, so a stolen token alone is useless. Mutual TLS binding (RFC 8705) does the same with a client certificate.

## Production failure modes
- **Forged admin tokens:** attackers mint tokens with arbitrary claims through algorithm confusion or alg none. Detection: unexpected alg values in logs. Fix: an algorithm allowlist per key.
- **No logout:** "log out everywhere" does nothing for 24 hours. Fix: short access tokens with refresh revocation, or opaque sessions.
- **Cookie tossing:** a compromised subdomain sets a session cookie for the parent domain. Fix: the __Host- prefix.
- **Silent refresh theft:** a stolen refresh token works for months. Fix: rotation with reuse detection and alerts on reuse_detected.

## Using the resource
The video compares sessions and JWTs. Add the revocation and per-request costs of each option it lists to the table above, and check its JWT example against the pitfall list.

## Interview drill
"Security wants instant revocation; the platform team wants stateless JWTs for latency. Design the compromise."

**Strong answer.** Use access tokens of 5 to 10 minutes validated locally with an algorithm allowlist and aud, iss and exp checks, plus opaque refresh tokens stored as hashes with rotation and reuse detection. For urgent cases keep a small per-user revocation version in Redis that gateways check. Worst-case exposure is one access token lifetime, and that number goes to the incident runbook.

**Weak answer.** Use 24-hour JWTs and ask users to change passwords on compromise. Password changes do not invalidate issued JWTs.

## Lab
Implement rotateRefreshToken against a local PostgreSQL. Pass criterion: a normal rotation succeeds, replaying the old token returns reuse_detected, and afterwards the newest token in that family is also rejected.
`,
    quiz: [
      [
        "A JWT library verifies with the algorithm named in the token header, and the server's RSA public key is published. What attack does this enable?",
        "Algorithm confusion: an HS256 token MACed with the public key as the secret verifies.",
        [
          "Key injection: the attacker uploads a new RSA key, which the library trusts for later tokens.",
          "Padding oracle: the attacker learns the private key by timing failed RS256 signature checks.",
          "Replay: the attacker reuses an expired token, since the header algorithm overrides the exp claim.",
        ],
        "In algorithm confusion, a verifier that trusts the header's alg treats the RSA public key as an HMAC secret, so anyone can forge HS256 tokens; an algorithm allowlist prevents it.",
      ],
      [
        "Which cookie setup satisfies the rules of the __Host- prefix?",
        "Secure, Path=/ and no Domain attribute, set from a secure origin.",
        [
          "HttpOnly and SameSite=Strict, with Domain set to the parent domain.",
          "Secure and Domain set to the current host, with any Path the app chooses.",
          "SameSite=None and Partitioned, with Path limited to the login route.",
        ],
        "A __Host- cookie must be Secure, have Path=/ and carry no Domain attribute, so sibling subdomains cannot set or overwrite it.",
      ],
      [
        "A refresh token that was already rotated is presented again. What does the notes' code do, and why?",
        "Revokes the whole family, because reuse of a rotated token means a copy exists elsewhere.",
        [
          "Issues a new token anyway, because the legitimate client may simply have lost the previous response.",
          "Returns the token issued in the earlier rotation, so that both copies keep working consistently.",
          "Extends the family's expiry by 30 days, so that the user is not logged out by a network retry.",
        ],
        "Refresh token rotation with reuse detection revokes the entire token family when a used token reappears, because the server cannot tell whether the client or an attacker holds the copy.",
      ],
      [
        "Why do teams choose opaque server-side session IDs over self-contained JWTs for browser sessions?",
        "Revocation is immediate because each request looks the session up, at the cost of a store read.",
        [
          "Opaque IDs need no randomness, because the server-side store already prevents guessing by design.",
          "Opaque IDs can be read by JavaScript safely, so the SPA can show user details without an API call.",
          "JWTs cannot be placed in cookies, so they always need localStorage and an XSS-exposed copy in script.",
        ],
        "Opaque session IDs are looked up in a server store on every request, so deleting the record revokes the session immediately, at the cost of one lookup per request.",
      ],
      [
        "What does DPoP add to an access token?",
        "Binding to a client key pair, so a stolen token is useless without a signed proof.",
        [
          "Encryption of the token payload, so that intermediaries can no longer read the user's claims.",
          "A shorter default lifetime of five minutes, enforced by every resource server that sees it.",
          "A refresh token embedded in the access token, so the client can renew without a round trip.",
        ],
        "DPoP (RFC 9449) sender-constrains tokens to a client key pair; every request carries a signed proof, so a stolen token alone cannot be used.",
      ],
    ],
  }),
  lesson({
    key: "access-models",
    title: "RBAC, ABAC and ReBAC authorization models",
    minutes: 38,
    summary:
      "Choose between role, attribute and relationship-based authorization, avoid role explosion, and implement a deny-by-default policy function in the domain layer with exhaustive tests.",
    objectives: [
      "Compare RBAC, ABAC and ReBAC and recognize role explosion",
      "Implement an exhaustive, deny-by-default TypeScript policy function",
      "Place authorization checks in the domain layer and test every combination",
    ],
    notes: `
## Why this matters in production
Broken access control has topped the OWASP Top 10 since 2021. The failures are rarely exotic: a check that exists in the UI but not the API, a second code path that skips it, or a model so complicated that nobody can say who may do what. Choosing the right model and enforcing it in one place is most of the fix.

## Three models
- **RBAC (role-based):** permissions attach to roles and users get roles. Simple to audit ("who are the admins?"). It breaks down when roles start encoding context, such as billing-admin-eu-readonly or editor-project-42. This **role explosion** produces hundreds of roles nobody can review.
- **ABAC (attribute-based):** a policy evaluates attributes of the subject (department, clearance), resource (classification, owner, status), action and environment (time, device posture, network). Expressive and good for conditions, but harder to answer "who can access X?" without evaluating every policy.
- **ReBAC (relationship-based):** permissions follow a graph of relations: owner of a document, member of a group, viewer of a parent folder. Natural for collaboration and sharing, and it scales with the right system (lesson 12).

Most products combine them: tenant roles (RBAC), conditions such as "only drafts" (ABAC), and sharing (ReBAC).

## Where decisions are made
XACML-era vocabulary still helps. The **policy decision point (PDP)** evaluates the rules; the **policy enforcement point (PEP)** calls it and acts on the answer. The PDP may be an in-process function or a central engine (OPA with Rego, Cedar, OpenFGA, SpiceDB). Either way, the PEP lives in the domain layer, in the use case that changes state, so every path (HTTP, GraphQL, jobs, exports) goes through it.

~~~text
 HTTP route --+
 GraphQL -----+--> use case: voidInvoice(subject, id)
 job ---------+        |
                       | 1 load invoice scoped by tenant
                       | 2 can(subject, "invoice.void", invoice)?  <-- PEP
                       |        |
                       |        v
                       |   PDP: policy function or engine (deny by default)
                       | 3 only then change state, write audit event
~~~

## A policy function with exhaustive checks
~~~typescript
export type Role = "owner" | "admin" | "member" | "viewer";
export const actions = ["invoice.read", "invoice.create", "invoice.void", "member.invite"] as const;
export type Action = (typeof actions)[number];

export interface Subject { userId: string; tenantId: string; role: Role }
export type Resource =
  | { kind: "invoice"; tenantId: string; createdBy: string; status: "draft" | "sent" | "void" }
  | { kind: "tenant"; tenantId: string };

function assertNever(x: never): never {
  throw new Error("unhandled action: " + String(x));
}

export function can(s: Subject, action: Action, r: Resource): boolean {
  if (s.tenantId !== r.tenantId) return false; // tenant boundary first, for every action
  const manager = s.role === "owner" || s.role === "admin";
  switch (action) {
    case "invoice.read":
      return r.kind === "invoice";
    case "invoice.create":
      return r.kind === "tenant" && s.role !== "viewer";
    case "invoice.void":
      if (r.kind !== "invoice" || r.status === "void") return false;
      // ABAC-style condition: members may void only their own drafts.
      return manager || (s.role === "member" && r.createdBy === s.userId && r.status === "draft");
    case "member.invite":
      return r.kind === "tenant" && manager;
    default:
      return assertNever(action); // a new Action without a case fails to compile
  }
}
~~~

The test enumerates every role, action and resource variant, so a policy change shows up as a diff in expected results:

~~~typescript
import { expect, it } from "vitest";
import { actions, can, type Role } from "./policy.ts";

const roles: Role[] = ["owner", "admin", "member", "viewer"];
const foreign = { kind: "invoice", tenantId: "t2", createdBy: "u9", status: "draft" } as const;

it("denies every role every action on another tenant's resources", () => {
  for (const role of roles)
    for (const action of actions)
      expect(can({ userId: "u1", tenantId: "t1", role }, action, foreign)).toBe(false);
});
~~~

| Model | Strength | Weakness | Fits |
| --- | --- | --- | --- |
| RBAC | Easy to audit and explain | Role explosion when roles encode context | Tenant-level roles, admin consoles |
| ABAC | Rich conditions (status, time, device) | Hard to answer "who can see X?" | Workflow rules, compliance conditions |
| ReBAC | Sharing, hierarchies, groups | Needs a graph store and consistency care | Documents, folders, team spaces |
| Central policy engine | One policy and audit trail for many services | Network hop and availability dependency | Many services with shared rules |

## Production failure modes
- **UI-only checks:** a hidden button is the only control, and a crafted request succeeds. Detection: BOLA and function-level tests (lesson 13). Fix: enforce in the use case.
- **Second path:** the HTTP handler checks, but the CSV export job does not. Fix: every path calls the same use case.
- **Default allow:** an unknown action or a policy engine timeout returns true. Fix: deny by default, fail closed on PDP errors, and use exhaustive switches.
- **Role explosion:** 400 roles and quarterly reviews nobody completes. Fix: move context into attributes or relations.

## Using the resource
The video contrasts RBAC with ABAC. As it describes each, place its examples in the table above and decide whether each would be cleaner as a role, an attribute condition or a relation.

## Interview drill
"A B2B app has owner, admin and member roles per tenant. Customers now want to share single documents with outside collaborators and restrict some folders. How do you evolve authorization?"

**Strong answer.** Keep tenant roles for coarse rights and add ReBAC for sharing: relations such as owner, editor and viewer on documents and folders, with inheritance from parent folders, stored as tuples in a ReBAC system or an equivalent table. Enforce in the domain use cases through one can() call, deny by default, and add tests that outside collaborators reach only shared objects.

**Weak answer.** Add roles like doc-123-viewer for each share. That is role explosion, and nobody can audit who sees what.

## Lab
Extend the policy with an invoice.export action and a viewer exception of your choice. Pass criterion: the code fails to compile until you add the case, and the matrix test still proves zero cross-tenant access.
`,
    quiz: [
      [
        "A company has 400 roles such as billing-admin-eu-readonly. What is happening, and what fixes it?",
        "Role explosion: roles encode context, so move region and mode into attributes or relations.",
        [
          "Role drift: users keep old roles, so schedule quarterly access reviews and keep the same role design.",
          "Privilege creep: roles are too small, so merge them into a few broad roles with more permissions each.",
          "Policy shadowing: roles overlap, so give each role a priority number and evaluate the highest one only.",
        ],
        "Role explosion happens when roles encode context such as region, project or mode; moving that context into ABAC attributes or ReBAC relations keeps the role set small and auditable.",
      ],
      [
        "In the notes' policy function, why is the tenant comparison done before the switch?",
        "It denies every cross-tenant request for every action, so no case can forget the boundary.",
        [
          "It is faster than the switch, and policy functions must return in under one millisecond.",
          "It lets admins of any tenant act on other tenants, which support staff need for debugging.",
          "TypeScript requires narrowing the tenant before a switch over a string union will compile.",
        ],
        "Checking the tenant boundary once before any action-specific logic means every action, including ones added later, denies cross-tenant access by construction.",
      ],
      [
        "What does the assertNever default in the policy switch provide?",
        "Adding a new Action without a case becomes a compile error instead of a silent decision.",
        [
          "Unknown actions at runtime are allowed for owners, so new features work before policy updates.",
          "It logs every denied decision to the audit trail so that reviewers can tune the policy later.",
          "It caches the decision for each action so that repeated checks skip the switch entirely.",
        ],
        "An exhaustive switch with assertNever turns a newly added action without a policy case into a compile error, which keeps the policy deny-by-default and complete.",
      ],
      [
        "The UI hides the Void button for viewers, but a viewer voids an invoice with a crafted request. Where should the fix go?",
        "In the domain use case that voids invoices, calling the policy before any state change.",
        [
          "In the UI, by removing the button from the page bundle so that viewers cannot discover the route.",
          "In the WAF, with a rule that blocks void requests whose cookies belong to viewer accounts only.",
          "In the database, with a trigger that rejects updates when the current session looks unusual.",
        ],
        "The policy enforcement point belongs in the domain use case that changes state, so HTTP routes, GraphQL resolvers and background jobs all pass the same check.",
      ],
      [
        "When does a centralized policy engine beat in-process policy functions?",
        "When many services share one policy and audit trail, accepting a network hop and a dependency.",
        [
          "When a single service has a handful of roles, since an engine removes the need for policy tests.",
          "When latency matters most, since remote decisions are faster than evaluating code in process.",
          "When the policy rarely changes, since engines cannot reload policies without a full redeploy.",
        ],
        "A central policy decision point gives many services one policy and one audit trail, at the cost of a network hop and an availability dependency that must fail closed.",
      ],
    ],
  }),
  lesson({
    key: "zanzibar",
    title: "Paper: Zanzibar and relationship-based authorization at scale",
    minutes: 65,
    summary:
      "Model permissions as relation tuples with userset rewrites, explain the new enemy problem and how zookies solve it, and recognize which ideas open-source ReBAC systems borrowed from Zanzibar.",
    objectives: [
      "Write relation tuples and userset rewrites for documents, folders and groups",
      "Explain the new enemy problem and snapshot reads with consistency tokens",
      "Compare consistency and latency choices in Zanzibar-style systems",
    ],
    notes: `
## Why this matters in production
Sharing features turn authorization into a graph problem: a user can view a document because they are in a group that has viewer on the parent folder. Zanzibar, described by Google in a 2019 USENIX ATC paper, is the reference design for answering that consistently and fast. SpiceDB, OpenFGA, Ory Keto and Permify follow its model.

## The data model: relation tuples
Every permission fact is a tuple **object#relation@user**, where user is either a user ID or a **userset** written object#relation:

- doc:readme#owner@user:ann (Ann owns the readme)
- group:eng#member@user:bob (Bob is in eng)
- doc:readme#viewer@group:eng#member (every member of eng views the readme)
- doc:readme#parent@folder:handbook (the readme lives in the handbook folder)

## Userset rewrites
Namespace configurations define how relations derive from each other, so you do not store every implied tuple:

- **_this:** the directly stored tuples for the relation.
- **computed_userset:** another relation on the same object counts, for example every editor is a viewer.
- **tuple_to_userset:** follow a relation to another object and use a relation there, for example viewers of the parent folder are viewers of the document.

Rewrites combine with union, intersection and exclusion. The toy evaluator below implements the three rewrite kinds with union.

~~~typescript
type Tuple = { object: string; relation: string; subject: string }; // subject: user or object#relation
type Rewrite =
  | { op: "this" }
  | { op: "computed"; relation: string }
  | { op: "tupleToUserset"; tupleset: string; computed: string };

const schema: Record<string, Record<string, Rewrite[]>> = {
  doc: {
    owner: [{ op: "this" }],
    editor: [{ op: "this" }, { op: "computed", relation: "owner" }],
    viewer: [
      { op: "this" },
      { op: "computed", relation: "editor" },
      { op: "tupleToUserset", tupleset: "parent", computed: "viewer" },
    ],
  },
  folder: { viewer: [{ op: "this" }] },
  group: { member: [{ op: "this" }] },
};

export function check(ts: Tuple[], object: string, relation: string, user: string, depth = 0): boolean {
  if (depth > 25) return false; // bound recursion on deep or cyclic graphs: deny
  const rules = schema[object.split(":")[0] ?? ""]?.[relation] ?? []; // unknown: deny
  return rules.some((rule) => {
    switch (rule.op) {
      case "this":
        return ts.some((t) => t.object === object && t.relation === relation &&
          (t.subject === user || (t.subject.includes("#") && inUserset(ts, t.subject, user, depth))));
      case "computed":
        return check(ts, object, rule.relation, user, depth + 1);
      case "tupleToUserset":
        return ts
          .filter((t) => t.object === object && t.relation === rule.tupleset)
          .some((t) => check(ts, t.subject, rule.computed, user, depth + 1));
    }
  });
}

function inUserset(ts: Tuple[], userset: string, user: string, depth: number): boolean {
  const [obj = "", rel = ""] = userset.split("#");
  return check(ts, obj, rel, user, depth + 1);
}
~~~

## The API surface
The paper describes **read** (fetch tuples), **write** (modify tuples, with optimistic concurrency), **watch** (stream tuple changes for secondary indexes), **check** (does user U have relation R on object O?) and **expand** (return the userset tree for a relation, useful for debugging and building indexes).

## The new enemy problem and zookies
Authorization must respect the order of ACL and content changes. The paper's examples: Alice removes Bob from a folder, then adds a confidential document to it. If a check for the new document is evaluated against a snapshot from before the removal, Bob sees it. Likewise, applying an old ACL to new content leaks it.

~~~text
 time -->   T1                       T2                        T3
            ACL write:               content write:            check(bob, viewer, doc)
            remove bob from folder   add doc, content-change   evaluated at snapshot >= T2
                                     check returns zookie(T2)  -> bob denied
 stale replica without zookie: evaluates at T0 < T1 -> bob allowed  (new enemy)
~~~

Zanzibar runs on Spanner, whose TrueTime-based timestamps give external consistency. When content changes, the client performs a content-change check and receives a **zookie**, an opaque token encoding a timestamp. It stores the zookie with that content version. Later checks pass the zookie, and Zanzibar evaluates at a snapshot at least as fresh. Most checks can then use slightly stale snapshots that replicas and caches already hold. SpiceDB copied the idea as ZedTokens.

| Consistency choice | Latency | Correctness | Use for |
| --- | --- | --- | --- |
| Minimize latency (any recent snapshot) | Lowest, cache-friendly | May miss very recent changes | Listing, low-risk reads |
| At least as fresh as a token (zookie) | Low; replicas serve most checks | Respects ordering for that content | Default for content access |
| Fully consistent (latest snapshot) | Highest; waits on replication, defeats caches | Sees every committed change | Rare: right after ACL changes in admin flows |

## Scale and caching
The abstract reports trillions of access control lists, millions of authorization requests per second, 95th-percentile latency under 10 milliseconds and availability above 99.999% over three years. The design gets there with distributed caching keyed by snapshot, request deduplication through lock tables for hot objects, hedged requests to cut tail latency, and Leopard, an index that flattens deeply nested group memberships.

## Production failure modes
- **Stale read after revoke:** a removed user opens a newly added file because checks ignore consistency tokens. Fix: store tokens with content and pass them on checks.
- **Hot object overload:** a popular group slows every check. Fix: caching, deduplication and flattened group indexes.
- **Unbounded recursion:** a cyclic group graph times out checks. Fix: depth limits that deny, plus cycle checks on writes.
- **Dual writes:** tuples and application rows drift after a partial failure. Fix: an outbox and periodic reconciliation.

## Using the resource
The paper describes Zanzibar's data model, consistency model, architecture and production measurements. Read the model and consistency sections closely, skim the architecture for caching ideas, and map each API to a call your own app would make.

## Interview drill
"Design authorization for a document product with folders, groups and link sharing for 50 million users."

**Strong answer.** Model relations as tuples with rewrites (editor implies viewer, folder viewer implies document viewer), run a Zanzibar-style service, and expose check and a lookup for listing. Use consistency tokens stored with content to avoid the new enemy problem, cache by snapshot, limit recursion depth, and keep tuples in sync through an outbox. Measure p95 check latency per relation.

**Weak answer.** Store an ACL array on each document row and copy it on every share. Inheritance and group changes then require rewriting millions of rows, and ordering bugs leak new content.

## Lab
Load tuples for two folders, three documents and a group into the toy evaluator. Pass criterion: a group member can view a document only through folder inheritance, an owner passes viewer through computed usersets, and removing the group tuple denies access.
`,
    quiz: [
      [
        "What does the tuple doc:readme#viewer@group:eng#member express?",
        "Every member of group eng is a viewer of doc readme, through a userset subject.",
        [
          "Doc readme is a member of group eng and inherits that group's viewer permissions.",
          "Group eng may view the member list of doc readme but not the document's content.",
          "A viewer of doc readme may add new members to group eng through a computed relation.",
        ],
        "A relation tuple object#relation@user can name a userset as its user, so doc:readme#viewer@group:eng#member grants viewer to every member of group eng.",
      ],
      [
        "Alice removes Bob from a folder, then adds a confidential doc. A check on an old snapshot lets Bob see it. What did Zanzibar design against this?",
        "Zookies: content stores a consistency token, and checks use a snapshot at least that fresh.",
        [
          "Leases: every ACL change locks the folder until all replicas acknowledge that Bob was removed.",
          "Tombstones: removed tuples are kept for 24 hours and always override additions made afterward.",
          "Hedging: each check is sent to two replicas and the stricter of the two answers is returned.",
        ],
        "The new enemy problem is solved with zookies: a content-change check returns a token encoding a timestamp, and later checks for that content evaluate at a snapshot at least as fresh.",
      ],
      [
        "In the notes' schema, why does a document owner pass a viewer check without any viewer tuple?",
        "viewer includes editor as a computed userset, and editor includes owner the same way.",
        [
          "The check function grants every relation to owners through a hard-coded rule before reading tuples.",
          "Owner tuples are copied into matching viewer tuples when written, so the viewer tuple does exist.",
          "The tupleToUserset rule follows the owner relation to the parent folder, which grants viewer there.",
        ],
        "Userset rewrites derive relations: with computed usersets, every owner is an editor and every editor is a viewer, so no implied tuples need to be stored.",
      ],
      [
        "Which figures does the Zanzibar paper's abstract report for production use?",
        "95th-percentile latency under 10 ms and availability above 99.999% over three years.",
        [
          "Median latency under 100 ms and availability above 99.9% measured over one year.",
          "99th-percentile latency under 1 ms and availability of 100% since its first launch.",
          "95th-percentile latency under 50 ms and availability above 99.99% over five years.",
        ],
        "The Zanzibar abstract reports trillions of ACLs, millions of requests per second, 95th-percentile latency below 10 milliseconds and availability above 99.999% over three years.",
      ],
      [
        "Why do zookie checks use an at-least-as-fresh snapshot instead of always reading the latest one?",
        "Latest reads wait on replication and defeat caches; fresh-enough reads let replicas answer locally.",
        [
          "The latest snapshot omits tuples written in the last second, so it is less accurate than a zookie.",
          "Spanner forbids reads at the latest timestamp, so every Zanzibar read must name a past timestamp.",
          "Reading the latest snapshot disables userset rewrites, which only work on historical snapshots.",
        ],
        "Evaluating at a snapshot at least as fresh as the zookie preserves ordering for that content while letting replicas and caches serve most checks, which fully consistent reads would prevent.",
      ],
    ],
  }),
  lesson({
    key: "bola-idor",
    title: "BOLA and IDOR: object-level authorization failures",
    minutes: 39,
    summary:
      "Explain why broken object level authorization leads the OWASP API risks, scope every query by owner or tenant in the data layer, and catch regressions with a harness that replays foreign IDs on every route.",
    objectives: [
      "Explain why unguessable IDs are not an authorization control",
      "Enforce object ownership in repository functions that require a subject",
      "Build an automated cross-tenant test over every route with an object ID",
    ],
    notes: `
## Why this matters in production
Broken Object Level Authorization (BOLA, also called IDOR) is API1 in the OWASP API Security Top 10 2023. Every route that takes an object ID can be affected, the attacker only needs a normal account, and scanners rarely find it because they cannot know who should own what. A single missing filter can expose every customer's invoices.

## The mechanism
The client sends an ID, the server loads the object by that ID, and it returns or changes it without checking the caller's relation to it. Authentication passed, so nothing looks wrong in the logs.

~~~text
 GET /invoices/0190c3e2-...   (session: tenant B)
        |
        v
 [ route ] -> [ use case ] -> [ repository ] -> SELECT ... WHERE id = $1          <- BOLA
                                             -> SELECT ... WHERE id = $1
                                                          AND tenant_id = $2     <- scoped
                                                          (tenant from session, never from the request)
        |
        v
 null -> 404 for "missing" and "not yours" alike
~~~

## Unguessable IDs are not authorization
Switching from sequential integers to UUIDs makes guessing harder. It does not stop an attacker who already has an ID, and IDs leak constantly: in URLs shared in chat, browser history, referrer headers, logs, support tickets, CSV exports and other API responses (a comment that embeds its parent invoice ID). UUIDv7 also starts with a timestamp, which narrows the search space. Use unguessable IDs as defense in depth, never as the control.

## Scoping in the data access layer
Make it impossible to fetch by ID alone. Repository functions take the subject, and the tenant or owner filter is part of the query.

~~~typescript
import type { Pool } from "pg";

export interface Subject { userId: string; tenantId: string }

// No getInvoiceById(id) exists: every read requires the caller's subject.
export async function getInvoice(db: Pool, s: Subject, invoiceId: string) {
  const { rows } = await db.query<{ id: string; total_cents: number; status: string }>(
    "SELECT id, total_cents, status FROM invoices WHERE id = $1 AND tenant_id = $2",
    [invoiceId, s.tenantId], // tenant comes from the session, not the request
  );
  return rows[0] ?? null; // the route maps null to 404
}
~~~

Lesson 14 adds row-level security beneath this, so a forgotten filter still returns nothing.

## A BOLA harness for every route
Combine the route manifest from lesson 4 with two seeded tenants. For each route with an object ID, call it with tenant B's session and tenant A's ID.

~~~typescript
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { idRoutes } from "./attack-surface.ts"; // manifest entries with an :id param
import { seedTwoTenants, sessionCookie } from "./fixtures.ts";

describe.each(idRoutes)("BOLA $method $path", ({ method, path, fixture }) => {
  it("tenant B cannot read or change tenant A's object", async () => {
    const { app, a, b } = await seedTwoTenants(buildApp);
    const res = await app.inject({
      method,
      url: path.replace(":id", a.idFor(fixture)),
      headers: { cookie: sessionCookie(b.admin) }, // strongest role in the wrong tenant
    });
    expect(res.statusCode).toBe(404);
    expect(await a.unchanged(fixture)).toBe(true); // writes must not apply
  });
});
~~~

Because idRoutes comes from the manifest, a new route is covered on its first pull request.

| Approach | Stops guessing | Stops leaked IDs | Cost |
| --- | --- | --- | --- |
| Sequential integer IDs | No | No | None |
| Random UUIDs | Mostly | No | Larger keys |
| Query scoped by tenant or owner | n/a | Yes | Discipline in every query |
| Scoped queries + RLS + harness | n/a | Yes, with a backstop and regression tests | Setup once per service |

## Production failure modes
- **Half-scoped nested routes:** /tenants/:tenantId/invoices/:invoiceId checks that tenantId matches the session but loads the invoice by ID alone. Fix: scope the invoice query by tenant too.
- **Batch endpoints:** a bulk API checks the first ID in an array and processes all of them. Fix: scope the whole set in one query and compare counts.
- **Side doors:** GraphQL node(id) resolvers, export jobs and signed file URLs that skip the repository. Fix: route every path through scoped repositories and include them in the harness.
- **Silent probing:** an attacker walks IDs for days. Detection: per-session counts of distinct object IDs and 404 ratios on ID routes, alerts on cross-tenant denials. Fix: rate limits and security events on repeated misses.

## Using the resource
The video explains BOLA with examples of ID manipulation. For each example it shows, write the scoped query that would block it and the harness case that would catch a regression.

## Interview drill
"A security researcher reports reading other customers' orders by changing an ID. The team's fix is to switch to UUIDs. What do you say, and what do you do?"

**Strong answer.** UUIDs reduce guessing but the bug is a missing ownership check. Fix the query to scope by tenant or owner from the session, add RLS as a backstop, add the route to a harness that replays foreign IDs on every ID route, search logs for past exploitation, and notify affected customers if needed.

**Weak answer.** Ship the UUID change and close the report. Any leaked order ID still works, and the same bug likely exists on other routes.

## Lab
Add two seeded tenants and the harness above to a small API with at least three ID routes. Pass criterion: removing the tenant filter from one repository function makes exactly that route's harness case fail.
`,
    quiz: [
      [
        "An API switched invoice IDs from sequential integers to random UUIDv4 and closed its BOLA ticket. What is wrong?",
        "UUIDs only resist guessing; IDs leaked in links, logs or responses still work without a check.",
        [
          "UUIDv4 values are sequential within one process, so attackers can still predict the next value.",
          "UUIDs are longer than integers, so the database index slows down and becomes a DoS vector instead.",
          "UUIDv4 embeds the creation time, which reveals when each invoice was made and enables guessing.",
        ],
        "Unguessable IDs resist enumeration but not reuse of leaked IDs from URLs, logs, exports and other API responses, so object-level checks remain the control.",
      ],
      [
        "A route /tenants/:tenantId/invoices/:invoiceId checks that tenantId matches the session. Why can it still have BOLA?",
        "It never checks that the invoice belongs to that tenant, so a foreign invoice ID still loads.",
        [
          "Path parameters are decoded twice by the router, so the tenant check reads a different value.",
          "Session tenants are cached for an hour, so removed users keep access to the tenant for a while.",
          "The tenant check runs after the response is sent, because middleware executes in reverse order.",
        ],
        "Nested routes are half-scoped when the parent ID is checked against the session but the child object is loaded by ID alone; the child query must also be scoped by tenant.",
      ],
      [
        "In the notes' repository, why does getInvoice require a Subject argument?",
        "The tenant filter is part of every query, so callers cannot fetch an invoice by ID alone.",
        [
          "The Subject supplies the database role, so PostgreSQL applies the grants that match the user.",
          "The Subject is written to a log with each query, which is enough to detect misuse afterward.",
          "The Subject keys a per-user result cache, so other users never receive the same cached row.",
        ],
        "Repository functions that require the caller's subject put the tenant or owner filter into every query, so fetching an object by ID alone is impossible.",
      ],
      [
        "Which log signal most strongly suggests BOLA probing by an authenticated user?",
        "One session requesting hundreds of distinct object IDs on ID routes with a high 404 ratio.",
        [
          "One session sending many requests to the login route with a different password each minute.",
          "Many sessions requesting the same public object from several countries within one hour.",
          "One session receiving HTTP 500 errors after uploading files larger than the request limit.",
        ],
        "BOLA probing shows up as one session touching many distinct object IDs on ID routes with many 404 or cross-tenant denials, which should raise a security event.",
      ],
      [
        "What does a harness that replays tenant A's IDs with tenant B's session on every ID route catch that code review often misses?",
        "New or changed routes that forgot the ownership scope, checked on every pull request.",
        [
          "Weak password hashing parameters on accounts created before the latest database migration.",
          "Function-level gaps where a member calls an admin-only route on resources of its own tenant.",
          "SQL injection in ID parameters, since the harness sends another tenant's ID as its payload.",
        ],
        "A BOLA harness driven by the route manifest replays foreign object IDs on every ID route, so a new or changed route that forgot its ownership scope fails on its first pull request.",
      ],
    ],
  }),
  lesson({
    key: "tenant-isolation",
    title: "Multi-tenant row and query isolation",
    minutes: 45,
    summary:
      "Choose silo, pool or bridge tenancy, enforce PostgreSQL row-level security with a transaction-scoped tenant setting, and close the cache, search and background-job paths that bypass it.",
    objectives: [
      "Compare silo, pool and bridge tenancy models on isolation, cost and operations",
      "Implement RLS with set_config inside a TypeScript transaction that fails closed",
      "Find and test cross-tenant leaks in caches, search indexes and background jobs",
    ],
    notes: `
## Why this matters in production
In a pooled multi-tenant database, one forgotten WHERE clause is a cross-customer breach. Application checks (lesson 13) are the first layer; the database should be the second, so a bug in one query returns nothing instead of everything. The leaks that survive both layers usually live elsewhere: caches, search indexes and background jobs.

## Tenancy models
| Model | Isolation | Cost and operations | Fits |
| --- | --- | --- | --- |
| Silo: database or cluster per tenant | Strongest; separate keys and residency possible | Highest; migrations and monitoring per tenant | Regulated or very large tenants |
| Bridge: schema per tenant, shared cluster | Medium; search_path mistakes leak | Many schemas to migrate | Mid-size tenant counts |
| Pool: shared tables with tenant_id | Weakest by default; needs RLS | Cheapest, one migration path | Most SaaS tiers |

Many products mix them: pool for most tenants, silo for the few that pay for it.

## Pool model done properly
- **tenant_id on every tenant-owned row,** including join tables and audit logs.
- **Composite keys:** primary key (tenant_id, id) and foreign keys on (tenant_id, parent_id), so a row cannot reference another tenant's parent.
- **Row-level security** with ENABLE and FORCE. Table owners bypass RLS unless FORCE is set, and superusers and roles with BYPASSRLS always bypass it. The application role must own no tables and lack BYPASSRLS.
- **Transaction-scoped tenant context.** SET cannot take bind parameters, so use set_config('app.tenant_id', $1, true). The third argument makes it local to the transaction, like SET LOCAL. With a transaction-mode pooler such as PgBouncer, a session-level setting would follow the connection to the next tenant's request.

~~~text
 request -> auth -> tenant from session (never from body or path)
                       |
                       v
     BEGIN; SELECT set_config('app.tenant_id', $tenant, true)
                       |
     repository query: WHERE id = $1 AND tenant_id = $2   <- layer 1
                       |
     RLS policy: tenant_id = current_setting(...)          <- layer 2
                       |
     COMMIT (setting disappears, connection returns to pool)

 also scoped: cache keys, search filters, job payloads, object storage prefixes
~~~

## Implementation
~~~typescript
import type { Pool, PoolClient } from "pg";

// Applied by the migration role, which owns the table. Unset context gives
// NULL (missing_ok = true), NULL = tenant_id is never true: zero rows, failed inserts.
export const invoicesRls = [
  "ALTER TABLE invoices ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE invoices FORCE ROW LEVEL SECURITY",
  "CREATE POLICY tenant_isolation ON invoices" +
    " USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)" +
    " WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)",
];

// The app role owns no tables and lacks BYPASSRLS.
export async function withTenant<T>(
  pool: Pool,
  tenantId: string, // already validated as a UUID at the trust boundary
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // is_local = true: the value ends with this transaction.
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
~~~

The NULLIF matters: once a session has used the setting, it reads as an empty string after the transaction ends rather than NULL, and NULLIF maps both to NULL. USING filters reads, updates and deletes; WITH CHECK stops writes of rows for another tenant.

Views are another bypass. A view runs with its owner's rights by default, so if the owner is the table owner, RLS is skipped. On PostgreSQL 15 and later, create tenant-facing views with security_invoker = true.

## Beyond the database
- **Cache keys** must start with the tenant: tenant:ID:dashboard:totals. A key built only from the query parameters serves tenant A's result to tenant B.
- **Search and vector indexes** need a server-enforced tenant filter on every query, never a filter the client supplies.
- **Background jobs** carry tenantId in the payload and call withTenant per job. A worker with no context should get zero rows, not run as a BYPASSRLS role.
- **Object storage** uses tenant prefixes and per-tenant signed URLs.

## Production failure modes
- **Owner connection:** RLS is enabled but the API connects as the table owner without FORCE, so policies never apply. Detection: an isolation test that runs a deliberately unscoped query. Fix: separate migration and app roles, and FORCE.
- **Leaky pool:** a session-level SET carries tenant A into tenant B's request on a reused connection. Fix: set_config with is_local true inside a transaction.
- **Cache crossover:** tenant B sees tenant A's totals after a caching change. Detection: identical cache keys for different tenants in logs. Fix: tenant-prefixed keys and a two-tenant cache test.
- **Privileged job:** a reporting job uses a BYPASSRLS role and emails one tenant's report to another. Fix: tenant-scoped jobs, with cross-tenant work only in audited admin paths.

## Using the resource
The video discusses why multi-tenancy is harder than it looks. Map each pitfall it raises to a row in the tenancy table or a bullet in "Beyond the database", and note which ones RLS alone would not catch.

## Interview drill
"You inherit a pooled SaaS database with tenant_id on every table but no RLS. How do you add database-level isolation without downtime?"

**Strong answer.** Create a non-owner app role without BYPASSRLS, move reads into a withTenant transaction helper, and add policies table by table with ENABLE and FORCE, first in staging with isolation tests that run unscoped queries under each tenant. Add composite foreign keys, fix views with security_invoker, scope cache keys and search filters, and give jobs explicit tenant context. Monitor for queries that suddenly return zero rows, which point to missing context.

**Weak answer.** Add a WHERE tenant_id check to every query by hand and call it done. That keeps a single layer, and the next forgotten filter is the next breach.

## Lab
Create two tenants in a local PostgreSQL, apply the policy and connect as a non-owner role. Pass criterion: an unscoped SELECT inside withTenant returns only that tenant's rows, the same SELECT without context returns zero rows, and inserting a row for the other tenant fails WITH CHECK.
`,
    quiz: [
      [
        "Why does the notes' code call set_config with is_local set to true instead of using a session-level SET?",
        "The value ends with the transaction, so a pooled connection cannot carry it to another tenant.",
        [
          "Session-level SET is rejected by PostgreSQL whenever the table has row-level security enabled.",
          "Session-level settings are visible to other connections, so tenants could read each other's IDs.",
          "is_local makes the setting persist across reconnects, which keeps long-running jobs consistent.",
        ],
        "set_config with is_local true behaves like SET LOCAL and ends with the transaction, so a connection returned to a pool never carries one tenant's context into another request.",
      ],
      [
        "RLS policies exist on invoices, but the API still sees every tenant's rows. Which cause fits?",
        "The API connects as the table owner, and FORCE ROW LEVEL SECURITY was never set.",
        [
          "The policy has USING but no WITH CHECK clause, which disables row filtering on every SELECT.",
          "current_setting was called with missing_ok set to true, which makes the policy return all rows.",
          "The tenant column has type uuid, and RLS only filters on text or integer tenant columns.",
        ],
        "Table owners bypass row-level security unless FORCE ROW LEVEL SECURITY is set, and superusers and BYPASSRLS roles always bypass it, so the app must use a non-owner role.",
      ],
      [
        "Tenant B sees tenant A's dashboard totals after a cache layer is added, and logs show one cache key for both. What is the fix?",
        "Put the tenant ID in every cache key and test that two tenants never share an entry.",
        [
          "Lower the cache TTL to a few seconds so that a wrong entry expires before most users notice it.",
          "Enable RLS on the cache table, because PostgreSQL policies also apply to Redis read paths.",
          "Encrypt cache values with one global key so that tenant B cannot read tenant A's cached totals.",
        ],
        "Caches sit outside row-level security, so cache keys must include the tenant ID and a two-tenant test must prove entries are never shared.",
      ],
      [
        "When is the silo model, a database per tenant, worth its cost over the pool model?",
        "For tenants needing hard isolation, own keys or residency, at the cost of per-tenant operations.",
        [
          "For every free-tier tenant, since separate databases are cheaper than shared tables at small scale.",
          "When tenants share most rows, since silos let them join across tenants without any RLS overhead.",
          "When migrations must be fast, since one schema change applies to every silo in a single step.",
        ],
        "Silo tenancy gives the strongest isolation, separate keys and data residency, at the highest cost because migrations and monitoring run per tenant.",
      ],
      [
        "A nightly job runs with no tenant context, and its queries return nothing. What is the right fix?",
        "Carry the tenant ID in each job payload and open a tenant-scoped transaction per tenant.",
        [
          "Run the job as a role with BYPASSRLS so that it can read every tenant's rows in a single query.",
          "Set app.tenant_id at session level once at startup to the first tenant found in the table.",
          "Drop FORCE ROW LEVEL SECURITY during the night window and restore it after the job finishes.",
        ],
        "Background jobs carry the tenant ID in their payload and run each unit of work inside a tenant-scoped transaction; missing context correctly fails closed with zero rows.",
      ],
    ],
  }),
];
