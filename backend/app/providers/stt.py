"""Server-side speech-to-text, used when the browser's Web Speech API fails or for uploaded voice notes.
transcribe: Amazon Transcribe (via S3) | otherwise: local faster-whisper if installed (offline, no keys)."""
import json
import logging
import os
import tempfile
import time
import uuid
from contextlib import closing
from typing import Optional
import httpx
from .. import config

log = logging.getLogger("stt")
_whisper = None


def _patch_av():
    """Newer PyAV dropped the 'metadata_errors' option that faster-whisper still passes. Applied on every call (idempotent)."""
    try:
        import av
    except ImportError:
        return
    if getattr(av.open, "_codshield", False):
        return
    orig = av.open

    def patched(*a, **k):
        k.pop("metadata_errors", None)
        return orig(*a, **k)
    patched._codshield = True
    av.open = patched


CALL_HOTWORDS = "haan ji bilkul theek hai bhej dein nahi cancel confirm yes no جی ہاں ٹھیک نہیں منسوخ"


ORDER_STYLE = "Roman Urdu: Bilal ko Multan ek perfume bhejna hai, 2500 COD, mohalla Gulgasht gali 4."


def _local_whisper(data: bytes, ext: str, lang: str | None, hint: str = "") -> Optional[str]:
    global _whisper
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        return None
    _patch_av()
    if _whisper is None:
        _whisper = WhisperModel(os.getenv("WHISPER_MODEL", "small"), device="cpu", compute_type="int8")
    with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as f:
        f.write(data)
        path = f.name
    try:
        def run(lg, task="transcribe"):
            kw = {"hotwords": CALL_HOTWORDS} if hint == "call" else {}  # bias toward yes/no answers, without a prompt that could be hallucinated
            if hint == "order":  # an example in Roman Urdu steers Whisper to write Urdu speech in Latin letters, numbers as digits
                kw = {"initial_prompt": ORDER_STYLE}
            segs, info = _whisper.transcribe(path, language=lg, task=task, beam_size=5 if hint in ("call", "order") else 1, vad_filter=True,
                                             condition_on_previous_text=False, **kw)
            segs = [x for x in segs if x.no_speech_prob < 0.6]  # drop hallucinations on silence/noise
            return " ".join(x.text.strip() for x in segs).strip(), info.language
        if hint == "order":
            # new orders are written the way owners type them: Roman Urdu (or English if spoken in English), never Urdu script
            return run("en")[0]
        text, detected = run(lang)
        if not lang and detected in ("hi", "pa"):  # spoken Urdu is often detected as Hindi: redo in Urdu script
            text, _ = run("ur")
        return text
    finally:
        os.unlink(path)


CALL_PROMPT = "Haan ji, theek hai, confirm kar dein. Nahi, cancel kar dein. Yes, please send it. No, I don't want it."


def _groq_whisper(data: bytes, ext: str, lang: str | None, hint: str = "") -> Optional[str]:
    """Whisper large-v3 on Groq's servers: well under a second, and much better than the laptop model on mixed Urdu/English."""
    form = {"model": config.GROQ_STT_MODEL, "response_format": "verbose_json", "temperature": "0"}
    if hint == "order":
        form |= {"language": "en", "prompt": ORDER_STYLE}   # owners' orders are written in Roman Urdu / English
    elif hint == "call":
        form["prompt"] = CALL_PROMPT                        # bias toward yes / no answers in both languages
        if lang:
            form["language"] = lang
    elif lang:
        form["language"] = lang
    r = httpx.post("https://api.groq.com/openai/v1/audio/transcriptions", headers={"Authorization": f"Bearer {config.GROQ_API_KEY}"},
                   data=form, files={"file": (f"audio.{ext}", data, f"audio/{ext}")}, timeout=20)
    r.raise_for_status()
    j = r.json()
    segs = [x for x in j.get("segments") or [] if x.get("no_speech_prob", 0) < 0.6]   # drop words "heard" in silence
    text = " ".join(x["text"].strip() for x in segs).strip() if j.get("segments") is not None else (j.get("text") or "").strip()
    if hint == "call" and sum(p.strip(" .,!?").lower() in text.lower() for p in CALL_PROMPT.split(". ")) >= 2:
        return ""   # Whisper reciting its own hint on silence (a real answer matches at most one of its sentences)
    return text


