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

The table preserves the original predictions; `hosted-preflight.json` is
unchanged historical preflight. See the reported results below.

The original forwarding experiment remains unchanged and its joined
dispositions remain not_established. The local test verifies that the
static source differs only by the inert comment and that a declared-only
entry cannot satisfy the first-hop request predicate. That test does not
execute the Paperloo engine. The substring-domain concern is out of scope.

## Collaborator-reported native control (2026-12-24 UTC)

Yassine ran both exact URLs with the unchanged engine, version
`2026-12-23.3`. [native-audit-excerpts.json](native-audit-excerpts.json)
transcribes the endpoint excerpts and timestamps from his reply; these are
not independently downloaded original report bytes or signed reports.

| Variant | Scan time (UTC) | trackers | trackersDeclaredNotLoaded | warnings | Native complianceVerdict |
| --- | --- | --- | --- | --- | --- |
| baseline | 04:11:28.483 | empty | empty | empty | established |
| inert identifier | 04:11:35.789 | empty | Google Tag Manager (src GTM-0000000) | empty | established |

The primary prediction is confirmed on the shipped endpoint: the declaration
appears only in `trackersDeclaredNotLoaded`, not `trackers`. Two predicted
output details were corrected by the collaborator: no warning appears in
`warnings`, and no per-entry `evidenceKind` is exposed. The list separation,
not an invented field or internal warning, is the observable distinction.
The excerpts do not include gating or complete capture metadata. The
native verdict is not a BoundaryAttest decision, evidence of execution,
proof of absence, or legal compliance.

No new receipt is justified by this control. The original forwarding
experiment remains not_established; the domain substring issue remains
separate. The regression checks the transcribed representation and fails
closed on incomplete request evidence; it does not execute Paperloo.
