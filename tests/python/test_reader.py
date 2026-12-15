"""Real model tests for the public Python API and CLI."""

from __future__ import annotations

import json
import socket
from pathlib import Path

import pytest

from doctiny import DocTiny, DocumentError
from doctiny import reader as implementation
from doctiny.cli import main

SAMPLES = Path(__file__).resolve().parents[2] / "web" / "public" / "samples"
REPORT = SAMPLES / "alpine-lakes.pdf"
INVOICE = SAMPLES / "studio-invoice.png"
LETTER = SAMPLES / "rotated-letter.jpg"


@pytest.fixture(autouse=True)
def offline(monkeypatch: pytest.MonkeyPatch) -> None:
    def denied(*_args: object, **_kwargs: object) -> None:
        pytest.fail("The local reader attempted a network connection.")

    monkeypatch.setenv("HF_HUB_OFFLINE", "1")
    monkeypatch.setattr(socket.socket, "connect", denied)


def test_one_session_can_read_a_report_a_scan_and_a_sideways_photo() -> None:
    reader = DocTiny(threads=2)
    report = reader.read(REPORT)
    assert len(report.pages) == 3
    assert report.pages[0].source == "text"
    assert "Alpine Lake Survey" in report.markdown
    assert "FIELD NOTES" not in report.markdown
    assert "Central basin" in report.markdown
    assert "Station log" in report.markdown
    assert report.text.count("\f") == 2
    invoice = reader.read(INVOICE)
    assert invoice.pages[0].source == "ocr"
    assert "$1,510.00" in invoice.text
    assert "Cover design" in invoice.markdown
    assert "<table>" in invoice.markdown
    data = json.loads(invoice.render("json"))
    assert data["pages"][0]["number"] == 1
    assert data["pages"][0]["lines"][0]["words"][0]["text"] == "Birch"
    assert str(INVOICE) not in invoice.render("json")
    letter = reader.read(LETTER)
    assert letter.pages[0].rotation == 270
    assert "Dear Morgan," in letter.text


def test_options() -> None:
    result = DocTiny(keep_headers=True).read(REPORT, max_pages=1)
    assert len(result.pages) == 1
    assert "FIELD NOTES" in result.markdown
    result = DocTiny(force_ocr=True).read(REPORT, max_pages=1)
    assert result.pages[0].source == "ocr"
    assert "Alpine Lake Survey" in result.text


def test_corrupt_and_missing_files(tmp_path: Path) -> None:
    reader = DocTiny()
    path = tmp_path / "document.pdf"
    with pytest.raises(DocumentError):
        reader.read(path)
    path.write_bytes(b"%PDF-invalid")
    with pytest.raises(DocumentError):
        reader.read(path)


def test_bad_weight_fails_closed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "SHA256SUMS").write_text("0" * 64 + "  rec.onnx\n")
    (tmp_path / "rec.onnx").write_bytes(b"changed")
    monkeypatch.setattr(implementation, "WEIGHTS", tmp_path)
    with pytest.raises(OSError, match="Checksum mismatch"):
        DocTiny()


def test_cli_stdout_and_inferred_output_format(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main([str(REPORT), "--max-pages", "1"]) == 0
    stdout = capsys.readouterr().out
    assert "Alpine Lake Survey" in stdout
    assert "Station log" not in stdout
    path = tmp_path / "out" / "result.json"
    assert main([str(LETTER), "-o", str(path)]) == 0
    assert json.loads(path.read_text())["pages"][0]["source"] == "ocr"


def test_cli_keeps_successful_batch_results_and_reports_errors(tmp_path: Path) -> None:
    missing = tmp_path / "none.pdf"
    rc = main([str(missing), str(INVOICE), "-f", "text", "--output-dir", str(tmp_path)])
    assert rc == 1
    assert "$1,510.00" in (tmp_path / "studio-invoice.txt").read_text()
    assert not (tmp_path / "none.txt").exists()
    destination = tmp_path / "keep.md"
    destination.write_text("previous")
    assert main([str(missing), "-o", str(destination)]) == 1
    assert destination.read_text() == "previous"


def test_cli_rejects_input_collisions_and_invalid_options(tmp_path: Path) -> None:
    for args in (
        [str(REPORT), "-o", str(REPORT)],
        ["a.pdf", "a.png", "--output-dir", str(tmp_path)],
        ["a.pdf", "b.png"],
        ["a.pdf", "--threads", "0"],
        ["a.pdf", "--max-pages", "-1"],
    ):
        with pytest.raises(SystemExit) as caught:
            main(args)
        assert caught.value.code == 2
    with pytest.raises(ValueError, match="thread"):
        DocTiny(threads=0)
