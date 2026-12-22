from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from DATABASE.Data_Base_confiq import get_db
from MODEL.Database import (
    asset,
    asset_count,
    asset_type,
    branch,
    manual_asset_count,
)
from MODEL.catalog_defaults import DEFAULT_BRANCHES
from MODEL.schema import (
    Asset_entry,
    Asset_type_entry,
    branch_entry,
    manual_asset_count_entry,
)
from UTILS.auth import get_current_user, is_admin_user, require_admin


router = APIRouter()


@router.post(
    "/branch/add",
    status_code=201,
    dependencies=[Depends(require_admin)],
)
def add_branch(data: branch_entry, db: Session = Depends(get_db)):
    branch_name = data.branch_name.strip().upper()
    if not branch_name:
        raise HTTPException(status_code=422, detail="Branch name must not be empty")
    if branch_name == "ADMIN":
        raise HTTPException(status_code=400, detail="The ADMIN branch is reserved")

    existing_branch = (
        db.query(branch)
        .filter(func.lower(branch.branch_name) == branch_name.lower())
        .first()
    )
    if existing_branch is not None:
        raise HTTPException(status_code=409, detail="Branch already exists")

    new_branch = branch(branch_name=branch_name)
    db.add(new_branch)
    db.commit()
    db.refresh(new_branch)
    return {"branch_id": new_branch.id, "branch_name": new_branch.branch_name}


