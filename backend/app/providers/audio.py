"""Voice notes are recorded by the browser as WebM/Opus. WebM recordings carry no length, which trips up audio
players, so every note is also kept as a plain MP3 (has its length, plays in every browser). Uses PyAV, which is
already installed with faster-whisper."""
import io


def to_mp3(data: bytes) -> bytes:
    import av
    import numpy as np
    src = av.open(io.BytesIO(data))
    rs = av.AudioResampler(format="s16", layout="mono", rate=24000)
    pcm = np.concatenate([fr.to_ndarray().reshape(-1) for f in src.decode(audio=0) for fr in rs.resample(f)])
    src.close()
    buf = io.BytesIO()
    oc = av.open(buf, "w", format="mp3")
    st = oc.add_stream("libmp3lame", rate=24000)
    st.layout, st.bit_rate = "mono", 64000
    frame = av.AudioFrame.from_ndarray(pcm.reshape(1, -1), format="s16", layout="mono")
    frame.sample_rate = 24000
    for pkt in [*st.encode(frame), *st.encode(None)]:
        oc.mux(pkt)
    oc.close()
    return buf.getvalue()


def save_note(storage, data: bytes, stem: str) -> dict:
    """Keep the original recording and an MP3 copy; the app plays the MP3."""
    storage.save(f"{stem}.webm", data, "audio/webm")
    try:
        return storage.save(f"{stem}.mp3", to_mp3(data), "audio/mpeg")
    except Exception as e:  # noqa: BLE001
        print("Voice note MP3 copy skipped:", e)
        return storage.save(f"{stem}.webm", data, "audio/webm")


def upgrade_old_notes(session) -> int:
    """One-off: give notes saved before this change an MP3 copy too."""
    from sqlmodel import select
    from .. import config
    from ..models import Message
    n = 0
    for m in session.exec(select(Message).where(Message.audio_url.like("%.webm"))).all():
        name = m.audio_url.rsplit("/", 1)[-1]
        src = config.EXPORT_DIR / name
        if not src.exists():
            continue
        dst = src.with_suffix(".mp3")
        try:
            if not dst.exists():
                dst.write_bytes(to_mp3(src.read_bytes()))
            m.audio_url = m.audio_url[:-5] + ".mp3"
            session.add(m)
            n += 1
        except Exception as e:  # noqa: BLE001
            print("Could not convert", name, e)
    session.commit()
    return n
