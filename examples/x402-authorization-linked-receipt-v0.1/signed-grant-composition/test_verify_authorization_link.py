"""Fixture-specific regressions; all generated keys are ephemeral test keys."""
import base64
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("composition", HERE / "verify-authorization-link.py")
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class CompositionTests(unittest.TestCase):
    def setUp(self):
        self.receipt = (HERE / "boundaryattest-receipt.json").read_text()
        self.grant = (HERE / "authorization-grant-signed.json").read_text()
        self.artifact = (HERE / "result-artifact.json").read_bytes()
        self.authorizer = bytes.fromhex((HERE / "expected-test-authorizer-key.hex").read_text().strip())
        self.receipt_key = (HERE.parent.parent / "python-interop-v0.1" / "demo-public-key.pem").read_bytes()

    def evaluate(self, **kwargs):
        inputs = dict(receipt_text=self.receipt, grant_text=self.grant, artifact=self.artifact,
                      expected_authorizer_key=self.authorizer, expected_receipt_key=self.receipt_key)
        return verifier.evaluate(**(inputs | kwargs))

    def test_original_composition(self):
        result = self.evaluate()
        self.assertTrue(result["ok"])
        self.assertEqual(result["grant"]["verdict"], "VERIFIED")
        self.assertEqual(result["authority_applicability"], "NOT_EVALUATED")
        self.assertEqual(result["execution_or_settlement"], "NOT_ESTABLISHED")

    def test_unrelated_key_resigns_same_canonical_body(self):
        grant = json.loads(self.grant)
        replacement = Ed25519PrivateKey.generate()
        auth = grant["signatures"]["authorizer"]
        auth["public_key"] = replacement.public_key().public_bytes_raw().hex()
        auth["signature"] = replacement.sign(verifier.canonical_body(grant)).hex()
        self.assertEqual(grant["content_sha256"], verifier.sha256(verifier.canonical_body(grant)))
        # The replacement signature is itself perfectly valid.
        replacement.public_key().verify(bytes.fromhex(auth["signature"]), verifier.canonical_body(grant))
        result = self.evaluate(grant_text=json.dumps(grant))
        self.assertFalse(result["ok"])
        self.assertEqual(result["grant"]["reason"], "authorizer_key_mismatch")
        self.assertTrue(result["boundaryattest_envelope"]["ok"])
        self.assertTrue(result["authorization_ref_matches_grant_body"])
        self.assertTrue(result["result_artifact_hash_matches"])

    def test_missing_expected_key_is_not_established(self):
        result = self.evaluate(expected_authorizer_key=None)
        self.assertFalse(result["ok"])
        self.assertEqual(result["grant"]["verdict"], "NOT_ESTABLISHED")
        self.assertTrue(result["authorization_ref_matches_grant_body"])

    def test_wrong_expected_authorizer_key(self):
        result = self.evaluate(expected_authorizer_key=Ed25519PrivateKey.generate().public_key().public_bytes_raw())
        self.assertFalse(result["ok"])
        self.assertEqual(result["grant"]["reason"], "authorizer_key_mismatch")

    def test_modified_grant_body(self):
        grant = json.loads(self.grant)
        grant["amount_cap"] = "500.00"
        result = self.evaluate(grant_text=json.dumps(grant))
        self.assertFalse(result["ok"])
        self.assertEqual(result["grant"]["reason"], "grant_digest_mismatch")
        self.assertFalse(result["authorization_ref_matches_grant_body"])

    def test_invalid_signature_with_expected_key(self):
        grant = json.loads(self.grant)
        grant["signatures"]["authorizer"]["signature"] = "00" * 64
        result = self.evaluate(grant_text=json.dumps(grant))
        self.assertFalse(result["ok"])
        self.assertEqual(result["grant"]["reason"], "invalid_grant_signature")
        self.assertTrue(result["authorization_ref_matches_grant_body"])

    def test_wrong_receipt_key(self):
        key = Ed25519PrivateKey.generate().public_key().public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        result = self.evaluate(expected_receipt_key=key)
        self.assertFalse(result["ok"])
        self.assertFalse(result["boundaryattest_envelope"]["ok"])
        self.assertEqual(result["grant"]["verdict"], "VERIFIED")

    def test_changed_receipt_link(self):
        receipt = json.loads(self.receipt)
        receipt["claim"]["authorization_ref"] = "sha256:" + "0" * 64
        result = self.evaluate(receipt_text=json.dumps(receipt))
        self.assertFalse(result["ok"])
        self.assertFalse(result["boundaryattest_envelope"]["ok"])
        self.assertFalse(result["authorization_ref_matches_grant_body"])

    def test_correctly_signed_receipt_with_wrong_grant_link(self):
        from sign_receipt import canonical_claim_bytes
        receipt = json.loads(self.receipt)
        receipt["claim"]["authorization_ref"] = "sha256:" + "0" * 64
        signer = Ed25519PrivateKey.generate()
        public = signer.public_key()
        der = public.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        receipt["public_key_id"] = "sha256:" + hashlib.sha256(der).hexdigest()
        receipt["signature"] = base64.b64encode(signer.sign(canonical_claim_bytes(receipt["claim"]))).decode("ascii")
        result = self.evaluate(receipt_text=json.dumps(receipt), expected_receipt_key=public.public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
        self.assertFalse(result["ok"])
        self.assertTrue(result["boundaryattest_envelope"]["ok"])
        self.assertEqual(result["grant"]["verdict"], "VERIFIED")
        self.assertFalse(result["authorization_ref_matches_grant_body"])

    def test_placeholder_not_authenticated(self):
        result = self.evaluate(grant_text=(HERE.parent / "authorization-grant-placeholder.json").read_text())
        self.assertFalse(result["ok"])
        self.assertNotEqual(result["grant"]["verdict"], "VERIFIED")

    def test_raw_result_bytes(self):
        result = self.evaluate(artifact=self.artifact + b"\n")
        self.assertFalse(result["ok"])
        self.assertFalse(result["result_artifact_hash_matches"])
        self.assertTrue(result["boundaryattest_envelope"]["ok"])

    def test_grant_json_reformatting_is_not_raw_file_binding(self):
        reformatted = json.dumps(json.loads(self.grant), sort_keys=True, separators=(",", ":"))
        self.assertNotEqual(reformatted.encode(), self.grant.encode())
        self.assertTrue(self.evaluate(grant_text=reformatted)["ok"])

    def test_duplicate_members_rejected(self):
        self.assertFalse(self.evaluate(grant_text=self.grant.replace('"schema_version": 1,', '"schema_version": 0, "schema_version": 1,', 1))["ok"])
        self.assertFalse(self.evaluate(receipt_text=self.receipt.replace('"claim":', '"claim": null, "claim":', 1))["ok"])


if __name__ == "__main__":
    unittest.main()
