"""Read the caller's personal knowledge for a single agent."""

import hashlib
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from open_webui import config
from open_webui.constants import ERROR_MESSAGES
from open_webui.internal.db import get_async_session
from open_webui.models.access_grants import AccessGrants
from open_webui.models.agent_knowledge_config import AgentKnowledgeConfig as Choice
from open_webui.models.config import Config
from open_webui.models.files import File
from open_webui.models.groups import Groups
from open_webui.models.knowledge import Knowledge
from open_webui.models.models import Model, agent_generation, uses_personal_knowledge
from open_webui.models.notes import Note
from open_webui.models.users import UserModel
from open_webui.utils.access_control import has_permission
from open_webui.utils.access_control.files import has_access_to_stored_file
from open_webui.utils.auth import get_verified_user
from pydantic import BaseModel, Field, TypeAdapter
from sqlalchemy import and_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter()


class Reference(BaseModel):
    type: Literal['collection', 'note', 'file']
    id: str = Field(pattern=r'\S')


class NamedReference(Reference):
    name: str


class PersonalKnowledge(BaseModel):
    knowledge: list[NamedReference]
    unavailable_count: int


_references = TypeAdapter(list[Reference])


async def _selection(agent_id: str, user: UserModel, principals: dict, db: AsyncSession):
    # Read identity, visibility and the user's row in one statement, even across same-ID recreation.
    query = (
        select(Model.meta, Model.base_model_id, Choice)
        .outerjoin(Choice, and_(Choice.agent_id == Model.id, Choice.user_id == user.id))
        .where(Model.id == agent_id, Model.is_active.is_(True))
    )
    if user.role != 'admin' or not config.BYPASS_ADMIN_ACCESS_CONTROL:
        query = AccessGrants.has_permission_filter(db, query, Model, principals, 'model')
    row = (await db.execute(query)).one_or_none()
    if not row or not row.base_model_id:
        raise HTTPException(404, ERROR_MESSAGES.NOT_FOUND)
    meta, base_id, choice = row
    if not uses_personal_knowledge(base_id, meta or {}):
        raise HTTPException(409, 'Agent does not use personal knowledge')
    generation = agent_generation(agent_id, meta)
    tag = hashlib.sha256(generation.encode()).hexdigest()
    return f'"{tag}"', _references.validate_python(choice.knowledge) if choice else []


async def _names(refs: list[Reference], user: UserModel, principals: dict, db: AsyncSession):
    names = {}
    for kind, model, name, resource in (
        ('collection', Knowledge, Knowledge.name, 'knowledge'),
        ('note', Note, Note.title, 'note'),
    ):
        ids = [ref.id for ref in refs if ref.type == kind]
        if not ids:
            continue
        query = select(model.id, name).where(model.id.in_(ids))
        if user.role != 'admin':
            if kind == 'note' and not await has_permission(
                user.id, 'features.notes', await Config.get('user.permissions'), db=db
            ):
                continue
            query = AccessGrants.has_permission_filter(db, query, model, principals, resource)
        for key, title in await db.execute(query):
            names[kind, key] = title

    files = [ref.id for ref in refs if ref.type == 'file']
    if files:
        query = select(File.id, File.user_id, File.filename, File.meta).where(
            File.id.in_(files), File.data['status'].as_string() == 'completed'
        )
        for file in await db.execute(query):
            if user.role == 'admin' or await has_access_to_stored_file(
                file, 'read', user, db, principals['group_ids'], strict=True
            ):
                names['file', file.id] = file.filename
    return names


async def _private_response(response: Response):
    headers = {'Cache-Control': 'private, no-store'}
    response.headers.update(headers)
    try:
        yield
    except HTTPException as exc:
        exc.headers = {**(exc.headers or {}), **headers}
        raise


@router.get('/{id:path}/knowledge', dependencies=[Depends(_private_response)])
async def get_personal_knowledge(
    id: str, response: Response, user=Depends(get_verified_user), db: AsyncSession = Depends(get_async_session)
) -> PersonalKnowledge:
    try:
        groups = {group.id for group in await Groups.get_groups_by_member_id(user.id, db=db)}
        principals = {'user_id': user.id, 'group_ids': groups}
        tag, refs = await _selection(id, user, principals, db)
        names = await _names(refs, user, principals, db)
        items = [
            NamedReference(type=ref.type, id=ref.id, name=names[ref.type, ref.id])
            for ref in refs
            if (ref.type, ref.id) in names
        ]
    except (SQLAlchemyError, ValueError) as exc:
        raise HTTPException(500, ERROR_MESSAGES.DEFAULT()) from exc
    response.headers['ETag'] = tag
    return PersonalKnowledge(knowledge=items, unavailable_count=len(refs) - len(items))
