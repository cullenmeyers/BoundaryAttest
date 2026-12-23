# Browser-to-container forwarding boundary (experimental)

Yassine supplied the frozen HTML in `index.html` and described the existing
customer-facing report fields. We do not add fields to his native format.
The actual product report has not yet been captured or verified. Local tests
use synthetic report-shaped objects and assume `collection.mode: "render"`;
that exact value must be confirmed from his real report before accepting it.

## Local test

`npm test` runs actual HTTP calls between local synthetic container and
destination servers; no browser data or real analytics is collected. The
controller sends only one of two fixed strings. The script response is
byte-identical for baseline and changed forwarding. The test distinguishes
positive URL evidence from missing/HTML-only request evidence and rejects
static, challenge, unsettled, redirected, or otherwise ineligible capture.
A native report is not a complete request stream or proof of absence.

The exact original HTML remains unchanged. On hosting, each case uses a
different deployment origin; /container.js is absolute on that origin.
The expected report URL changes between origins, so compare the first-hop
evidence shape after correlating each run, not entire native-report bytes.
No inbound body is supplied (GET), and no payload digest is fabricated from
the report. A single URL can be requested repeatedly; the evaluator requires
independent confirmation of one attributable delivery in the selected
capture window. If multiple or missing delivery logs prevent correlation,
return not_established rather than treating the URL as a globally unique
request ID.

The container signs the attributed forwarding observation with the existing
BoundaryAttest Interop v0.2 envelope. An independently configured test key
registry maps verified key IDs to actor roles and origins. A valid signature
from a key assigned to the browser-observer role is rejected on role after
signature verification. The synthetic destination independently hashes the
actual received fixed payload, records byte length and delivery UUID, and
returns that observation. Both observations are compared to the selected
destination record; an ACK alone is insufficient.

## Hosted fixture adapters

The two small Vercel adapters in `hosting/` use separate deployments for
the container variants and destination endpoint. The deploy build must
include compiled `run.js`, `interopV02.js` and `jcs.js` from this source,
with the frozen HTML under public/index.html and a /container.js rewrite to
/api/container. The container uses a server-only synthetic signing key and
fixed destination URL. Logs contain only the synthetic observations; the
destination accepts only the two fixed test payloads. Use a fresh capture
window and collect both logs immediately, since hosted logs can expire.
A test key is not production authority. Do not deploy with real user data,
a dynamic destination, or real vendor endpoints.

No public deployment or native report is assumed by these tests. Neither
the receipt nor the browser capture proves downstream compliance, vendor
processing, actual user consent, or complete network observation. The
destination record is experimental ground truth, not another receipt.
