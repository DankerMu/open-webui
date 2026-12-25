"""Uploaded OCU skill registry, mounted under /api/v1/ocu/skills.

Routes register unconditionally here; the workspace-enabled branch of the OCU
router decides whether this router is mounted at all.
"""

from __future__ import annotations

import asyncio
import hmac
import os
import re
import unicodedata
from functools import partial
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from open_webui.config import BYPASS_ADMIN_ACCESS_CONTROL
from open_webui.constants import ERROR_MESSAGES
from open_webui.models.access_grants import AccessGrantModel, AccessGrants
from open_webui.models.config import Config
from open_webui.models.ocu_skills import (
    OCU_SKILL_RESOURCE_TYPE,
    OcuSkillModel,
    OcuSkillReadableModel,
    OcuSkills,
    SkillManagementDenied,
    SkillNameConflict,
    SkillUnavailable,
)
from open_webui.models.users import UserModel
from open_webui.utils.access_control import has_permission
from open_webui.utils.auth import get_admin_user, get_verified_user
from open_webui.utils.ocu_skill_zip import SKILL_NAME_RE, SkillZipError, validate_skill_zip
from pydantic import BaseModel, Field, StrictBool, StrictStr
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter()

MAX_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_DISPLAY_NAME_LENGTH = 32
# OCU built-ins at the pinned revision 4dab0cf30be033ec95818c2108487a61b7213029 (design Decision 4):
# every skills/public/ directory, remotion, and every NATIVE_PROMPT_DESCRIPTIONS key, whose description
# OCU would force onto an upload of the same name.
RESERVED_SKILL_NAMES = frozenset(
    {
        'algorithmic-art',
        'artifacts-builder',
        'brand-guidelines',
        'canvas-design',
        'copy-editing',
        'describe-image',
        'doc-coauthoring',
        'docx',
        'file-reading',
        'frontend-design',
        'gitlab-explorer',
        'internal-comms',
        'mcp-builder',
        'pdf',
        'pdf-reading',
        'playwright-cli',
        'pptx',
        'product-marketing-context',
        'remotion',
        'single-cell-rna-qc',
        'skill-creator',
        'slack-gif-creator',
        'social-content',
        'sub-agent',
        'test-driven-development',
        'theme-factory',
        'webapp-testing',
        'writing-skills',
        'xlsx',
    }
)


class OcuSkillGrant(BaseModel):
    principal_type: str
    principal_id: str
    permission: str


class OcuSkillAdminItem(BaseModel):
    name: str
    description: str
    display_name: str | None
    zip_sha256: str
    size: int
    created_by: str
    updated_at: int
    access_grants: list[OcuSkillGrant]


class OcuSkillUploaded(BaseModel):
    name: str
    description: str
    zip_sha256: str
    size: int


class OcuSkillAccessGrant(BaseModel):
    # Uploaded skills are read-only and sandboxes are never anonymous: any other grant could not take
    # effect, so it is rejected with 422 instead of being dropped.
    principal_type: Literal['user', 'group']
    principal_id: str = Field(min_length=1)
    permission: Literal['read']


class OcuSkillAccessForm(BaseModel):
    access_grants: list[OcuSkillAccessGrant]


class OcuSkillPublishForm(BaseModel, extra='forbid'):
    # Never accept an access list here: publication changes only the wildcard.
    published: StrictBool


class OcuSkillPublication(BaseModel):
    name: str
    published: bool


class OcuSkillDisplayNameForm(BaseModel):
    # Required StrictStr | None: {}, a number or a boolean is a client bug (422), never a silent clear.
    display_name: StrictStr | None


class OcuSkillUserItem(BaseModel):
    name: str
    description: str
    display_name: str | None
    enabled: bool


class OcuSkillToggleForm(BaseModel):
    # StrictBool: a JSON "false" string or 0 is a client bug, not a disable.
    enabled: StrictBool


class OcuInternalSkill(BaseModel):
    name: str
    description: str
    category: Literal['user'] = 'user'
    generation: str = Field(pattern='^[a-f0-9]{32}$')
    zip_sha256: str = Field(pattern='^[a-f0-9]{64}$')


class OcuInternalUserConfig(BaseModel):
    email: str
    enabled_skills: list[OcuInternalSkill]


def _admin_item(skill: OcuSkillModel, grants: list[AccessGrantModel]) -> OcuSkillAdminItem:
    return OcuSkillAdminItem(
        **skill.model_dump(include=set(OcuSkillAdminItem.model_fields) - {'access_grants'}),
        access_grants=[
            OcuSkillGrant(principal_type=g.principal_type, principal_id=g.principal_id, permission=g.permission)
            for g in grants
            if g.permission == 'read'
        ],
    )


def _skill_not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=ERROR_MESSAGES.NOT_FOUND)


