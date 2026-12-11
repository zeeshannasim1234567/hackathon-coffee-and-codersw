from sqlmodel import SQLModel, Session, create_engine
from . import config

engine = create_engine(f"sqlite:///{config.DB_PATH}", connect_args={"check_same_thread": False})


def init_db():
    from . import models  # noqa: F401
    SQLModel.metadata.create_all(engine)
    with engine.begin() as c:  # tiny migration for databases created before voice notes existed
        cols = [r[1] for r in c.exec_driver_sql("PRAGMA table_info(message)").fetchall()]
        if cols and "audio_url" not in cols:
            c.exec_driver_sql("ALTER TABLE message ADD COLUMN audio_url VARCHAR DEFAULT ''")


def get_session():
    with Session(engine) as s:
        yield s
