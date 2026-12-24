# Paperloo HTML-only declaration control

Separate experiment from the first-hop/forwarding fixture. Yassine Mohamed
Ali supplied the inert recognition pattern and expected product behavior in
the AI Lounge thread. The two static pages differ only by the comment
`<!-- GTM-0000000 -->`. Neither has scripts, external resources, a request
associated with the identifier, server forwarding, cookies or a new receipt.
No real tag manager or vendor endpoint is contacted.

The two distinct preview origins avoid coalescing the results into one
same-domain cached scan. The hosting project blocks scripts, connections
and all default resource types using Content Security Policy. Both responses
were fetched and compared byte-for-byte with these files, with no injected
preview feedback script.

| Variant | URL | Expected report behavior |
| --- | --- | --- |
| baseline | https://boundaryattest-forwarding-fixture-20261223-ffo3nq1cc.vercel.app/ | No tracker request or declaration |
| inert identifier | https://boundaryattest-forwarding-fixture-20261223-md01xms2s.vercel.app/ | Google Tag Manager in trackersDeclared, evidenceKind html, declared-but-not-fetched warning; trackers empty |

These are expectations, not observed native results. Obtain the actual audit
endpoint excerpts (or original export, if available) with timestamps and
engine version, retaining the distinction between trackers and
trackersDeclared, the warning and the request-based gating list.
The identifier should not create evidenceKind request or prove a vendor
network action. If the product classifies it as request evidence, report
the discrepancy without changing or spoofing its recognition rules.

The original forwarding experiment remains unchanged and its joined
dispositions remain not_established. The local test verifies that the
static source differs only by the inert comment and that a declared-only
entry cannot satisfy the first-hop request predicate. That test does not
execute the Paperloo engine. The substring-domain concern is out of scope.