def admin_bypass(user: UserModel) -> bool:
    return user.role == 'admin' and BYPASS_ADMIN_ACCESS_CONTROL


def _user_item(skill: OcuSkillReadableModel) -> OcuSkillUserItem:
    return OcuSkillUserItem(
        name=skill.name, description=skill.description, display_name=skill.display_name, enabled=skill.enabled
    )


@router.get('/', response_model=list[OcuSkillUserItem])
async def list_skills(user=Depends(get_verified_user)):
    return [_user_item(skill) for skill in await OcuSkills.readable_skills(user.id, admin_bypass(user))]


@router.get('/{name}/download', response_class=Response)
async def download_skill(name: str, user=Depends(get_verified_user)):
    if not SKILL_NAME_RE.fullmatch(name):
        raise _skill_not_found()
    data = await OcuSkills.download_for_user(user.id, name, admin_bypass(user))
    if data is None:
        raise _skill_not_found()
    return Response(
        content=data,
        media_type='application/zip',
        headers={
            'Content-Disposition': f'attachment; filename="{name}.zip"',
            # The same URL may refer to a private recreation or a different signed-in user.
            'Cache-Control': 'private, no-store',
        },
    )


@router.post('/{name}/toggle', response_model=OcuSkillUserItem)
async def toggle_skill(name: str, form_data: OcuSkillToggleForm, user=Depends(get_verified_user)):
    try:
        item = await OcuSkills.set_enabled(user.id, name, form_data.enabled, bypass=admin_bypass(user))
    except SkillUnavailable as exc:
        raise _skill_not_found() from exc
    return _user_item(item)


def _internal_key_accepted(request: Request) -> bool:
    """X-Internal-Api-Key equals a non-empty OCU_INTERNAL_TOKEN, read per request (design Decision 2).

    UTF-8 bytes on both sides: Starlette decodes header bytes as latin-1, and compare_digest
    raises TypeError on a non-ASCII str instead of returning False.
    """
    token = os.environ.get('OCU_INTERNAL_TOKEN', '').encode()
    supplied = request.headers.get('X-Internal-Api-Key', '').encode()
    return bool(token) and hmac.compare_digest(supplied, token)


# The internal routes take no session dependency: the key is the only authority, and every
# refusal is an empty 401 sent before any DB access, so a bad key learns nothing about skills.
@router.get('/api/internal/user-config/{email}', response_model=OcuInternalUserConfig)
async def internal_user_config(email: str, request: Request):
    if not _internal_key_accepted(request):
        return Response(status_code=status.HTTP_401_UNAUTHORIZED)
    skills = await OcuSkills.registry_entries(email, BYPASS_ADMIN_ACCESS_CONTROL)
    return OcuInternalUserConfig(email=email, enabled_skills=skills)


def _identity_parameter(request: Request, key: str, length: int) -> str | None:
    values = request.query_params.getlist(key)
    if len(values) == 1 and len(values[0]) == length and re.fullmatch('[a-f0-9]+', values[0]):
        return values[0]
    return None


@router.get('/api/internal/skills/{name}/download')
async def internal_download_skill(name: str, request: Request):
    if not _internal_key_accepted(request):
        return Response(status_code=status.HTTP_401_UNAUTHORIZED)
    try:
        data = await OcuSkills.registry_download(
            name, _identity_parameter(request, 'generation', 32), _identity_parameter(request, 'zip_sha256', 64)
        )
    except SkillUnavailable as exc:
        raise _skill_not_found() from exc
    if data is None:
        return Response(status_code=status.HTTP_409_CONFLICT)
    return Response(content=data, media_type='application/zip')


@router.get('/admin', response_model=list[OcuSkillAdminItem], dependencies=[Depends(get_admin_user)])
async def list_admin_skills():
    skills = await OcuSkills.get_all()
    grants = await AccessGrants.get_grants_by_resources(OCU_SKILL_RESOURCE_TYPE, [skill.name for skill in skills])
    return [_admin_item(skill, grants[skill.name]) for skill in skills]


@router.post('/{name}/access', response_model=OcuSkillAdminItem)
async def update_skill_access(name: str, form_data: OcuSkillAccessForm, user=Depends(get_admin_user)):
    try:
        skill, grants = await OcuSkills.set_read_grants(
            name, user.id, [g.model_dump() for g in form_data.access_grants]
        )
    except SkillUnavailable as exc:
        raise _skill_not_found() from exc
    return _admin_item(skill, grants)


async def _may_manage(user_id: str, db: AsyncSession | None = None, *, publishing: bool = False) -> bool:
    """Check employee permissions before reading an upload and under the package lock."""
    permissions = await Config.get('user.permissions')
    if not await has_permission(user_id, 'workspace.skills', permissions, db=db):
        return False
    return not publishing or (
        await has_permission(user_id, 'sharing.skills', permissions, db=db)
        and await has_permission(user_id, 'sharing.public_skills', permissions, db=db)
    )


