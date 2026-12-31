"""Read and replace the caller's personal knowledge for a single agent."""

import hashlib
import time
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from open_webui import config
from open_webui.constants import ERROR_MESSAGES
from open_webui.internal.db import AsyncSessionLocal, async_engine
from open_webui.models.access_grants import AccessGrants
from open_webui.models.agent_knowledge_config import AgentKnowledgeConfig as Choice
from open_webui.models.config import Config
from open_webui.models.files import File
from open_webui.models.groups import Group, GroupMember
from open_webui.models.knowledge import Knowledge
from open_webui.models.models import Model, Models, agent_generation, uses_personal_knowledge
from open_webui.models.notes import Note
from open_webui.models.users import User, UserModel
from open_webui.utils.access_control import has_permission
from open_webui.utils.access_control.files import has_access_to_stored_file
from open_webui.utils.auth import get_verified_user
from pydantic import BaseModel, Field, TypeAdapter
from sqlalchemy import and_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

router = APIRouter()


class Reference(BaseModel, extra='forbid', frozen=True):
    type: Literal['collection', 'note', 'file']
    id: str = Field(pattern=r'\S')


class Selection(BaseModel, extra='forbid'):
    knowledge: list[Reference]

    def for_identity(self, tag: str, if_match: list[str] | None) -> list[Reference]:
        if if_match is None:
            raise HTTPException(428, 'If-Match required')
        if if_match != [tag]:
            raise HTTPException(412, 'Reload the agent before saving')
        return list(dict.fromkeys(self.knowledge))


class NamedReference(Reference):
    name: str


class PersonalKnowledge(BaseModel):
    knowledge: list[NamedReference]
    unavailable_count: int

    def replace_choice(self, db: AsyncSession, choice: Choice | None, user_id: str, agent_id: str):
        if self.unavailable_count:
            raise HTTPException(403, ERROR_MESSAGES.ACCESS_PROHIBITED)
        if choice is None:
            choice = Choice(user_id=user_id, agent_id=agent_id)
            db.add(choice)
        choice.knowledge = [ref.model_dump(include={'type', 'id'}) for ref in self.knowledge]
        flag_modified(choice, 'knowledge')  # Detect an intervening save even on same-second identical retries.
        choice.updated_at = int(time.time())


_references = TypeAdapter(list[Reference])


async def _snapshot():
    # Keep file associations and grants together on every attempt, including nested lookups.
    bind = async_engine.execution_options(isolation_level='SERIALIZABLE')
    async with AsyncSessionLocal(bind=bind, info={'pin_snapshot': True}) as db:
        if not Config.persistent_enabled_for('user.permissions'):
            db.info['note_defaults'] = await Config.get('user.permissions')
        yield db


async def _target(agent_id: str, user: UserModel, db: AsyncSession):
    memberships = select(Group.id).join(GroupMember).where(GroupMember.user_id == user.id)
    groups = set(await db.scalars(memberships.with_for_update(read=True, of=GroupMember)))
    principals = {'user_id': user.id, 'group_ids': groups}
    return await _selection(agent_id, user, principals, db)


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
    return _checked_selection(agent_id, row, principals)


def _checked_selection(agent_id: str, row, principals: dict):
    if not row or not row.base_model_id:
        raise HTTPException(404, ERROR_MESSAGES.NOT_FOUND)
    meta, base_id, choice = row
    if not uses_personal_knowledge(base_id, meta or {}):
        raise HTTPException(409, 'Agent does not use personal knowledge')
    generation = agent_generation(agent_id, meta)
    tag = hashlib.sha256(generation.encode()).hexdigest()
    return f'"{tag}"', choice, principals


async def _stable_note_defaults(db: AsyncSession):
    current = await Config.get('user.permissions', db=db)
    return current if db.info.get('note_defaults', current) is current else {'features': {'notes': False}}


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
                user.id, 'features.notes', await _stable_note_defaults(db), db=db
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
    id: str, response: Response, user=Depends(get_verified_user), db: AsyncSession = Depends(_snapshot)
) -> PersonalKnowledge:
    try:
        if db.get_bind().dialect.name == 'sqlite':
            await (await db.connection()).exec_driver_sql('BEGIN')
        tag, choice, principals = await _target(id, user, db)
        refs = _references.validate_python(choice.knowledge) if choice else []
        result = await _resolve(refs, user, principals, db)
    except (SQLAlchemyError, ValueError) as exc:
        raise HTTPException(500, ERROR_MESSAGES.DEFAULT()) from exc
    response.headers['ETag'] = tag
    return result


async def _resolve(refs: list[Reference], user: UserModel, principals: dict, db: AsyncSession) -> PersonalKnowledge:
    names = await _names(refs, user, principals, db)
    items = [
        NamedReference(type=ref.type, id=ref.id, name=names[ref.type, ref.id])
        for ref in refs
        if (ref.type, ref.id) in names
    ]
    return PersonalKnowledge(knowledge=items, unavailable_count=len(refs) - len(items))


@router.put('/{id:path}/knowledge', dependencies=[Depends(_private_response)])
async def replace_personal_knowledge(
    id: str,
    selection: Selection,
    if_match: list[str] | None = Header(default=None),
    user=Depends(get_verified_user),
    db: AsyncSession = Depends(_snapshot),
) -> PersonalKnowledge:
    for attempt in range(3):  # A concurrent save can invalidate the snapshot or win the initial insert.
        try:
            async with db.begin():
                if id not in await Models.lock_for_write(db, id):
                    raise HTTPException(404, ERROR_MESSAGES.NOT_FOUND)
                # Account removal deletes the user row before clearing its choices.
                role = await db.scalar(select(User.role).filter_by(id=user.id).with_for_update())
                if role != user.role:
                    raise HTTPException(401, ERROR_MESSAGES.ACCESS_PROHIBITED)
                tag, choice, principals = await _target(id, user, db)
                refs = selection.for_identity(tag, if_match)
                result = await _resolve(refs, user, principals, db)
                result.replace_choice(db, choice, user.id, id)
            return result
        except (SQLAlchemyError, ValueError) as exc:
            if attempt == 2 or getattr(getattr(exc, 'orig', None), 'sqlstate', None) not in ('40001', '23505'):
                raise HTTPException(500, ERROR_MESSAGES.DEFAULT()) from exc
