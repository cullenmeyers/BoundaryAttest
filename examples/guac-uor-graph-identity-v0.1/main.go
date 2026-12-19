package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"strings"

	"github.com/guacsec/guac/pkg/assembler/backends"
	_ "github.com/guacsec/guac/pkg/assembler/backends/keyvalue"
	"github.com/guacsec/guac/pkg/assembler/graphql/model"
)

type identityKey struct {
	Realization string `json:"realization"`
	Version     string `json:"version"`
	Address     string `json:"address"`
}

type provenance struct {
	EnvelopeSHA256 string `json:"envelope_sha256"`
	Signer         string `json:"signer"`
}

type node struct {
	Identity   identityKey
	Provenance map[string]provenance
}

type referenceGraph struct {
	nodes map[identityKey]*node
}

type envelope struct {
	Signer       string `json:"signer"`
	RecordBase64 string `json:"record_base64"`
	Signature    string `json:"signature"`
}

type nodeView struct {
	Identity   identityKey   `json:"identity"`
	Provenance []provenance `json:"provenance"`
}

func require(condition bool, format string, args ...any) {
	if condition {
		return
	}
	fmt.Fprintf(os.Stderr, "FAIL: "+format+"\n", args...)
	os.Exit(1)
}

func mustRead(path string) []byte {
	bytes, err := os.ReadFile(path)
	require(err == nil, "read %s: %v", path, err)
	return bytes
}

func sha256Hex(bytes []byte) string {
	sum := sha256.Sum256(bytes)
	return hex.EncodeToString(sum[:])
}

func bareDigest(address string) string {
	const prefix = "sha256:"
	require(strings.HasPrefix(address, prefix), "expected sha256 address, got %q", address)
	return strings.TrimPrefix(address, prefix)
}

func loadEnvelope(path string) (envelope, []byte, provenance) {
	raw := mustRead(path)
	var env envelope
	err := json.Unmarshal(raw, &env)
	require(err == nil, "parse %s: %v", path, err)
	require(env.Signer != "", "%s has no signer", path)
	require(env.Signature != "", "%s has no signature marker", path)

	record, err := base64.StdEncoding.DecodeString(env.RecordBase64)
	require(err == nil, "decode %s record bytes: %v", path, err)

	return env, record, provenance{
		EnvelopeSHA256: "sha256:" + sha256Hex(raw),
		Signer:         env.Signer,
	}
}

func newReferenceGraph() *referenceGraph {
	return &referenceGraph{nodes: make(map[identityKey]*node)}
}

func provenanceKey(p provenance) string {
	return p.EnvelopeSHA256 + "|" + p.Signer
}

func (g *referenceGraph) ingest(id identityKey, p provenance) {
	n, ok := g.nodes[id]
	if !ok {
		n = &node{
			Identity:   id,
			Provenance: make(map[string]provenance),
		}
		g.nodes[id] = n
	}
	n.Provenance[provenanceKey(p)] = p
}

func (g *referenceGraph) queryBareDigest(digest string) []nodeView {
	var out []nodeView
	for id, n := range g.nodes {
		if bareDigest(id.Address) != strings.ToLower(digest) {
			continue
		}
		var provenanceRows []provenance
		for _, p := range n.Provenance {
			provenanceRows = append(provenanceRows, p)
		}
		sort.Slice(provenanceRows, func(i, j int) bool {
			if provenanceRows[i].EnvelopeSHA256 != provenanceRows[j].EnvelopeSHA256 {
				return provenanceRows[i].EnvelopeSHA256 < provenanceRows[j].EnvelopeSHA256
			}
			return provenanceRows[i].Signer < provenanceRows[j].Signer
		})
		out = append(out, nodeView{Identity: id, Provenance: provenanceRows})
	}
	sort.Slice(out, func(i, j int) bool {
		a := out[i].Identity.Realization + "|" + out[i].Identity.Version + "|" + out[i].Identity.Address
		b := out[j].Identity.Realization + "|" + out[j].Identity.Version + "|" + out[j].Identity.Address
		return a < b
	})
	return out
}

