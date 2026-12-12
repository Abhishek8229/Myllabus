import { lesson } from "./material.ts";

export const runtime = [
  lesson({
    key: "secret-scanning",
    title: "Secret scanning, push protection and leak response",
    minutes: 34,
    summary:
      "Find where secrets leak across commits, CI logs, images and client bundles, layer push protection with pre-commit and CI scans, and run a leak response that revokes before it cleans history.",
    objectives: [
      "Map the main secret leak paths and the control that catches each one",
      "Configure push protection and custom patterns, and explain why pre-commit hooks alone are not enforcement",
      "Run a leak response that revokes, rotates and audits before any history rewrite",
    ],
    notes: `
## Why this matters in production
Credentials pushed to a public repository are typically found by automated scrapers within minutes, and a private repository leaks the day it is forked or cloned onto a compromised laptop. A leaked cloud key or signing secret turns every other control into a formality. So keep secrets out of artifacts, and assume some will leak anyway and make revocation fast.

## Where secrets leak
- **Commits.** A key deleted in the next commit still lives in history, in every clone and fork, and in pull request refs.
- **CI logs.** GitHub Actions masks registered secrets by exact string match. A base64-encoded, JSON-escaped or split form is not masked; register derived values with the \`add-mask\` workflow command before anything prints them.
- **Container images.** Every layer is a tarball, so a file deleted in a later layer is still in the earlier one, and build arguments show up in image history. BuildKit secret mounts expose a secret to one build step without writing a layer.
- **Client bundles.** Next.js inlines any variable prefixed \`NEXT_PUBLIC_\` into browser JavaScript at build time.
- **Everywhere else.** Issue comments, chat, tickets and request logs that capture an Authorization header.

## Layered detection
~~~text
 laptop               git host               CI                  registry / CDN
 +------------+ push +---------------+ run  +--------------+    +----------------+
 | pre-commit |----> | push          |----> | history scan |--> | image + bundle |
 | scanner    |      | protection    |      | log masking  |    | secret gate    |
 +------------+      +---------------+      +--------------+    +----------------+
  skippable           enforced, bypass       catches what        last gate before
                      needs a reason         slipped past        the public
       +--------------------+------ alerts -------+-------------------+
                                     v
                   runbook: revoke -> rotate -> audit -> clean
~~~

GitHub secret scanning (GitHub-specific; other hosts have similar push rules) notifies participating providers about their tokens found in public repositories, and they may revoke them automatically. Validity checks tell you whether some found keys are still live. Push protection rejects a push containing a supported secret; a bypass needs a reason, creates an alert, and can require approval (delegated bypass). Custom patterns add your own regular expressions and can join push protection after a dry run.

Pre-commit scanners such as gitleaks give the fastest feedback, but \`git commit --no-verify\` skips them, so the enforced layers are push protection and failing CI checks. A fixed prefix such as \`lly_live_\` plus a long random body makes your own keys a precise custom pattern.

~~~bash
#!/usr/bin/env bash
# Pre-publish gate: fail if a secret reached the image or the browser bundle.
set -euo pipefail
IMAGE="$1"              # a digest reference, never a mutable tag
BUNDLE_DIR=".next/static"

# 1) Image layers and config: secrets left behind by COPY, ARG or ENV.
trivy image --scanners secret --exit-code 1 --quiet "$IMAGE"

# 2) Client bundle: high-signal token shapes, including our own key format.
PATTERNS='AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|lly_live_[0-9a-f]{16}_|-----BEGIN [A-Z ]*PRIVATE KEY-----'
if grep -rEq "$PATTERNS" "$BUNDLE_DIR"; then
  echo "secret-shaped string in client bundle" >&2; exit 1
fi

# 3) Server-only values must never appear in browser code, whatever their shape.
for name in DATABASE_URL SESSION_SECRET WEBHOOK_SECRET; do
  value="$(printenv "$name" || true)"
  [ -z "$value" ] && continue
  if grep -rFq -- "$value" "$BUNDLE_DIR"; then
    echo "server secret $name found in bundle" >&2; exit 1   # name only, never the value
  fi
done
~~~

| Control | Catches | Misses | Enforced |
| --- | --- | --- | --- |
| Pre-commit scanner | Secrets before history | Commits made with --no-verify | No |
| Push protection | Known and custom patterns at push | Unknown formats, old history | Yes, audited bypass |
| CI image and bundle scans | Layers, bundles, history | Chat, tickets, other logs | Yes, required check |
| Provider auto-revocation | Partner tokens in public repos | Your own formats | Provider-side |

## The leak response runbook
1. **Revoke or rotate first.** The secret is compromised from the moment of the push. Deploy a replacement, then revoke the old one.
2. **Audit usage** in the provider's logs (for a cloud key, the audit log filtered by access key ID) from the commit time, not the alert time.
3. **Contain.** Anything the key could read is presumed read; anything it could write is checked for tampering and persistence.
4. **Clean up last.** Rewrite history with git filter-repo if policy requires it and close the alert with revocation evidence.

History rewriting is not remediation: forks, clones, caches and scrapers keep the secret, and the key works until revoked.

## Production failure modes
- **Masked secret in a log.** Symptom: a token visible in an Actions log. Root cause: a step printed its base64 form. Detection: scanning exported CI logs. Fix: add-mask for derived values.
- **Key "removed" but still abused.** Symptom: API calls after a force-push. Root cause: history cleaned, revocation skipped. Fix: closing an alert requires revocation evidence.
- **Bypass habit.** Symptom: many bypasses marked false positive. Detection: bypass reports. Fix: delegated bypass review, tuned custom patterns.
- **Secret in an image layer.** Root cause: an .npmrc copied, used and deleted in a later layer. Fix: BuildKit secret mounts, rebuild, revoke.

## Using the resource
The video introduces GitHub Secret Protection: secret scanning alerts, push protection and how to enable them. Place each feature on the layered diagram and note which are enforced server-side and which depend on developer behavior, then compare its remediation advice with the runbook order.

## Interview drill
"A contractor pushed a cloud access key to a public repository 40 minutes ago, then force-pushed to remove it. The alert just fired. Walk me through the first hour."

**Strong answer.** Deactivate the key now and replace it where it is used, accepting a brief outage. Pull the audit log for that key ID from the push time, list every action and source IP, and hunt for persistence: new users, keys, roles or instances. Only then clean history, and replace the static key with short-lived OIDC credentials.

**Weak answer.** "It was force-pushed away quickly, so we will rotate it next maintenance window." Public pushes are scraped within minutes and the commit stays reachable in forks and caches.

## Lab
In a throwaway repository, enable push protection, add a custom pattern for \`lly_live_[0-9a-f]{16}_[A-Za-z0-9_-]{43}\`, and try to push a fake key. Pass criterion: the push is blocked, a fake key planted in \`.next/static\` makes the gate script exit non-zero, and your one-page runbook lists revoke, audit, contain and clean steps with owners.
`,
    quiz: [
      [
        "A team force-pushed away a commit containing a live cloud key 30 minutes after it reached a public repository. What is the first required action?",
        "Deactivate the key and deploy a replacement before any cleanup of history or caches.",
        [
          "Rewrite history with git filter-repo across all branches so no reachable commit holds the key.",
          "Ask the git host to purge cached views of the commit, then check that no fork has copied it.",
          "Enable push protection on the repository so the same key is blocked if anyone pushes it again.",
        ],
        "A pushed secret is compromised from the moment of the push, so revocation and replacement come first and history cleanup comes last, because forks, clones and scrapers keep their copies.",
      ],
      [
        "A workflow base64-encodes a registered secret and prints the result. Why does the value appear unmasked in the log?",
        "Masking matches the exact registered string, so a transformed value is not recognized.",
        [
          "Masking applies only in the job where the secret was first referenced, not in later jobs.",
          "Masking is disabled for any step that enables shell tracing with set -x before it runs.",
          "Base64 output goes to the step summary, which is excluded from masking by design.",
        ],
        "GitHub Actions masks registered secrets by exact string match, so encoded, escaped or split forms of a secret are printed in clear unless they are registered with add-mask.",
      ],
      [
        "Why are pre-commit secret scanners treated as a convenience rather than an enforcement layer?",
        "Developers can skip them with --no-verify or commit from machines without the hook.",
        [
          "They scan only staged files, so secrets in the working tree are pushed without a check.",
          "They cannot use regular expressions, so they detect only exact values listed in config.",
          "They run after the commit object exists, so the secret is already in history when they fire.",
        ],
        "Pre-commit hooks run on the developer machine and are skipped by git commit --no-verify, so server-side push protection and required CI checks are the enforced layers.",
      ],
      [
        "A scanner finds an npm token in a pushed image although the Dockerfile deletes the .npmrc file in its final step. What explains it?",
        "The file still exists in the earlier layer where it was copied, and every layer ships.",
        [
          "The registry rebuilds images from the build cache, which restores deleted files on pull.",
          "The final step ran as a non-root user, so the delete failed silently and left the file.",
          "The scanner reads the Dockerfile text and flags any token-shaped string mentioned in it.",
        ],
        "Image layers are shipped as separate tarballs, so a file deleted in a later layer remains readable in the layer that added it; BuildKit secret mounts avoid writing it at all.",
      ],
      [
        "A Next.js app's server API key appears in the static JavaScript served to visitors. Which mistake most likely caused it?",
        "The variable was given the NEXT_PUBLIC_ prefix, so it was inlined into the client bundle.",
        [
          "The variable was read inside a Route Handler, which Next.js bundles into browser output.",
          "The key came from the platform secret store instead of a committed .env file at build time.",
          "The app used standalone output mode, which copies all environment values into static files.",
        ],
        "Next.js inlines variables prefixed NEXT_PUBLIC_ into browser JavaScript at build time, so a server secret with that prefix ships to every visitor.",
      ],
    ],
  }),
  lesson({
    key: "envelope-encryption",
    title: "KMS and envelope encryption",
    minutes: 35,
    summary:
      "Encrypt records with per-object data keys under a KMS-held key-encryption key, using AES-256-GCM with fresh nonces and AAD that binds tenant and record, then rotate, re-wrap and crypto-shred.",
    objectives: [
      "Implement envelope encryption in TypeScript with AES-256-GCM, unique 12-byte nonces, a verified 16-byte tag and AAD binding tenant and record IDs",
      "Distinguish rotating a KEK, re-wrapping DEKs and re-encrypting payloads",
      "Design per-tenant keys that make crypto-shredding a valid deletion mechanism",
    ],
    notes: `
## Why this matters in production
Disk and database encryption at rest protect against stolen drives, not against a leaked dump or an over-privileged replica. Envelope encryption keeps sensitive fields unreadable without a call to a key management service (KMS) that you can audit, throttle and revoke per tenant. Done wrong, with a reused nonce or no AAD, it gives false comfort.

## How envelope encryption works
- The **key-encryption key (KEK)** lives in the KMS, usually HSM-backed, and never leaves it.
- A **data-encryption key (DEK)** is a random 256-bit key per object, record or tenant. The KMS returns it in plaintext for immediate use and wrapped under the KEK for storage.
- The application encrypts locally with AES-256-GCM, stores the wrapped DEK beside the ciphertext and erases the plaintext DEK. To read, it asks the KMS to unwrap the DEK and decrypts locally. Payloads never reach the KMS, whose direct encryption accepts only small inputs (4 KB on AWS KMS).

~~~text
 write: app --GenerateDataKey(KEK, context)--> KMS --> DEK + wrappedDek
        AES-256-GCM(DEK, nonce = 12 random bytes, AAD = [v1, tenantId, recordId])
        row: { keyId, wrappedDek, iv, tag, ct }
 read:  app --Decrypt(wrappedDek, context)--> KMS --> DEK, only if the context matches
        decrypt with the same AAD, verify the 16-byte tag, use plaintext only after final()
~~~

## AES-256-GCM rules that are not optional
- **Nonce.** 12 bytes from a CSPRNG for every encryption, never reused with the same key. Reuse leaks the XOR of the two plaintexts and lets an attacker recover the GHASH authentication key and forge ciphertexts. NIST SP 800-38D caps a key at 2^32 encryptions with random 96-bit nonces; a DEK per record stays far below that.
- **Tag.** Keep the full 16-byte tag. In Node.js, pass \`authTagLength: 16\` so truncated tags are rejected, set the tag with \`setAuthTag\`, and let \`final()\` throw on mismatch before any plaintext is used.
- **AAD.** Additional authenticated data is covered by the tag but not encrypted. Binding a version, tenant ID and record ID stops someone with table write access from moving tenant A's ciphertext into tenant B's row. On AWS KMS, the encryption context does the same for the wrapped DEK and is logged in CloudTrail.

~~~typescript
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface KmsClient {
  // Fresh 32-byte DEK, in plaintext and wrapped under the KEK with this context.
  generateDataKey(keyId: string, ctx: Record<string, string>): Promise<{ dek: Buffer; wrapped: Buffer }>;
  unwrap(wrapped: Buffer, ctx: Record<string, string>): Promise<Buffer>; // rejects a different context
}
export interface Sealed { keyId: string; wrappedDek: Buffer; iv: Buffer; tag: Buffer; ct: Buffer }

// A JSON array is unambiguous even if IDs contain separators.
const aad = (tenantId: string, recordId: string): Buffer =>
  Buffer.from(JSON.stringify(["invoice.v1", tenantId, recordId]), "utf8");

export async function seal(kms: KmsClient, keyId: string, tenantId: string, recordId: string, plain: Buffer): Promise<Sealed> {
  const { dek, wrapped } = await kms.generateDataKey(keyId, { tenantId, recordId });
  try {
    const iv = randomBytes(12); // random per encryption, never a counter that resets on restart
    const cipher = createCipheriv("aes-256-gcm", dek, iv, { authTagLength: 16 });
    cipher.setAAD(aad(tenantId, recordId));
    const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
    return { keyId, wrappedDek: wrapped, iv, tag: cipher.getAuthTag(), ct };
  } finally {
    dek.fill(0); // best effort: shorten the plaintext key's lifetime
  }
}

// IDs come from the authorized request and the row key, never from the blob itself.
export async function open(kms: KmsClient, s: Sealed, tenantId: string, recordId: string): Promise<Buffer> {
  if (s.iv.length !== 12 || s.tag.length !== 16) throw new Error("malformed envelope");
  const dek = await kms.unwrap(s.wrappedDek, { tenantId, recordId });
  try {
    const decipher = createDecipheriv("aes-256-gcm", dek, s.iv, { authTagLength: 16 });
    decipher.setAAD(aad(tenantId, recordId));
    decipher.setAuthTag(s.tag);
    return Buffer.concat([decipher.update(s.ct), decipher.final()]); // final() throws on a bad tag
  } finally {
    dek.fill(0);
  }
}
~~~

## Rotation, re-wrapping and crypto-shredding
- **KEK rotation** inside the KMS adds key material behind the same key ID; old material still unwraps, and rows do not change.
- **Re-wrapping** moves each DEK to a new KEK. AWS KMS ReEncrypt does it inside the service, touching 32-byte keys, not payloads.
- **Re-encrypting payloads** with new DEKs is needed only when a DEK itself may be exposed.
- **Crypto-shredding.** With one KEK per tenant, destroying it makes all of that tenant's ciphertext, backups included, unrecoverable. AWS KMS waits 7 to 30 days before deletion. Plaintext copies in logs, search indexes, caches and embeddings need their own deletion.

| Design | KMS calls | Exposure from one leaked DEK |
| --- | --- | --- |
| Direct KMS encrypt (small secrets) | One per read and write | None locally; KMS sees payload |
| DEK per record | One per read and write | One record |
| Cached tenant DEK, bounded by count and age | One per cache period | Records sealed in that period; count toward 2^32 |
| One app key in an env variable | None | Everything, with no audit or shredding |

## Production failure modes
- **Ciphertext swap.** Symptom: a tenant sees another's note after a migration copied blobs between rows. Root cause: no AAD. Fix: AAD and KMS context with tenant and record IDs.
- **Nonce reuse.** Symptom: none until exploited. Root cause: a per-process counter that resets while a cached DEK survives. Detection: a unique-nonce test over 10,000 seals. Fix: random nonces, bounded caching.
- **KMS throttling.** Symptom: errors during a backfill. Root cause: one Decrypt per row exceeds the quota. Fix: bounded caching, paced backfills.
- **Shredding that does not shred.** Root cause: derived plaintext stores. Fix: a deletion inventory.

## Using the resource
The video explains envelope encryption on AWS with data keys and KMS. Map each step onto the write and read paths above, note where the plaintext DEK exists and for how long, and compare its encryption context with your AAD.

## Interview drill
"A DBA with database write access but no KMS permissions wants to read a tenant's encrypted notes. What can they try, and what stops them?"

**Strong answer.** They cannot unwrap DEKs, and KMS calls are audited. Their realistic move is a ciphertext swap: copy the target blob into a row they can read through the application. The KMS context makes the unwrap fail for the wrong tenant and record, and AAD makes GCM verification fail too. They can still delete or corrupt blobs, so integrity monitoring and backups matter.

**Weak answer.** "It is AES-256 encrypted, so the DBA cannot do anything." Without AAD and context binding the application becomes the decryption oracle.

## Lab
Implement seal and open with an in-memory KmsClient fake that enforces the context. Pass criterion: a round trip succeeds, a blob moved to another recordId fails, a flipped ciphertext bit fails, a 12-byte tag is rejected, and 10,000 seals produce 10,000 distinct nonces.
`,
    quiz: [
      [
        "What does reusing a 12-byte AES-GCM nonce with the same key expose?",
        "The XOR of both plaintexts and the GHASH key, which enables forgeries.",
        [
          "Only the plaintext lengths, since GCM still hides content when nonces repeat.",
          "The DEK itself, since GCM derives each keystream block from key and nonce.",
          "Nothing new, provided the additional authenticated data differs per message.",
        ],
        "Reusing an AES-GCM nonce under one key leaks the XOR of the plaintexts and lets an attacker recover the GHASH authentication key and forge ciphertexts, so every encryption needs a fresh 12-byte random nonce.",
      ],
      [
        "After a migration bug copied encrypted blobs between rows, tenants saw each other's notes and every blob decrypted cleanly. What was missing?",
        "AAD and KMS context binding tenant and record IDs, so a blob verifies only in its own row.",
        [
          "A unique DEK per record, which by itself would have stopped any copied blob from decrypting.",
          "Automatic KEK rotation, which would have invalidated every wrap older than the migration.",
          "A 16-byte tag instead of a 12-byte tag, since only full tags detect blobs moved between rows.",
        ],
        "Binding the tenant ID and record ID as AAD, and as KMS encryption context for the wrapped DEK, makes a ciphertext copied into another row fail verification instead of decrypting.",
      ],
      [
        "Compared with a fresh DEK per record, what is the main cost of caching one DEK per tenant for an hour?",
        "One leaked DEK exposes more records, and nonce counts per key must be tracked.",
        [
          "Every cached DEK must be sent to the KMS on each read, doubling request volume.",
          "Cached DEKs cannot be used with AAD, so tenant binding moves entirely to the KMS.",
          "GCM requires counter nonces with cached keys, so random nonces are not allowed.",
        ],
        "Caching a DEK cuts KMS calls but widens exposure to every record sealed in the cache period, and random-nonce GCM keys must stay under 2^32 encryptions.",
      ],
      [
        "Policy requires moving tenants to new KEKs, and no DEK is believed exposed. What is the cheapest correct operation?",
        "Re-wrap each DEK under the new KEK and leave the encrypted payloads untouched.",
        [
          "Re-encrypt every payload with new DEKs, because new KEKs always need new data keys.",
          "Enable automatic rotation on the old KEK, which moves each wrap to the new key ID.",
          "Delete the old KEK immediately, because the KMS keeps its material for unwrapping.",
        ],
        "Re-wrapping changes only the 32-byte wrapped DEKs, for example with AWS KMS ReEncrypt, while re-encrypting payloads is needed only when a DEK itself may be exposed.",
      ],
      [
        "A departed tenant's KEK was destroyed after the waiting period. Which of their information may still be readable?",
        "Plaintext copies in logs, search indexes, caches and embeddings derived from records.",
        [
          "Backups of the encrypted rows, because backups keep their own copy of the KEK material.",
          "Rows written in the final 30 days, because deletion waits before covering recent wraps.",
          "Records sealed with AAD, because the AAD is stored unencrypted next to the ciphertext.",
        ],
        "Destroying a tenant KEK makes all of that tenant's ciphertext unrecoverable, including backups, but plaintext copies in logs, indexes, caches and embeddings need their own deletion.",
      ],
    ],
  }),
  lesson({
    key: "password-hashing",
    title: "Password storage: Argon2id versus fast hashes",
    minutes: 41,
    summary:
      "Store passwords with salted, memory-hard Argon2id at OWASP-guided parameters, add a KMS-held pepper, rehash on login, and back hashing with rate limits and breached-password checks.",
    objectives: [
      "Explain with arithmetic why fast hashes fail for passwords and how memory hardness limits GPU attacks",
      "Configure Argon2id from OWASP guidance and implement verify-then-rehash in TypeScript",
      "Compare Argon2id, scrypt, bcrypt and PBKDF2, including bcrypt's 72-byte input limit",
    ],
    notes: `
## Why this matters in production
Assume the users table leaks through SQL injection, a misconfigured backup or a stolen replica. The password hash then decides how many accounts fall in the first day. Users reuse passwords, so cracked hashes become credential stuffing against their email and bank accounts.

## Why fast hashes fail
One modern GPU computes billions of SHA-256 hashes per second, so a rules-based dictionary of 10^10 candidates takes seconds per account. A password hash adds three properties:

- **Salt.** 16 random bytes per password, stored with the hash. Identical passwords hash differently, precomputed tables are useless, and each account must be attacked separately. Salts are not secret.
- **Cost.** If a hash costs about 50 ms of one core, 10^9 guesses cost 5 x 10^7 core-seconds, about 579 core-days, for one account.
- **Memory hardness.** Argon2id fills and rereads a large memory block. At 19 MiB per guess a 24 GiB GPU holds at most about 1,290 guesses in flight, and memory bandwidth becomes the bottleneck.

~~~text
 signup: password --HMAC(pepper)--> peppered --Argon2id(m, t, p, random salt)--> PHC string
 login:  load PHC --> verify(peppered) --fail--> count toward rate limit, generic error
                          |
                          ok --> params current? --yes--> issue session
                                     |
                                     no --> rehash with current params, update row
 PHC: $argon2id$v=19$m=19456,t=2,p=1$<salt b64>$<hash b64>  (parameters travel with it)
~~~

## Choosing parameters
The OWASP Password Storage Cheat Sheet lists equivalent Argon2id minimums that trade memory for passes, all with p=1: m=46 MiB with t=1, m=19 MiB with t=2, m=12 MiB with t=3, m=9 MiB with t=4, and m=7 MiB with t=5. Treat them as a floor: benchmark on production hardware and raise memory as far as login latency and capacity allow. RFC 9106 suggests larger settings, such as m=64 MiB, t=3, p=4. Libraries take memory in KiB, so 19 MiB is 19456.

OWASP floors for the alternatives are scrypt N=2^17, r=8, p=1; bcrypt cost 10; and PBKDF2-HMAC-SHA256 at 600,000 iterations where FIPS requires it. bcrypt uses only the first 72 bytes of input. An unpeppered fast pre-hash to work around that lets attackers feed leaked fast hashes from other breaches straight into your bcrypt hashes, and raw digests must be encoded to avoid NUL bytes.

A **pepper** is a secret key kept outside the database, ideally applied as an HMAC inside a KMS or HSM (AWS KMS supports HMAC keys), otherwise loaded from the secret store. Store a pepper version per row so it can rotate.

~~~typescript
import { createHmac, randomBytes } from "node:crypto";
import { hash, verify, needsRehash, argon2id } from "argon2";

// OWASP minimum baseline: 19 MiB (in KiB), 2 passes, 1 lane. Raise after benchmarking.
const PARAMS = { type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

// HMAC with the pepper first: a database dump alone cannot be attacked offline.
function pepper(password: string, pepperKey: Buffer): Buffer {
  return createHmac("sha256", pepperKey).update(password.normalize("NFKC"), "utf8").digest();
}

export async function hashPassword(password: string, pepperKey: Buffer): Promise<string> {
  // 15 minimum when the password is the only factor; the cap bounds request size.
  if (password.length < 15 || password.length > 256) throw new Error("password length out of range");
  return hash(pepper(password, pepperKey), PARAMS); // random 16-byte salt, PHC string output
}

// A real hash of a random value, so unknown accounts cost the same time as known ones.
const DUMMY = hash(randomBytes(32), PARAMS);

export async function verifyLogin(
  stored: string | null,
  password: string,
  pepperKey: Buffer,
): Promise<{ ok: boolean; rehashed: string | null }> {
  const input = pepper(password, pepperKey);
  const ok = await verify(stored ?? (await DUMMY), input);
  if (!ok || stored === null) return { ok: false, rehashed: null };
  // Old parameters are read from the PHC string and upgraded on the next successful login.
  const rehashed = needsRehash(stored, PARAMS) ? await hash(input, PARAMS) : null;
  return { ok: true, rehashed };
}
~~~

The sample uses the widely deployed argon2 package; recent Node.js 24 releases also add an experimental Argon2 function to node:crypto.

| Algorithm | Memory-hard | Notable limit |
| --- | --- | --- |
| Argon2id | Yes, tunable | Memory per concurrent login; default for new systems |
| scrypt | Yes | Memory and CPU parameters coupled |
| bcrypt | Barely (4 KiB state) | 72-byte input truncation |
| PBKDF2-HMAC-SHA256 | No | GPU-friendly; use only where FIPS mandates it |
| Salted SHA-256 or SHA-512 | No | Billions of guesses per second; never for passwords |

## Around the hash
- **Rate limits** per account and per source protect users and your CPU.
- **Breached-password checks.** The Pwned Passwords range API uses k-anonymity: send the first 5 hex characters of the password's SHA-1 and compare suffixes locally. NIST SP 800-63B-4 requires blocklist checks, drops composition rules, and sets a 15-character minimum for single-factor passwords (8 with MFA).

## Production failure modes
- **Login latency collapse.** Symptom: login p99 jumps from 60 ms to seconds during credential stuffing. Root cause: the argon2 package hashes on libuv's thread pool, 4 threads by default; at 50 ms per hash one process tops out near 80 hashes per second. Fix: rate limit before hashing, size UV_THREADPOOL_SIZE, isolate auth.
- **Memory exhaustion.** Root cause: 200 concurrent logins at 19 MiB need about 3.7 GiB. Fix: cap hashing concurrency.
- **Username enumeration by timing.** Symptom: unknown accounts answer in 2 ms, real ones in 60 ms. Fix: verify against a dummy hash.
- **Silent bcrypt truncation.** Symptom: passphrases sharing a 72-byte prefix all log in. Fix: migrate to Argon2id on login.

## Using the resource
The video ranks password storage approaches from plain text and reversible encryption up to salted slow hashes. Place each tier on the table above, note which property each step adds, and connect its bcrypt discussion to the 72-byte limit.

## Interview drill
"You inherit 3 million users hashed with unsalted SHA-256. Leadership wants Argon2id without forcing a password reset. Plan it."

**Strong answer.** Wrap every stored digest now as Argon2id of the peppered legacy digest, with a scheme marker, so no fast hash remains at rest. On each successful login, verify through the wrapped path, rehash the real password with the current scheme and drop the marker. Size capacity for 19 MiB per hash, add rate limits and breached-password checks, and force resets only for long-dormant accounts.

**Weak answer.** "Rehash each user at next login." Until every user logs in, millions of unsalted fast hashes stay at rest, and dormant accounts stay crackable indefinitely.

## Lab
Implement hashPassword and verifyLogin, then benchmark m=19456 with t=2 and m=47104 with t=1. Pass criterion: you report both timings, a hash created with t=1 and m=19456 is upgraded by verifyLogin, and unknown-user timing is within 10 percent of known-user timing over 100 attempts.
`,
    quiz: [
      [
        "A GPU has 24 GiB of memory. With Argon2id at m=19 MiB, roughly how many guesses can it hold in flight at once?",
        "About 1,290, since each guess needs its own 19 MiB block.",
        [
          "About 24,000, since each guess needs only 1 MiB of its block resident.",
          "About 129, since each guess keeps ten copies of its 19 MiB block.",
          "About 12,900, since blocks are compressed tenfold while guesses run.",
        ],
        "Memory hardness caps GPU parallelism: 24 GiB is 24,576 MiB, so at 19 MiB per Argon2id guess a card holds at most about 1,290 guesses at once.",
      ],
      [
        "Login p99 rises from 60 ms to several seconds during a credential-stuffing wave, while each auth pod uses about 4 cores. Which cause fits best?",
        "Argon2 work queues on libuv's default 4-thread pool, capping hashes per second per process.",
        [
          "The PHC strings exceed the database index size, so each user lookup falls back to a table scan.",
          "The salt is regenerated on every verify, so Argon2id must run twice to compare the results.",
          "Breached-password checks run on every login attempt, and the range API throttles the service.",
        ],
        "The argon2 package hashes on libuv's thread pool, 4 threads by default; at 50 ms per hash one process tops out near 80 hashes per second, so floods queue unless rate limits come first.",
      ],
      [
        "Why does OWASP list m=46 MiB with t=1 and m=19 MiB with t=2 as alternative Argon2id minimums?",
        "They give similar attack cost, trading memory per hash against the number of passes.",
        [
          "The first targets GPU servers and the second CPU servers, chosen by deployment hardware.",
          "The first is a maximum and the second a minimum, so settings must stay between them.",
          "The second adds a pass to offset the weaker salt that a smaller memory block requires.",
        ],
        "OWASP lists equivalent Argon2id minimum configurations with p=1, such as 46 MiB with t=1 and 19 MiB with t=2, that trade memory for passes; they are a floor to raise after benchmarking.",
      ],
      [
        "A team pre-hashes passwords with unsalted SHA-1 before bcrypt to avoid the 72-byte limit. What new risk does that create?",
        "Leaked SHA-1 hashes from other breaches can be tested directly as bcrypt inputs.",
        [
          "bcrypt rejects binary input, so all SHA-1 digests fail verification at login time.",
          "SHA-1 collisions let attackers log in with any password sharing a 20-byte prefix.",
          "bcrypt skips its cost factor for inputs shorter than 72 bytes, so hashing is fast.",
        ],
        "An unpeppered fast pre-hash before bcrypt lets attackers feed leaked fast hashes from other breaches straight into your bcrypt hashes, and raw digests must be encoded to avoid NUL bytes.",
      ],
      [
        "Why does verifyLogin run a full Argon2id verify against a dummy hash when the account does not exist?",
        "So unknown and known accounts take similar time, hiding which usernames exist.",
        [
          "So the rate limiter counts the attempt as a failure and blocks the source sooner.",
          "So Argon2id keeps its memory warm and the next real login meets its latency goal.",
          "So the dummy hash is upgraded to new parameters before any real user logs in.",
        ],
        "Returning early for unknown accounts makes them answer much faster than real ones, so verifying against a dummy hash equalizes timing and prevents username enumeration.",
      ],
    ],
  }),
  lesson({
    key: "argon2-qa",
    title: "Q&A workshop: Argon2 versus SHA-512 and API key fingerprints",
    minutes: 38,
    summary:
      "Decide when a secret needs a slow password hash and when a SHA-256 or HMAC-SHA-256 fingerprint is correct, and design prefixed API keys with indexed lookup and constant-time verification.",
    objectives: [
      "Classify secrets by entropy and choose Argon2id or a fast keyed fingerprint with a worked calculation",
      "Design an API key format with a scannable prefix, a lookup ID and a 256-bit secret",
      "Verify presented keys with HMAC-SHA-256 and timingSafeEqual in TypeScript",
    ],
    notes: `
## Why this matters in production
Some teams hash API keys with Argon2id because "secrets need slow hashes", then find they cannot look keys up by hash and add tens of milliseconds to every request. Others store short promo codes as plain SHA-256 and lose them all to a brute force in minutes. Both mistakes ignore one number: the secret's entropy.

## Entropy decides
A slow hash multiplies the cost of each guess, which helps only when the attacker can enumerate likely values. Human passwords sit in a guessable space of perhaps 10^9 to 10^12 candidates, so cost per guess decides the outcome.

A CSPRNG secret with 128 or more bits cannot be enumerated at any hash speed: at 10^12 guesses per second, 2^128 (about 3.4 x 10^38) guesses take about 1.1 x 10^19 years. A fast hash is then enough. It is deterministic, so the database can index it for O(1) lookup, and it costs microseconds. No salt is needed, because no precomputed table over 2^128 values can exist.

The boundary cases cause incidents:
- **Short human-typed codes.** An 8-character promo code over a 32-symbol alphabet has 40 bits, about 1.1 x 10^12 values; at 10^10 SHA-256 hashes per second that falls in about 110 seconds. Use long random codes, or HMAC under a server-side key plus redemption limits.
- **Session tokens and reset links.** Generate 256 bits and store only the fingerprint, so a database leak hands out no live sessions.
- **Six-digit one-time codes.** About 20 bits; only short lifetimes and attempt limits protect them.

## SHA-256 or HMAC-SHA-256
Plain SHA-256 is sufficient for 256-bit random keys. HMAC-SHA-256 under a key in the secret store or KMS adds one property: a database dump alone cannot be used to test candidate keys offline. That covers secrets with less entropy than intended, at no request-time cost.

Comparing two SHA-256 digests with \`===\` leaks how many leading bytes match, but an attacker cannot steer digest bytes, so the leak is hard to use. The real danger is comparing raw secrets or MACs that an attacker adjusts byte by byte. \`timingSafeEqual\` on equal-length buffers is cheap and ends the argument.

~~~text
 lly_live_  3f9a0c1d2e4b5a69  _  Qm4yZk... (43 base64url chars = 256 bits)
 |-------|  |--------------|     |------------------------------------|
  prefix     key ID, public       secret, shown once, never stored
     |             +--> indexed row lookup
     |                                  secret --> HMAC-SHA-256(pepper, keyId.secret)
     |                                             compared with timingSafeEqual
     +--> secret scanners, push protection, log redaction, live versus test
~~~

~~~typescript
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";

const KEY_RE = /^lly_live_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;
const ZERO = Buffer.alloc(32); // stand-in so a missing row still costs one comparison

// Binding the key ID into the MAC stops a secret from being replayed under another ID.
const fingerprint = (pepper: Buffer, keyId: string, secret: string): Buffer =>
  createHmac("sha256", pepper).update(keyId + "." + secret, "utf8").digest();

export function issueKey(pepper: Buffer): { display: string; keyId: string; fp: Buffer } {
  const keyId = randomBytes(8).toString("hex");
  const secret = randomBytes(32).toString("base64url"); // 256 bits, 43 chars, no padding
  // Show display once; persist only keyId and fp.
  return { display: "lly_live_" + keyId + "_" + secret, keyId, fp: fingerprint(pepper, keyId, secret) };
}

export async function verifyKey(db: Pool, pepper: Buffer, presented: string): Promise<string | null> {
  const m = KEY_RE.exec(presented);
  const keyId = m?.[1];
  const secret = m?.[2];
  if (keyId === undefined || secret === undefined) return null; // malformed: no database call
  const { rows } = await db.query<{ tenant_id: string; fingerprint: Buffer; revoked_at: Date | null }>(
    "SELECT tenant_id, fingerprint, revoked_at FROM api_keys WHERE key_id = $1",
    [keyId],
  );
  const row = rows[0];
  const expected = row?.fingerprint ?? ZERO;
  const actual = fingerprint(pepper, keyId, secret);
  // timingSafeEqual throws on unequal lengths, so check length first.
  const match = expected.length === actual.length && timingSafeEqual(expected, actual);
  return match && row !== undefined && row.revoked_at === null ? row.tenant_id : null;
}
~~~

| Secret | Typical entropy | Storage | Lookup |
| --- | --- | --- | --- |
| User password | 20 to 40 bits in practice | Argon2id, salt and pepper | By account, then verify |
| CSPRNG API key or session token | 128 to 256 bits | SHA-256 or HMAC-SHA-256 | Index on key ID or fingerprint |
| Human-typed promo code | 30 to 50 bits | HMAC-SHA-256, redemption limits | Index on fingerprint |
| Six-digit one-time code | About 20 bits | Short-lived, attempt-limited | By account and challenge |

## Production failure modes
- **Slow hash on every API call.** Symptom: API p50 grows by tens of milliseconds. Root cause: Argon2id or bcrypt on high-entropy keys, plus scanning rows because salted hashes cannot be indexed. Fix: an indexed key ID and an HMAC fingerprint.
- **Promo codes cracked from a dump.** Symptom: codes redeemed by accounts that never received them. Root cause: short codes as plain SHA-256. Fix: HMAC under a server key, longer codes, per-account limits.
- **Keys in edge logs.** Root cause: Authorization headers logged verbatim. Fix: redact by prefix pattern, rotate exposed keys.
- **Pepper rotated without versioning.** Symptom: every key fails after a deploy. Fix: a pepper version per row.

## Using the resource
The accepted answer weighs Argon2 against a fast SHA-2 hash for a specific case. Identify which assumption about the secret drives its recommendation, test it against each row of the table, and write one sentence on how the answer changes for a 40-bit promo code.

## Interview drill
"Our API keys are 32 random bytes stored with bcrypt. Each request bcrypt-compares the tenant's keys one by one and p99 is 400 ms. A teammate proposes plain SHA-256. Evaluate."

**Strong answer.** SHA-256 is sufficient for 256-bit random keys because the space cannot be enumerated; bcrypt adds cost without security and prevents indexed lookup. Add a prefix and public key ID, store HMAC-SHA-256 under a KMS-held key in case entropy assumptions break, compare with timingSafeEqual, and migrate by computing the new fingerprint on each key's next successful use, then rotating keys unused after a deadline.

**Weak answer.** "Never use fast hashes for secrets; buy bigger servers." It applies password reasoning to high-entropy secrets and keeps the latency and the unindexable design.

## Lab
Create an api_keys table with key_id, fingerprint as bytea, tenant_id and revoked_at, then implement issueKey and verifyKey. Pass criterion: EXPLAIN shows an index scan on key_id, a revoked key is rejected, malformed keys cause zero queries, and you have an entropy calculation for your own promo or invite codes.
`,
    quiz: [
      [
        "An 8-character promo code uses a 32-symbol alphabet and is stored as plain SHA-256. At 10^10 hashes per second, how long does exhausting the space take?",
        "About 110 seconds, because the space is 2^40 values.",
        [
          "About 31 hours, because the space is 2^50 values.",
          "About 3.7 years, because the space is 2^60 values.",
          "About 14 seconds, because the space is 2^37 values.",
        ],
        "32^8 is 2^40, about 1.1 x 10^12 codes, so at 10^10 SHA-256 hashes per second the whole space falls in about 110 seconds; short codes need an HMAC under a server key and rate limits.",
      ],
      [
        "Why can a 256-bit random API key be stored as an unsalted SHA-256 fingerprint?",
        "Its space is too large to enumerate or precompute, so a fast hash adds no weakness.",
        [
          "SHA-256 mixes in an internal random salt, so identical keys already hash differently.",
          "The key prefix acts as a salt, so each environment produces a distinct hash table.",
          "timingSafeEqual requires unsalted digests, since it rejects inputs of unequal length.",
        ],
        "A CSPRNG secret of 128 bits or more cannot be enumerated at any hash speed, so a deterministic SHA-256 or HMAC-SHA-256 fingerprint is safe and allows indexed O(1) lookup without a salt.",
      ],
      [
        "API p99 is 400 ms because keys are bcrypt-hashed and each request bcrypt-compares candidate rows. Which change fixes it without weakening security?",
        "Look up by a public key ID and compare an HMAC-SHA-256 fingerprint in constant time.",
        [
          "Lower the bcrypt cost to 4 so each comparison is fast while keeping the same storage.",
          "Cache verified plaintext keys in Redis for an hour so repeat requests skip bcrypt.",
          "Switch to Argon2id with t=1, which verifies faster than bcrypt at equal security.",
        ],
        "High-entropy API keys are best stored as HMAC-SHA-256 fingerprints with an indexed public key ID, which removes the slow hash and the candidate scan while staying secure.",
      ],
      [
        "What does HMAC-SHA-256 under a KMS-held key add over plain SHA-256 for API key fingerprints?",
        "A database dump alone cannot be used to test candidate keys offline.",
        [
          "Lookups become O(1), which plain SHA-256 fingerprints cannot offer with an index.",
          "Fingerprints become reversible by the KMS, so lost keys can be shown to users again.",
          "Each request becomes slower by design, which rate-limits online guessing of keys.",
        ],
        "An HMAC fingerprint under a server-side key means a database dump alone cannot be used to check guesses offline, which protects secrets whose entropy turns out lower than intended.",
      ],
      [
        "What is the main purpose of a fixed prefix such as lly_live_ on issued API keys?",
        "Scanners and log redaction can detect leaked keys, and live keys are told from test keys.",
        [
          "It raises the key's entropy, so fewer random bytes are needed in the secret portion.",
          "It serves as the fingerprint salt, so keys from different products hash differently.",
          "It encodes the tenant ID, so the server can skip the database lookup for each request.",
        ],
        "A fixed key prefix gives secret scanners, push protection custom patterns and log redaction a precise pattern, and it distinguishes live keys from test keys.",
      ],
    ],
  }),
  lesson({
    key: "distroless",
    title: "Minimal, non-root and distroless runtime images",
    minutes: 40,
    summary:
      "Shrink the runtime attack surface with minimal or distroless images, a numeric non-root UID, a read-only root filesystem, no capabilities and seccomp RuntimeDefault, and verify each control from Bash.",
    objectives: [
      "Write a Kubernetes securityContext for a Node.js service that passes the restricted Pod Security Standard",
      "Explain which post-exploitation steps each runtime control blocks",
      "Verify image user, packages and vulnerabilities, and debug shell-less containers with ephemeral containers",
    ],
    notes: `
## Why this matters in production
Assume an attacker gets code execution in your Node.js API through a malicious dependency. With a shell, a package manager, curl and root, they install tools and pivot. With no shell, no root, no writable filesystem and no capabilities, most post-exploitation playbooks fail at the first step.

## What a minimal image removes
A general-purpose base image ships a shell, coreutils, a package manager and hundreds of packages the service never calls: attacker tooling after a compromise and a source of scanner findings. Distroless images (Google's distroless project, Chainguard's Wolfi-based images and similar) contain the language runtime, CA certificates, timezone files and little else. Many publish a nonroot variant whose user is UID 65532. Build in a separate stage with full tooling and copy only the output into the minimal base.

## Runtime controls in Kubernetes
- **runAsNonRoot with a numeric runAsUser.** The kubelet refuses to run the container as UID 0. If the image user is a name, the kubelet cannot verify it and refuses to start, so set runAsUser explicitly.
- **readOnlyRootFilesystem.** Dropped payloads and file edits fail. Mount an emptyDir for paths the app writes, such as /tmp.
- **allowPrivilegeEscalation: false.** Sets the kernel's no_new_privs flag, so setuid binaries cannot raise privileges.
- **capabilities drop ALL.** Listen on 8080 instead of adding NET_BIND_SERVICE.
- **seccompProfile RuntimeDefault.** Blocks syscalls the runtime's default profile denies, a common ingredient of kernel exploits. Kubernetes leaves pods unconfined unless asked.
- **automountServiceAccountToken: false** when the pod never calls the Kubernetes API.

The restricted Pod Security Standard requires most of these; label the namespace so admission rejects non-compliant pods, starting in warn mode.

~~~text
 attacker has RCE in the api process
   +-- spawn a shell or curl ......... no binaries in the image (distroless)
   +-- install tools ................. no package manager, root FS read-only
   +-- become root via setuid ........ non-root UID + no_new_privs
   +-- raw sockets, mount tricks ..... capabilities: drop ALL
   +-- rare syscalls for a kernel bug  seccomp RuntimeDefault
   +-- call the Kubernetes API ....... no service account token mounted
   +-- reach other services .......... NetworkPolicy (next lesson)
~~~

~~~yaml
apiVersion: v1
kind: Namespace
"metadata":
  name: billing
  labels:
    pod-security.kubernetes.io/enforce: restricted # admission rejects non-compliant pods
---
apiVersion: apps/v1
kind: Deployment
"metadata":
  name: invoices-api
  namespace: billing
spec:
  replicas: 3
  selector:
    matchLabels: { app: invoices-api }
  template:
    "metadata":
      labels: { app: invoices-api }
    spec:
      automountServiceAccountToken: false # no Kubernetes API access from this pod
      securityContext:
        runAsNonRoot: true
        runAsUser: 65532 # numeric, so the kubelet can verify it is not root
        runAsGroup: 65532
        seccompProfile: { type: RuntimeDefault }
      containers:
        - name: api
          image: registry.internal/ledgerly/invoices-api # the deploy job pins the signed digest
          ports: [{ containerPort: 8080 }] # unprivileged port, no NET_BIND_SERVICE
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: ["ALL"] }
          volumeMounts: [{ name: tmp, mountPath: /tmp }]
          resources:
            requests: { cpu: 250m, memory: 256Mi }
            limits: { memory: 512Mi }
      volumes:
        - name: tmp
          emptyDir: { medium: Memory, sizeLimit: 64Mi } # tmpfs counts against the memory limit
~~~

The deploy job runs kubectl -n billing set image deployment/invoices-api api="$IMAGE@$DIGEST" with the digest it built and signed, so the running pod never resolves a mutable tag. Then verify the image and the running pod:

~~~bash
#!/usr/bin/env bash
set -euo pipefail
IMAGE="registry.internal/ledgerly/invoices-api@sha256:$DIGEST"

# 1) The image user must be a non-zero number.
docker image inspect "$IMAGE" | jq -e '.[0].Config.User | test("^[1-9][0-9]*(:[0-9]+)?$")'

# 2) No shell or package manager in the package inventory.
if syft "$IMAGE" -o json | jq -e '.artifacts[] | select(.name | test("^(bash|dash|busybox|apk-tools|apt)$"))' > /dev/null; then
  echo "shell or package manager present" >&2; exit 1
fi

# 3) Fixable high-severity vulnerabilities and manifest misconfigurations.
trivy image --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 "$IMAGE"
trivy config --exit-code 1 k8s/

# 4) What the API server actually stored for the running pod.
kubectl -n billing get pod -l app=invoices-api -o jsonpath='{.items[0].spec.containers[0].securityContext}'
~~~

Without a shell, \`kubectl exec\` cannot open one. Use an ephemeral container: \`kubectl debug -it <pod> --image=busybox --target=api --profile=restricted\` shares the target's process namespace and satisfies the restricted profile.

| Control | Removes from the attacker | Typical breakage | Fix |
| --- | --- | --- | --- |
| Distroless base | Shell, package manager, curl | No exec shell | Ephemeral debug containers |
| Non-root numeric UID | Root-owned files, escape paths | Ports below 1024 | Listen on 8080 |
| Read-only root FS | Dropped binaries, tampering | Libraries writing caches | emptyDir for cache paths |
| Drop ALL capabilities | Raw sockets, chown | Tools that ping | Add back one, with a reason |
| seccomp RuntimeDefault | Rare exploit syscalls | Some profilers | A Localhost profile |

## Production failure modes
- **CreateContainerConfigError after hardening.** Symptom: the event says runAsNonRoot cannot be verified for a non-numeric user. Fix: a numeric runAsUser.
- **Crash loop with a read-only file system error.** Root cause: a framework writes a cache under the app directory. Detection: startup logs. Fix: point the cache at an emptyDir.
- **OOMKilled with a memory-backed emptyDir.** Root cause: tmpfs files are charged to the container's memory limit. Fix: a sizeLimit and headroom, or a disk-backed emptyDir.
- **Zero CVEs, attacker still pivots.** Root cause: a mounted token with broad RBAC and open egress. Fix: no token automount, NetworkPolicies.

## Using the resource
The video explains what a distroless container is and how it differs from a full OS base. Map each missing piece to a line of the attacker diagram, then note what distroless alone does not cover: the securityContext work in this lesson.

## Interview drill
"A Node.js service runs as root on a full Debian image. You have one sprint. What do you change, in what order, and how do you prove it?"

**Strong answer.** First the manifest-only changes: numeric non-root UID, allowPrivilegeEscalation false, drop ALL, seccomp RuntimeDefault, no token automount. Next find write paths and enable the read-only root filesystem with emptyDir mounts. Then move to a digest-pinned distroless nonroot base through a multi-stage build. Enforce the restricted profile in warn mode, then enforce mode, and prove it with trivy config, the inspect script and the stored securityContext.

**Weak answer.** "Switch to Alpine, because smaller images are secure." Alpine still ships a busybox shell and apk and runs as root by default; size is not the control.

## Lab
Apply the manifest to a local cluster with a test image. Pass criterion: the pod runs in the restricted namespace, removing runAsNonRoot makes admission reject it, trivy config reports no high findings, and a restricted ephemeral debug container can list the api process.
`,
    quiz: [
      [
        "After adding runAsNonRoot: true, a pod fails because the image's non-numeric user cannot be verified as non-root. What fixes it?",
        "Set runAsUser to the image's numeric UID, such as 65532, in the securityContext.",
        [
          "Add the NET_BIND_SERVICE capability so the named user can bind the service port.",
          "Set allowPrivilegeEscalation to true so the kubelet can resolve the user name.",
          "Remove readOnlyRootFilesystem so the kubelet can read the image's passwd file.",
        ],
        "The kubelet enforces runAsNonRoot by checking the UID, so an image whose user is a name cannot be verified and needs an explicit numeric runAsUser.",
      ],
      [
        "A hardened Next.js pod crash-loops with a read-only file system error at startup. What is the right fix?",
        "Mount an emptyDir at the cache path the framework writes to and keep the root read-only.",
        [
          "Set readOnlyRootFilesystem to false for that container, since the app needs to write files.",
          "Run the container as UID 0 so it can write past the read-only root filesystem mount.",
          "Add the DAC_OVERRIDE capability so the process is allowed to write to read-only mounts.",
        ],
        "A read-only root filesystem blocks dropped payloads and tampering; paths an app must write, such as /tmp or a framework cache, get their own emptyDir mounts.",
      ],
      [
        "What is the main operational cost of moving a service to a distroless base image?",
        "No shell for kubectl exec, so debugging moves to ephemeral debug containers.",
        [
          "No CA certificates, so outbound TLS needs certificates mounted from a ConfigMap.",
          "No dynamic linker, so the Node.js runtime must be compiled as a static binary.",
          "No timezone files, so every service must log timestamps in the node's local time.",
        ],
        "Distroless images keep the runtime, CA certificates and timezone files but drop the shell and package manager, so debugging uses kubectl debug with an ephemeral container.",
      ],
      [
        "What does allowPrivilegeEscalation: false do at the kernel level?",
        "It sets no_new_privs, so setuid binaries cannot grant the process more privileges.",
        [
          "It drops every Linux capability, which makes a separate capabilities list redundant.",
          "It enables the RuntimeDefault seccomp profile for the container automatically.",
          "It maps the container's root user to an unprivileged user ID on the host node.",
        ],
        "allowPrivilegeEscalation: false sets the kernel's no_new_privs flag, so executing a setuid binary cannot raise the process's privileges.",
      ],
      [
        "A pod mounts a memory-backed emptyDir at /tmp and gets OOMKilled during large uploads. Why?",
        "Files written to tmpfs are charged to the container's memory limit.",
        [
          "emptyDir volumes are capped at 64 KiB unless a storage class raises the cap.",
          "Memory-backed volumes mirror every write to disk, doubling memory pressure.",
          "The kubelet evicts pods whose emptyDir exceeds the node's swap allowance.",
        ],
        "A memory-backed emptyDir is tmpfs, and its files count against the container's memory limit, so it needs a sizeLimit and headroom in the limit.",
      ],
    ],
  }),
  lesson({
    key: "network-policies",
    title: "Kubernetes network policies for runtime isolation",
    minutes: 76,
    summary:
      "Isolate Kubernetes workloads with default-deny ingress and egress, explicit DNS, label-based allows and metadata blocking, prove enforcement with a probe matrix, and place mesh mTLS alongside policy.",
    objectives: [
      "Write default-deny ingress and egress NetworkPolicies with explicit kube-dns and label-based allows",
      "Explain selection, additive evaluation, selector AND versus OR, and the both-ends rule",
      "Build a probe matrix that proves allowed paths work and denied paths fail",
    ],
    notes: `
## Why this matters in production
A Kubernetes cluster is a flat network by default: every pod can reach every other pod and many node and cloud endpoints. One compromised pod can scan the cluster, connect to databases it never needed and query the cloud metadata service. NetworkPolicies turn a namespace into explicit, reviewable paths that still hold after the application is compromised.

## The model
- **Selection isolates.** A pod is non-isolated until a policy selects it. Once a policy selects it with Ingress in policyTypes, only ingress some policy allows gets in; the same holds for Egress. An "allow" policy therefore also blocks everything it does not list for the pods it selects.
- **Policies are additive.** No deny rules, no ordering; the union of all selecting policies is open.
- **Both ends must agree.** Pod-to-pod traffic needs an egress allow at the source and an ingress allow at the destination. Replies on allowed connections are permitted automatically.
- **AND versus OR.** A namespaceSelector and podSelector in the same \`from\` or \`to\` element are ANDed. As two list items they are ORed, allowing every pod in the matching namespaces plus matching pods in your own namespace.
- **The CNI enforces.** Calico, Cilium and Antrea do; plain flannel does not; on EKS the VPC CNI enforces only when its network policy feature is enabled. hostNetwork pods are generally outside policy.
- **ipBlock is for cluster-external addresses.** When allowing internet egress, put \`169.254.169.254/32\` and private ranges in its except list.

~~~text
 namespace billing: default deny for ingress and egress
 +------------------------------------------------------------------+
 |  web (app=web) ---TCP 8080---> invoices-api (app=invoices-api)   |
 |  egress allow to api           ingress allow from app=web        |
 |                                egress allow to app=postgres      |
 |                                        +---TCP 5432---> postgres |
 |                                          (ingress from api only) |
 +---------------|--------------------------------------------------+
                 | UDP and TCP 53, every pod
                 v
        kube-dns (kube-system)    X 169.254.169.254    X other namespaces
~~~

~~~yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
"metadata": { name: default-deny-all, namespace: billing }
spec:
  podSelector: {} # every pod in the namespace
  policyTypes: [Ingress, Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
"metadata": { name: allow-dns, namespace: billing }
spec:
  podSelector: {}
  policyTypes: [Egress]
  egress:
    - to:
        - namespaceSelector: # same list element as podSelector, so both must match
            matchLabels: { kubernetes.io/metadata.name: kube-system }
          podSelector:
            matchLabels: { k8s-app: kube-dns }
      ports:
        - { protocol: UDP, port: 53 }
        - { protocol: TCP, port: 53 } # truncated answers retry over TCP
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
"metadata": { name: invoices-api, namespace: billing }
spec:
  podSelector:
    matchLabels: { app: invoices-api }
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        - podSelector: { matchLabels: { app: web } } # same namespace only
      ports: [{ protocol: TCP, port: 8080 }]
  egress:
    - to:
        - podSelector: { matchLabels: { app: postgres } }
      ports: [{ protocol: TCP, port: 5432 }]
~~~

The web pods need a mirror-image egress policy to the api on 8080, and postgres an ingress policy from the api on 5432. The API server sets \`kubernetes.io/metadata.name\` to each namespace's name, so no other namespace can claim it. Pod labels are weaker: anyone who can create a pod in billing can label it \`app=invoices-api\` and inherit its access, so deploy rights are part of the policy.

## Proving it works
An untested policy is a guess. Run a probe matrix after every change and as a release gate, from short-lived pods carrying real workload labels:

~~~bash
#!/usr/bin/env bash
# Probe matrix rows: "source-labels target port expected". Exits non-zero on any mismatch.
set -euo pipefail
NS=billing
PROBE_IMAGE="nicolaka/netshoot@sha256:$NETSHOOT_DIGEST"   # pinned debug image that ships nc
fail=0
while read -r labels target port expected; do
  if kubectl -n "$NS" run "probe-$RANDOM" --rm -i --quiet --restart=Never \\
       --image="$PROBE_IMAGE" --labels="$labels" -- nc -z -w 3 "$target" "$port" > /dev/null 2>&1; then
    got=open
  else
    got=blocked
  fi
  if [ "$got" != "$expected" ]; then
    echo "FAIL $labels -> $target:$port expected $expected, got $got"
    fail=1
  fi
done <<'EOF'
app=web invoices-api 8080 open
app=web postgres 5432 blocked
app=invoices-api postgres 5432 open
app=invoices-api 169.254.169.254 80 blocked
app=invoices-api kube-dns.kube-system.svc 53 open
app=batch invoices-api 8080 blocked
EOF
exit "$fail"
~~~

If the namespace enforces the restricted Pod Security Standard, give the probe a compliant securityContext through kubectl's overrides option.

| Layer | Identity basis | Gap |
| --- | --- | --- |
| NetworkPolicy | Labels, namespaces, IP blocks (L3 and L4) | Labels claimed by anyone who creates pods; no L7 |
| Mesh mTLS and authorization | Certificate-backed workload identity, methods, paths | Bypassed without a proxy or with NET_ADMIN |
| Cluster-scoped admin policies | Guardrails namespace owners cannot override | Upstream AdminNetworkPolicy is alpha |

A mesh complements NetworkPolicy: policy answers "may these addresses talk on this port", mTLS answers "is this peer the frontend service account, and may it POST here". A pod with NET_ADMIN can bypass sidecar redirection, so NetworkPolicy stays as the floor.

## Production failure modes
- **DNS outage after default deny.** Symptom: every service fails name resolution at once. Root cause: default deny shipped before allow-dns, UDP only, or a NodeLocal DNSCache address left out. Detection: the probe matrix in staging. Fix: ship both together, both protocols, the resolver pods actually use.
- **Accidental OR.** Symptom: monitoring pods reach postgres. Root cause: the two selectors as separate list items. Fix: one element with both, linted in CI.
- **Policies applied, nothing blocked.** Root cause: the CNI does not enforce them. Detection: blocked rows show open. Fix: enable enforcement; keep the matrix as a gate.
- **Metadata reachable through an internet allow.** Root cause: an ipBlock of 0.0.0.0/0 with no except list. Fix: except \`169.254.169.254/32\` and private ranges, plus IMDSv2 with hop limit 1.

## Using the resource
The video walks through NetworkPolicies with default-deny and label-based examples. Reproduce each on a local cluster with an enforcing CNI and write down which pods each policy isolates, for which direction, and what the union allows. Check which CNI the demo uses, since that decides whether the YAML behaves the same for you.

## Interview drill
"Roll out default-deny NetworkPolicies across 40 namespaces owned by 12 teams without an outage. How?"

**Strong answer.** Collect real flows for one to two weeks from CNI flow logs or mesh telemetry, generate per-workload allow policies and review them with owners. An allow policy isolates the pods it selects, so each must be complete before it ships; use audit modes where available. Ship allow-dns with default deny namespace by namespace, low risk first, gated by the probe matrix, with rollback by deleting the deny policy and a cluster-scoped guardrail for the metadata address.

**Weak answer.** "Apply default deny everywhere on Friday and let teams open what breaks." It causes a cluster-wide outage starting with DNS, and teams respond with broad allows that undo the isolation.

## Lab
On a local cluster with Calico or Cilium, deploy listening stand-ins for web, invoices-api and postgres, apply the three policies plus the two mirror policies, and run the matrix. Pass criterion: all six rows match, deleting allow-dns turns the DNS row to blocked, and you can explain from the kubectl describe output what the DNS rule allows once its two selectors are split into separate list items.
`,
    quiz: [
      [
        "A team applies only one policy: it selects app=invoices-api with policyTypes [Ingress] and allows TCP 8080 from app=web. What happens to ingress from app=batch pods?",
        "It is blocked, because selecting the api pods for Ingress isolates them beyond the allows.",
        [
          "It is allowed, because no default-deny policy exists in the namespace for ingress traffic.",
          "It is allowed until an egress policy that selects the batch pods is applied in the namespace.",
          "It is blocked only for UDP, because a TCP allow implicitly admits other TCP sources as well.",
        ],
        "A pod becomes isolated for a direction as soon as any policy selects it with that policy type, so an allow policy also blocks every source it does not list.",
      ],
      [
        "A from list has a namespaceSelector (team=monitoring) and a podSelector (app=prometheus) as two separate items. What does it allow?",
        "Every pod in monitoring namespaces, plus prometheus pods in the policy's own namespace.",
        [
          "Only prometheus-labeled pods that run inside namespaces labeled team=monitoring.",
          "Nothing, because separate selector items under from cancel each other out entirely.",
          "Every pod in the cluster, because a podSelector without a namespace matches all.",
        ],
        "Selectors in the same from or to element are ANDed, while separate list items are ORed, so splitting them widens the rule to whole namespaces plus same-namespace pods.",
      ],
      [
        "Pod A's egress policy allows TCP 5432 to app=postgres, but connections time out. The postgres pods are selected by a default-deny policy. What is missing?",
        "An ingress rule on the postgres pods that allows TCP 5432 from pod A's labels.",
        [
          "An egress rule on the postgres pods that allows replies back to pod A's labels.",
          "A DNS allow on the postgres pods so they can resolve pod A before accepting it.",
          "An ipBlock rule for pod A's IP, since pod selectors work only in ingress rules.",
        ],
        "Pod-to-pod traffic needs an egress allow at the source and an ingress allow at the destination, while replies on allowed connections are permitted automatically.",
      ],
      [
        "What does service mesh mTLS authorization add that NetworkPolicy cannot provide?",
        "Certificate-backed workload identity and rules on methods and paths.",
        [
          "Protection that holds even for pods with NET_ADMIN that rewrite their own iptables.",
          "Default deny for DNS traffic, which NetworkPolicy cannot express for UDP port 53.",
          "Blocking of the cloud metadata IP, which NetworkPolicy ipBlock rules cannot match.",
        ],
        "NetworkPolicy works on labels, namespaces, addresses and ports, while mesh mTLS adds cryptographic workload identity and L7 rules; sidecars can be bypassed with NET_ADMIN, so policy stays as the floor.",
      ],
      [
        "Default-deny egress and allow-dns are applied, yet a probe labeled app=invoices-api reaches 169.254.169.254. The CNI enforces policy. Which cause is most likely?",
        "Another policy selecting the pod allows 0.0.0.0/0 egress without excluding that IP.",
        [
          "Default-deny egress exempts link-local addresses because the kubelet uses them.",
          "The allow-dns rule also opens all traffic to kube-system's whole address range.",
          "ipBlock rules are evaluated before pod selectors, so the DNS allow overrides deny.",
        ],
        "Policies are additive, so any selecting policy that allows 0.0.0.0/0 egress without an except entry for 169.254.169.254/32 reopens the metadata service.",
      ],
    ],
  }),
  lesson({
    key: "zero-trust",
    title: "Zero-trust runtime architecture",
    minutes: 34,
    summary:
      "Apply zero-trust principles to a multi-tenant SaaS: verify every request with workload identity and mTLS, grant least privilege per service, authorize continuously, and use device context for people.",
    objectives: [
      "Explain the NIST SP 800-207 tenets and the policy engine, administrator and enforcement point roles",
      "Configure strict mTLS and identity-based service authorization with SPIFFE-style identities",
      "Map zero-trust controls onto each trust boundary of the course's SaaS",
    ],
    notes: `
## Why this matters in production
Perimeter security trusts anything inside the network. Most modern breaches start with something already inside: a phished laptop, a compromised dependency, a stolen CI token. Zero trust removes network location as a source of trust, so an attacker who lands inside still needs a valid identity, for one resource, under current policy, on every request.

## The principles, concretely
NIST SP 800-207 defines zero trust as tenets, not a product. The ones that change engineering work:
- **Every resource is protected on its own.** The invoices API authenticates callers even from its own namespace.
- **Communication is secured regardless of location.** Service-to-service traffic uses mutual TLS.
- **Access is per session or request, with least privilege.** Short-lived credentials, narrow scopes.
- **Policy is dynamic.** Decisions use identity, device posture, behavior and environment.
- **Assets are monitored and decisions logged**, so policy improves from evidence.

The architecture separates a policy engine that decides, a policy administrator that issues or revokes session credentials, and policy enforcement points (gateways, proxies, sidecars, middleware) that allow or block each request.

## Workload identity and mTLS
Services need identities that do not depend on IP addresses. A SPIFFE ID is a URI with the spiffe scheme, a trust domain and a path, for example trust domain \`ledgerly.internal\` with path \`/ns/billing/sa/invoices-api\`. Its identity document (SVID) is usually a short-lived X.509 certificate issued after node and workload attestation, by SPIRE or by a mesh such as Istio from the pod's ServiceAccount. Certificates rotate within hours, so a stolen one expires without a revocation step.

With mutual TLS both sides prove identity and authorization rules name identities: a pod without a valid certificate cannot call the API, and a compromised web pod can call only what the web identity may. Identity is not authorization, though. The API must still check a tenant-scoped user token on each request in its domain layer, or any authenticated service can read every tenant.

~~~text
 user + device --OIDC, passkey, posture--> edge PEP (identity-aware proxy or gateway)
                                               | per-request token with tenant scope
                                               v
 +------------ mesh: strict mTLS, SPIFFE-style identities --------------+
 | web (sa/frontend) --mTLS--> invoices-api sidecar PEP --mTLS--> db    |
 |                      allow: frontend -> GET, POST /v1/invoices*      |
 |                      allow: invoice-mailer -> GET /v1/invoices/*     |
 |                      deny: every other identity and plaintext        |
 +--------------------------------|-------------------------------------+
                                  v
          policy engine <-- signals: identity, device, risk, audit logs
~~~

## Enforcing it in the mesh
In Istio (vendor-specific), principals are trust-domain paths without the scheme, and the default trust domain is \`cluster.local\`. STRICT PeerAuthentication refuses plaintext. Once an ALLOW AuthorizationPolicy applies to a workload, requests matching none of its rules get HTTP 403. In ambient mode, method and path rules need a waypoint proxy.

~~~yaml
apiVersion: security.istio.io/v1
kind: PeerAuthentication
"metadata": { name: strict-mtls, namespace: billing }
spec:
  mtls: { mode: STRICT } # plaintext from any pod is refused
---
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
"metadata": { name: invoices-api, namespace: billing }
spec:
  selector:
    matchLabels: { app: invoices-api }
  action: ALLOW # unmatched requests are denied once this policy applies
  rules:
    - from:
        - source: { principals: ["cluster.local/ns/web/sa/frontend"] }
      to:
        - operation: { methods: ["GET", "POST"], paths: ["/v1/invoices*"] }
    - from:
        - source: { principals: ["cluster.local/ns/workers/sa/invoice-mailer"] }
      to:
        - operation: { methods: ["GET"], paths: ["/v1/invoices/*"] } # read-only
~~~

Each workload needs its own ServiceAccount; a shared default account makes every caller look the same.

## People and devices
For employees, replace VPN-as-trust with an identity-aware proxy in front of admin tools: phishing-resistant MFA (passkeys or security keys), a managed healthy device, just-in-time elevation and step-up authentication for actions such as exporting a tenant. Customers get short-lived access tokens, refresh token rotation, revocation within minutes, and re-authentication on risk signals such as a new device. Authorization runs on every request, not once at login.

| Boundary in the course's SaaS | Zero-trust control | Trade-off |
| --- | --- | --- |
| Internet to web app | OIDC with PKCE, short sessions, CSP, rate limits | More re-authentication friction |
| Web to invoices API | Strict mTLS, identity allow rules, tenant-scoped tokens in the domain layer | Mesh and CA operations, proxy latency |
| API to PostgreSQL | Per-service database role, RLS with transaction tenant context | Role sprawl to manage |
| Worker to internet | Default-deny egress, proxy allowlist, SSRF guard | Proxy must scale and stay available |
| CI to cloud | OIDC federation with subject conditions | Trust policies to review per repository |
| Admins to production | Identity-aware proxy, device posture, just-in-time elevation | Device management program required |

## Production failure modes
- **PERMISSIVE forever.** Symptom: plaintext connections still succeed. Root cause: mTLS left PERMISSIVE after migration. Detection: mesh telemetry for non-mTLS connections. Fix: STRICT per namespace with a deadline.
- **Wildcard principals.** Symptom: any workload can call billing. Root cause: a rule allowing every principal or a whole namespace. Fix: explicit service accounts, policy review in CI.
- **Shared service accounts.** Symptom: rules cannot tell callers apart. Fix: one ServiceAccount per workload.
- **Identity without authorization.** Symptom: mTLS everywhere, yet a compromised worker reads every tenant's invoices. Root cause: services trust any authenticated peer. Fix: check tenant-scoped tokens in the domain layer.

## Using the resource
The video gives a short overview of zero trust. Pause at each principle and write the control from the mapping table that implements it, plus how you would detect that control failing. Where the video stays abstract, use the NIST SP 800-207 roles to name the decision and enforcement points.

## Interview drill
"Leadership says we are zero trust because we use a VPN with MFA. A penetration tester on the VPN reached the internal invoices API without credentials. What do you propose?"

**Strong answer.** The VPN is a perimeter: MFA at the door, then flat trust. Put strict mTLS with per-workload identities in front of internal services, add ALLOW policies per service, require a tenant-scoped user token on every API request, and move admin tools behind an identity-aware proxy with device posture, retiring the VPN gradually. Start with paths to tenant data and track the share of mTLS traffic and unauthenticated endpoints found by internal scans.

**Weak answer.** "Add a second MFA prompt to the VPN and split the VPN subnet." It still grants trust by network location, so the next foothold inside the subnet reaches the same API.

## Lab
On a local cluster with Istio, deploy invoices-api, a frontend and a third workload, each with its own ServiceAccount, and apply both manifests. Pass criterion: a pod without a sidecar cannot connect, the frontend can GET /v1/invoices, the third workload receives 403, and removing the frontend rule makes the frontend receive 403 too.
`,
    quiz: [
      [
        "In NIST SP 800-207, which component allows or blocks each individual request?",
        "The policy enforcement point, such as a gateway, sidecar or middleware.",
        [
          "The policy engine, which also terminates the TLS connection for each request.",
          "The policy administrator, which inspects packets inline for the policy engine.",
          "The certificate authority, which signs a fresh certificate for every request.",
        ],
        "NIST SP 800-207 separates a policy engine that decides, a policy administrator that issues or revokes session credentials, and policy enforcement points that allow or block each request.",
      ],
      [
        "A team deployed strict mesh mTLS everywhere, yet a compromised worker can read every tenant's invoices through the API. What gap explains it?",
        "The API trusts any authenticated peer and never checks a tenant-scoped user token.",
        [
          "mTLS certificates rotate every few hours, so the worker reused an expired certificate.",
          "The worker's sidecar ran in PERMISSIVE mode, which skips TLS on read-only requests.",
          "SPIFFE IDs encode only the namespace, so all workers there share a single identity.",
        ],
        "Workload identity is not authorization: services must still check a tenant-scoped user token on each request in the domain layer, or any authenticated peer can read every tenant.",
      ],
      [
        "An Istio ALLOW AuthorizationPolicy on invoices-api names only the frontend principal. A request arrives from the invoice-mailer service account. What happens?",
        "It is denied, because requests matching no rule are rejected once an ALLOW policy applies.",
        [
          "It is allowed, because ALLOW policies only add permissions on top of a default allow.",
          "It is allowed but logged, because ALLOW policies start in audit mode until promoted.",
          "It is denied only if a separate DENY policy explicitly names the invoice-mailer account.",
        ],
        "In Istio, once an ALLOW AuthorizationPolicy applies to a workload, any request that matches none of its rules is denied with HTTP 403.",
      ],
      [
        "What is the main reason to prefer short-lived X.509 SVIDs over long-lived service certificates?",
        "A stolen certificate stops working within hours, without a revocation step.",
        [
          "Short-lived certificates skip the TLS handshake, which lowers request latency.",
          "Short-lived certificates need no CA, since each workload signs its own identity.",
          "Short-lived certificates hide the SPIFFE ID, so attackers cannot learn names.",
        ],
        "SVIDs are short-lived certificates that rotate automatically, so a stolen one expires within hours without depending on revocation.",
      ],
      [
        "Which change best moves admin access to production from perimeter trust to zero trust?",
        "An identity-aware proxy with passkeys, device posture and step-up for risky actions.",
        [
          "A second VPN concentrator limited to the admin subnet with its own MFA prompt.",
          "A bastion host with one shared admin account whose password rotates every 30 days.",
          "IP allowlisting of the office network on every admin tool and database endpoint.",
        ],
        "Zero-trust admin access replaces network location with per-request checks of identity and device: an identity-aware proxy, phishing-resistant MFA, device posture and step-up for dangerous actions.",
      ],
    ],
  }),
];
