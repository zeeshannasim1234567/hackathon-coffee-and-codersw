import mimetypes
mimetypes.add_type("audio/webm", ".webm")  # voice notes are audio, not video
mimetypes.add_type("audio/mpeg", ".mp3")
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from . import config
from .db import init_db
from .providers import storage
from .routers import inbox, orders, summary

app = FastAPI(title="COD-Shield", description="COD order protection for Pakistani SMBs (DEMO DATA)")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
for m in (inbox, orders, summary):
    app.include_router(m.r)

config.EXPORT_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/exports", StaticFiles(directory=config.EXPORT_DIR), name="exports")


@app.on_event("startup")
def startup():
    init_db()
    from sqlmodel import Session, select
    from .db import engine
    from .models import Customer
    with Session(engine) as s:
        if not s.exec(select(Customer)).first():
            from seed.seed import run
            run()
        try:  # voice notes saved before MP3 copies existed
            from .providers.audio import upgrade_old_notes
            upgrade_old_notes(s)
        except Exception as e:  # noqa: BLE001
            print("Voice note upgrade skipped:", e)
    import threading
    threading.Thread(target=_warm, daemon=True).start()


def _warm():
    """Pre-load the speech models and pre-render the fixed IVR prompts so the first demo call has no lag."""
    from .providers import stt, tts
    from .services import replies
    try:
        for t in (replies.IVR_MENU["ur"], "غلط انتخاب۔", *replies.call_reprompts().values()):
            tts.synthesize(t, "en-male" if t.startswith("Sorry") else "ur-female")
        for oc in ("confirmed", "cancel_requested", "later"):
            for k, t in replies.call_closings(oc).items():
                tts.synthesize(t, "en-male" if k == "en" else "ur-female")
    except Exception as e:  # noqa: BLE001
        print("TTS warm-up skipped:", e)
    try:
        if stt.engine() == "whisper":
            stt.transcribe(b"", "warm.webm", "ur")
    except Exception:  # noqa: BLE001
        pass


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/files/{folder}/{name}")
def download_file(folder: str, name: str):
    url = storage.presign_download(folder, name)
    if url is None:
        raise HTTPException(404, "File not found")
    return RedirectResponse(url, headers={"Cache-Control": "no-store"})


if config.FRONTEND_DIST.exists():  # production: serve the built React app from the same box
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = config.FRONTEND_DIST / path
        if path and f.is_file():
            return FileResponse(f)
        return FileResponse(config.FRONTEND_DIST / "index.html", headers={"Cache-Control": "no-cache"})  # always pick up a new build
