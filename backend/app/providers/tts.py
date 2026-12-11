"""Server text-to-speech with real Urdu neural voices.

Engines (TTS_PROVIDER, default "auto" = first one that is available):
  azure : official Azure AI Speech REST API (needs AZURE_SPEECH_KEY + AZURE_SPEECH_REGION)
  edge  : the same Microsoft neural voices via the free Edge read-aloud service (edge-tts package, demo use)
  polly : Amazon Polly for English and Roman Urdu, with browser speech for Urdu script
  browser: return None, the browser's speechSynthesis speaks instead

Voices: Urdu female -> ur-PK-UzmaNeural (default), Urdu male -> ur-PK-AsadNeural, English male -> en-IN-PrabhatNeural,
English female / Roman Urdu -> en-IN-NeerjaNeural. The owner can pick another voice from ALLOWED in the UI.
Neural voices leave ~1 s of silence after every sentence; _tighten() shortens those gaps so the bot talks like a person.
Every clip is cached on disk by (voice, rate, gap, text), so repeated call scripts play instantly and offline.
"""
import asyncio
import hashlib
import logging
import re
import threading
from contextlib import closing
from typing import Optional
from xml.sax.saxutils import escape

from .. import config

URDU_RE = re.compile(r"[؀-ۿ]")
log = logging.getLogger(__name__)
CACHE = config.EXPORT_DIR / "tts_cache"
VOICES = {
    "ur-female": ("ur-PK-UzmaNeural", "ur-PK"),   # Pakistani Urdu, chosen by the owner by ear (default)
    "ur-male": ("ur-PK-AsadNeural", "ur-PK"),
    "en-male": ("en-IN-PrabhatNeural", "en-IN"),
    "en-female": ("en-IN-NeerjaNeural", "en-IN"),
}


def _edge_ok() -> bool:
    try:
        import edge_tts  # noqa: F401
        return True
    except ImportError:
        return False


def engine() -> str:
    p = config.TTS_PROVIDER
    if p in ("browser", "none", "off"):
        return "browser"
    if p == "azure" or (p == "auto" and config.AZURE_SPEECH_KEY):
        return "azure"
    if p == "polly":
        return "polly"
    if p in ("auto", "edge") and _edge_ok():
        return "edge"
    return "browser"


# Voices the owner can pick in the UI (an allowlist: nothing else is ever sent to the voice service)
ALLOWED = {"ur-IN-GulNeural", "ur-IN-SalmanNeural", "ur-PK-UzmaNeural", "ur-PK-AsadNeural",
           "en-US-EmmaMultilingualNeural", "en-US-BrianMultilingualNeural",   # multilingual: read Urdu script too
           "hi-IN-SwaraNeural", "hi-IN-MadhurNeural", "en-IN-PrabhatNeural", "en-IN-NeerjaNeural"}
GAPS = {"short": 200, "natural": 350, "off": 0}   # pause kept between sentences (ms); "off" = the voice's own ~1 s


def _reads_urdu_script(voice: str) -> bool:
    return voice.startswith("ur-") or "Multilingual" in voice


def voice_for(text: str, kind: str, pick: str = "") -> tuple[str, str]:
    urdu_script = bool(URDU_RE.search(text))
    if pick in ALLOWED and (_reads_urdu_script(pick) or not urdu_script):  # Hindi / Indian-English voices can't read Urdu script
        return pick, pick[:5]
    if kind in VOICES and not (kind.startswith("en") and urdu_script):
        return VOICES[kind]
    return VOICES["ur-female"] if urdu_script else VOICES["en-female"]


def _rate(kind: str, text: str) -> str:
    # IVR menus are read a touch slower, like a real phone line; conversational lines at natural speed.
    if "دبائیں" in text or "press" in text.lower():
        return "-8%"
    return "-4%" if URDU_RE.search(text) else "+0%"


_EDGE_SLOTS = threading.Semaphore(3)  # the free voice service drops connections when hit with many at once
BACKUP = {"ur-PK-UzmaNeural": "ur-IN-GulNeural", "ur-PK-AsadNeural": "ur-IN-SalmanNeural",
          "en-IN-PrabhatNeural": "en-IN-NeerjaNeural", "en-IN-NeerjaNeural": "en-IN-PrabhatNeural"}


def _edge(text: str, voice: str, rate: str) -> bytes:
    with _EDGE_SLOTS:
        return _edge_once(text, voice, rate)


def _edge_once(text: str, voice: str, rate: str) -> bytes:
    import edge_tts

    async def run() -> bytes:
        out = bytearray()
        async for chunk in edge_tts.Communicate(text, voice, rate=rate).stream():
            if chunk["type"] == "audio":
                out += chunk["data"]
        return bytes(out)

    result: dict = {}

    def worker():  # own event loop: FastAPI sync handlers run in a thread pool, never inside a running loop
        try:
            result["v"] = asyncio.run(run())
        except Exception as e:  # noqa: BLE001
            result["e"] = e

    t = threading.Thread(target=worker)
    t.start()
    t.join(12)
    if "e" in result:
        raise result["e"]
    return result.get("v", b"")