def _aws_transcribe(data: bytes, lang: str | None) -> str:
    if not data:
        return ""
    import boto3
    from botocore.config import Config

    if not config.S3_BUCKET:
        raise RuntimeError("Set S3_BUCKET to use Amazon Transcribe")

    region, bucket = config.AWS_REGION, config.S3_BUCKET
    aws_config = Config(connect_timeout=3, read_timeout=5, retries={"total_max_attempts": 1})
    s3 = boto3.client("s3", region_name=region, config=aws_config)
    service = boto3.client("transcribe", region_name=region, config=aws_config)
    job = f"cod-{uuid.uuid4().hex}"
    source = f"transcribe/{job}/audio"
    transcript = f"transcribe/{job}/transcript.json"
    languages = {"ur": "ur-PK", "en": "en-US", "hi": "hi-IN"}
    language = languages.get((lang or "").split("-", 1)[0].lower())
    language_options = (
        {"LanguageCode": language}
        if language else {"IdentifyLanguage": True, "LanguageOptions": list(languages.values())}
    )
    s3.put_object(Bucket=bucket, Key=source, Body=data)
    started, terminal = False, False
    try:
        service.start_transcription_job(
            TranscriptionJobName=job,
            Media={"MediaFileUri": f"s3://{bucket}/{source}"},
            OutputBucketName=bucket,
            OutputKey=transcript,
            **language_options,
        )
        started = True
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            status = service.get_transcription_job(
                TranscriptionJobName=job)["TranscriptionJob"]["TranscriptionJobStatus"]
            if status == "COMPLETED":
                terminal = True
                with closing(s3.get_object(Bucket=bucket, Key=transcript)["Body"]) as result:
                    entries = json.load(result)["results"]["transcripts"]
                return " ".join(entry["transcript"] for entry in entries).strip()
            if status == "FAILED":
                terminal = True
                raise RuntimeError("Amazon Transcribe could not process the recording")
            time.sleep(min(2, max(0, deadline - time.monotonic())))
        raise TimeoutError("Amazon Transcribe is still processing the recording")
    finally:
        if terminal or not started:
            try:
                s3.delete_objects(Bucket=bucket, Delete={
                    "Objects": [{"Key": source}, {"Key": transcript}], "Quiet": True,
                })
            except Exception as error:
                log.warning("Could not clean temporary Transcribe files: %s", type(error).__name__)
        if terminal:
            try:
                service.delete_transcription_job(TranscriptionJobName=job)
            except Exception as error:
                log.warning("Could not clean up the Transcribe job: %s", type(error).__name__)


def engine() -> str:
    if config.STT_PROVIDER == "transcribe":
        return "transcribe"
    if config.GROQ_API_KEY:
        return "groq"
    try:
        import faster_whisper  # noqa: F401
        return "whisper"
    except ImportError:
        return "none"


def transcribe(data: bytes, filename: str, lang: str | None = None, hint: str = "") -> Optional[str]:
    ext = (filename.rsplit(".", 1)[-1] or "webm").lower()
    provider = engine()
    if provider == "transcribe":
        return _aws_transcribe(data, lang)
    if provider == "groq":
        try:
            return _groq_whisper(data, ext, lang, hint)
        except Exception as e:  # noqa: BLE001  (no internet / limit reached: the laptop model takes over)
            log.warning("Groq speech-to-text failed, using the local model: %s", e)
    return _local_whisper(data, ext, lang, hint)
