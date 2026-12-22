import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect
from sqlalchemy.orm import Session

from DATABASE.Data_Base_confiq import Base, SessionLocal, engine
from MODEL import Database as models
from MODEL.catalog_defaults import DEFAULT_ASSET_TYPES, DEFAULT_BRANCHES
from ROUTERS.asset import router as asset_router
from ROUTERS.image import router as image_router
from ROUTERS.user import router as user_router
from UTILS.password import _hash_password


def _ensure_asset_detail_columns():
    required_columns = {
        "sim_holder": "VARCHAR(50)",
        "sim_number": "VARCHAR(50)",
        "warranty_expiry": "DATE",
    }
    with engine.begin() as connection:
        if connection.dialect.name == "postgresql":
            for column_name, column_type in required_columns.items():
                connection.exec_driver_sql(
                    f"ALTER TABLE asset ADD COLUMN IF NOT EXISTS {column_name} {column_type}"
                )
            for column_name in ("imei1", "purchase_date", "ram", "rom"):
                connection.exec_driver_sql(
                    f"ALTER TABLE asset ALTER COLUMN {column_name} DROP NOT NULL"
                )
        else:
            existing_columns = {
                column["name"] for column in inspect(connection).get_columns("asset")
            }
            for column_name, column_type in required_columns.items():
                if column_name not in existing_columns:
                    connection.exec_driver_sql(
                        f"ALTER TABLE asset ADD COLUMN {column_name} {column_type}"
                    )
                    existing_columns.add(column_name)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_asset_detail_columns()
    db: Session = SessionLocal()
    try:
        admin_branch = next(
            (
                record
                for record in db.query(models.branch).all()
                if record.branch_name.strip().casefold() == "admin"
            ),
            None,
        )
        if admin_branch is None:
            admin_branch = models.branch(branch_name="ADMIN")
            db.add(admin_branch)
            db.flush()

        existing_branch_names = {
            record.branch_name.strip().casefold()
            for record in db.query(models.branch).all()
        }
        for branch_name in DEFAULT_BRANCHES:
            if branch_name.casefold() not in existing_branch_names:
                db.add(models.branch(branch_name=branch_name))

        existing_asset_types = {
            record.type_name.strip().casefold()
            for record in db.query(models.asset_type).all()
        }
        for type_name in DEFAULT_ASSET_TYPES:
            if type_name.casefold() not in existing_asset_types:
                db.add(models.asset_type(type_name=type_name))

        admin_username = os.getenv("ADMIN_USERNAME", "admin").strip()
        admin_password = os.getenv("ADMIN_PASSWORD")
        existing_user = (
            db.query(models.user)
            .filter(models.user.username == admin_username)
            .first()
        )

        if existing_user is not None:
            if existing_user.branch_id != admin_branch.id:
                raise RuntimeError(
                    "ADMIN_USERNAME is already assigned to a non-admin branch"
                )
        else:
            if not admin_username:
                raise RuntimeError("ADMIN_USERNAME must not be empty")
            if admin_password is None or len(admin_password) < 12:
                raise RuntimeError(
                    "Set ADMIN_PASSWORD to a password of at least 12 characters"
                )
            db.add(
                models.user(
                    username=admin_username,
                    password=_hash_password(admin_password),
                    branch_id=admin_branch.id,
                )
            )

        db.commit()
    finally:
        db.close()

    yield


app = FastAPI(lifespan=lifespan)
app.include_router(user_router)
app.include_router(asset_router)
app.include_router(image_router)

frontend_dir = Path(__file__).resolve().parent / "frontend"
app.mount("/", StaticFiles(directory=frontend_dir, html=True), name="frontend")


