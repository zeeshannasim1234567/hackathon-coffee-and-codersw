"""LLM provider: anthropic | bedrock | grok | groq | rules. Returns None on any failure so callers fall back to rules."""
import logging
import re
from typing import Optional, Type, TypeVar
import httpx
from pydantic import BaseModel
from .. import config

log = logging.getLogger("llm")
T = TypeVar("T", bound=BaseModel)


def available() -> bool:
    if config.LLM_PROVIDER == "anthropic":
        return bool(config.ANTHROPIC_API_KEY)
    if config.LLM_PROVIDER == "grok":
        return bool(config.XAI_API_KEY)
    if config.LLM_PROVIDER == "groq":
        return bool(config.GROQ_API_KEY)
    return config.LLM_PROVIDER == "bedrock"


def name() -> str:
    return config.LLM_PROVIDER if available() else "rules"


def complete(system: str, user: str, max_tokens: int = 600, temperature: float = 0.3) -> Optional[str]:
    if not available():
        return None
    try:
        if config.LLM_PROVIDER == "anthropic":
            r = httpx.post(
                "https://api.anthropic.com/v1/messages",
                headers={"x-api-key": config.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01",
                         "content-type": "application/json"},
                json={"model": config.ANTHROPIC_MODEL, "max_tokens": max_tokens, "system": system,
                      "messages": [{"role": "user", "content": user}]},
                timeout=25,
            )
            r.raise_for_status()
            return "".join(b.get("text", "") for b in r.json()["content"])
        if config.LLM_PROVIDER in ("grok", "groq"):  # xAI (Grok) and Groq both speak the OpenAI chat format
            url, key, model = (("https://api.x.ai/v1/chat/completions", config.XAI_API_KEY, config.XAI_MODEL)
                               if config.LLM_PROVIDER == "grok" else
                               ("https://api.groq.com/openai/v1/chat/completions", config.GROQ_API_KEY, config.GROQ_MODEL))
            r = httpx.post(
                url,
                headers={"Authorization": f"Bearer {key}", "content-type": "application/json"},
                json={"model": model, "max_tokens": max_tokens, "temperature": temperature,
                      "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                      **({"reasoning_effort": "low"} if "gpt-oss" in model else {})},
                timeout=25,
            )
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"]
        import boto3
        from botocore.config import Config

        client = boto3.client(
            "bedrock-runtime",
            region_name=config.BEDROCK_REGION,
            config=Config(connect_timeout=3, read_timeout=17, retries={"total_max_attempts": 2}),
        )
        out = client.converse(
            modelId=config.BEDROCK_MODEL_ID,
            system=[{"text": system}],
            messages=[{"role": "user", "content": [{"text": user}]}],
            inferenceConfig={"maxTokens": max_tokens, "temperature": temperature},
        )
        return "".join(block.get("text", "") for block in out["output"]["message"]["content"]) or None
    except Exception as e:  # never let the LLM kill the demo
        log.warning("LLM call failed, falling back to rules: %s", e)
        return None


def json_call(system: str, user: str, model: Type[T]) -> Optional[T]:
    """Strict JSON out, validated with Pydantic. None on any parse failure."""
    txt = complete(system + "\nReply with ONLY one JSON object, no prose, no code fences.", user, temperature=0)
    if not txt:
        return None
    m = re.search(r"\{.*\}", txt, re.S)
    if not m:
        return None
    try:
        return model.model_validate_json(m.group(0))
    except Exception as e:
        log.warning("LLM JSON invalid: %s", e)
        return None
