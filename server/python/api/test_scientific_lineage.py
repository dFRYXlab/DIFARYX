import os
import sys

# Add server/python to sys.path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from api.universal_schemas import (
    validate_reasoning_source_set,
    validate_claim_boundaries,
    ReasoningIntegrityPayload,
)


def test_reasoning_source_set_valid_subset():
    active = ["ev-xrd-1", "ev-xps-1", "ev-ftir-1"]
    referenced = ["ev-xrd-1", "ev-xps-1"]
    is_valid, offenders = validate_reasoning_source_set(referenced, active)
    assert is_valid is True
    assert offenders == []


def test_reasoning_source_set_rejects_unloaded_source():
    active = ["ev-xrd-1", "ev-xps-1"]
    referenced = ["ev-xrd-1", "ev-unloaded-raman-1"]
    is_valid, offenders = validate_reasoning_source_set(referenced, active)
    assert is_valid is False
    assert offenders == ["ev-unloaded-raman-1"]


def test_claim_boundary_downgrade_on_validation_gaps():
    # Attempting to claim "supported" with 2 open gaps must downgrade to "review_required"
    gaps = ["Rietveld refinement required", "Internal standard reference missing"]
    status, warnings = validate_claim_boundaries("supported", gaps, "validated_beta")
    assert status == "review_required"
    assert len(warnings) > 0


def test_claim_boundary_downgrade_on_heuristic_maturity():
    # Attempting to claim "supported" on heuristic screening must downgrade
    status, warnings = validate_claim_boundaries("supported", [], "heuristic_screening")
    assert status == "review_required"
    assert len(warnings) > 0


def test_reasoning_integrity_payload_model_validator():
    # Valid payload
    payload = ReasoningIntegrityPayload(
        activeEvidenceIds=["ev-xrd-1", "ev-xps-1"],
        referencedEvidenceIds=["ev-xrd-1"],
        parameterHash="abc123hash",
        upstreamParameterHash="abc123hash",
        claimStatus="supported",
        validationGaps=["Open gap"],
        maturity="validated_beta",
    )
    assert payload.is_fresh is True
    assert payload.claimStatus == "review_required"  # Downgraded by model validator

    # Invalid source set must raise ValueError
    try:
        ReasoningIntegrityPayload(
            activeEvidenceIds=["ev-xrd-1"],
            referencedEvidenceIds=["ev-xrd-1", "ev-ghost-99"],
            parameterHash="abc123hash",
            upstreamParameterHash="abc123hash",
        )
        assert False, "Should have raised ValueError on ghost evidence"
    except ValueError as exc:
        assert "INVALID_REASONING_SOURCE_SET" in str(exc)


def test_stale_parameter_invalidation():
    payload = ReasoningIntegrityPayload(
        activeEvidenceIds=["ev-xrd-1"],
        referencedEvidenceIds=["ev-xrd-1"],
        parameterHash="new_modified_params_hash",
        upstreamParameterHash="original_evidence_params_hash",
    )
    assert payload.is_fresh is False


if __name__ == "__main__":
    test_reasoning_source_set_valid_subset()
    test_reasoning_source_set_rejects_unloaded_source()
    test_claim_boundary_downgrade_on_validation_gaps()
    test_claim_boundary_downgrade_on_heuristic_maturity()
    test_reasoning_integrity_payload_model_validator()
    test_stale_parameter_invalidation()
    print("[PASS] All scientific lineage, source-set subsumption, and claim boundary tests passed successfully.")