def _azure(text: str, voice: str, lang: str, rate: str) -> bytes:
    import httpx
    ssml = (f"<speak version='1.0' xml:lang='{lang}'><voice name='{voice}'>"
            f"<prosody rate='{rate}'>{escape(text)}</prosody></voice></speak>")
    r = httpx.post(f"https://{config.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1",
                   headers={"Ocp-Apim-Subscription-Key": config.AZURE_SPEECH_KEY, "Content-Type": "application/ssml+xml",
                            "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "cod-shield"},
                   content=ssml.encode(), timeout=20)
    r.raise_for_status()
    return r.content


def _polly(text: str, voice: str, lang: str) -> bytes:
    import boto3
    from botocore.config import Config

    client = boto3.client(
        "polly",
        region_name=config.AWS_REGION,
        config=Config(connect_timeout=3, read_timeout=8, retries={"total_max_attempts": 2}),
    )
    out = client.synthesize_speech(
        Text=text[:2900], OutputFormat="mp3", VoiceId=voice, Engine="neural", LanguageCode=lang)
    with closing(out["AudioStream"]) as audio:
        return audio.read()


def _tighten(mp3: bytes, gap_ms: int) -> bytes:
    """Shorten every silence inside the clip to gap_ms, and trim the silence before and after it.
    Uses PyAV (already installed with faster-whisper). Any problem: return the clip unchanged."""
    if not gap_ms or not mp3:
        return mp3
    try:
        import io
        import av
        import numpy as np
        src = av.open(io.BytesIO(mp3))
        sr = src.streams.audio[0].rate
        rs = av.AudioResampler(format="s16", layout="mono", rate=sr)
        pcm = np.concatenate([fr.to_ndarray().reshape(-1) for f in src.decode(audio=0) for fr in rs.resample(f)])
        src.close()
        win = sr // 100                                     # 10 ms windows
        n = len(pcm) // win
        rms = np.sqrt((pcm[:n * win].astype(np.float32).reshape(n, win) ** 2).mean(axis=1))
        loud = rms > rms.max() * 0.03
        if not loud.any():
            return mp3
        keep, half = np.zeros(n, bool), max(1, gap_ms // 20)  # keep half the gap after a sentence, half before the next
        first, last = int(np.argmax(loud)), int(n - 1 - np.argmax(loud[::-1]))
        keep[max(0, first - 5):min(n, last + 16)] = True    # 50 ms lead-in, 150 ms tail
        i = first
        while i <= last:
            if loud[i]:
                i += 1
                continue
            j = i
            while j <= last and not loud[j]:
                j += 1
            if j - i > 2 * half:
                keep[i + half:j - half] = False
            i = j
        out_pcm = pcm[:n * win].reshape(n, win)[keep].reshape(-1)
        buf = io.BytesIO()
        oc = av.open(buf, "w", format="mp3")
        st = oc.add_stream("libmp3lame", rate=sr)
        st.layout, st.bit_rate = "mono", 64000
        frame = av.AudioFrame.from_ndarray(out_pcm.reshape(1, -1), format="s16", layout="mono")
        frame.sample_rate = sr
        for pkt in [*st.encode(frame), *st.encode(None)]:
            oc.mux(pkt)
        oc.close()
        return buf.getvalue() or mp3
    except Exception as e:  # noqa: BLE001
        print("TTS gap trim skipped:", e)
        return mp3


_inflight: dict[str, threading.Event] = {}
_lock = threading.Lock()


def synthesize(text: str, kind: str = "", pick: str = "", gap: str = "natural") -> Optional[bytes]:
    text = (text or "").strip()[:3000]
    eng = engine()
    if not text or eng == "browser":
        return None
    if eng == "polly":
        if URDU_RE.search(text):
            return None
        voice, lang = ("Arthur", "en-GB") if kind == "en-male" else (config.POLLY_VOICE, "hi-IN")
    else:
        if kind == "message":  # a chat message read aloud: Urdu (script or Roman) -> Uzma, English -> the English voice
            from ..services.urdu import spoken_message
            text, kind = spoken_message(text)
            pick = ""
        voice, lang = voice_for(text, kind, pick)
    rate = _rate(kind, text)
    gap_ms = GAPS.get(gap, GAPS["natural"])
    key = hashlib.sha1(f"{eng}|{voice}|{rate}|g{gap_ms}|{text}".encode()).hexdigest()
    path = CACHE / f"{key}.mp3"
    if path.exists():
        return path.read_bytes()
    with _lock:  # the same line already being rendered (e.g. by the ringing-phone prefetch)? wait for it, don't render twice
        ev = _inflight.get(key)
        mine = ev is None
        if mine:
            ev = _inflight[key] = threading.Event()
    if not mine:
        ev.wait(30)
        return path.read_bytes() if path.exists() else None
    try:
        if eng == "polly":
            try:
                audio = _tighten(_polly(text, voice, lang), gap_ms)
            except Exception as error:
                log.warning("Polly synthesis failed: %s", type(error).__name__)
                return None
            if audio:
                CACHE.mkdir(parents=True, exist_ok=True)
                path.write_bytes(audio)
            return audio or None
        audio = b""
        # the free voice service sometimes drops a connection: try again, then a close backup voice, never silence
        for v in (voice, voice, BACKUP.get(voice, voice)):
            try:
                audio = _azure(text, v, lang, rate) if eng == "azure" else _edge(text, v, rate)
            except Exception as e:  # noqa: BLE001
                print(f"TTS {v} failed: {type(e).__name__}")
                audio = b""
            if audio:
                break
        backup = bool(audio) and v != voice
        audio = _tighten(audio, gap_ms)
        if audio and not backup:  # a backup-voice clip is played but not kept, so next time Uzma is tried again
            CACHE.mkdir(parents=True, exist_ok=True)
            path.write_bytes(audio)
        return audio or None
    finally:
        with _lock:
            _inflight.pop(key, None)
        ev.set()


def info() -> dict:
    eng = engine()
    return {"engine": eng, "urdu": eng in ("azure", "edge"),
            "voices": {k: v[0] for k, v in VOICES.items()} if eng in ("azure", "edge") else {}}
