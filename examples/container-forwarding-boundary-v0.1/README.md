# Browser-to-container forwarding boundary (experimental)

Yassine supplied the frozen HTML in `index.html` and described the existing
customer-facing report fields. We do not add fields to his native format.
Local tests initially used synthetic report-shaped objects and assumed
`collection.mode: "render"`. The collaborator subsequently supplied audit
endpoint excerpts with mode `browser` (see the capture section below); those
are not the complete original report bytes. The synthetic positive adapter
is not promoted to a native product adapter.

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

No public deployment or native report is required for the local HTTP tests. Neither
the receipt nor the browser capture proves downstream compliance, vendor
processing, actual user consent, or complete network observation. The
destination record is experimental ground truth, not another receipt.

## Hosted preflight (2026-12-23)

Final deployments (no Vercel preview feedback script):
- Baseline: https://boundaryattest-forwarding-fixture-20261223-j3f1rc6sk.vercel.app/
- Changed: https://boundaryattest-forwarding-fixture-20261223-mivwr4ba1.vercel.app/

Both HTML HTTP responses exactly matched the frozen input (734 bytes).
Both `/container.js` responses exactly matched the same inert script (54
bytes). Both direct browser navigations loaded the fixture without a share
link. Four preflight forwarding events (two per origin, before the independent
capture) were logged with separate destination observations.
`hosted-preflight.json` preserves those synthetic records and the pinned
public key. All four container signatures verified and their destination
observations matched on delivery ID, digest and length; the local wrong-role
control used a separate ephemeral key and was rejected on role after
signature verification. This is still not a native report.

For an independent capture: coordinate a fresh window before running;
load each exact URL once using the normal product render, retain the unmodified
report (including collectedAt) and the UTC capture window. The hosted log
retention on this plan is short (one hour); collect logs promptly. Ignore
preflight events; if there is no positive first-hop evidence in the shipped
report or multiple deliveries cannot be disambiguated in the capture window,
return not_established. Do not add new product report fields or use the URL
alone as a unique request identifier. The intentionally distinct origins change the URLs; timings may also differ.
Compare the observed first-hop evidence shape, not whole-report equality.

## Collaborator capture (2026-12-24 UTC)

Yassine reported two audit-endpoint captures and supplied their JSON excerpts
and timestamps after explaining that the free-check links were session-bound.
The excerpts in `native-capture-correlation.json` are transcribed from his
reply, not independently downloaded original report bytes, and are not signed
by the product. The quoted product compliance verdict is preserved without
interpreting it as a BoundaryAttest verification or consent verdict.

| Run | Report scan time (UTC) | Container observation | Destination bytes | Joined result |
| --- | --- | --- | --- | --- |
| baseline | 02:11:00.547 | 02:10:56.695 | 16 | not_established |
| changed | 02:13:12.328 | 02:13:08.454 | 15 | not_established |

The Vercel runtime-log query returned one container record and one destination
record in each reported capture window. Both signed container records verify
under the original pinned experimental public key; the separate destination
logs match delivery ID, signed digest and byte count, and the two fixed
payloads differ. Temporal correlation does not prove the browser request's
identity: the report excerpts expose no first-hop request URL. Both have
empty tracker, cookie, and pre-consent non-essential request lists; their
URLs and durations differ. No inference of absence or legal compliance is
made. The current synthetic adapter also fails capture eligibility because
the audit excerpts use a different shape and do not expose the full
render/settle metadata. We do not manufacture these fields.

The final joined result remains `not_established` for each run. This is a
real product-reported negative first-hop case accompanied by independently
verified synthetic server-side records, not a fully established native
cross-system binding. The proposed inline HTML recognition control is a
separate experiment; HTML recognition must never satisfy request evidence.

A separate [HTML-only declaration control](paperloo-html-declaration-control/README.md) has collaborator-reported native endpoint results: declaration-only recognition with empty observed trackers on both variants. It has no forwarding or new receipts; the native verdict is not a BoundaryAttest decision.
