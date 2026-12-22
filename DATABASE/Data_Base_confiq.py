from dotenv import load_dotenv
import os

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker,declarative_base

load_dotenv()

DATABASE_URL = os.getenv("DATA_BASE_URL")

if not DATABASE_URL:
    raise RuntimeError("DATA_BASE_URL must be set in the .env file")

database_url = make_url(DATABASE_URL)
if database_url.drivername == "postgresql":
    database_url = database_url.set(drivername="postgresql+psycopg2")

engine = create_engine(database_url, pool_pre_ping=True)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()