func currentGUACNegativeControl(ctx context.Context, digest string) map[string]any {
	backend, err := backends.Get("keyvalue", ctx, nil)
	require(err == nil, "open GUAC keyvalue backend: %v", err)

	makeArtifact := func() *model.IDorArtifactInput {
		return &model.IDorArtifactInput{
			ArtifactInput: &model.ArtifactInputSpec{
				Algorithm: "sha256",
				Digest:    digest,
			},
		}
	}

	// These two ingests stand for logically different addressing tuples that
	// both reduce to today's GUAC Artifact shape: algorithm + digest.
	firstID, err := backend.IngestArtifact(ctx, makeArtifact())
	require(err == nil, "first GUAC artifact ingest: %v", err)
	secondID, err := backend.IngestArtifact(ctx, makeArtifact())
	require(err == nil, "second GUAC artifact ingest: %v", err)

	require(firstID == secondID,
		"negative control changed: current GUAC no longer collapses identical algorithm+digest inputs (%s != %s)",
		firstID, secondID)

	artifacts, err := backend.Artifacts(ctx, &model.ArtifactSpec{Digest: &digest})
	require(err == nil, "GUAC artifact read-back: %v", err)
	require(len(artifacts) == 1,
		"negative control changed: expected one current GUAC Artifact for bare digest, got %d", len(artifacts))

	return map[string]any{
		"pinned_guac_commit": "a898815dd9bdf715e313b9b6cf82a46af60fe787",
		"artifact_shape":      "algorithm+digest",
		"first_node_id":       firstID,
		"second_node_id":      secondID,
		"bare_digest_count":   len(artifacts),
		"collapse_observed":   true,
	}
}

func main() {
	require(len(os.Args) == 2, "usage: go run . <uor-address>")
	uorAddress := os.Args[1]

	source := mustRead("inputs/record.json")
	rawDigest := sha256Hex(source)
	require(uorAddress == "sha256:"+rawDigest,
		"vector 1a invariant changed: expected UOR address to equal its raw SHA-256; raw=%s uor=%s",
		rawDigest, uorAddress)

	_, recordA, provenanceA := loadEnvelope("envelopes/a.json")
	_, recordB, provenanceB := loadEnvelope("envelopes/b.json")
	require(bytes.Equal(recordA, source), "envelope A does not carry the exact source bytes")
	require(bytes.Equal(recordB, source), "envelope B does not carry the exact source bytes")
	require(provenanceA.Signer != provenanceB.Signer, "envelope signers must be distinct")
	require(provenanceA.EnvelopeSHA256 != provenanceB.EnvelopeSHA256, "envelope digests must be distinct")

	ctx := context.Background()
	guacNegative := currentGUACNegativeControl(ctx, rawDigest)

	graph := newReferenceGraph()
	uorIdentity := identityKey{
		Realization: "uor-json-nfc-sha256",
		Version:     "0.4.0",
		Address:     uorAddress,
	}
	rawIdentity := identityKey{
		Realization: "raw-bytes-sha256",
		Version:     "1",
		Address:     "sha256:" + rawDigest,
	}

	// Same exact evidence twice: identity and provenance are both idempotent.
	graph.ingest(uorIdentity, provenanceA)
	graph.ingest(uorIdentity, provenanceA)
	require(len(graph.nodes) == 1, "duplicate same-tuple ingest split identity")
	require(len(graph.nodes[uorIdentity].Provenance) == 1,
		"duplicate same-envelope ingest split provenance")

	// Same identity through a distinct envelope/signer: identity converges,
	// history accumulates.
	graph.ingest(uorIdentity, provenanceB)
	require(len(graph.nodes) == 1, "different envelope split the same identity tuple")
	require(len(graph.nodes[uorIdentity].Provenance) == 2,
		"distinct envelope provenance was dropped")

	// Same literal SHA-256 value under a different realization/version must stay
	// a different identity.
	graph.ingest(rawIdentity, provenanceA)
	require(len(graph.nodes) == 2,
		"different realization/version tuple collapsed into the UOR identity")

	readBack := graph.queryBareDigest(rawDigest)
	require(len(readBack) == 2, "bare-digest read-back must return both collision identities, got %d", len(readBack))

	seen := map[string]bool{}
	for _, row := range readBack {
		seen[row.Identity.Realization+"|"+row.Identity.Version] = true
	}
	require(seen["uor-json-nfc-sha256|0.4.0"], "read-back omitted UOR realization/version")
	require(seen["raw-bytes-sha256|1"], "read-back omitted raw-byte realization/version")

	report := map[string]any{
		"status":                        "PASS",
		"source_raw_sha256":             "sha256:" + rawDigest,
		"uor_address":                   uorAddress,
		"current_guac_negative_control": guacNegative,
		"reference_contract": map[string]any{
			"identity_node_count": len(graph.nodes),
			"bare_digest_count":   len(readBack),
			"nodes":               readBack,
			"identity_converges":  true,
			"history_accumulates": true,
		},
	}

	encoded, err := json.MarshalIndent(report, "", "  ")
	require(err == nil, "encode report: %v", err)
	fmt.Println(string(encoded))
}
