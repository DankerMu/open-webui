"""Readable native and uploaded skill metadata for the signed-in employee."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from open_webui.constants import ERROR_MESSAGES
from open_webui.models.config import Config
from open_webui.models.ocu_skills import SkillUnavailable
from open_webui.models.skill_center import (
    NativeItem,
    SkillKind,
    SkillPage,
    SkillSearch,
    UploadedItem,
    search_skill_center,
    set_skill_installation,
)
from open_webui.routers import ocu_skills, ocu_workspaces
from open_webui.routers.skills import PAGE_ITEM_COUNT
from open_webui.utils.access_control import has_permission
from open_webui.utils.auth import get_verified_user
from pydantic import BaseModel, StrictBool
from sqlalchemy.exc import SQLAlchemyError

router = APIRouter()


class SkillInstallForm(BaseModel, extra='forbid'):
    added: StrictBool


def _available_kinds(kind: SkillKind | None):
    kinds = ['native', 'uploaded'] if ocu_workspaces.ENABLE_OCU_WORKSPACE else ['native']
    if kind and kind not in kinds:
        raise HTTPException(status_code=404, detail=ERROR_MESSAGES.NOT_FOUND)
    return [kind] if kind else kinds


async def _can_manage(user):
    return user.role == 'admin' or await has_permission(
        user.id, 'workspace.skills', await Config.get('user.permissions')
    )


@router.get('/', response_model=SkillPage)
async def list_skill_center(filters: Annotated[SkillSearch, Query()], user=Depends(get_verified_user)):
    return await search_skill_center(
        user,
        filters,
        _available_kinds(filters.kind),
        await _can_manage(user),
        ocu_skills.admin_bypass(user),
        PAGE_ITEM_COUNT,
    )


@router.put('/{kind}/{key}/install', response_model=NativeItem | UploadedItem)
async def update_skill_installation(kind: SkillKind, key: str, form: SkillInstallForm, user=Depends(get_verified_user)):
    _available_kinds(kind)
    try:
        return await set_skill_installation(
            user, kind, key, form.added, await _can_manage(user), ocu_skills.admin_bypass(user)
        )
    except SkillUnavailable as exc:
        raise HTTPException(status_code=404, detail=ERROR_MESSAGES.NOT_FOUND) from exc
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=400, detail=ERROR_MESSAGES.DEFAULT('Error updating skill choice')) from exc
