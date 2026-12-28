# Synthetic ActionProxy SIEM incident archive handoff

Research fixture for [ActionProxy issue #20](https://github.com/ActionProxy/actionproxy/issues/20#issuecomment-8122806069), with the native baseline pinned to [ActionProxy Community v0.2.0, commit 72710d8](https://github.com/ActionProxy/actionproxy/tree/72710d86fb9f3b9552b9238d294fb3612639a996).

**Native evidence first.** ActionProxy's [audit checkpoint](https://github.com/ActionProxy/actionproxy/blob/72710d86fb9f3b9552b9238d294fb3612639a996/docs/security/PQC_AUDIT.md) already provides a native ML-DSA-65 commitment to ordered canonical records, with independently supplied key/anchor inputs. Do not replace it with a BoundaryAttest receipt. This experiment asks a narrower, different question: can an offline archive consumer verify the precise SIEM file it received and the exporter's declared selection, with an independently provisioned exporter key?

## Fixture

- `source-records.json`: three selected synthetic redacted records (native order), produced using the pinned ActionProxy chain/store from a four-record synthetic source. The unredacted synthetic chain verified before selection/redaction. The one example redaction is applied by the fixture, not the ActionProxy redaction engine. This is not a live endpoint capture or a complete lifecycle.
- `archive/export.ndjson`: 1,274 bytes, SHA-256 `077f51ac166662fd059d283d4125fcba98d35d957cfb9400f8d5dbff670c85a9`. The fixture projects the relevant fields in the newest-first order and no-trailing-newline format of the pinned SIEM route. It includes native historical hash fields unchanged; the redacted records do not permit revalidation of the original raw chain.
- `archive/receipt.json`: existing BoundaryAttest Interop v0.2 Ed25519/JCS receipt, with fixture-specific action/profile, source commit, synthetic event ID, exact byte length/SHA-256, signer-declared timestamp and selection (deployment/workspace, route/format/media type, filters/time range and declared redaction information). The sample signing key was ephemeral and is not retained or committed.
- `retained/`: independently supplied public key and expected selection inputs in the demonstration. File separation models external provisioning; it is not proof of a real authenticated distribution channel, immutable storage or a production trust root.

The fixture verifies the claim under the supplied key and compares expected selection independently of the receipt. The profile checks an exact fixed fixture claim and uses a single canonical JSON receipt encoding; it is **not** a general-purpose SIEM verifier or a new Interop protocol. The underlying v0.2 envelope is unchanged. No native signatures are generated or wrapped by the BoundaryAttest verifier.

## Offline verification

From BoundaryAttest's root, build once (`npm ci && npm run build`). Thereafter the archive, the two independently supplied inputs and the built verifier are sufficient; no ActionProxy installation, originating service, HMAC secret, network or private key is needed.

```sh
D=examples/actionproxy-siem-handoff-v0.2
node dist/$D/verify.js \
  "$D/archive/export.ndjson" "$D/archive/receipt.json" \
  "$D/retained/exporter-public.pem" "$D/retained/expected-selection.json"
npm test
```

The expected output includes exact bytes and declared selection matched, trustworthy time unverified, completeness not established, provider effect not established, and historical inner hashes preserved-not-revalidated. A different file, wrong key, wrong role, conflicting signed or expected selection, or ambiguous/noncanonical receipt representation is rejected. A valid signature over a different selection is still a valid *different* attributed claim, not the expected handoff.

## Optional native comparison

No changes to ActionProxy and no dependencies added to BoundaryAttest. With Node 24.23+ (tested: 24.24.0), check out the exact upstream commit and install its source dependencies using the upstream lockfile. The comparison uses the native checkpoint/chain/store implementations via the installed tsx loader; the standard BoundaryAttest tests do not require this checkout.

```sh
# Run in BoundaryAttest after npm run build. AP must be an absolute path.
AP=/absolute/path/to/pinned/actionproxy
git -C "$AP" rev-parse HEAD
# Expected: 72710d86fb9f3b9552b9238d294fb3612639a996
# From AP: corepack pnpm install --frozen-lockfile
node --import "$AP/apps/server/node_modules/tsx/dist/loader.mjs" \
  examples/actionproxy-siem-handoff-v0.2/compare-native.mjs "$AP"
```

The comparison re-creates the synthetic native chain, verifies it before redaction, reproduces the retained selected records and signs a native checkpoint. It removes the temporary originating store, then verifies with a separately held public key and expected anchor in memory. It checks the retained records, wrong-key/missing/modified-record controls, and the format distinction.

| Experiment | Native ActionProxy v0.2.0 | BoundaryAttest exact-export fixture |
| --- | --- | --- |
| Original appropriate input | Native checkpoint verifies, retained anchor matches | Frozen SIEM bytes and declared selection match |
| Missing/modified native checkpoint records | Rejected | Not a native-chain verifier |
| LF vs CRLF native **checkpoint JSON** | Both verify (canonical records/manifest unchanged) | Not the signed SIEM file |
| LF vs CRLF SIEM file; parsed records identical | Direct SIEM NDJSON is not native checkpoint input | 1,274 vs 1,276 bytes; rejects original receipt with CRLF |
| Same-length SIEM data edit/reorder | Not native checkpoint input | Digest mismatch |
| Signed filter, range, workspace or redaction edited with original SIEM bytes | External SIEM selection is not a native checkpoint verification input | Invalid signature; independently expected-selection mismatch also rejected |
| Wrong independently supplied signer key | Rejected | Rejected |

These are intentionally different input contracts: native checkpoints commit to ordered canonical **native records**, not the flattened SIEM byte representation. This comparison does not claim to have passed two SIEM files to a native verifier and received two successful results. The native verifier rejects direct SIEM input; both native JSON encodings verify against the same checkpoint. Checkpoint workspace/representation and record range *are* already signed natively.

## Claim and non-proofs

The only positive claim is that the expected synthetic exporter committed to these exact selected bytes and declared selection. The declared time is **not independently trusted time**. The fixture does not prove the selection/redaction was performed honestly or completely; omitted events, unrecorded history, actual authorization correctness, runtime integrity, truth of runner reports, provider effects, production key provisioning/rotation/revocation, and latest/unique/authoritative export are outside scope. Even a valid new same-key signature is not evidence of currentness or protection from replacement; a relying party must retain an original receipt or equivalent independent expected commitment to detect a later valid substitution.

This does not establish a production requirement or adoption. Ed25519 does not extend the native post-quantum checkpoint guarantee. A native exact-file export manifest could satisfy the same narrow claim and may be preferable; if ActionProxy covers this boundary natively, use that rather than adding another signature.
