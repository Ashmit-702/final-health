"""Thin Groq wrapper: key rotation, retries, JSON parsing and safe errors."""
import json
import logging
import os
import re
import threading

from groq import Groq

log = logging.getLogger("dadi.llm")

# Models are environment variables because providers retire them.
TEXT_MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-120b")
VISION_MODEL = os.environ.get("GROQ_VISION_MODEL", "qwen/qwen3.8-27b")

_lock = threading.Lock()
_index = 0


class LLMError(Exception):
    """Carries a message that is safe to show to a user."""

    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def _keys():
    return [k.strip() for k in os.environ.get("GROQ_API_KEY", "").split(",") if k.strip()]


def available():
    return bool(_keys())


def complete(messages, *, model=None, max_tokens=1500, temperature=0.2, json_mode=False):
    global _index
    keys = _keys()
    if not keys:
        raise LLMError("The AI assistant is not set up yet. The server needs a GROQ_API_KEY.", 503)

    model = model or TEXT_MODEL
    kwargs = dict(model=model, messages=messages, temperature=temperature,
                  max_completion_tokens=max_tokens)
    if model.startswith("openai/gpt-oss"):
        kwargs.update(reasoning_effort="low", include_reasoning=False)
    elif model.startswith("qwen/"):
        kwargs.update(reasoning_effort="none")
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    status = 502
    for _ in range(max(len(keys), 2)):
        with _lock:
            key = keys[_index % len(keys)]
        try:
            client = Groq(api_key=key, timeout=45, max_retries=0)
            reply = client.chat.completions.create(**kwargs).choices[0].message.content or ""
            reply = re.sub(r"<think>.*?</think>", "", reply, flags=re.DOTALL).strip()
            if reply:
                return reply
        except Exception as exc:  # the SDK raises many types
            status = getattr(exc, "status_code", None) or 502
            # Log the type and status only: messages can echo health data.
            log.warning("Groq call failed: %s status=%s model=%s", type(exc).__name__, status, model)
            if status in (401, 403, 429):
                with _lock:
                    _index += 1
            elif status == 400 and kwargs.pop("response_format", None):
                continue  # some models reject JSON mode; parse_json still copes
            elif status in (400, 404):
                break

    if status == 429:
        raise LLMError("Dadi is very busy right now. Please try again in a minute.", 429)
    raise LLMError("Dadi could not answer just now. Please try again.", 502)


def parse_json(text):
    match = re.search(r"\{.*\}", text, re.DOTALL)
    try:
        data = json.loads(match.group() if match else text)
    except (ValueError, TypeError):
        raise LLMError("Dadi could not read that clearly. Please try again.") from None
    if not isinstance(data, dict):
        raise LLMError("Dadi could not read that clearly. Please try again.")
    return data
