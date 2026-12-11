"""Env-driven provider switches. The app must run with zero keys (LLM_PROVIDER=rules)."""
import os
from pathlib import Path
from dotenv import load_dotenv

BASE = Path(__file__).resolve().parent.parent
load_dotenv(BASE / ".env")
load_dotenv(BASE.parent / ".env")


def env(k: str, d: str = "") -> str:
    return os.getenv(k, d).strip()


LLM_PROVIDER = env("LLM_PROVIDER", "rules").lower()        # rules | anthropic | bedrock | grok | groq
XAI_API_KEY = env("XAI_API_KEY")                          # only for LLM_PROVIDER=grok; never commit it
XAI_MODEL = env("XAI_MODEL", "grok-3-mini")               # any current xAI chat model name
GROQ_API_KEY = env("GROQ_API_KEY")                        # only for LLM_PROVIDER=groq (free plan); never commit it
GROQ_STT_MODEL = env("GROQ_STT_MODEL", "whisper-large-v3")      # Groq speech-to-text for calls and voice notes
GROQ_MODEL = env("GROQ_MODEL", "openai/gpt-oss-120b")      # any current Groq chat model name
ANTHROPIC_API_KEY = env("ANTHROPIC_API_KEY")
ANTHROPIC_MODEL = env("ANTHROPIC_MODEL", "claude-haiku-5-5")
BEDROCK_MODEL_ID = env("BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0")
STT_PROVIDER = env("STT_PROVIDER", "browser").lower()       # browser | transcribe
TTS_PROVIDER = env("TTS_PROVIDER", "auto").lower()          # auto (default: Azure if a key is set, else Edge ur-PK neural) | azure | edge | polly | browser
AZURE_SPEECH_KEY = env("AZURE_SPEECH_KEY")                  # optional: official Azure neural Urdu voices
AZURE_SPEECH_REGION = env("AZURE_SPEECH_REGION", "centralindia")
STORAGE = env("STORAGE", "local").lower()                   # local | s3
AWS_REGION = env("AWS_REGION", "ap-south-1")
BEDROCK_REGION = env("BEDROCK_REGION", AWS_REGION)
S3_BUCKET = env("S3_BUCKET")
POLLY_VOICE = env("POLLY_VOICE", "Kajal")
SHOP_NAME = env("SHOP_NAME", "Rang Bazaar")
DB_PATH = env("DB_PATH", str(BASE / "codshield.db"))
EXPORT_DIR = Path(env("EXPORT_DIR", str(BASE / "exports")))
FRONTEND_DIST = Path(env("FRONTEND_DIST", str(BASE.parent / "frontend" / "dist")))
RETURN_SHIPPING_COST = int(env("RETURN_SHIPPING_COST", "450"))  # Rs lost per refused COD (both ways), assumption