@router.get("/branch/list")
def get_branch_list(
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    query = db.query(branch).order_by(branch.id)
    if not is_admin_user(current_user):
        if current_user.branch_id is None:
            raise HTTPException(
                status_code=403,
                detail="Your account is not assigned to a branch",
            )
        query = query.filter(branch.id == current_user.branch_id)

    records = [
        {"id": record.id, "name": record.branch_name.strip().upper()}
        for record in query.all()
        if record.branch_name.strip().casefold() != "admin"
    ]
    branch_order = {name: index for index, name in enumerate(DEFAULT_BRANCHES)}
    return sorted(
        records,
        key=lambda record: (
            branch_order.get(record["name"], len(branch_order)),
            record["id"],
        ),
    )


@router.get("/asset-type/list")
def get_asset_type_list(
    db: Session = Depends(get_db),
    _current_user=Depends(get_current_user),
):
    return [
        {"id": record.id, "name": record.type_name.strip().upper()}
        for record in db.query(asset_type).order_by(asset_type.id).all()
    ]


def _sync_asset_count(db: Session, branch_id: int, asset_type_id: int) -> int:
    count = (
        db.query(asset)
        .filter(
            asset.branch_id == branch_id,
            asset.asset_type_id == asset_type_id,
        )
        .count()
    )
    count_record = (
        db.query(asset_count)
        .filter(
            asset_count.branch_id == branch_id,
            asset_count.asset_type_id == asset_type_id,
        )
        .first()
    )

    if count_record is None:
        db.add(
            asset_count(
                branch_id=branch_id,
                asset_type_id=asset_type_id,
                count=count,
            )
        )
    else:
        count_record.count = count

    return count


@router.post("/asset/add", status_code=201)
def add_asset(
    data: Asset_entry,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    if not is_admin_user(current_user) and current_user.branch_id != data.branch_id:
        raise HTTPException(
            status_code=403,
            detail="You can only add assets to your own branch",
        )

    branch_exists = db.query(branch.id).filter(branch.id == data.branch_id).first()
    if branch_exists is None:
        raise HTTPException(status_code=404, detail="Branch not found")

    asset_type_record = (
        db.query(asset_type)
        .filter(asset_type.id == data.asset_type_id)
        .first()
    )
    if asset_type_record is None:
        raise HTTPException(status_code=404, detail="Asset type not found")

    is_laptop = asset_type_record.type_name.strip().casefold() == "laptop"
    if is_laptop:
        imei1 = None
        imei2 = None
        sim_holder = "NO SIM"
        sim_number = None
        purchase_date = None
        warranty_expiry = None
        ram = data.ram.strip() if data.ram and data.ram.strip() else None
        rom = data.rom.strip() if data.rom and data.rom.strip() else None
        quality = "NA"
        current_status = data.current_status
        date_of_damage = data.DateOfDamage
        what_damaged = data.what_damaged.strip() if data.what_damaged else None
    else:
        if not all((data.imei1, data.purchase_date, data.ram, data.rom)):
            raise HTTPException(
                status_code=422,
                detail="IMEI 1, purchase date, RAM, and ROM are required for this asset type",
            )
        imei1 = data.imei1
        imei2 = data.imei2
        sim_holder = data.sim_holder
        sim_number = data.sim_number.strip() if data.sim_number else ""
        if sim_holder != "NO SIM" and not sim_number:
            raise HTTPException(
                status_code=422,
                detail="SIM number is required for the selected SIM holder",
            )
        sim_number = sim_number or None
        purchase_date = data.purchase_date
        warranty_expiry = data.warranty_expiry
        ram = data.ram
        rom = data.rom
        quality = data.quality
        current_status = data.current_status
        date_of_damage = data.DateOfDamage
        what_damaged = data.what_damaged.strip() if data.what_damaged else None

    if current_status in {"DAMAGED_USABLE", "DAMAGED"} and (
        date_of_damage is None or not what_damaged
    ):
        raise HTTPException(
            status_code=422,
            detail="Fill in the damaged part and the damaged since date",
        )
    if current_status == "WORKING":
        date_of_damage = None
        what_damaged = None

    imei_values = [
        value.strip().casefold()
        for value in (imei1, imei2)
        if value and value.strip()
    ]
    if len(set(imei_values)) != len(imei_values):
        raise HTTPException(status_code=409, detail="IMEI 1 and IMEI 2 must be different")

    if imei_values:
        duplicate_imei = (
            db.query(asset.id)
            .filter(
                or_(
                    func.lower(func.trim(asset.imei1)).in_(imei_values),
                    func.lower(func.trim(asset.imei2)).in_(imei_values),
                )
            )
            .first()
        )
        if duplicate_imei is not None:
            raise HTTPException(
                status_code=409,
                detail="This IMEI or serial number is already in the ledger",
            )

    new_asset = asset(
        branch_id=data.branch_id,
        asset_type_id=data.asset_type_id,
        asset_name=data.asset_name,
        user=data.user,
        imei1=imei1,
        imei2=imei2,
        sim_holder=sim_holder,
        sim_number=sim_number,
        purchase_date=purchase_date,
        warranty_expiry=warranty_expiry,
        ram=ram,
        rom=rom,
        quality=quality,
        current_status=current_status,
        Date_of_damage=date_of_damage,
        what_damaged=what_damaged,
    )
    db.add(new_asset)
    db.flush()
    count = _sync_asset_count(db, data.branch_id, data.asset_type_id)
    db.commit()
    db.refresh(new_asset)

    return {"message": "Asset added successfully", "asset_id": new_asset.id, "count": count}


@router.delete("/asset/delete/{asset_id}")
def delete_asset(
    asset_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    target_asset = db.query(asset).filter(asset.id == asset_id).first()
    if target_asset is None:
        raise HTTPException(status_code=404, detail="Asset not found")

    if (
        not is_admin_user(current_user)
        and target_asset.branch_id != current_user.branch_id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only delete assets from your own branch",
        )

    if target_asset.branch_id is None or target_asset.asset_type_id is None:
        raise HTTPException(
            status_code=409,
            detail="Asset must have a branch and asset type to update its count",
        )

    branch_id = target_asset.branch_id
    asset_type_id = target_asset.asset_type_id
    db.delete(target_asset)
    db.flush()
    count = _sync_asset_count(db, branch_id, asset_type_id)
    db.commit()

    return {"message": "Asset deleted successfully", "count": count}


@router.post(
    "/asset-type/add",
    status_code=201,
    dependencies=[Depends(require_admin)],
)
def add_asset_type(data: Asset_type_entry, db: Session = Depends(get_db)):
    type_name = data.type_name.strip().upper()
    if not type_name:
        raise HTTPException(status_code=422, detail="Asset type name must not be empty")
    new_asset_type = asset_type(type_name=type_name)
    db.add(new_asset_type)
    db.commit()
    db.refresh(new_asset_type)

    return {
        "message": "Asset type added successfully",
        "asset_type_id": new_asset_type.id,
        "type_name": new_asset_type.type_name,
    }


@router.get("/asset/count")
def get_asset_count(
    branch_id: int,
    asset_type_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    if not is_admin_user(current_user) and current_user.branch_id != branch_id:
        raise HTTPException(
            status_code=403,
            detail="You can only view counts for your own branch",
        )

    branch_exists = db.query(branch.id).filter(branch.id == branch_id).first()
    if branch_exists is None:
        raise HTTPException(status_code=404, detail="Branch not found")

    asset_type_exists = (
        db.query(asset_type.id).filter(asset_type.id == asset_type_id).first()
    )
    if asset_type_exists is None:
        raise HTTPException(status_code=404, detail="Asset type not found")

    count_record = (
        db.query(asset_count)
        .filter(
            asset_count.branch_id == branch_id,
            asset_count.asset_type_id == asset_type_id,
        )
        .first()
    )
    count = (
        count_record.count
        if count_record is not None
        else db.query(asset)
        .filter(
            asset.branch_id == branch_id,
            asset.asset_type_id == asset_type_id,
        )
        .count()
    )

    return {
        "branch_id": branch_id,
        "asset_type_id": asset_type_id,
        "count": count,
    }


@router.get("/asset/manual-counts")
def get_manual_asset_counts(
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    query = (
        db.query(manual_asset_count, branch.branch_name, asset_type.type_name)
        .join(branch, manual_asset_count.branch_id == branch.id)
        .join(asset_type, manual_asset_count.asset_type_id == asset_type.id)
    )
    if not is_admin_user(current_user):
        if current_user.branch_id is None:
            raise HTTPException(
                status_code=403,
                detail="Your account is not assigned to a branch",
            )
        query = query.filter(manual_asset_count.branch_id == current_user.branch_id)

    records = query.order_by(
        manual_asset_count.branch_id,
        manual_asset_count.asset_type_id,
    ).all()
    return [
        {
            "branch_id": record.branch_id,
            "branch_name": branch_name,
            "asset_type_id": record.asset_type_id,
            "asset_type": type_name,
            "count": record.count,
        }
        for record, branch_name, type_name in records
    ]


@router.put("/asset/manual-count")
def set_manual_asset_count(
    data: manual_asset_count_entry,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    if not is_admin_user(current_user) and current_user.branch_id != data.branch_id:
        raise HTTPException(
            status_code=403,
            detail="You can only update counts for your own branch",
        )

    branch_record = db.query(branch).filter(branch.id == data.branch_id).first()
    if branch_record is None:
        raise HTTPException(status_code=404, detail="Branch not found")
    type_record = (
        db.query(asset_type)
        .filter(asset_type.id == data.asset_type_id)
        .first()
    )
    if type_record is None:
        raise HTTPException(status_code=404, detail="Asset type not found")

    count_record = (
        db.query(manual_asset_count)
        .filter(
            manual_asset_count.branch_id == data.branch_id,
            manual_asset_count.asset_type_id == data.asset_type_id,
        )
        .first()
    )
    if count_record is None:
        count_record = manual_asset_count(
            branch_id=data.branch_id,
            asset_type_id=data.asset_type_id,
            count=data.count,
        )
        db.add(count_record)
    else:
        count_record.count = data.count

    db.commit()
    return {
        "branch_id": data.branch_id,
        "branch_name": branch_record.branch_name,
        "asset_type_id": data.asset_type_id,
        "asset_type": type_record.type_name,
        "count": count_record.count,
    }


@router.get("/asset/list")
def get_asset_list(
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    query = (
        db.query(asset, branch.branch_name, asset_type.type_name)
        .join(branch, asset.branch_id == branch.id)
        .join(asset_type, asset.asset_type_id == asset_type.id)
    )
    if not is_admin_user(current_user):
        if current_user.branch_id is None:
            raise HTTPException(
                status_code=403,
                detail="Your account is not assigned to a branch",
            )
        query = query.filter(asset.branch_id == current_user.branch_id)

    records = query.all()
    return [
        {
            "branch_name": branch_name,
            "asset_type": type_name,
            "asset_name": asset_record.asset_name,
            "user": asset_record.user,
            "imei1": asset_record.imei1,
            "imei2": asset_record.imei2,
            "sim_holder": asset_record.sim_holder,
            "sim_number": asset_record.sim_number,
            "purchase_date": asset_record.purchase_date,
            "warranty_expiry": asset_record.warranty_expiry,
            "ram": asset_record.ram,
            "rom": asset_record.rom,
            "quality": asset_record.quality,
            "current_status": asset_record.current_status,
            "date_of_damage": asset_record.Date_of_damage,
            "what_damaged": asset_record.what_damaged,
        }
        for asset_record, branch_name, type_name in records
    ]
