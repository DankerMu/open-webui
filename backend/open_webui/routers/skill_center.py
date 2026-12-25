"""Readable native and uploaded skill metadata for the signed-in employee."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from open_webui.models.config import Config
from open_webui.models.skill_center import SkillPage, SkillSearch, search_skill_center
from open_webui.routers import ocu_skills, ocu_workspaces
from open_webui.routers.skills import PAGE_ITEM_COUNT
from open_webui.utils.access_control import has_permission
from open_webui.utils.auth import get_verified_user

router = APIRouter()


@router.get('/', response_model=SkillPage)
async def list_skill_center(filters: Annotated[SkillSearch, Query()], user=Depends(get_verified_user)):
    kinds = ['native', 'uploaded'] if ocu_workspaces.ENABLE_OCU_WORKSPACE else ['native']
    if filters.kind and filters.kind not in kinds:
        raise HTTPException(status_code=404)
    manage = user.role == 'admin' or await has_permission(
        user.id, 'workspace.skills', await Config.get('user.permissions')
    )
    selected = [filters.kind] if filters.kind else kinds
    return await search_skill_center(user, filters, selected, manage, ocu_skills.admin_bypass(user), PAGE_ITEM_COUNT)
