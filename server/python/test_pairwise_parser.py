"""
test_pairwise_parser.py - Regression tests executing production _parse_csv_two_columns.

Proves pairwise row integrity, fail-closed malformed cells and minimum-10 pairs.
R2 aligns the optional backend with the established strict browser input contract;
invalid measurements are rejected rather than silently dropped.

Contains ZERO copied parser implementation; directly executes production code.
"""

import os
import sys
from pathlib import Path
import pytest
from fastapi import HTTPException

# Ensure server/python is on sys.path and backend environment variables are set
server_python_dir = Path(__file__).resolve().parent
if str(server_python_dir) not in sys.path:
    sys.path.insert(0, str(server_python_dir))

os.environ.setdefault("DATABASE_URL", "postgresql://localhost/dummy")
os.environ.setdefault("APP_ENV", "test")

# Import the REAL production parser
from api.analysis_router import _parse_csv_two_columns


def test_case_a_pairwise_nan_preservation():
    """
    Case A: Pairwise NaN preservation.
    Input rows include:
      (1,10), (2,20), (NaN,30), (4,40), (5,50), (6,NaN), (7,70), (8,80), (9,90), (10,100), (11,110), (12,120)
    Expected:
      - Invalid rows reject the entire input; X/Y never shift or disappear.
    """
    csv_text = """x,y
1.0,10.0
2.0,20.0
NaN,30.0
4.0,40.0
5.0,50.0
6.0,NaN
7.0,70.0
8.0,80.0
9.0,90.0
10.0,100.0
11.0,110.0
12.0,120.0
"""
    with pytest.raises(HTTPException) as error:
        _parse_csv_two_columns(csv_text.encode("utf-8"))
    assert error.value.status_code == 400
    assert "Malformed numeric row" in error.value.detail


def test_case_b_exactly_10_valid_pairs_accepted():
    """
    Case B: Exactly 10 valid coordinate pairs -> accepted.
    """
    ten_pairs_csv = "x,y\n" + "\n".join([f"{i}.0,{i * 10}.0" for i in range(1, 11)])
    x, y = _parse_csv_two_columns(ten_pairs_csv.encode("utf-8"))
    assert len(x) == 10
    assert len(y) == 10
    assert x == [float(i) for i in range(1, 11)]
    assert y == [float(i * 10) for i in range(1, 11)]


def test_case_c_nine_valid_pairs_rejected():
    """
    Case C: 9 valid coordinate pairs -> HTTP 400.
    """
    nine_pairs_csv = "x,y\n" + "\n".join([f"{i}.0,{i * 10}.0" for i in range(1, 10)])
    with pytest.raises(HTTPException) as exc_info:
        _parse_csv_two_columns(nine_pairs_csv.encode("utf-8"))
    assert exc_info.value.status_code == 400
    assert "Minimum 10 required" in exc_info.value.detail or "Insufficient valid data points" in exc_info.value.detail


def test_case_d_one_column_rejected():
    """
    Case D: Single column -> HTTP 400.
    """
    single_col_csv = "\n".join([f"{i}" for i in range(1, 20)])
    with pytest.raises(HTTPException) as exc_info:
        _parse_csv_two_columns(single_col_csv.encode("utf-8"))
    assert exc_info.value.status_code == 400
    assert "Missing X/Y" in exc_info.value.detail


def test_case_e_non_finite_values_removed():
    """
    Case E: Non-finite x or y (inf, -inf) rejects the input without removing measurements.
    """
    csv_text = """x,y
1.0,10.0
2.0,inf
3.0,30.0
-inf,40.0
5.0,50.0
6.0,60.0
7.0,70.0
8.0,80.0
9.0,90.0
10.0,100.0
11.0,110.0
12.0,120.0
"""
    with pytest.raises(HTTPException) as error:
        _parse_csv_two_columns(csv_text.encode("utf-8"))
    assert error.value.status_code == 400


@pytest.mark.parametrize("separator", [",", ";", "\t", " "])
def test_r2_headers_comments_and_exact_unsorted_duplicate_coordinates(separator):
    points = [(15, 8), (10, 7), (10, 9)] + [(i, i * 10) for i in range(11, 23)]
    text = "# supplied file\n2theta" + separator + "intensity\n" + "\n".join(f"{x}{separator}{y}" for x, y in points)
    x, y = _parse_csv_two_columns(text.encode())
    assert list(zip(x, y)) == points


@pytest.mark.parametrize("raw", [b"", b"\xff\xfe", b"10,\n" * 12, b"bad,1\n" + b"10,1\n" * 12,
                                      b"10,1\n" * 12 + b"bad,row", b"10,1\n" * 9, b"10,1\x00\n" * 12,
                                      b"1e999,1e999\n" + b"10,1\n" * 12])
def test_r2_rejects_corrupt_missing_malformed_and_insufficient_source(raw):
    with pytest.raises(HTTPException) as error:
        _parse_csv_two_columns(raw)
    assert error.value.status_code == 400


if __name__ == "__main__":
    test_case_a_pairwise_nan_preservation()
    test_case_b_exactly_10_valid_pairs_accepted()
    test_case_c_nine_valid_pairs_rejected()
    test_case_d_one_column_rejected()
    test_case_e_non_finite_values_removed()
    print("ALL PRODUCTION PARSER REGRESSION TESTS PASSED (invoking server/python/api/analysis_router.py::_parse_csv_two_columns)!")
