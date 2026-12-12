"""Stellt sicher, dass SparKüche ausschließlich lokale Ollama-Modelle ohne Cloud-KI verwendet."""

from __future__ import annotations

from dataclasses import fields
from pathlib import Path

import config
from schemas import AppSettings
from services.local_llm import extract_json_payload, strip_think_blocks

ROOT = Path(__file__).resolve().parent.parent

FORBIDDEN_TOKENS: tuple[str, ...] = (
    "@google/genai",
    "google-generativeai",
    "google.generativeai",
    "generativelanguage.googleapis.com",
    "api.openai.com",
    "import openai",
    "from openai",
    "api.anthropic.com",
    "import anthropic",
    "from anthropic",
    "api.groq.com",
    "openrouter.ai",
    "gemini_api_key",
    "openai_api_key",
    "anthropic_api_key",
)


def _iter_runtime_python_files() -> list[Path]:
    files: list[Path] = []
    for path in ROOT.rglob("*.py"):
        rel_parts = set(path.relative_to(ROOT).parts)
        if rel_parts & {".venv", "__pycache__", "tests", "data"}:
            continue
        files.append(path)
    return sorted(files)


def test_all_models_use_ollama_prefix() -> None:
    assert config.DEFAULT_RECIPE_MODEL.startswith("ollama/")
    assert config.DEFAULT_VISION_MODEL.startswith("ollama/")
    assert config.OPTIONAL_EMBED_MODEL.startswith("ollama/")
    for model_name in config.AVAILABLE_MODELS:
        assert model_name.startswith("ollama/"), f"Nicht-lokales Modell entdeckt: {model_name}"


def test_app_settings_has_no_api_key_field() -> None:
    names = {f.name.lower() for f in fields(AppSettings)}
    assert "api_key" not in names
    assert all("api_key" not in n for n in names)


def test_think_block_and_json_stripping() -> None:
    raw = '<think>interne überlegung {"x": 1}</think>\n```json\n{"recipes": [{"title": "Pasta"}]}\n```'
    assert strip_think_blocks(raw).startswith("```json")
    parsed = extract_json_payload(raw)
    assert parsed["recipes"][0]["title"] == "Pasta"


def test_no_forbidden_cloud_references_in_runtime_code() -> None:
    violations: list[str] = []
    for py_file in _iter_runtime_python_files():
        content = py_file.read_text(encoding="utf-8", errors="replace").lower()
        for token in FORBIDDEN_TOKENS:
            if token in content:
                violations.append(f"{py_file.relative_to(ROOT)}: {token}")
    assert not violations, "Verbotene Cloud-Referenzen gefunden:\n" + "\n".join(violations)
