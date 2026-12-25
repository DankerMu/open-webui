"""Combined metadata queries for native skills and uploaded packages."""

from contextlib import asynccontextmanager
from typing import Annotated, Literal

from open_webui.internal.db import get_async_db
from open_webui.models.access_grants import AccessGrants
from open_webui.models.ocu_skills import (
    OcuSkill,
    SkillUnavailable,
    locked_package,
    skill_principals,
    skill_read_snapshot,
    uploaded_disabled,
)
from open_webui.models.skill_installs import SkillUserInstall, skill_state
from open_webui.models.skills import Skill, Skills
from open_webui.models.users import User, UserIdNameResponse, UserModel
from pydantic import BaseModel, BeforeValidator, Field
from sqlalchemy import delete, func, literal, select, union_all

SkillKind = Literal['native', 'uploaded']


class SkillItem(BaseModel):
    key: str
    name: str
    display_name: str | None
    description: str | None
    updated_at: int
    owner: UserIdNameResponse | None
    owned: bool
    published: bool
    added: bool
    default_enabled: bool
    enabled: bool
    write_access: bool


class NativeItem(SkillItem):
    kind: Literal['native']
    is_active: bool


class UploadedItem(SkillItem):
    kind: Literal['uploaded']
    disabled: bool


class SkillPage(BaseModel):
    items: list[NativeItem | UploadedItem]
    total: int


def _projection(db, user, principals, manage, bypass, kind):
    native = kind == 'native'
    model = Skill if native else OcuSkill
    flag = func.coalesce(Skill.is_active, False) if native else uploaded_disabled(user.id)
    state = skill_state(model, kind, user.id, flag if native else ~flag)
    access = AccessGrants.has_permission_filter
    write = literal(user.role == 'admin')
    if manage and user.role != 'admin':
        write = state['owned']
        if native:
            write = Skill.id.in_(access(db, select(Skill.id), Skill, principals, 'skill', 'write'))
    stmt = select(
        literal(kind).label('kind'),
        model.id.label('key'),
        model.name,
        model.description,
        model.updated_at,
        (literal(None) if native else model.display_name).label('display_name'),
        User.id.label('owner_id'),
        User.name.label('owner_name'),
        flag.label('flag'),
        write.label('write_access'),
        *(value.label(field) for field, value in state.items()),
    ).outerjoin(User, User.id == model.user_id)
    if bypass:
        return stmt
    return access(db, stmt, model, principals, model.__tablename__)


def _item(row):
    data = dict(row)
    owner_id, name = data.pop('owner_id'), data.pop('owner_name')
    data['owner'] = UserIdNameResponse(id=owner_id, name=name) if owner_id else None
    flag = data.pop('flag')
    return NativeItem(**data, is_active=flag) if data['kind'] == 'native' else UploadedItem(**data, disabled=flag)


async def _page(db, stmt, query, offset, size):
    if not query:
        total = await db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
        if offset >= total:
            return SkillPage(items=[], total=total)
        rows = await db.execute(stmt.limit(size).offset(offset))
        return SkillPage(items=[_item(row) for row in rows.mappings()], total=total)

    # SQLite lower() is ASCII-only. Stream ordered metadata to match literal Unicode substrings across both DBs.
    rows = await db.stream(stmt.execution_options(yield_per=size))
    result = SkillPage(items=[], total=0)
    async for row in rows.mappings():
        if any(query in (row[field] or '').casefold() for field in ('name', 'display_name', 'description')):
            if offset <= result.total < offset + size:
                result.items.append(_item(row))
            result.total += 1
    return result


def _integer(value):
    if isinstance(value, str) and not value.isdecimal():
        raise ValueError('Expected an integer page')
    return value


class SkillSearch(BaseModel):
    view: Literal['all', 'mine'] = 'all'
    kind: SkillKind | None = None
    usable: Literal['true', 'false'] | None = None
    query: str = ''
    page: Annotated[int, BeforeValidator(_integer)] = Field(default=1, ge=1)


async def search_skill_center(user: UserModel, filters: SkillSearch, kinds, manage: bool, bypass: bool, size: int):
    async with skill_read_snapshot() as db:
        principals = await skill_principals(db, user.id)
        rows = union_all(*(_projection(db, user, principals, manage, bypass, k) for k in kinds)).subquery()
        stmt = select(rows).order_by(rows.c.updated_at.desc(), rows.c.kind, rows.c.key)
        if filters.view == 'mine':
            stmt = stmt.where(rows.c.owned | rows.c.added)
        if filters.usable is not None:
            stmt = stmt.where(rows.c.enabled == (filters.usable == 'true'))
        return await _page(db, stmt, filters.query.strip().casefold(), (filters.page - 1) * size, size)


@asynccontextmanager
async def _locked_native(key: str):
    async with get_async_db() as db, db.begin():
        row = await Skills.lock_for_write(key, db, identity_only=True)
        if row is None:
            raise SkillUnavailable(key)
        yield db, row


async def set_skill_installation(
    user: UserModel, kind: SkillKind, key: str, added: bool, manage: bool, bypass: bool
) -> NativeItem | UploadedItem:
    """Serialize personal changes with deletion, checking read access after the resource lock."""
    lock = _locked_native(key) if kind == 'native' else locked_package(key, user.id)
    async with lock as (db, _):
        principals = await skill_principals(db, user.id)
        items = _projection(db, user, principals, manage, bypass, kind).subquery()
        stmt = select(items).where(items.c.key == key)
        current = (await db.execute(stmt)).mappings().one_or_none()
        if current is None:
            raise SkillUnavailable(key)
        if current['added'] == added:
            return _item(current)
        if added:
            db.add(SkillUserInstall(user_id=user.id, skill_kind=kind, skill_key=key))
            await db.flush()
        else:
            await db.execute(
                delete(SkillUserInstall).where(
                    SkillUserInstall.user_id == user.id, SkillUserInstall.for_skill(kind, key)
                )
            )
        return _item((await db.execute(stmt)).mappings().one())
