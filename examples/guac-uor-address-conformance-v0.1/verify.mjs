import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(resolve(here, "vectors.json"), "utf8"));

const sha256 = (bytes) =>
  "sha256:" + createHash("sha256").update(bytes).digest("hex");

const runUor = (paths) => {
  const stdout = execFileSync(
    "cargo",
    [
      "run",
      "--quiet",
      "--manifest-path",
      resolve(here, "uor-runner", "Cargo.toml"),
      "--",
      ...paths,
    ],
    { encoding: "utf8" },
  );

  return new Map(
    stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const tab = line.indexOf("\t");
        return [line.slice(0, tab), line.slice(tab + 1)];
      }),
  );
};

const uorVectors = fixture.vectors.filter(
  (vector) => vector.realization.id === "uor-json-jcs-nfc",
);

const inputPaths = uorVectors.map((vector) => resolve(here, vector.input));
const uorResults = runUor(inputPaths);

for (const vector of fixture.vectors) {
  const path = resolve(here, vector.input);
  const bytes = readFileSync(path);
  assert.equal(
    sha256(bytes),
    vector.expected_raw_sha256,
    vector.id + ": raw SHA-256",
  );

  let observed;
  if (vector.realization.id === "uor-json-jcs-nfc") {
    observed = uorResults.get(path);
    assert.ok(observed, vector.id + ": missing UOR result");
  } else if (vector.realization.id === "raw-bytes") {
    observed = sha256(bytes);
  } else {
    throw new Error("unknown realization: " + vector.realization.id);
  }

  if (vector.expected_reject) {
    assert.equal(observed, "REJECT", vector.id + ": expected reject");
  } else {
    assert.equal(observed, vector.expected_address, vector.id + ": address");
  }
}

const byId = new Map(fixture.vectors.map((vector) => [vector.id, vector]));

assert.equal(byId.get("1a").expected_address, byId.get("1b").expected_address);
assert.notEqual(
  byId.get("1a").expected_raw_sha256,
  byId.get("1b").expected_raw_sha256,
);

assert.notEqual(byId.get("2a").expected_address, byId.get("2b").expected_address);

for (const id of ["4b", "4c"]) {
  assert.equal(byId.get("4a").expected_address, byId.get(id).expected_address);
  assert.notEqual(
    byId.get("4a").expected_raw_sha256,
    byId.get(id).expected_raw_sha256,
  );
}

const canonical = byId.get("1a");
const rawAlias = byId.get("5-raw-same-label-different-realization");
assert.equal(canonical.expected_address, rawAlias.expected_address);
assert.notDeepEqual(canonical.realization, rawAlias.realization);
assert.notEqual(canonical.equivalence_class, rawAlias.equivalence_class);

const recordBytes = readFileSync(resolve(here, canonical.input));
const temp = mkdtempSync(join(tmpdir(), "boundaryattest-uor-envelope-"));
try {
  const decodedPaths = [];

  for (const [index, envelopePath] of fixture.envelope_invariance.envelopes.entries()) {
    const envelope = JSON.parse(
      readFileSync(resolve(here, envelopePath), "utf8"),
    );
    const embedded = Buffer.from(envelope.record_base64, "base64");
    assert.deepEqual(
      embedded,
      recordBytes,
      envelopePath + ": embedded record bytes changed",
    );

    const decodedPath = join(temp, `record-${index}.json`);
    writeFileSync(decodedPath, embedded);
    decodedPaths.push(decodedPath);
  }

  const decodedAddresses = runUor(decodedPaths);
  for (const decodedPath of decodedPaths) {
    assert.equal(
      decodedAddresses.get(decodedPath),
      canonical.expected_address,
      decodedPath + ": recomputed envelope record address changed",
    );
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

assert.equal(
  canonical.expected_address,
  fixture.envelope_invariance.expected_address,
);

console.log(
  JSON.stringify(
    {
      fixture: fixture.fixture,
      vectors: fixture.vectors.length,
      uor_addr_version: fixture.source.uor_addr_version,
      uor_addr_tag_commit: fixture.source.uor_addr_tag_commit,
      result: "PASS",
      invariants: [
        "raw bytes and canonical JSON value identity remain distinct",
        "1 and 1.0 remain distinct under the pinned realization",
        "duplicate keys reject",
        "literal/escaped/NFD Unicode converge under NFC",
        "same digest label under different realization/version is not interchangeable identity",
        "envelope changes do not change record identity",
        "decoded envelope record bytes recompute to the expected UOR address",
      ],
    },
    null,
    2,
  ),
);
