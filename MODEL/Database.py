from sqlalchemy import Column, Date, ForeignKey, Integer, String, UniqueConstraint
from DATABASE.Data_Base_confiq import Base
from sqlalchemy.orm import relationship


class branch(Base):
    __tablename__ = "branch"

    id = Column(Integer, primary_key=True, index=True)
    branch_name = Column(String(255), nullable=False)

class user(Base):
    __tablename__ = "user"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(255), nullable=False)
    password = Column(String(255), nullable=False)
    branch_id = Column(Integer, ForeignKey("branch.id"))
    branch = relationship("branch", backref="users")


class asset_type(Base):
    __tablename__ = "asset_type"

    id = Column(Integer, primary_key=True, index=True)
    type_name = Column(String(255), nullable=False)


class asset_count(Base):
    __tablename__ = "asset_count"
    __table_args__ = (
        UniqueConstraint("branch_id", "asset_type_id", name="uq_asset_count_branch_type"),
    )

    id = Column(Integer, primary_key=True, index=True)
    branch_id = Column(Integer, ForeignKey("branch.id"), nullable=False)
    branch = relationship("branch", backref="asset_counts")
    asset_type_id = Column(Integer, ForeignKey("asset_type.id"), nullable=False)
    asset_type = relationship("asset_type", backref="asset_counts")
    count = Column(Integer, nullable=False, default=0)


class manual_asset_count(Base):
    __tablename__ = "manual_asset_count"
    __table_args__ = (
        UniqueConstraint(
            "branch_id",
            "asset_type_id",
            name="uq_manual_asset_count_branch_type",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    branch_id = Column(Integer, ForeignKey("branch.id"), nullable=False)
    branch = relationship("branch", backref="manual_asset_counts")
    asset_type_id = Column(Integer, ForeignKey("asset_type.id"), nullable=False)
    asset_type = relationship("asset_type", backref="manual_asset_counts")
    count = Column(Integer, nullable=False)


class asset(Base):
    __tablename__ = "asset"

    id = Column(Integer, primary_key=True, index=True)
    branch_id = Column(Integer, ForeignKey("branch.id"))
    branch = relationship("branch", backref="assets")
    current_status = Column(String(255), nullable=False)
    asset_type_id = Column(Integer, ForeignKey("asset_type.id"))
    asset_type = relationship("asset_type", backref="assets")
    asset_name = Column(String(255), nullable=False)
    user = Column(String(255), nullable=False)
    imei1 = Column(String(15), nullable=True)
    imei2 = Column(String(15), nullable=True)
    sim_holder = Column(String(50), nullable=True)
    sim_number = Column(String(50), nullable=True)
    purchase_date = Column(Date, nullable=True)
    warranty_expiry = Column(Date, nullable=True)
    ram = Column(String(255), nullable=True)
    rom = Column(String(255), nullable=True)
    quality = Column(String(255), nullable=False)
    Date_of_damage = Column(Date,nullable=True)
    what_damaged = Column(String(255),nullable=True)