@router.post('/{name}/publish', response_model=OcuSkillPublication)
async def publish_skill(name: str, form_data: OcuSkillPublishForm, user=Depends(get_verified_user)):
    try:
        published = await OcuSkills.set_published(
            name,
            form_data.published,
            actor=user.id,
            is_admin=user.role == 'admin',
            check_management=partial(_may_manage, user.id, publishing=form_data.published),
        )
    except SkillManagementDenied as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=ERROR_MESSAGES.ACCESS_PROHIBITED) from exc
    except SkillUnavailable as exc:
        raise _skill_not_found() from exc
    return OcuSkillPublication(name=name, published=published)


def _checked_display_name(display_name: str | None) -> str | None:
    """The trimmed name, or None to clear it; 400 with the broken rule as the detail (design Decision 3)."""
    trimmed = (display_name or '').strip()
    if not trimmed:
        return None
    if len(trimmed) > MAX_DISPLAY_NAME_LENGTH:
        detail = f'display name must be at most {MAX_DISPLAY_NAME_LENGTH} characters'
    elif '<' in trimmed or '>' in trimmed:
        # The OCU filter's mention label class is [^<>]*: an angle bracket would end the marker.
        detail = 'display name must not contain < or >'
    elif any(unicodedata.category(char) == 'Cc' for char in trimmed):
        detail = 'display name must not contain control characters'
    elif any(unicodedata.category(char) == 'Cs' for char in trimmed):
        # A lone surrogate cannot be encoded as UTF-8: the database write would fail (#804).
        detail = 'display name must not contain surrogate characters'
    elif any(unicodedata.category(char) == 'Cf' for char in trimmed):
        # Bidi controls flip the text after the name; zero-width characters hide in it (#804).
        detail = 'display name must not contain invisible format characters'
    elif not any(unicodedata.category(char)[0] in 'LNPS' for char in trimmed):
        # Combining marks alone would show as an empty menu entry.
        detail = 'display name must contain a visible character'
    else:
        return trimmed
    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


@router.post('/{name}/display-name', response_model=OcuSkillAdminItem | OcuSkillUserItem)
async def update_skill_display_name(name: str, form_data: OcuSkillDisplayNameForm, user=Depends(get_verified_user)):
    try:
        result = await OcuSkills.set_display_name(
            name,
            _checked_display_name(form_data.display_name),
            actor=user.id,
            is_admin=user.role == 'admin',
            check_management=partial(_may_manage, user.id),
        )
    except SkillManagementDenied as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=ERROR_MESSAGES.ACCESS_PROHIBITED) from exc
    except SkillUnavailable as exc:
        raise _skill_not_found() from exc
    return _user_item(result) if isinstance(result, OcuSkillReadableModel) else _admin_item(*result)


@router.delete('/{name}', response_model=bool)
async def delete_skill(name: str, user=Depends(get_verified_user)):
    try:
        deleted = await OcuSkills.delete_with_grants_and_disables(
            name, actor=user.id, is_admin=user.role == 'admin', check_management=partial(_may_manage, user.id)
        )
    except SkillManagementDenied as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=ERROR_MESSAGES.ACCESS_PROHIBITED) from exc
    if not deleted:
        raise _skill_not_found()
    return True


async def _read_capped_body(request: Request) -> bytes:
    # Streamed with a running count instead of multipart: Starlette spools a whole multipart file
    # before the handler runs, so a cap there would not bound what the server reads.
    chunks, total = [], 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE, detail='skill ZIP exceeds 50 MB')
        chunks.append(chunk)
    return b''.join(chunks)


@router.post('/upload', response_model=OcuSkillUploaded)
async def upload_skill(request: Request, user=Depends(get_verified_user)):
    # Keep the body out of the route signature so authorization precedes even the first chunk.
    is_admin = user.role == 'admin'
    if not is_admin and not await _may_manage(user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=ERROR_MESSAGES.ACCESS_PROHIBITED)
    body = await _read_capped_body(request)
    try:
        name, description = await asyncio.to_thread(validate_skill_zip, body)
    except SkillZipError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if name in RESERVED_SKILL_NAMES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"'{name}' is a reserved built-in skill")
    try:
        skill = await OcuSkills.upsert(
            name=name,
            description=description,
            data=body,
            created_by=user.id,
            is_admin=is_admin,
            check_management=partial(_may_manage, user.id),
        )
    except SkillManagementDenied as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=ERROR_MESSAGES.ACCESS_PROHIBITED) from exc
    except (IntegrityError, SkillNameConflict) as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"skill '{name}' already exists") from exc
    return OcuSkillUploaded(**skill.model_dump(include=set(OcuSkillUploaded.model_fields)))
