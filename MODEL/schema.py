from pydantic import BaseModel,Field,ConfigDict
from datetime import date
from typing import Optional

class Asset_entry(BaseModel):
    branch_id : int
    asset_type_id : int
    asset_name : str
    user : str
    imei1 : Optional[str] = Field(default=None, max_length=15)
    imei2 : Optional[str] = Field(default=None, max_length=15)
    sim_holder : str = Field(default="NO SIM", pattern="^(NO SIM|PERSONAL|COMPANY)$")
    sim_number : Optional[str] = Field(default=None, max_length=50)
    purchase_date : Optional[date] = None
    warranty_expiry : Optional[date] = None
    ram : Optional[str] = None
    rom : Optional[str] = None
    quality : str = "NA"
    current_status : str = "WORKING"
    DateOfDamage : Optional[date] = None
    what_damaged : Optional[str] = None

class Asset_type_entry(BaseModel):
    type_name : str

class branch_entry(BaseModel):
    branch_name : str = Field(min_length=1, max_length=255)

class manual_asset_count_entry(BaseModel):
    branch_id: int = Field(gt=0)
    asset_type_id: int = Field(gt=0)
    count: int = Field(ge=0, le=2147483647)

class user_entry(BaseModel):
    User_name : str
    password : str = Field(min_length=8, max_length=128)
    branch_id : int

class user_password_update(BaseModel):
    user_id: int = Field(gt=0)
    password: str = Field(min_length=8, max_length=128)

class user_login(BaseModel):
    username : str
    password : str

class user_delete(BaseModel):
    User_name : str
    branch_id : int
    user_id: Optional[int] = Field(default=None, gt=0)

