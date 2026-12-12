import { lesson } from "./material.ts";

export const injection = [
  lesson({
    key: "sql-injection",
    title: "SQL injection and parameterized queries",
    minutes: 48,
    summary:
      "Explain how concatenated input rewrites SQL structure, then ship pg queries that bind every value, allowlist identifiers and run under a least-privilege role.",
    objectives: [
      "Show how string concatenation turns input into SQL syntax and why escaping does not close the gap",
      "Write pg queries with $1 placeholders and allowlisted ORDER BY identifiers",
      "Limit the impact of a missed injection with database role privileges, timeouts and row-level security",
    ],
    notes: `
## Why this matters in production
Every code path that builds a query string can reopen SQL injection. One concatenated filter in an admin export can expose every tenant's rows, and an over-privileged role turns that into data changes or file reads.

## How concatenation changes query structure
The database parses query text into a syntax tree before it evaluates any value. Spliced input takes part in parsing: a closing quote ends the string literal early, and what follows becomes SQL, such as an always-true OR, a UNION reading another table, or a comment marker that removes the tenant filter.

Parameterized queries separate the channels. node-postgres sends queries with values over the extended protocol: a Parse message carries the SQL text with $1 and $2 placeholders, and a Bind message carries the values. The tree is fixed before values arrive, so a value can never become a keyword, operator or second statement, and a prepared statement accepts only one command.

~~~text
 concatenated:  "... WHERE owner = '" + input + "'"
                input --> lexer --> parser --> plan      (input shapes the tree)

 parameterized: Parse("... WHERE owner = $1") --> parser --> plan  (tree fixed)
                Bind([input])                  --> executor        (value only)
~~~

## Why escaping is not enough
Escaping makes input safe for one quoted literal context, and real code has others:

- **Numeric contexts:** in id = <input> there is no quote to escape, so a tautology needs none.
- **Identifiers:** column names and sort directions are not literals; escaping does not make a value a safe identifier.
- **Second order:** a safely stored value is later concatenated by code that trusts its own database.

Binding handles values everywhere. Parts that cannot be bound come from allowlists.

## A list endpoint with bound values and allowlisted identifiers
~~~typescript
import { Pool } from "pg";
import { z } from "zod";

const pool = new Pool(); // connection settings come from PG* environment variables

// Identifiers cannot be bind parameters, so user choices map to fixed fragments.
const SORT_COLUMNS = {
  created: "created_at",
  amount: "amount_cents",
  customer: "customer_name",
} as const;

const ListInvoicesQuery = z.strictObject({
  status: z.enum(["draft", "sent", "paid"]),
  sort: z.enum(["created", "amount", "customer"]).default("created"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  ids: z.array(z.uuid()).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export async function listInvoices(tenantId: string, raw: unknown) {
  const q = ListInvoicesQuery.parse(raw);
  const column = SORT_COLUMNS[q.sort];
  const direction = q.dir === "asc" ? "ASC" : "DESC";
  // Only constants are concatenated; every user value travels as a $n parameter.
  const sql =
    "SELECT id, status, amount_cents FROM invoices" +
    " WHERE tenant_id = $1 AND status = $2" +
    " AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))" +
    " ORDER BY " + column + " " + direction + ", id" +
    " LIMIT $4";
  const result = await pool.query(sql, [tenantId, q.status, q.ids ?? null, q.limit]);
  return result.rows;
}
~~~

The tenant ID comes from the session; ANY over an array replaces joining IDs into an IN list.

## ORM escape hatches
ORMs bind by default, and each has a raw path that does not. Prisma's tagged \`$queryRaw\` template binds values, while \`$queryRawUnsafe\` and \`Prisma.raw\` pass strings through as SQL. Knex \`whereRaw\` is safe only with the bindings argument. Treat every raw call as a review item; Module 7 turns that rule into CodeQL queries.

| Technique | Handles | Does not handle | Use when |
| --- | --- | --- | --- |
| Bind parameters ($1) | Every value in every context | Identifiers, keywords, sort direction | Always, for all values |
| Identifier allowlist map | Columns, tables, directions | Free-form identifiers | Sorting and column pickers |
| Escaping functions | One quoted literal context | Numeric, identifier, second order | Legacy code during migration |
| Least-privilege role | Blast radius after a miss | The injection itself | Every service, as a second layer |

## Limiting impact with database roles
Run the service as a role with no superuser, no CREATE on schemas, no membership in pg_read_server_files or pg_execute_server_program, and only the table grants it needs; migrations use a separate role. Set statement_timeout on the runtime role. Row-level security from the tenant isolation lesson still filters rows when a WHERE clause is removed, but only while the runtime role is neither the table owner nor BYPASSRLS.

## Production failure modes
- **Sort parameter injection:** a report page throws syntax errors during a scan. Root cause: the sort value was concatenated into ORDER BY. Detection: SQLSTATE 42601 spikes tied to one route. Fix: an allowlist map and a quote test per sortable field.
- **Raw helper drift:** a new search uses the unsafe raw API for LIKE. Root cause: a belief that wildcards need raw SQL. Detection: a lint or CodeQL rule. Fix: bind the pattern, escaping percent and underscore inside it.
- **Overpowered role:** an injection that should leak one table drops another. Root cause: the service ran as schema owner. Detection: CI compares grants with an expected list. Fix: separate runtime and migration roles.

## Using the resource
The Computerphile video runs an injection against a vulnerable query. Mark where input stops being a value and becomes syntax, then rewrite the query with a $1 placeholder.

## Interview drill
"A pen test found injection in the sort parameter of an endpoint that already uses parameterized queries. The developer says that is impossible. Explain and fix."

**Strong answer.** Placeholders bind values, not identifiers, so the sort column or direction was concatenated. Map an enum-validated key to fixed fragments, add a regression test with quotes and comment markers per sortable field, and search for other raw fragments.

**Weak answer.** Escape quotes in the sort value. An identifier context needs no quote to be abused, so the pattern survives.

## Lab
Build a concatenating and a parameterized version of the list endpoint, then send a quote, a tautology, a comment marker and a UNION fragment in every field. Pass criterion: only the concatenated version fails a test.
`,
    quiz: [
      [
        "An endpoint passes every value to pool.query as $n parameters, yet a tester changes the sort field and triggers a SQL syntax error. What is the most likely cause?",
        "The sort column was concatenated into ORDER BY, because identifiers cannot be bound as parameters.",
        [
          "The pg driver interpolates $n values on the client once a query has more than three parameters.",
          "The extended protocol binds only strings, so the numeric limit was spliced into the SQL text instead.",
          "Prepared statements are cached per connection, so an earlier injected statement text was reused.",
        ],
        "Placeholders bind values, not identifiers, so sort columns and directions must come from an allowlist map of fixed SQL fragments rather than from concatenated input.",
      ],
      [
        "Why can a bound value never add a second statement on node-postgres's parameterized path?",
        "The SQL text is parsed before values arrive, and a prepared statement accepts only one command.",
        [
          "The driver strips semicolons and comment markers from every value before it sends the Bind message.",
          "PostgreSQL decodes bound values as hexadecimal, so statement separators cannot appear inside them.",
          "The server runs each bound query in a read-only transaction that cannot execute another command.",
        ],
        "With the extended protocol, Parse fixes the syntax tree from the SQL text before Bind supplies values, and a prepared statement cannot contain multiple commands.",
      ],
      [
        "Which comparison of escaping and binding is accurate?",
        "Escaping protects one quoted literal context, while binding covers values in every position.",
        [
          "Escaping equals binding on UTF-8 databases, because multibyte charset tricks no longer apply there.",
          "Binding protects strings, but numeric comparisons still need escaping to block boolean tautologies.",
          "Escaping is preferred for identifiers, because placeholders force a full re-plan per column name.",
        ],
        "Escaping only makes input safe for one quoted literal context and fails in numeric, identifier and second-order cases, while bound parameters are never parsed as SQL.",
      ],
      [
        "Which configuration best limits the damage a missed injection can cause?",
        "A runtime role without DDL or server-file privileges, a statement timeout, and RLS it cannot bypass.",
        [
          "Running the service as the schema owner, so that every row-level security policy applies to its queries.",
          "Granting pg_read_server_files only to the reporting service, so that the other services stay restricted.",
          "Raising statement_timeout, so that injected queries fail later and leave clearer entries in audit logs.",
        ],
        "A runtime role with only the table grants it needs, a statement_timeout, and row-level security that it cannot bypass as owner or BYPASSRLS limits what an injection can reach.",
      ],
      [
        "A developer switches a Prisma query to $queryRawUnsafe to implement a LIKE search. What is the safe alternative?",
        "Use the tagged $queryRaw template and bind the pattern as a value, escaping percent and underscore.",
        [
          "Keep $queryRawUnsafe but wrap the search term in single quotes after doubling the quotes inside it.",
          "Wrap the pattern in Prisma.raw, so Prisma marks the fragment as trusted and prepares it server-side.",
          "Fetch every row for the tenant and apply the LIKE filter in application code after the query returns.",
        ],
        "Wildcard searches do not need raw SQL: bind the LIKE pattern as a value through the tagged template and escape percent and underscore inside it when literal matching is intended.",
      ],
    ],
  }),
  lesson({
    key: "nosql-injection",
    title: "NoSQL injection and operator smuggling",
    minutes: 42,
    summary:
      "Recognize how JSON bodies and query strings smuggle query operators into document-store filters, and block them with strict Zod schemas, key rules and $eq filters.",
    objectives: [
      "Explain how an object in place of a string changes a document-store filter",
      "Validate query shape with Zod strict schemas and reject keys that start with $ or contain dots",
      "Identify coercion pitfalls and server-side JavaScript features that widen the attack surface",
    ],
    notes: `
## Why this matters in production
Moving to a document store does not remove injection. MongoDB-style queries are JSON objects, and a JSON body can carry an object where code expected a string.

## Operator smuggling
Legacy code often checks credentials in the query itself, as in { email: body.email, password: body.password }, which is safe only if both fields are strings. If the attacker sends, for each field, an object whose key is the not-equal operator \`$ne\` with a null value, the conditions become "is not null" and match the first user. \`$gt\`, \`$in\` and \`$regex\` work the same way, and a regex operator also opens the ReDoS problems covered later in this module.

Query strings produce the same objects. Express 4's default extended parser, built on qs, turns bracket syntax into nested objects. Express 5 defaults to the simple parser, which yields strings and arrays of strings; an unexpected array is still a type surprise.

Keys are a second channel. A key starting with $ is an operator, and a key with a dot addresses a nested path such as profile.role. Spreading the body into a filter or a \`$set\` lets the caller pick fields like role or tenantId.

Server-side JavaScript is the third. \`$where\`, \`$function\`, \`$accumulator\` and mapReduce run JavaScript inside the database, so a string-built \`$where\` clause is the document-store version of SQL concatenation. MongoDB 8.0 deprecated these features, and setting security.javascriptEnabled to false disables them.

~~~text
 body --parse--> { email: {"$ne": null}, password: {"$ne": null} }  (objects)
   no shape check   --> filter matches the first user (authentication bypass)
   Zod strictObject --> 422 at the boundary; the database never sees it
~~~

## Type coercion pitfalls
- **Coercing instead of rejecting.** z.coerce.string() turns an object into the text "[object Object]". The attack fails silently and nothing is logged. Reject wrong types with a 422.
- **Arrays from repeated parameters.** Code expecting one string receives an array, so comparisons and filters behave differently than tested.
- **ODM casting.** Mongoose casts values but still accepts operator objects. Its sanitizeFilter option wraps them in \`$eq\`; treat it as defense in depth.

## Boundary schemas and explicit operators
~~~typescript
import { z } from "zod";
import type { Collection } from "mongodb";

// Plain identifiers only: no leading $, no dots, no leading underscore.
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

const LoginBody = z.strictObject({
  email: z.email().max(254), // must be a string; an operator object fails here
  password: z.string().min(8).max(256),
});

// Free-form labels: flat strings under plain keys only.
const Labels = z
  .record(z.string().regex(SAFE_KEY), z.string().max(200))
  .refine((r) => Object.keys(r).length <= 20, "too many labels");

export async function findLoginUser(users: Collection, raw: unknown) {
  const body = LoginBody.safeParse(raw);
  if (!body.success) return { ok: false as const, status: 422 };
  // $eq states intent explicitly, so a later schema change cannot widen the match.
  const user = await users.findOne({ email: { $eq: body.data.email } });
  // The caller verifies the password hash (Module 8), never the filter.
  return user ? { ok: true as const, user } : { ok: false as const, status: 401 };
}

export async function setLabels(users: Collection, tenantId: string, email: string, raw: unknown) {
  const labels = Labels.parse(raw);
  // Build $set from validated keys under a fixed prefix, never from the raw body.
  const set: Record<string, string> = {};
  for (const [k, v] of Object.entries(labels)) set["labels." + k] = v;
  await users.updateOne({ tenantId: { $eq: tenantId }, email: { $eq: email } }, { $set: set });
}
~~~

The key pattern also rejects \`__proto__\`, which matters for the prototype pollution lesson.

| Defense | Stops | Misses | Note |
| --- | --- | --- | --- |
| Zod strict schema | Objects or arrays where strings belong, unknown keys | Operators in free-form JSON fields | Primary control |
| Key allowlist pattern | Operator and path injection through keys | Type confusion in values | For user-defined maps |
| $eq wrapping or sanitizeFilter | Operator objects in equality filters | $where strings, update documents | Defense in depth |
| Server-side JavaScript disabled | $where and $function code execution | Operator smuggling | Cluster setting |

## Production failure modes
- **Login bypass:** sessions appear for the first account in the collection from unknown IPs. Root cause: a filter built from body fields without a type check. Detection: alert on non-string login fields (log the type, never the value). Fix: a strict schema and \`$eq\`.
- **Mass assignment through $set:** users promote their own role. Root cause: an update spread the body into \`$set\`. Fix: a field allowlist per route.
- **Coercion masking:** attacks never appear in error metrics. Root cause: coercion turned objects into strings. Fix: reject wrong types and count 422s per route.

## Using the resource
The Cyber Mentors video finds and exploits NoSQL injection in a lab application. Note each place where the app accepted an object or operator instead of a string, and write the Zod rule that would have returned 422 first.

## Interview drill
"Security review flags POST /login in a Node.js API on MongoDB. The handler calls findOne with fields from req.body. The team says there is no SQL, so there is no injection. Respond."

**Strong answer.** The body can carry an object with a not-equal operator, so the filter matches any user. Add a strict boundary schema, \`$eq\` in filters, a key rule for user-defined maps and disable server-side JavaScript. Add tests sending objects and arrays for every string field, and review logs for logins without a matching email.

**Weak answer.** Strip dollar signs from input strings. The attack uses the object type, so stripping characters does nothing to it and corrupts legitimate input.

## Lab
Seed two users in a local MongoDB container and write a vulnerable and a fixed login handler. Probe with operator objects, arrays and a \`$where\` key. Pass criterion: the vulnerable handler authenticates at least once and the fixed one returns 422 for every probe without querying (assert with a spy).
`,
    quiz: [
      [
        "A legacy login handler copies req.body.email and req.body.password straight into a findOne filter. Which request body most likely logs an attacker in?",
        "One where both fields are objects holding a not-equal operator instead of strings.",
        [
          "One where email is a string containing a closing quote followed by an OR clause.",
          "One where email is a very long string that overflows the driver's BSON size limit.",
          "One where email contains an encoded null byte that truncates the comparison.",
        ],
        "In a document-store filter, an object such as a not-equal operator in place of a string turns an equality check into a condition that matches almost every document.",
      ],
      [
        "Why does Express 4's default query parser matter for NoSQL injection?",
        "Its qs-based extended mode turns bracket syntax into nested objects, so GET parameters can carry operators.",
        [
          "It decodes percent-encoded dollar signs only after routing, so middleware never sees the operator keys.",
          "It converts numeric strings into numbers, so equality comparisons silently become range operators.",
          "It joins repeated parameters into one comma-separated string, which MongoDB then parses as an array.",
        ],
        "Express 4's extended query parser builds nested objects from bracket syntax, so query strings can smuggle operators, while Express 5 defaults to a simple parser that yields strings and arrays.",
      ],
      [
        "Which statement about using z.coerce.string() on a field that feeds a query filter is accurate?",
        "It hides type attacks by converting objects into text, so rejecting non-strings is clearer and safer.",
        [
          "It is the preferred defense, because a coerced string can never match more documents than intended.",
          "It rejects objects but accepts arrays, so it blocks operators while still allowing multi-value filters.",
          "It escapes dollar signs during coercion, which makes it equivalent to wrapping the value in $eq.",
        ],
        "Coercion turns an object into the text [object Object], so the attack fails silently and leaves no signal; rejecting wrong types with a 422 keeps attacks visible.",
      ],
      [
        "A labels map is written with $set using user-supplied keys. Which key rule closes operator and path injection?",
        "Accept only keys matching a plain identifier pattern, which rejects leading dollar signs and dots.",
        [
          "Accept any key under 64 characters, since MongoDB rejects operator keys inside $set documents.",
          "Accept dotted keys but reject leading dollar signs, since only dollar keys change query meaning.",
          "Lowercase every key before writing, since MongoDB matches operator names case-sensitively.",
        ],
        "Keys starting with a dollar sign act as operators and keys with dots address nested paths, so user-defined maps should accept only plain identifier keys under a fixed prefix.",
      ],
      [
        "What does setting security.javascriptEnabled to false on the database server address?",
        "It blocks server-side JavaScript such as $where and $function, but not operator smuggling.",
        [
          "It blocks operator objects sent by drivers, but still allows $where for older stored queries.",
          "It disables the aggregation pipeline, so $regex and $expr filters can no longer run at all.",
          "It forces drivers to send filters as strings, so object-typed values are rejected on the wire.",
        ],
        "Disabling server-side JavaScript removes $where, $function and related code execution, while operator objects in filters still need schema validation at the boundary.",
      ],
    ],
  }),
  lesson({
    key: "xss",
    title: "Cross-site scripting: reflected, stored and DOM-based",
    minutes: 42,
    summary:
      "Classify XSS by delivery path, encode output for the exact context it lands in, find framework escape hatches and DOM sinks, and sanitize rich text with an allowlist.",
    objectives: [
      "Distinguish reflected, stored and DOM-based XSS by source and sink",
      "Choose the correct encoding or safe API for HTML body, attribute, script and URL contexts",
      "Sanitize rich text with an allowlist sanitizer and gate DOM sinks with Trusted Types",
    ],
    notes: `
## Why this matters in production
XSS runs attacker script inside your origin with the victim's session, so it defeats CSRF tokens and can do anything the user can. One stored payload in a shared invoice note runs for every user who opens it, administrators included.

## Three delivery paths
- **Reflected:** the server echoes request input into the response without encoding; the payload travels in a crafted link.
- **Stored:** input is saved and rendered to other users later. Viewing a page is enough, so impact is highest.
- **DOM-based:** client code reads an attacker-influenced source (location.hash, the query string, postMessage events, an API field) and writes it to a dangerous sink. The server may never see a payload that sits in the URL fragment.

## Context-aware output encoding
Encoding is correct only for the context where the value lands.

| Context | What breaks out | Correct handling | Common mistake |
| --- | --- | --- | --- |
| HTML body text | Angle brackets, ampersand | Entity-encode all five metacharacters | Encoding only angle brackets |
| Quoted attribute | The quote character | Entity-encode and always quote attributes | Unquoted or event-handler attributes |
| Script block | Quotes, a closing script tag | Never interpolate; ship JSON in a typed script element | Concatenating into inline script |
| URL attribute (href, src) | The scheme | Parse, allowlist schemes, then encode | Encoding without blocking javascript-scheme URLs |

## Framework escaping and its escape hatches
React escapes text children and attribute values. Bugs live in the escape hatches: \`dangerouslySetInnerHTML\`, user-built href and src values, refs that set \`innerHTML\`, and templates outside React such as emails. An escaped javascript-scheme URL in an href still runs on click. React has warned about such URLs since version 16.9; validate schemes yourself rather than relying on a framework version.

DOM sinks that parse markup or code include \`innerHTML\`, \`insertAdjacentHTML\`, \`document.write\`, \`eval\`, \`new Function\`, string arguments to setTimeout, event-handler attributes set with setAttribute, and untrusted URLs assigned to location. The safe equivalents are \`textContent\`, createElement with property assignment, and validated URLs.

~~~text
 sources (attacker-influenced)        sinks (interpret markup or code)
   location.hash, query string ---+
   postMessage event payloads ----+--> innerHTML, document.write, eval
   stored API field --------------+    href / src (the scheme decides)
                                  v
   safe: textContent | encode for context | allowlist sanitizer
   enforcement: a Trusted Types policy gates remaining sink writes
~~~

## Sanitizing rich text
Prefer a constrained format such as Markdown with raw HTML disabled. When HTML is unavoidable, use an allowlist sanitizer such as DOMPurify: listed tags and attributes survive, everything else is dropped, and URL attributes are scheme-checked. Never strip script tags with a regex; event-handler attributes, SVG and parser error recovery (mutation XSS) defeat denylists. Sanitize at render time, close to the sink.

~~~typescript
import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";

// HTML body and quoted-attribute contexts: encode all five metacharacters.
const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);
}

// Script context: serialize JSON for a type="application/json" element and escape
// characters that could close it.
export function jsonForScriptElement(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&]/g, (c) => "\\\\u00" + c.charCodeAt(0).toString(16));
}

// URL attributes: parse, then allowlist the scheme (protocol ends with a colon).
const ALLOWED_SCHEMES = new Set(["https"]);
export function safeHref(raw: string, base: string): string | null {
  let url: URL;
  try {
    url = new URL(raw, base); // relative links resolve against our origin
  } catch {
    return null;
  }
  return ALLOWED_SCHEMES.has(url.protocol.slice(0, -1)) ? url.href : null;
}

// Rich text: everything not listed is removed, including event-handler attributes.
const purify = createDOMPurify(new JSDOM("").window);
export function sanitizeRichText(html: string): string {
  return purify.sanitize(html, {
    ALLOWED_TAGS: ["p", "b", "i", "em", "strong", "ul", "ol", "li", "code", "pre", "a"],
    ALLOWED_ATTR: ["href", "title"],
  });
}
~~~

## Trusted Types
The CSP directive require-trusted-types-for 'script' makes markup sinks such as \`innerHTML\` reject plain strings and accept only TrustedHTML objects from a named policy, so every sink write funnels through reviewed code. Support began in Chromium-based browsers; start with the report-only form to inventory sinks.

## Production failure modes
- **Markdown preview XSS:** CSP reports arrive from the comment preview. Root cause: raw HTML from the renderer went into \`dangerouslySetInnerHTML\`. Detection: CSP reports and a code search. Fix: disable raw HTML and sanitize at render.
- **Profile link XSS:** a website field runs script on click. Root cause: no scheme check on the href. Detection: scan stored values whose parsed scheme is not https. Fix: safeHref at write and render time.
- **Inline state breakout:** a page breaks when a product name contains a closing script tag. Root cause: state concatenated into an inline script. Fix: the typed JSON element with escaped angle brackets.

## Using the resource
The PwnFunction video animates the three XSS types. For each example, label source, sink and context, and name the fix from the table.

## Interview drill
"A customer reports that opening a shared invoice note in your React app sends a request to attacker.example. The app uses React everywhere. Where do you look and what do you ship?"

**Strong answer.** Search the escape hatches: \`dangerouslySetInnerHTML\`, Markdown or HTML renderers, user-built hrefs and non-React rendering paths. Sanitize at render with an allowlist, clean stored payloads, deploy strict CSP with Trusted Types in report-only to find other sinks, and log out administrators who viewed the note.

**Weak answer.** Strip script tags with a regex before saving. It misses event handlers, SVG, javascript-scheme URLs and stored payloads.

## Lab
Build a page with four sinks: \`innerHTML\` from the hash, an href from the query string, inline JSON state and a rich-text comment. Probe each with harmless placeholders that call a console marker, then fix them with the helpers. Pass criterion: every probe renders as inert text or is dropped and the marker never fires.
`,
    quiz: [
      [
        "A React app renders a user's website field as the href of a profile link, and React escapes attribute values. Why is this still an XSS risk?",
        "Escaping keeps the value inside the attribute, but a javascript-scheme URL still runs on click.",
        [
          "React skips escaping for href attributes so that encoded query strings stay readable to users.",
          "Attribute values are escaped only during server rendering, so client re-renders insert raw text.",
          "Browsers decode entities in href before navigating, which reopens the quotes around the value.",
        ],
        "Attribute escaping keeps a value inside its attribute but does not change what a URL scheme does, so href values need a parsed scheme allowlist.",
      ],
      [
        "Which choice is safe for inserting an untrusted comment into an existing DOM element?",
        "Assigning it to textContent, which treats the value as text and never parses markup.",
        [
          "Assigning it to innerHTML after a regex removes every script tag from the comment.",
          "Passing it to insertAdjacentHTML with the beforeend position inside a sandboxed div.",
          "Writing it with document.write from a deferred script once the parser has finished.",
        ],
        "textContent and createElement with property assignment are the safe equivalents of markup-parsing sinks such as innerHTML, insertAdjacentHTML and document.write.",
      ],
      [
        "Server code concatenates JSON.stringify output into an inline script element. Which value breaks out?",
        "A string containing a closing script tag, because the HTML parser ends the element first.",
        [
          "A string containing a double quote, because JSON.stringify leaves inner quotes unescaped.",
          "A number above 2^53, because the parser converts it into an executable numeric expression.",
          "An object nested deeper than 100 levels, because JSON parsing then falls back to eval.",
        ],
        "The HTML parser ends a script element at a closing script tag before any JavaScript runs, so inline JSON must escape angle brackets or be shipped in a typed JSON element.",
      ],
      [
        "Which approach best supports user-authored rich text?",
        "An allowlist sanitizer at render time, or a constrained format with raw HTML disabled.",
        [
          "A denylist that removes script elements and on-prefixed attributes before storage.",
          "Entity-encoding the HTML on save and decoding it in the browser just before render.",
          "Storing raw HTML and relying on the CSP alone to block any handlers that remain.",
        ],
        "Rich text should use a constrained format or an allowlist sanitizer applied close to the sink, since denylists are defeated by event handlers, SVG and parser quirks.",
      ],
      [
        "What does the CSP directive require-trusted-types-for 'script' change?",
        "DOM sinks such as innerHTML reject plain strings and accept only objects from a named policy.",
        [
          "Every inline script must carry a nonce, and scripts created by other scripts are blocked.",
          "Script elements are parsed as typed JSON, so only declared module imports may execute.",
          "The browser cleans strings written to innerHTML with a built-in default tag allowlist.",
        ],
        "With Trusted Types enforced, markup sinks refuse plain strings and accept only TrustedHTML objects created by named, reviewed policies.",
      ],
    ],
  }),
  lesson({
    key: "strict-csp",
    title: "Strict Content Security Policy with nonces",
    minutes: 39,
    summary:
      "Replace bypassable host allowlists with a nonce-based strict CSP, generate a fresh nonce per response in middleware, and roll it out through report-only mode without breaking production.",
    objectives: [
      "Explain why host allowlist policies are bypassable and what strict-dynamic changes",
      "Implement per-response nonce generation and a strict policy in TypeScript middleware",
      "Plan a report-only rollout and fix the common breakages before enforcing",
    ],
    notes: `
## Why this matters in production
A Content Security Policy is the browser-enforced backstop behind output encoding: when an XSS bug slips through, a strict policy can stop the injected script. Most deployed policies do not, because they allowlist hosts that serve attacker-usable scripts.

## Why allowlist policies fail
An allowlist says "scripts may load from these hosts". The attacker then needs one useful script on an allowed host: a JSONP endpoint that wraps an attacker-chosen callback name around its response, an old library on a public CDN with known script gadgets (AngularJS template expressions are the classic case), or an open redirect. Google's 2016 study of real-world policies found that about 95 percent could be bypassed this way.

## How a strict policy works
- **Nonces.** The server generates an unguessable value per response (128 bits from a CSPRNG), sends it in the header and adds it as a nonce attribute on every script element it emits. Injected markup cannot know the value, so injected scripts and inline event handlers do not run.
- **'strict-dynamic'.** Trust propagates from a nonced script to scripts it creates with createElement, so loaders and bundlers work without host lists. Supporting browsers then ignore host entries, 'self' and 'unsafe-inline' in script-src, which is why the recommended policy may also list 'unsafe-inline' and the https scheme as fallbacks for very old browsers. Parser-inserted scripts written with document.write are not trusted.
- **object-src 'none'** removes plugin content, an old bypass vector.
- **base-uri 'none'** stops an injected base element from redirecting relative script URLs, including nonced ones, to an attacker host.
- **frame-ancestors** controls who may embed the page for clickjacking defense, and works only in the header.

Hash sources replace nonces for static pages.

~~~text
 request --> middleware: nonce = base64(randomBytes(16))   (new per response)
               | header: script-src 'nonce-N' 'strict-dynamic'; base-uri 'none'
               v
 HTML:  script with nonce N, src /app.js  --> runs (nonce matches)
        app.js appends a loader script    --> runs (strict-dynamic)
        injected script element           --> blocked (no nonce)
        injected onclick attribute        --> blocked (inline handler)
~~~

## Middleware with a per-response nonce
~~~typescript
import { randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export function strictCsp(opts: { reportOnly: boolean; reportGroup: string }) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    // 16 random bytes = 128 bits, generated per response and never reused.
    const nonce = randomBytes(16).toString("base64");
    res.locals.cspNonce = nonce; // templates add nonce attributes from this value
    const policy = [
      "script-src 'nonce-" + nonce + "' 'strict-dynamic'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "report-to " + opts.reportGroup,
    ].join("; ");
    const header = opts.reportOnly
      ? "Content-Security-Policy-Report-Only"
      : "Content-Security-Policy";
    res.setHeader("Reporting-Endpoints", opts.reportGroup + '="/csp-reports"');
    res.setHeader(header, policy);
    // Nonced HTML must not be stored by shared caches and replayed to other users.
    res.setHeader("Cache-Control", "no-store");
    next();
  };
}
~~~

The report route should accept application/reports+json and legacy application/csp-report bodies, cap their size and strip query strings before logging. Frameworks must be told the nonce; Next.js, for example, reads it from the CSP header set in middleware, which forces dynamic rendering.

| Policy style | Blocks injected scripts | Maintenance | Main weakness |
| --- | --- | --- | --- |
| Host allowlist | Rarely | High, changes with every vendor | JSONP, CDN gadgets, open redirects |
| Nonce with strict-dynamic | Yes, including inline handlers | Low, no host list | Needs per-response nonces and uncached HTML |
| Hash-based | Yes, for fixed inline scripts | Rehash on every change | Awkward for dynamic pages |
| Report-only | No, it only reports | Low | Easy to leave unenforced forever |

## Rollout and common breakages
Ship the strict policy as report-only, collect reports for one to two weeks across browsers, fix what they show, then enforce on a set date. Both headers can coexist, so keep testing the next, tighter version (for example adding require-trusted-types-for) in report-only while the current one is enforced. Typical breakages: inline onclick handlers (move to addEventListener), javascript-scheme links (use buttons), eval in old libraries, and third-party tags that use document.write.

## Production failure modes
- **Shared-cache nonce reuse:** the same nonce appears in responses to different users after HTML caching is enabled. Shared caches turn the nonce into a constant that attackers can read from any cached copy and reuse in injected markup. Detection: a test that two responses carry different nonces. Fix: no-store for nonced HTML, or hashes for static pages.
- **Missing base-uri:** an injected base element makes a nonced relative script load from attacker.example. Fix: base-uri 'none'.
- **Report-only forever:** a year of ignored violation reports. Fix: an owner, a dashboard per directive and an enforcement date.

## Using the resource
The Jan Goebel video explains CSP as an XSS defense. Compare each policy it shows with the template above: find host entries that 'strict-dynamic' makes unnecessary and directives such as object-src and base-uri that a strict policy needs.

## Interview drill
"Our CSP lists 'self', two CDNs and a tag manager in script-src, yet a pen tester executed script through an XSS bug. How, and what is the migration plan?"

**Strong answer.** An allowed host served a gadget such as a JSONP endpoint or an old framework. Migrate to a per-response nonce with 'strict-dynamic', object-src 'none' and base-uri 'none', served with no-store caching. Roll out in report-only, fix inline handlers, load the tag manager through a nonced script, then enforce on a date, while still fixing the XSS itself.

**Weak answer.** Restrict each CDN entry to exact file paths. Paths are ignored after a redirect, and a gadget on an allowed path still works.

## Lab
Add the middleware to an Express app in report-only mode, insert a harmless injected script element and an inline handler that call a console marker, and watch the reports. Pass criterion: consecutive responses carry different nonces, both injections are blocked once enforced, and the bundle plus one dynamic chunk still run.
`,
    quiz: [
      [
        "Under a policy with a nonce and 'strict-dynamic', a nonced bundle appends a script element it created with createElement. What happens?",
        "It runs, because strict-dynamic extends trust to scripts created by an already trusted script.",
        [
          "It is blocked, because every script element must carry the same nonce value as the response header.",
          "It runs only if its host is also listed in script-src next to the nonce and strict-dynamic.",
          "It is blocked unless the policy adds 'unsafe-eval', since inserted scripts count as eval.",
        ],
        "With 'strict-dynamic', scripts created by an already trusted nonced script are trusted too, and supporting browsers ignore host allowlist entries in script-src.",
      ],
      [
        "Why do host allowlist policies so often fail to stop XSS?",
        "An allowed host may serve JSONP endpoints or old library gadgets that run attacker-chosen code.",
        [
          "Browsers ignore host entries once a policy header grows beyond a fixed length limit of 1 KB.",
          "Host matching is case-sensitive, so attackers bypass the entries by changing letter case in hostnames.",
          "Allowlists cover script elements in the head only, not scripts injected later into the body.",
        ],
        "Allowlist policies trust every script on the listed hosts, so JSONP endpoints, old framework gadgets and open redirects on those hosts let injected markup run attacker-chosen code.",
      ],
      [
        "After HTML caching is enabled on a CDN, the same nonce appears in responses to different users. Why is this a security problem?",
        "Attackers can read the constant nonce from a cached copy and reuse it in injected markup.",
        [
          "Browsers reject any nonce seen twice, so every script on the second page load is blocked.",
          "A reused nonce disables strict-dynamic, so scripts created by the bundle stop executing.",
          "CDNs strip nonce attributes from cached HTML, so legitimate scripts lose their nonce.",
        ],
        "A nonce protects only while it is unpredictable per response, so nonced HTML must not be stored by shared caches where the value becomes a readable constant.",
      ],
      [
        "Which omission lets an injected base element send a nonced relative script request to an attacker host?",
        "Leaving out base-uri, so the injected base element changes how relative URLs resolve.",
        [
          "Leaving out object-src, so injected plugin content can rewrite the base URL of the document.",
          "Leaving out frame-ancestors, so a framing page can override the document base.",
          "Leaving out 'strict-dynamic', so relative script URLs skip the nonce check.",
        ],
        "Without base-uri 'none' or 'self', an injected base element can make even a nonced script with a relative src load from an attacker-controlled host.",
      ],
      [
        "What is the safest way to roll out a strict CSP on a large existing application?",
        "Ship report-only, fix what reports show, then enforce on a set date and trial the next version in report-only.",
        [
          "Enforce on every route at once, since violation reports are only sent by browsers for enforced policies.",
          "Deploy it in a meta element first, since meta policies support both reporting and frame-ancestors.",
          "Keep it report-only for good, since reporting alone deters most attackers from injecting scripts.",
        ],
        "A strict CSP rollout starts in report-only mode, fixes inline handlers and other breakages, enforces on a date, and keeps testing the next tighter version in report-only alongside it.",
      ],
    ],
  }),
  lesson({
    key: "csrf",
    title: "CSRF defenses: SameSite, tokens and origin checks",
    minutes: 45,
    summary:
      "Explain how ambient credentials enable CSRF, where SameSite cookies fall short, and combine Sec-Fetch-Site checks with session-bound tokens so forged state changes are rejected.",
    objectives: [
      "Explain ambient credentials and the gaps in SameSite Lax and Strict",
      "Implement Sec-Fetch-Site and Origin checks plus an HMAC-bound double-submit token",
      "Explain why CORS does not prevent CSRF and why state-changing GET is a bug",
    ],
    notes: `
## Why this matters in production
Browsers attach cookies based on where a request goes, not on which site started it. Any page the victim visits can send a request to your app with the victim's session, and a forged email change or payout destination is enough for account takeover even though the attacker never reads the response.

## Ambient credentials and SameSite
Cookies, HTTP basic credentials and client certificates are ambient: the browser adds them without page code asking. Bearer tokens sent from memory in an Authorization header are not ambient, so pure token APIs are not CSRF targets.

SameSite controls when a cookie is withheld on cross-site requests:

- **Strict:** never sent cross-site, even on links, so users arriving from email look logged out.
- **Lax:** sent on top-level navigations with safe methods such as GET; withheld on cross-site POST, iframes and fetch.
- **None:** always sent; requires Secure.

Chromium treats cookies without the attribute as Lax (briefly allowing cross-site top-level POST right after the cookie is set); other engines did not adopt that default, so set it explicitly.

The gaps:

- Lax still sends cookies on a top-level GET, so every state-changing GET handler is forgeable with a link.
- "Site" means scheme plus registrable domain, so a sibling subdomain (user content, a forgotten staging host) is same-site and SameSite does not stop it.
- Login CSRF, which signs the victim into the attacker's account, needs a defense on the login form too.

## Token and header defenses
- **Synchronizer token:** a random token stored in the server session and required on every state-changing request.
- **Signed double-submit:** for stateless setups, a random value plus an HMAC over the session ID and that value, sent in a cookie and echoed in a header. The binding defeats cookie tossing from a sibling subdomain, which breaks plain double-submit. A \`__Host-\` prefix (Secure, Path=/, no Domain) stops subdomains from setting the cookie.
- **Fetch metadata and Origin:** modern browsers send Sec-Fetch-Site (same-origin, same-site, cross-site or none) and Origin on POST. Requiring same-origin on state-changing requests, with an Origin allowlist fallback, blocks forgery without tokens.

CORS is not CSRF protection. CORS decides whether a cross-origin script may read a response, and simple requests (form-encoded, multipart or text/plain POSTs) go out without a preflight, so the side effect happens anyway.

~~~text
 attacker.example form --POST--> browser --> app.example.com
                                 Lax/Strict: no cookie; None: cookie sent
                                 Sec-Fetch-Site: cross-site --> 403
 cms.example.com (same site) --> cookie sent even with Strict
                                 Sec-Fetch-Site: same-site  --> 403
 app page --> token header + Sec-Fetch-Site: same-origin --> 200
~~~

## Middleware: metadata check plus a session-bound token
~~~typescript
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ALLOWED_HOSTS = new Set(["app.example.com"]);

const sign = (key: Buffer, sessionId: string, nonce: string) =>
  createHmac("sha256", key).update(sessionId + "." + nonce).digest();

export function issueCsrfToken(key: Buffer, sessionId: string): string {
  const nonce = randomBytes(16).toString("base64url");
  return nonce + "." + sign(key, sessionId, nonce).toString("base64url");
}

function tokenValid(key: Buffer, sessionId: string, token: string): boolean {
  const [nonce, mac] = token.split(".");
  if (!nonce || !mac) return false;
  const expected = sign(key, sessionId, nonce);
  const given = Buffer.from(mac, "base64url");
  // timingSafeEqual throws on unequal lengths, so check length first.
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function originAllowed(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol.slice(0, -1) === "https" && ALLOWED_HOSTS.has(url.host);
  } catch {
    return false;
  }
}

export function csrfGuard(key: Buffer) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) { next(); return; } // GET must never change state
    const site = req.get("sec-fetch-site");
    const origin = req.get("origin");
    // Prefer fetch metadata; fall back to an Origin allowlist for older browsers.
    const fromUs = site ? site === "same-origin" : origin !== undefined && originAllowed(origin);
    const sessionId = res.locals.sessionId as string | undefined;
    const token = req.get("x-csrf-token");
    if (!fromUs || !sessionId || !token || !tokenValid(key, sessionId, token)) {
      res.status(403).json({ error: "csrf_rejected" });
      return;
    }
    next();
  };
}
~~~

| Defense | Stops | Gap | Cost |
| --- | --- | --- | --- |
| SameSite=Lax | Cross-site POST, iframes, fetch | Top-level GET, same-site subdomains | One cookie attribute |
| Synchronizer token | All cross-site forgery | Readable by XSS; needs session state | Token plumbing in forms and clients |
| Signed double-submit with \`__Host-\` | Forgery and cookie tossing | Readable by XSS | Stateless, needs a managed key |
| Sec-Fetch-Site and Origin checks | Cross-site and sibling requests | Old clients without the headers | Small middleware |

## Production failure modes
- **State-changing GET:** an "approve invoice" link is forged. Detection: a route manifest test listing GET handlers that write. Fix: POST behind the guard.
- **Dangling subdomain:** a taken-over host on the same site sends same-site requests. Detection: DNS inventory audits. Fix: reject same-site metadata and use \`__Host-\` cookies.
- **text/plain JSON:** a handler parses any body as JSON, so a cross-site text/plain form submits JSON without preflight. Fix: require application/json.

## Using the resource
The PwnFunction video animates a forged request. For each variant, name the ambient credential and the SameSite value that stops it.

## Interview drill
"The team says SameSite=Lax solved CSRF. A tester changed a user's notification email with a crafted link. How?"

**Strong answer.** The handler changes state on GET (or honors a method-override parameter), and Lax sends cookies on top-level GET navigations. Make writes POST-only, disable method overrides, add the Sec-Fetch-Site check and tokens, and require re-authentication for email changes.

**Weak answer.** Switch to SameSite=Strict. It breaks inbound links and ignores same-site subdomains.

## Lab
Map app.test and attacker.test to 127.0.0.1 in your hosts file (two ports on one host would still be same-site), run the app with the guard, and host an auto-submitting form on attacker.test. Pass criterion: the forged POST gets 403, the app's own form succeeds, and GET on every write route returns 405.
`,
    quiz: [
      [
        "Session cookies use SameSite=Lax. A crafted link in an email changes a user's notification address. What is the most likely cause?",
        "The endpoint changes state on GET, and Lax still sends cookies on top-level GET navigations.",
        [
          "Lax cookies are sent on every cross-site request for two minutes after each page load.",
          "Email clients open links inside an iframe of the app, and Lax always sends cookies to iframes.",
          "Lax only applies to cookies set over HTTP/2, so older connections still send them on POST.",
        ],
        "SameSite=Lax withholds cookies on cross-site POST but still sends them on top-level GET navigations, so any state-changing GET handler remains forgeable.",
      ],
      [
        "Why does CORS not prevent CSRF?",
        "CORS limits reading responses, and simple form POSTs go out without preflight, so the side effect happens.",
        [
          "CORS covers only requests that carry bearer tokens, so cookie-authenticated requests are never checked.",
          "CORS checks run on the server after the handler finishes, so they can only log the forged request.",
          "CORS blocks cross-origin requests, but browsers disable it for users who allow third-party cookies.",
        ],
        "CORS decides whether a cross-origin script may read a response, while simple form-encoded, multipart or text/plain POSTs are sent without preflight and their side effects still happen.",
      ],
      [
        "A compromised sibling subdomain on the same registrable domain sends POSTs to the app. Which control still rejects them?",
        "Rejecting state-changing requests unless Sec-Fetch-Site is same-origin.",
        [
          "Setting SameSite=Strict so the session cookie is withheld from the sibling.",
          "Using a plain double-submit cookie without the __Host- prefix and a header.",
          "Checking that the Referer header ends with the registrable domain of the app.",
        ],
        "A sibling subdomain is same-site, so SameSite does not stop it, while a Sec-Fetch-Site check that requires same-origin rejects requests from it.",
      ],
      [
        "What does binding a double-submit token to the session with an HMAC add?",
        "A token tossed into the cookie by a subdomain fails verification for the victim's session.",
        [
          "The token becomes readable by cross-site pages, so single-page apps can skip the header.",
          "The browser checks the signature and drops any cookie that fails before sending a request.",
          "The header copy becomes unnecessary, because the signed cookie alone proves user intent.",
        ],
        "Signing the token over the session ID defeats cookie tossing, because an attacker who plants a cookie from a sibling subdomain cannot produce a valid token for the victim's session.",
      ],
      [
        "Which statement compares SameSite=Strict with Lax for a session cookie accurately?",
        "Strict also withholds cookies on top-level GET from other sites, but users arriving by link look logged out.",
        [
          "Strict also blocks requests from same-site subdomains, at the cost of breaking every embedded iframe.",
          "Lax blocks cross-site POST only in Chromium, while Strict blocks it consistently in every engine.",
          "Strict requires the Secure attribute and the __Host- prefix, while Lax also works on plain origins.",
        ],
        "SameSite=Strict withholds the cookie even on top-level navigation from other sites, which closes the GET gap of Lax at the cost of inbound links arriving logged out.",
      ],
    ],
  }),
  lesson({
    key: "prototype-pollution",
    title: "Prototype pollution in JavaScript and TypeScript services",
    minutes: 46,
    summary:
      "Trace how recursive merges and parsers write to Object.prototype, recognize the gadgets that turn pollution into privilege or code execution, and block it with schemas, null-prototype objects and safe merges.",
    objectives: [
      "Explain how __proto__ and constructor.prototype keys reach Object.prototype through merges and parsers",
      "Identify gadgets such as option objects and authorization defaults",
      "Apply layered defenses and prove them with a frozen-prototype test",
    ],
    notes: `
## Why this matters in production
Nearly every JavaScript object inherits from Object.prototype, so one write to it changes the default for every property lookup in the process. Later code that reads a normally absent property, such as isAdmin or a shell option, finds the attacker's value, and in a Node.js server this lasts until the process restarts.

## How the write happens
JSON.parse turns a key named \`__proto__\` into an ordinary own property; it does not change any prototype. The danger begins when a recursive merge, deep set or clone helper copies that object with ordinary assignment. Reading \`target["__proto__"]\` goes through the inherited accessor and returns Object.prototype, and the merge then copies the attacker's keys onto it. The path through \`constructor\` and then \`prototype\` reaches the same object without touching the accessor.

Common write paths:

- Deep merge, defaults and extend helpers; older lodash, jQuery and hoek versions had advisories here.
- Deep set by path, with a path from user input.
- Query-string parsers that build nested objects from bracket syntax; current qs blocks prototype keys by default, custom parsers often do not.

## Gadgets turn pollution into impact
A gadget reads an optional property and does something powerful with it:

- **Authorization defaults:** if (user.isAdmin) on an object built without that key.
- **Option objects:** child_process functions read options such as shell and env, so a polluted shell or NODE_OPTIONS value can turn a fixed command into code execution.
- **Template engines:** several engines read compile options from plain objects, and polluted options became server-side code execution.

~~~text
 JSON body: {"__proto__": {"isAdmin": true}}
     |  JSON.parse --> own key "__proto__" (harmless so far)
     v
 deepMerge(defaults, body)
     |  target["__proto__"] --> Object.prototype (inherited accessor)
     v
 Object.prototype.isAdmin = true
     |  any later request: ({}).isAdmin === true --> gadget fires
     v
 privilege escalation or code execution, until the process restarts
~~~

## Defenses
- **Validate shape first.** Zod strict objects return new objects with declared keys only and reject unknown keys such as \`__proto__\`. Free-form maps need a key pattern that rejects them.
- **Use Map** for dynamic key-value data, or Object.create(null) for dictionaries without a prototype.
- **Merge safely:** skip \`__proto__\`, \`constructor\` and \`prototype\`, copy own keys of plain objects only, and bound the depth.
- **Read flags with Object.hasOwn** or explicit defaults instead of relying on absence.
- **Node.js --disable-proto=delete** removes the accessor (=throw makes access throw). It closes that path but not \`constructor.prototype\`.
- **Freeze Object.prototype in tests** so a missed path throws in strict-mode code and CI fails. Freezing in production can break libraries that patch built-ins, so trial it first.

~~~typescript
import { describe, expect, it } from "vitest";

const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Copies own keys only, skips dangerous ones, and bounds recursion depth.
export function safeMerge(target: Record<string, unknown>, source: unknown, depth = 0): Record<string, unknown> {
  if (depth > 8) throw new Error("merge depth exceeded");
  if (!isPlainObject(source)) return target;
  for (const key of Object.keys(source)) {
    if (BLOCKED_KEYS.has(key)) continue;
    const incoming = source[key];
    const existing = Object.hasOwn(target, key) ? target[key] : undefined;
    const value = isPlainObject(incoming)
      ? safeMerge(isPlainObject(existing) ? existing : (Object.create(null) as Record<string, unknown>), incoming, depth + 1)
      : incoming;
    // defineProperty never invokes inherited setters, even if a key slipped through.
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
  }
  return target;
}

describe("safeMerge", () => {
  it("never pollutes Object.prototype", () => {
    const payload: unknown = JSON.parse(
      '{"__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}}}',
    );
    safeMerge({}, payload);
    const probe: Record<string, unknown> = {};
    expect(probe["isAdmin"]).toBeUndefined();
    expect(Object.keys(Object.prototype)).toEqual([]);
  });
});
~~~

| Defense | Blocks | Leaves open | Cost |
| --- | --- | --- | --- |
| Zod strict schema | Unknown keys at the boundary | Free-form fields merged later | A schema per route |
| Map or Object.create(null) | Prototype lookups on dictionaries | Objects created elsewhere | API changes |
| Key-filtering merge | Writes via all three dangerous keys | Gadgets fed by other bugs | You own the helper |
| --disable-proto | The accessor path | The constructor.prototype path | Possible library breakage |
| Frozen prototype in tests | Silent regressions in CI | Production behavior | Test setup only |

## Production failure modes
- **Sudden privilege:** every user sees admin menus after one request, and restarts fix it temporarily. Root cause: polluted isAdmin read by an authorization default. Detection: a periodic check that Object.prototype has no own enumerable keys. Fix: safe merge and Object.hasOwn.
- **Shell from a fixed command:** a spawn of a fixed binary suddenly runs through a shell. Root cause: a polluted shell option. Detection: process audit for unexpected shell children. Fix: pass explicit options with shell set to false, and patch the merge path.

## Using the resource
The Andrew Hoffman video explains prototype pollution attacks. For each example, write down where the attacker key enters, the write primitive (merge, set or parser) and the gadget, then pick the defense from the table that breaks each link.

## Interview drill
"An SCA tool reports prototype pollution in the deep-merge library used by your config loader and one request handler. What do you do?"

**Strong answer.** The handler merges request bodies, so it is attacker-reachable; the loader only sees operator input. Look for gadgets, upgrade or override the library, put a strict schema in front of the merge now, and add a regression test with both payload paths under a frozen prototype.

**Weak answer.** Start Node.js with --disable-proto=delete and close the ticket. The \`constructor.prototype\` path still works and the vulnerable library stays.

## Lab
Show pollution with a naive recursive merge and the test above, then switch to safeMerge with a setup file that freezes Object.prototype. Pass criterion: the naive merge throws a TypeError under the frozen prototype and safeMerge passes with both payload paths.
`,
    quiz: [
      [
        "Why is calling JSON.parse on a body that contains a __proto__ key not dangerous by itself?",
        "It creates an ordinary own property named __proto__ instead of changing any prototype.",
        [
          "It strips the key during parsing, because the JSON specification reserves that name.",
          "It throws a SyntaxError, so the body never reaches the application's merge helpers.",
          "It freezes the parsed object, so later merges cannot copy that key onto any other objects.",
        ],
        "JSON.parse creates an own property named __proto__; pollution happens later, when a merge or deep set copies that key with ordinary assignment and reaches Object.prototype.",
      ],
      [
        "One request whose body contains a nested constructor key is followed by every user seeing admin menus until the process restarts. What happened?",
        "A merge followed constructor.prototype and wrote isAdmin onto Object.prototype, a shared default.",
        [
          "The constructor key replaced the session class, so every new session inherited an admin role.",
          "The JSON parser cached the constructor key and reapplied it to each body it parsed afterward.",
          "The router matched the constructor key as a route parameter and cached an elevated handler.",
        ],
        "The constructor then prototype path reaches Object.prototype without the __proto__ accessor, and a polluted isAdmin default affects every later request in the process.",
      ],
      [
        "What does running Node.js with --disable-proto=delete leave open?",
        "Writes that go through constructor.prototype, which never use the __proto__ accessor.",
        [
          "Writes made through JSON.parse, which recreates the accessor on every object that it returns.",
          "Writes into Map instances, which inherit the accessor from Map.prototype instead.",
          "Writes into frozen objects, because the flag also unfreezes Object.prototype.",
        ],
        "The --disable-proto flag removes the __proto__ accessor, which closes that path, but merges that follow constructor.prototype can still reach Object.prototype.",
      ],
      [
        "Which choice best stores user-defined labels that are later looked up by key?",
        "A Map, since lookups never consult Object.prototype and every key is plain data.",
        [
          "A plain object literal, since Object.keys filters inherited keys on every lookup.",
          "A frozen plain object, since freezing it also prevents reads of inherited keys.",
          "A class instance, since class prototypes are isolated from Object.prototype.",
        ],
        "Map lookups never fall back to Object.prototype, so dynamic user-defined keys are treated as data rather than as potential prototype paths.",
      ],
      [
        "Why freeze Object.prototype in the test setup instead of relying only on code review?",
        "Any missed pollution path then throws in strict-mode tests, so CI fails instead of passing.",
        [
          "Freezing it in tests also freezes it in production builds, which closes the gap everywhere.",
          "Freezing it makes merge helpers skip dangerous keys on their own, so no fixes are needed.",
          "Freezing it logs every write attempt, so the test run lists each vulnerable call site.",
        ],
        "A frozen Object.prototype in the test setup makes any write attempt throw in strict-mode code, so a regression in any merge path fails CI instead of passing silently.",
      ],
    ],
  }),
  lesson({
    key: "redos",
    title: "ReDoS: catastrophic backtracking and linear-time matching",
    minutes: 74,
    summary:
      "Explain why backtracking regex engines blow up on ambiguous patterns, estimate quadratic and exponential worst cases, and replace risky patterns with linear scans, length caps or linear-time engines.",
    objectives: [
      "Identify nested quantifiers and overlapping alternations and estimate their worst-case cost",
      "Explain why a slow match blocks the whole Node.js event loop and why timers cannot stop it",
      "Rewrite a vulnerable pattern and prove equivalence and linear scaling with tests",
    ],
    notes: `
## Why this matters in production
Node.js runs JavaScript on one event loop per process, so a regex that spins for two seconds on a crafted input stalls every request on that instance, health checks included. Public outages at Stack Overflow in 2016 and Cloudflare in 2019 both came from backtracking regexes.

## Why backtracking engines blow up
V8's Irregexp, PCRE and the default engines of Java, Python and .NET backtrack: they try one way to match and, on failure, step back and try the next, so the number of paths can grow with the input. Automata-based engines such as RE2 and Go's regexp track all states at once and guarantee linear time, giving up backreferences and arbitrary lookaround.

Two shapes cause trouble:

- **Nested quantifiers and overlapping alternation (exponential).** In \`^(a+)+$\` a run of n letters can be split between the inner and outer quantifier in 2^(n-1) ways. When a final character makes the match fail, the engine tries them all: at n = 30 that is over 500 million paths. Alternations whose branches overlap, such as \`(\\w|\\d)+\`, behave the same way.
- **Overlapping quantifiers across start positions (polynomial).** The trailing-whitespace pattern \`\\s+$\` looks harmless. On n spaces followed by one letter, the engine starts at each of the n positions, consumes the remaining spaces, fails at the letter and backtracks through them: about n^2/2 steps. 50,000 spaces cost roughly 1.25 billion steps.

Exponential patterns fail on tiny inputs, so scanners find them quickly. Quadratic ones hide: 1,000 characters cost about 500,000 steps, while 100,000 cost about 5 billion.

A running match cannot be interrupted from JavaScript, and a setTimeout around it never fires because the callback needs the same thread. Only a terminated worker thread or a separate process bounds the wall time.

~~~text
 steps
   ^        *  exponential ^(a+)+$ ~ 2^n
   |       *                 .  quadratic \\s+$ ~ n^2/2
   |      *            .
   |     *        .                   linear scan or RE2 ~ n
   |    *    .          -----------------------------
   |   * .----------
   +----------|----------------------------------> input length n
          length cap: keep n where every curve is cheap
~~~

## Defenses
1. **Rewrite as a linear scan** when the job is simple (trim, split, prefix checks).
2. **Cap input length before matching:** at 256 characters a quadratic costs about 33,000 steps.
3. **Remove ambiguity** so each character fits exactly one quantifier, using negated classes such as \`[^"]*\` and anchors. JavaScript has no possessive quantifiers or atomic groups.
4. **Use a linear-time engine** for user-supplied patterns: the re2 npm package binds Google's RE2. V8 also has an experimental non-backtracking engine behind flags such as --enable-experimental-regexp-engine; treat it as experimental.
5. **Never compile unescaped user input** as a pattern.

## Rewrite plus a differential test
~~~typescript
import fc from "fast-check";
import { describe, expect, it } from "vitest";

// Before: quadratic on a long whitespace run followed by a non-space character.
export function trimEndLegacy(s: string): string {
  return s.replace(/\\s+$/, "");
}

// After: one backward scan testing one character at a time, so the cost is linear
// and the whitespace definition stays identical.
const IS_WS = /^\\s$/;
export function trimEndLinear(s: string): string {
  let end = s.length;
  while (end > 0 && IS_WS.test(s.charAt(end - 1))) end--;
  return s.slice(0, end);
}

describe("trimEnd rewrite", () => {
  it("matches the legacy behaviour on small inputs", () => {
    // Small inputs keep the legacy regex fast enough to act as the oracle.
    const unit = fc.constantFrom(" ", "\\t", "\\n", "\\u00a0", "a", "b");
    fc.assert(
      fc.property(fc.string({ unit, maxLength: 200 }), (s) => {
        expect(trimEndLinear(s)).toBe(trimEndLegacy(s));
      }),
    );
  });
});
~~~

The built-in trimEnd does the same in linear time; the loop shows the technique for patterns without a built-in.

| Defense | Guarantees | Limits | Use when |
| --- | --- | --- | --- |
| Linear rewrite | O(n) by construction | Must preserve semantics | Trim, split, prefix and suffix checks |
| Length cap | Bounded worst case | Quadratic cost at the cap remains | Always, at the trust boundary |
| RE2 bindings | Linear time for supported patterns | No backreferences or lookaround; native addon | User-supplied or complex patterns |
| Worker thread with terminate | Bounded wall time | Per-match overhead; CPU is still spent | Unavoidable heavy matching |

## Production failure modes
- **Pod-wide latency spike:** every endpoint on one pod stalls. Root cause: a quadratic regex on a user field. Detection: event-loop delay (monitorEventLoopDelay) and a CPU profile dominated by regex frames. Fix: rewrite and cap.
- **User-built patterns:** a search box passes text to new RegExp. Detection: a CodeQL query, built in Module 7. Fix: escape the text, use includes, or RE2.
- **Timeout that never fires:** Promise.race with setTimeout around a match. Fix: move the match to a worker thread.

## Using the resource
The DEF CON talk revisits how backtracking engines explode and how to find vulnerable patterns. For each pattern it shows, classify the blowup, write the pump string and failing suffix, and pick a defense from the table.

## Interview drill
"p99 latency on every endpoint of one Node.js pod jumps to 8 seconds for a few minutes, then recovers. CPU on one core is pinned and logs show nothing unusual. Walk through diagnosis."

**Strong answer.** All endpoints on one pod means a blocked event loop. Check event-loop delay, capture a CPU profile, and look for long synchronous regex frames. Confirm with a worst-case input, cap body sizes as an immediate mitigation, rewrite the pattern, and add an event-loop delay alert and a regression test.

**Weak answer.** Scale out and add a 5-second request timeout. The timer cannot interrupt a synchronous match, and one crafted request per pod still stalls it.

## Lab
Time trimEndLegacy on n spaces plus a letter for n = 5,000, 10,000 and 20,000, and trimEndLinear on 1, 2 and 4 million spaces (warm up first). Pass criterion: legacy times grow about 4x per doubling, linear ones about 2x, and the property test passes its default 100 runs.
`,
    quiz: [
      [
        "A backtracking engine runs \\s+$ on 50,000 spaces followed by one letter. Roughly how many steps does it take?",
        "About 1.25 billion, since each of the n start positions rescans the remaining spaces.",
        [
          "About 50,000, since the engine scans the whitespace run once before it fails.",
          "About 2.5 million, since each start position backtracks over fifty characters.",
          "About 2 to the power 50,000, since each space can either join or leave the match.",
        ],
        "An unanchored trailing-whitespace pattern restarts at each of n positions and rescans the rest of the run, so n spaces followed by a letter cost about n squared over two steps.",
      ],
      [
        "An Express handler wraps a regex match in Promise.race with a 2-second setTimeout, yet a crafted input blocks the process for 40 seconds. Why?",
        "The match runs synchronously on the event loop, so the timer callback cannot run until it ends.",
        [
          "Timers created inside promise chains are capped at one second, so the race never resolves.",
          "Promise.race rejects only on thrown errors, and a slow regex match never throws an error.",
          "V8 pauses timers while a regex holds the string lock, then resumes them after the match.",
        ],
        "A regex match cannot be interrupted from JavaScript, so timers on the same event loop never fire during it; only a terminated worker thread or a separate process bounds its wall time.",
      ],
      [
        "Which statement about RE2 bindings compared with V8's default engine is accurate?",
        "RE2 guarantees linear time but rejects backreferences and lookaround that V8 supports.",
        [
          "RE2 supports every V8 feature and is faster on all inputs, so it replaces RegExp directly.",
          "RE2 avoids blowups by aborting each match after a fixed budget of backtracking steps.",
          "RE2 is linear only for anchored patterns, so unanchored scans still backtrack quadratically.",
        ],
        "Automata-based engines such as RE2 track all states at once and guarantee linear time, giving up backreferences and arbitrary lookaround that backtracking engines support.",
      ],
      [
        "Why do quadratic patterns reach production more often than exponential ones?",
        "They stay fast on short test inputs and only slow down at sizes such as large bodies.",
        [
          "Scanners cannot detect quadratic patterns, since detection requires real production traffic.",
          "Quadratic patterns only occur in lookbehind, which code reviewers usually skip over.",
          "V8 rejects exponential patterns at compile time, so only quadratic ones can be deployed.",
        ],
        "Exponential patterns fail on tiny inputs and are found quickly, while quadratic ones stay fast at test sizes and only become slow on inputs such as large request bodies.",
      ],
      [
        "A differential test compares a legacy regex with a linear rewrite. Why are generated inputs limited to about 200 characters?",
        "The legacy regex is the oracle, so inputs must stay small enough for it to finish quickly.",
        [
          "fast-check cannot generate strings longer than 200 units without writing a custom arbitrary.",
          "Behavior differences between the two versions only appear on short inputs, never on long ones.",
          "Longer strings switch V8 to its linear fallback engine, which changes the legacy regex output.",
        ],
        "In a differential test the legacy pattern acts as the oracle, so generated inputs stay short enough for it to finish quickly while still covering its semantics.",
      ],
    ],
  }),
  lesson({
    key: "redos-qa",
    title: "Q&A workshop: triaging a ReDoS finding from a scanner",
    minutes: 40,
    summary:
      "Triage a scanner's ReDoS flag with evidence: check reachability, length bounds, ambiguity and engine, prove the outcome with a worst-case timing test, and record a fix or a justified suppression.",
    objectives: [
      "Decide whether a flagged regex is exploitable using five triage questions",
      "Build a worst-case input from prefix, pump and failing suffix and interpret doubling ratios",
      "Choose between fixing and suppressing, and record the justification where reviewers will find it",
    ],
    notes: `
## Why this matters in production
Scanners flag many regexes as possible ReDoS, and teams often either suppress everything, which eventually ships an outage, or rewrite everything without tests, which breaks validation. A security engineer triages with evidence and records the decision.

## The triage questions
1. **Is the input attacker-controlled?** Request fields, headers, uploads and webhook payloads count; a value from your own deployment config does not, unless tenants can set it.
2. **Is its length bounded before the match?** Check the code path, not the intention. A Zod max(64) on the field that reaches the regex is a bound; a 1 MB body limit still allows a quadratic blowup.
3. **Is the pattern ambiguous?** Look for characters two quantifiers can both consume: nested quantifiers, overlapping alternation, or adjacent groups accepting the same characters.
4. **Which engine runs it?** A linear engine such as RE2 removes the bug class; V8's default engine does not.
5. **Where does it run?** On a shared API's request thread, a blocked event loop hits every tenant.

## Proving it with a worst-case timing test
Build the worst case from a prefix that reaches the ambiguous part, a pump string both quantifiers can consume (repeated n times), and a suffix that forces the match to fail. Time it at growing n. About 2x per doubling is linear, 4x is quadratic, and time that multiplies with every few added characters is exponential.

Take the classic email pattern \`^\\w+([.-]?\\w+)*@...\`. The separator is optional, so the group can split one run of word characters in many ways; it behaves like \`(\\w+)*\`, a nested quantifier. A long run of letters with no @ makes the engine try every split.

~~~text
 finding --> attacker-controlled? --no--> record the source, mark safe, add a test
                  | yes
                  v
            length bounded small? --yes--> measure the worst case at the cap;
                  | no                     negligible: mark safe, cite the bound
                  v
            ambiguous pattern? --no--> mark false positive, explain why
                  | yes
                  v
            timing test --> fix (rewrite, cap, RE2) + regression and timing tests
~~~

~~~typescript
import { performance } from "node:perf_hooks";

// Flagged: the optional separator makes ([.-]?\\w+)* behave like (\\w+)*.
const LEGACY_EMAIL = /^\\w+([.-]?\\w+)*@\\w+([.-]?\\w+)*(\\.\\w{2,3})+$/;

// Fixed: the local part cannot contain @, domain labels cannot contain dots,
// so no two quantifiers compete for a character and matching is linear.
const MAX_EMAIL = 254;
const SIMPLE_EMAIL = /^[^\\s@]+@[^\\s@.]+(\\.[^\\s@.]+)+$/;

export function isEmail(raw: string): boolean {
  // The cap lives inside the helper, so no future caller can bypass it.
  return raw.length <= MAX_EMAIL && SIMPLE_EMAIL.test(raw);
}

function timeMs(re: RegExp, input: string): number {
  const start = performance.now();
  re.test(input);
  return performance.now() - start;
}

// Pump: letters both quantifiers accept. Suffix "!" guarantees failure (no @).
for (const n of [16, 20, 24, 28]) {
  const input = "a".repeat(n) + "!";
  const legacy = timeMs(LEGACY_EMAIL, input).toFixed(1);
  const fixed = timeMs(SIMPLE_EMAIL, input).toFixed(3);
  console.log(n, legacy, fixed); // legacy grows about 16x per 4 extra letters
}
~~~

## Fix or suppress, with justification
Fix when the input is attacker-controlled and the pattern is ambiguous, even if a cap makes today's worst case small, because caps move. Suppress only with evidence: a traced trusted source, or a bound enforced in the same code path with the worst case measured. Record it in the scanner's review status, in a code comment naming the bound, and in a test that fails if the bound is removed. Sonar-style security hotspots exist for this step: the reviewer marks a pattern safe or fixed with a reason.

| Outcome | Evidence required | Recorded where | Revisit when |
| --- | --- | --- | --- |
| Fixed | Timing test before and after, differential test | Pull request, regression test | The pattern changes |
| Safe (bounded) | Cap in the same path, worst case at the cap | Scanner review, code comment, cap test | Schema or route changes |
| Safe (trusted source) | Trace showing no external input reaches it | Scanner review, threat model note | New callers appear |
| False positive | No overlapping quantifiers, explained | Scanner review, rule tuning note | Rule updates |

## Production failure modes
- **Suppression rot:** a hotspot marked safe because a field had max(64); later a refactor routes a raw body field into the same helper. Fix: enforce the cap inside the helper that runs the regex, with a test pinning it.
- **Rewrite regression:** the "fixed" regex rejects valid addresses with plus signs or subdomains and signups drop. Detection: a corpus test of valid and invalid samples. Fix: run it before merging.

## Using the resource
The Stack Overflow question shows a developer facing a SonarQube ReDoS flag, and the accepted answer explains how to respond. Read both, apply the five triage questions to the flagged pattern, decide which ones the answer settles, and write the timing test that would confirm its conclusion on your machine.

## Interview drill
"A scanner flags 40 regexes as ReDoS in a legacy Node.js service two weeks before release. You have one day. How do you triage?"

**Strong answer.** Sort by reachability first, since many run on constants or config. For reachable ones, check bounds and ambiguity, then timing-test the ambiguous ones. Fix those with caps inside the helpers and rewrites, record safe ones with cited bounds and tests, add event-loop delay alerting, and give leftovers a risk acceptance with an expiry date.

**Weak answer.** Mark all 40 as false positives because there has never been an outage, or rewrite all 40 untested that day.

## Lab
Run the harness above, then build a corpus of 30 valid and 30 invalid addresses and compare both patterns. Write a triage record for the legacy pattern. Pass criterion: legacy time grows roughly 16x per four extra letters, the fixed pattern stays under 1 ms at 254 characters, and every corpus disagreement is documented as intended.
`,
    quiz: [
      [
        "A scanner flags a regex that only ever runs on a value from the service's own deployment config, which no tenant can set. What is the right outcome?",
        "Mark it safe with the traced source recorded, and revisit it if new callers pass external input.",
        [
          "Rewrite it immediately, since every flagged pattern becomes exploitable once a service is public.",
          "Disable the scanner rule for that file, since config-driven patterns are out of scope for ReDoS.",
          "Mark it a false positive, since scanners cannot see where the input of a regex comes from.",
        ],
        "A flagged pattern whose input comes only from trusted deployment config can be marked safe with the traced source recorded, and must be revisited when new callers appear.",
      ],
      [
        "Why does ([.-]?\\w+)* in an email pattern behave like a nested quantifier?",
        "The separator is optional, so the group can split one run of word characters in many ways.",
        [
          "The class contains a dash, which the engine expands into a range that overlaps the \\w class.",
          "The star applies to a capturing group, and capturing groups always cause exponential work.",
          "The plus inside the group is lazy by default in JavaScript, so it retries every shorter length.",
        ],
        "Because the separator in the group is optional, the group can match pieces of a single word-character run in many ways, which makes it behave like a nested quantifier.",
      ],
      [
        "A timing test doubles the input length at each step. Which result indicates quadratic behavior?",
        "Time grows about four times each time the input length doubles.",
        [
          "Time grows about two times each time the input length doubles.",
          "Time grows about sixteen times each time four characters are added.",
          "Time stays flat until a threshold and then fails with a stack error.",
        ],
        "In a worst-case timing series, about 2x per doubling means linear, about 4x means quadratic, and growth that multiplies with every few added characters means exponential.",
      ],
      [
        "A hotspot was marked safe because the field had max(64). Months later the same helper processes a 1 MB body field. What practice would have prevented this?",
        "Enforcing the length cap inside the helper that runs the regex, with a test pinning it.",
        [
          "Documenting the 64-character bound in the threat model so future reviewers notice it.",
          "Lowering the global body limit to 64 KB so oversized fields fail before the helper runs.",
          "Rerunning the scanner on every release so the reviewed hotspot reopens by itself.",
        ],
        "A length bound used to justify a suppression belongs inside the helper that runs the regex, with a test that fails if it is removed, so new callers cannot bypass it.",
      ],
      [
        "When is suppressing a ReDoS finding defensible?",
        "When the source is trusted, or a cap in the same path keeps the measured worst case negligible.",
        [
          "When the regex has run in production for a year without any reported incident or outage.",
          "When the pattern is anchored at both ends, since anchors stop all catastrophic backtracking.",
          "When Zod validates the input first, since passing schema validation prevents regex blowups.",
        ],
        "Suppression needs evidence: a traced trusted source, or a bound enforced in the same code path with the worst case measured at that bound.",
      ],
    ],
  }),
  lesson({
    key: "validation-cheatsheet",
    title: "Reference lab: the OWASP input validation cheat sheet",
    minutes: 50,
    summary:
      "Apply syntactic and semantic allowlist validation at every trust boundary, canonicalize before checking, validate file uploads by content, and explain why validation never replaces encoding or parameterization.",
    objectives: [
      "Separate syntactic from semantic validation and place each at the right layer",
      "Canonicalize input before validating it and validate file uploads by content",
      "Explain why validation complements but never replaces output encoding and parameterized queries",
    ],
    notes: `
## Why this matters in production
Every lesson in this module ended with untrusted input reaching code that interpreted it. Validation rejects malformed input at the trust boundary and turns many bugs into a clean 422, but it is routinely oversold.

## Syntactic and semantic validation
- **Syntactic** checks form: a UUID is a UUID, a date is ISO 8601, a currency is one of a known set.
- **Semantic** checks meaning in context: the start date precedes the end date, a discount does not exceed the price, the referenced invoice exists and belongs to the caller's tenant.

Syntactic checks belong in the boundary schema. Semantic checks often need the database or session, so they live in the use case; the BOLA ownership check is semantic validation.

## Allowlists, boundaries and canonical form
Define what is allowed (an enum, a character class, a length range, a format) and reject the rest. Denylists fail because encodings, case variants, lookalikes and new syntax keep appearing, and they reject real input such as apostrophes in names. Free-form text gets a length bound, normalization and encoding downstream.

Trust boundaries include request bodies, query strings, headers, cookies, webhooks, queue messages, third-party responses, files and model output. Parse each with a schema where it enters; pass only the typed result inward.

Validate the form the system will actually use:

- **Decode once,** and reject values that still contain encodings, since a second decode later in the stack is a classic bypass.
- **Normalize Unicode:** NFC for display text, NFKC for identifiers, so compatibility characters cannot create lookalikes.
- **Resolve paths** to absolute form, then check the prefix.

~~~text
 untrusted input
   [1] size limits (bytes, fields, depth)       reject early and cheaply
   [2] decode once + Unicode normalize          one canonical form
   [3] syntactic schema (Zod strictObject)      types, formats, lengths, enums
   [4] semantic checks in the use case          ownership, ranges, state
        |
        v
 typed value --> parameterized query | context-aware encoding | safe API
                 (validation never replaces these)
~~~

## Boundary schema and upload checks
~~~typescript
import path from "node:path";
import { z } from "zod";

// Canonicalize first, then check: Zod 4 runs these steps in order.
export const CreateInvoice = z
  .strictObject({
    handle: z.string().normalize("NFKC").toLowerCase().regex(/^[a-z0-9-]{3,32}$/),
    customerName: z.string().normalize("NFC").trim().min(1).max(120),
    currency: z.enum(["USD", "EUR", "INR"]),
    amountCents: z.number().int().min(1).max(100_000_000),
    discountCents: z.number().int().min(0).default(0),
    dueDate: z.iso.date(),
  })
  // Semantic rules without I/O can live here; ownership checks belong in the use case.
  .refine((v) => v.discountCents <= v.amountCents, "discount exceeds amount");

const UPLOAD_ROOT = path.resolve("/srv/uploads");
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
type UploadType = "png" | "pdf" | "jpeg";

// Magic bytes identify the real format; extension and Content-Type are hints only.
const SIGNATURES: ReadonlyArray<{ type: UploadType; bytes: readonly number[] }> = [
  { type: "png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: "pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { type: "jpeg", bytes: [0xff, 0xd8, 0xff] },
];

export function sniffUpload(file: Buffer): UploadType | null {
  if (file.length === 0 || file.length > MAX_UPLOAD_BYTES) return null;
  const match = SIGNATURES.find((s) => s.bytes.every((b, i) => file[i] === b));
  return match ? match.type : null;
}

// Stored under a generated name; the user's file name is display text only.
export function storagePath(generatedId: string, type: UploadType): string {
  const target = path.resolve(UPLOAD_ROOT, generatedId + "." + type);
  if (!target.startsWith(UPLOAD_ROOT + path.sep)) throw new Error("path escapes upload root");
  return target;
}
~~~

Also stream uploads with a size limit, serve them as attachments with nosniff from a separate domain, re-encode images, and check entry counts, sizes and resolved paths when extracting archives (zip slip).

## What validation cannot do
Validation decides whether input is acceptable, not whether it is safe in every later context. O'Brien is a valid name with a quote that matters in SQL, and a valid URL can point at an internal address (Module 4). Parameterized queries and context-aware encoding stay mandatory.

| Approach | Strength | Weakness | Use for |
| --- | --- | --- | --- |
| Allowlist schema | Rejects unknown shapes, types and values | Upkeep as fields change | Every structured input |
| Denylist filter | Quick to add | Bypassed by encodings, blocks real users | Telemetry at most |
| Canonicalize, then validate | Checks the form actually used | Normalization must suit the field | Paths, identifiers, encoded input |
| Encoding and parameterization | Safe regardless of content | Context-specific | Every sink, always |

## Production failure modes
- **Double-decode traversal:** the validator decodes once, a later layer again, and a doubly encoded dot-dot sequence escapes the directory. Fix: decode once and reject leftover encodings.
- **Lookalike accounts:** two "admin" handles, one in fullwidth letters. Root cause: no NFKC before the uniqueness check. Fix: a unique index on the normalized value.
- **Upload served inline:** HTML renamed to .png is served from the main origin with the client's Content-Type and runs as stored XSS. Fix: magic bytes, attachment, nosniff and a separate domain.

## Using the resource
Read the OWASP cheat sheet's sections on syntactic and semantic validation, allowlists, Unicode and file uploads. For each recommendation, find where this module implements it, and list the ones your own service lacks.

## Interview drill
"A colleague proposes a central middleware that rejects any request containing quotes, angle brackets or the word SELECT, and says it replaces parameterized queries and output encoding. Evaluate it."

**Strong answer.** It is a denylist: encodings and other contexts bypass it, and it blocks real data such as O'Brien. Use per-field allowlist schemas at each boundary after canonicalization, while parameterization and encoding at the sinks stay the controls that make values safe.

**Weak answer.** Approve it and add UNION to the list. Each keyword adds false positives without closing bypasses.

## Lab
List your service's entry points, add schemas where missing, and add upload sniffing. Pass criterion: every entry point rejects an unknown key and a wrong type with 422, and an HTML file renamed to .png is rejected.
`,
    quiz: [
      [
        "Which of these checks is semantic validation rather than syntactic validation?",
        "The referenced invoice exists and belongs to the caller's tenant.",
        [
          "The invoice ID parses as a UUID in its canonical lowercase hex form.",
          "The due date is a valid ISO 8601 calendar date in the request.",
          "The currency field is one of the allowlisted ISO currency codes.",
        ],
        "Syntactic validation checks form such as UUIDs and dates, while semantic validation checks meaning in context, such as whether a referenced object exists and belongs to the caller's tenant.",
      ],
      [
        "A validator rejects dot-dot path segments, yet an attacker escapes the upload directory with a doubly percent-encoded sequence. What is the root cause?",
        "A later layer decoded the value again after validation had checked the singly decoded form.",
        [
          "The validator compared paths case-sensitively, while the file system ignored case in segments.",
          "The kernel resolves percent-encoded dots itself, so no application check can ever see them.",
          "The upload root was relative, so dot segments resolved against the current working directory.",
        ],
        "Validation must run on the canonical form: decode once, reject values that still contain encodings, and never let a later layer decode the checked value again.",
      ],
      [
        "Why is a denylist of dangerous characters a poor primary control?",
        "Encodings and new syntax bypass it, and it rejects real input such as apostrophes in names.",
        [
          "It is slower than an allowlist, because each character is compared against the full list.",
          "It only works for SQL sinks, because HTML encoding already covers every browser context.",
          "It requires Unicode normalization after matching, which silently changes stored values.",
        ],
        "Denylists fail because encodings, case variants, lookalikes and new syntax keep appearing, and they reject legitimate input such as apostrophes in names.",
      ],
      [
        "An uploaded file named photo.png actually contains HTML and is served from the main origin. Which set of controls addresses this?",
        "Checking magic bytes, storing under a generated name and serving as an attachment with nosniff.",
        [
          "Checking the extension and the client's Content-Type header, then serving the file inline.",
          "Lowercasing the file name and stripping every character outside letters, digits and dots.",
          "Scanning the file with an antivirus engine and serving it inline when no signature matches.",
        ],
        "Uploads are identified by magic bytes rather than extension or Content-Type, stored under generated names, and served as attachments with nosniff from a separate domain.",
      ],
      [
        "A schema validates customerName as a trimmed 1 to 120 character string. Why is a parameterized query still required?",
        "Valid names such as O'Brien contain characters that matter in SQL, so validity is not safety.",
        [
          "Zod removes quotes during trimming, but later layers may add them back before the query runs.",
          "Length checks alone let binary input through, and only binding rejects non-UTF-8 byte strings.",
          "Schemas run after the query string is built, so they cannot change how a value is interpolated.",
        ],
        "Validation decides whether input is acceptable but does not make it safe in later contexts, so a valid name with a quote still needs parameterized queries and context-aware encoding.",
      ],
    ],
  }),
];
