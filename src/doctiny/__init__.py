"""Local document extraction with the bundled Datalab Indra Tiny v1 models."""

from .reader import DocTiny, Document, DocumentError, verify_weights

__all__ = ["DocTiny", "Document", "DocumentError", "verify_weights"]
