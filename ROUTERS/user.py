
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from DATABASE.Data_Base_confiq import get_db
from MODEL.Database import branch, user as User
from MODEL.schema import (
    user_delete,
    user_entry,
    user_login,
    user_password_update,
)
from UTILS.auth import create_access_token, get_current_user, is_admin_user, require_admin
from UTILS.password import _hash_password, _verify_password

router = APIRouter()


@router.get("/user/me")
def get_current_user_profile(current_user: User = Depends(get_current_user)):
    branch_record = current_user.branch
    return {
        "username": current_user.username,
        "branch_id": current_user.branch_id,
        "branch_name": (
            branch_record.branch_name.strip().upper()
            if branch_record is not None
            else None
        ),
        "is_admin": is_admin_user(current_user),
    }


@router.post("/user/login")
def login(data: user_login, db: Session = Depends(get_db)):
    user_record = db.query(User).filter(User.username == data.username).first()
    if user_record is None or not _verify_password(data.password, user_record.password):
        raise HTTPException(
            status_code=401,
            detail="Invalid username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return {
        "access_token": create_access_token(user_record.id),
        "token_type": "bearer",
        "expires_in": 3600,
    }


@router.post("/user/add", status_code=201)
def add_user(
    data: user_entry,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    branch_exists = db.query(branch.id).filter(branch.id == data.branch_id).first()
    if branch_exists is None:
        raise HTTPException(status_code=404, detail="Branch not found")

    new_user = User(
        username=data.User_name,
        password=_hash_password(data.password),
        branch_id=data.branch_id,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return {"message":"added successfully"}


@router.get("/user/list")
def list_branch_users(
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    records = (
        db.query(User.id, User.username, User.branch_id, branch.branch_name)
        .join(branch, User.branch_id == branch.id)
        .filter(func.lower(func.trim(branch.branch_name)) != "admin")
        .order_by(branch.branch_name, User.username, User.id)
        .all()
    )
    return [
        {
            "id": user_id,
            "username": username,
            "branch_id": branch_id,
            "branch_name": branch_name.strip().upper(),
        }
        for user_id, username, branch_id, branch_name in records
    ]


@router.put("/user/password")
def update_branch_user_password(
    data: user_password_update,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    user_record = (
        db.query(User)
        .join(branch, User.branch_id == branch.id)
        .filter(
            User.id == data.user_id,
            func.lower(func.trim(branch.branch_name)) != "admin",
        )
        .first()
    )
    if user_record is None:
        raise HTTPException(status_code=404, detail="Branch user not found")

    user_record.password = _hash_password(data.password)
    db.commit()
    return {"message": "Password updated successfully"}


@router.delete("/user/delete")
def delete_user(
    data: user_delete,
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
):
    branch_record = db.query(branch).filter(branch.id == data.branch_id).first()
    if branch_record is None:
        raise HTTPException(status_code=404, detail="Branch not found")

    if branch_record.branch_name.strip().casefold() == "admin":
        raise HTTPException(
            status_code=403,
            detail="Users in the admin branch cannot be deleted",
        )

    target_query = db.query(User).filter(
        User.username == data.User_name,
        User.branch_id == data.branch_id,
    )
    if data.user_id is not None:
        target_query = target_query.filter(User.id == data.user_id)
    target_user = target_query.first()
    if target_user is None:
        raise HTTPException(status_code=404, detail="User not found")

    db.delete(target_user)
    db.commit()
    return {"message": "User deleted successfully"}