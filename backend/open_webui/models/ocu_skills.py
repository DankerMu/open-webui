"""Administrator-uploaded OCU skills: ZIP bytes in the DB, per-user disables."""

from __future__ import annotations

import hashlib
import time
import uuid
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager

from open_webui.internal.db import Base, get_async_db_context
from open_webui.models.access_grants import AccessGrant, AccessGrantModel, AccessGrants
from open_webui.models.groups import Group, GroupMember
from open_webui.models.skill_installs import SkillUserInstall
from open_webui.models.users import User
from pydantic import BaseModel, ConfigDict
from sqlalchemy import BigInteger, Column, LargeBinary, Text, and_, case, delete, func, or_, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import deferred, synonym, undefer

OCU_SKILL_RESOURCE_TYPE = 'ocu_skill'
ManagementCheck = Callable[[AsyncSession], Awaitable[bool]]


class OcuSkill(Base):
    __tablename__ = 'ocu_skill'

    name = Column(Text, primary_key=True)
    description = Column(Text, nullable=False)
    # Administrator-set label for the WebUI only; NULL shows the English name.
    display_name = Column(Text, nullable=True)
    zip_sha256 = Column(Text, nullable=False)
    size = Column(BigInteger, nullable=False)
    # Deferred: list and enabled-set queries must never pull up to 50 MB of ZIP per row.
    data = deferred(Column(LargeBinary, nullable=False))
    created_by = Column(Text, nullable=False)
    created_at = Column(BigInteger, nullable=False)
    updated_at = Column(BigInteger, nullable=False)
    # Map the existing identifiers to the attributes used by AccessGrants.has_permission_filter.
    id = synonym('name')
    user_id = synonym('created_by')


class OcuSkillNameOwner(Base):
    __tablename__ = 'ocu_skill_name_owner'

    name = Column(Text, primary_key=True)
    owner_id = Column(Text, nullable=False)
    generation = Column(Text, nullable=False)


class SkillUnavailable(Exception):
    """Missing, stale and unreadable packages are indistinguishable to a writer."""


class SkillNameConflict(SkillUnavailable):
    """The name belongs to someone else or its generation changed while waiting."""


class SkillManagementDenied(Exception):
    """The package is readable but this caller may not manage it."""


class OcuSkillUserDisable(Base):
    __tablename__ = 'ocu_skill_user_disable'

    user_id = Column(Text, primary_key=True)
    skill_name = Column(Text, primary_key=True)


class OcuSkillModel(BaseModel):
    name: str
    description: str
    display_name: str | None
    zip_sha256: str
    size: int
    created_by: str
    created_at: int
    updated_at: int

    model_config = ConfigDict(from_attributes=True)


class OcuSkillDataModel(OcuSkillModel):
    data: bytes


class OcuSkillReadableModel(BaseModel):
    name: str
    description: str
    display_name: str | None
    zip_sha256: str
    enabled: bool


async def _purge_package_state(db: AsyncSession, name: str) -> None:
    await db.execute(
        delete(AccessGrant).where(AccessGrant.resource_type == OCU_SKILL_RESOURCE_TYPE, AccessGrant.resource_id == name)
    )
    await db.execute(delete(OcuSkillUserDisable).where(OcuSkillUserDisable.skill_name == name))
    await db.execute(delete(SkillUserInstall).where(SkillUserInstall.for_skill('uploaded', name)))


async def _lock_upload_name(db: AsyncSession, name: str, actor: str) -> tuple[OcuSkillNameOwner, bool, OcuSkill | None]:
    """Pin the observed generation before waiting. Never retry a lost claim as a replacement."""
    owner = await db.get(OcuSkillNameOwner, name, populate_existing=True)
    reserved = owner is not None
    if owner is None:
        # The primary key arbitrates simultaneous first uploads. An unregistered live row
        # supplies its actual creator below, in the same transaction, before commit.
        owner = OcuSkillNameOwner(name=name, owner_id=actor, generation=uuid.uuid4().hex)
        db.add(owner)
        try:
            await db.flush()
        except IntegrityError as exc:
            raise SkillNameConflict(name) from exc
    else:
        # A conditional write acquires SQLite's writer lock and PostgreSQL's row lock.
        result = await db.execute(
            update(OcuSkillNameOwner)
            .where(OcuSkillNameOwner.name == name, OcuSkillNameOwner.generation == owner.generation)
            .values(generation=owner.generation)
            .execution_options(synchronize_session=False)
        )
        if not result.rowcount:
            raise SkillNameConflict(name)

    row = await db.get(OcuSkill, name, populate_existing=True, with_for_update=True)
    if row is not None:
        owner.owner_id = row.created_by
    return owner, reserved, row


@asynccontextmanager
async def _locked_package(name: str, actor: str, db: AsyncSession | None = None):
    async with get_async_db_context(db) as db:
        try:
            _, _, row = await _lock_upload_name(db, name, actor)
            if row is None:
                raise SkillUnavailable(name)
            yield db, row
            await db.commit()
        except Exception:
            await db.rollback()
            raise


def _public_grants(name):
    return and_(
        AccessGrant.resource_type == OCU_SKILL_RESOURCE_TYPE,
        AccessGrant.resource_id == name,
        AccessGrant.principal_type == 'user',
        AccessGrant.principal_id == '*',
    )


def _published(name):
    return select(AccessGrant.id).where(_public_grants(name), AccessGrant.permission == 'read').exists()


def _enabled_for(user_id: str, switch: bool | None):
    """For a toggle, project the requested switch under the lock, subject to the same eligibility as a list."""
    installed = (
        select(SkillUserInstall.user_id)
        .where(SkillUserInstall.user_id == user_id, SkillUserInstall.for_skill('uploaded', OcuSkill.name))
        .exists()
    )
    admin_owner = select(User.id).where(User.id == OcuSkill.created_by, User.role == 'admin').exists()
    eligible = or_(OcuSkill.created_by == user_id, and_(admin_owner, _published(OcuSkill.name)), installed)
    if switch is not None:
        return and_(eligible, switch)
    disable = OcuSkillUserDisable
    disabled = select(disable.user_id).where(disable.user_id == user_id, disable.skill_name == OcuSkill.name).exists()
    return and_(eligible, ~disabled)


async def _readable_skills(
    db: AsyncSession, user_id: str, bypass: bool, names: list[str] | None, *, switch: bool | None = None
):
    """Run on the lock holder's connection even when application session sharing is off."""
    if not user_id:
        return []
    query = select(
        OcuSkill.name,
        OcuSkill.description,
        OcuSkill.display_name,
        OcuSkill.zip_sha256,
        _enabled_for(user_id, switch).label('enabled'),
    ).order_by(OcuSkill.name)
    if names is not None:
        query = query.where(OcuSkill.name.in_(names))
    query = await _filter_readable(db, query, user_id, bypass)
    return [OcuSkillReadableModel.model_validate(row) for row in (await db.execute(query)).mappings()]


async def _filter_readable(db, query, user_id, bypass):
    if bypass:
        return query
    groups = select(Group.id).join(GroupMember).where(GroupMember.user_id == user_id)
    principals = {'user_id': user_id, 'group_ids': list(await db.scalars(groups))}
    return AccessGrants.has_permission_filter(db, query, OcuSkill, principals, OCU_SKILL_RESOURCE_TYPE)


@asynccontextmanager
async def _skill_read_snapshot():
    """Pin group membership and the authorized package projection to one snapshot."""
    async with get_async_db_context() as db:
        if db.get_bind().dialect.name == 'sqlite':
            # SQLite's legacy driver would otherwise start no transaction for SELECTs.
            await db.execute(text('BEGIN'))
        else:
            # PostgreSQL READ COMMITTED can change snapshots between membership and package reads.
            await db.connection(execution_options={'isolation_level': 'REPEATABLE READ'})
        yield db


async def _registry_snapshot(email: str, admin_bypass: bool):
    async with _skill_read_snapshot() as db:
        user = (await db.execute(select(User.id, User.role).where(func.lower(User.email) == email.lower()))).first()
        if not user:
            return []
        owner = OcuSkillNameOwner
        query = (
            select(OcuSkill.name, OcuSkill.description, OcuSkill.zip_sha256, owner.generation)
            .outerjoin(owner, owner.name == OcuSkill.name)
            .where(_enabled_for(user.id, None))
            .order_by(OcuSkill.name)
        )
        query = await _filter_readable(db, query, user.id, admin_bypass and user.role == 'admin')
        return (await db.execute(query)).all()


async def _require_manager(
    db: AsyncSession, row: OcuSkill | None, actor: str, is_admin: bool, check_management: ManagementCheck | None
) -> None:
    if is_admin:
        return
    if row is None:
        raise SkillUnavailable()
    if row.created_by == actor:
        if check_management and await check_management(db):
            return
    elif not await _readable_skills(db, actor, False, [row.name]):
        raise SkillUnavailable(row.name)
    raise SkillManagementDenied(row.name)


class OcuSkillTable:
    async def download_for_user(self, user_id: str, name: str, bypass: bool) -> bytes | None:
        """Select bytes only from a live row readable by this user, independent of enablement."""
        if not user_id:
            return None
        async with _skill_read_snapshot() as db:
            query = select(OcuSkill.data).where(OcuSkill.name == name)
            return await db.scalar(await _filter_readable(db, query, user_id, bypass))

    async def registry_entries(self, email: str, admin_bypass: bool):
        rows = await _registry_snapshot(email, admin_bypass)
        missing = [{'name': row.name, 'generation': uuid.uuid4().hex} for row in rows if row.generation is None]
        if missing:
            # An older uploader could write after migration. Never replace a concurrent reservation
            # or pair metadata from the first snapshot with a generation from the next.
            async with get_async_db_context() as db:
                await db.execute(
                    text(
                        'INSERT INTO ocu_skill_name_owner (name, owner_id, generation) '
                        'SELECT name, created_by, :generation FROM ocu_skill WHERE name = :name '
                        'ON CONFLICT (name) DO NOTHING'
                    ),
                    missing,
                )
                await db.commit()
            rows = await _registry_snapshot(email, admin_bypass)
        return [dict(row._mapping) for row in rows if row.generation is not None]

    async def registry_download(self, name: str, generation: str | None, digest: str | None) -> bytes | None:
        """An absent row is distinct from a live row whose requested identity no longer matches."""
        owner = OcuSkillNameOwner
        matches = (
            and_(owner.generation == generation, OcuSkill.zip_sha256 == digest) if generation and digest else False
        )
        query = (
            select(case((matches, OcuSkill.data)))
            .select_from(OcuSkill)
            .outerjoin(owner, owner.name == OcuSkill.name)
            .where(OcuSkill.name == name)
        )
        async with get_async_db_context() as db:
            row = (await db.execute(query)).one_or_none()
        if row is None:
            raise SkillUnavailable(name)
        return row[0]

    async def get_by_name(self, name: str, db: AsyncSession | None = None) -> OcuSkillDataModel | None:
        async with get_async_db_context(db) as db:
            row = await db.get(OcuSkill, name, options=[undefer(OcuSkill.data)])
            return OcuSkillDataModel.model_validate(row) if row else None

    async def get_metadata(self, name: str, db: AsyncSession | None = None) -> OcuSkillModel | None:
        async with get_async_db_context(db) as db:
            row = await db.get(OcuSkill, name)
            return OcuSkillModel.model_validate(row) if row else None

    async def set_display_name(
        self, name: str, display_name: str | None, db: AsyncSession | None = None
    ) -> OcuSkillModel | None:
        """Write only display_name (NULL clears it) and return the row; None when no skill has that name.

        One UPDATE, then a metadata read that leaves the deferred data unloaded; updated_at stays,
        because the label is not part of the skill's content.
        """
        async with get_async_db_context(db) as db:
            # synchronize_session=False: the 'auto' default may add a SELECT or RETURNING to the UPDATE.
            result = await db.execute(
                update(OcuSkill)
                .where(OcuSkill.name == name)
                .values(display_name=display_name)
                .execution_options(synchronize_session=False)
            )
            if not result.rowcount:
                return None
            await db.commit()
            return await self.get_metadata(name, db=db)

    async def readable_skills(
        self, user_id: str, bypass: bool, names: list[str] | None = None, db: AsyncSession | None = None
    ) -> list[OcuSkillReadableModel]:
        """List live skills readable by ownership, admin bypass or read grant, ordered by name.

        The optional name filter and the user's disable preference apply to all three paths.
        """
        async with get_async_db_context(db) as db:
            return await _readable_skills(db, user_id, bypass, names)

    async def set_read_grants(
        self, name: str, actor: str, grants: list[dict]
    ) -> tuple[OcuSkillModel, list[AccessGrantModel]]:
        async with _locked_package(name, actor) as (db, row):
            stored = await AccessGrants.set_access_grants(OCU_SKILL_RESOURCE_TYPE, name, grants, db=db, commit=False)
            return OcuSkillModel.model_validate(row), stored

    async def set_published(
        self, name: str, published: bool, *, actor: str, is_admin: bool, check_management: ManagementCheck
    ) -> bool:
        async with _locked_package(name, actor) as (db, row):
            await _require_manager(db, row, actor, is_admin, check_management)
            current = select(_published(name))
            if not published:
                await db.execute(delete(AccessGrant).where(_public_grants(name)))
            elif not await db.scalar(current):
                db.add(
                    AccessGrant(
                        id=str(uuid.uuid4()),
                        resource_type=OCU_SKILL_RESOURCE_TYPE,
                        resource_id=name,
                        principal_type='user',
                        principal_id='*',
                        permission='read',
                        created_at=int(time.time()),
                    )
                )
                await db.flush()
            return bool(await db.scalar(current))

    async def set_enabled(
        self, user_id: str, name: str, enabled: bool, db: AsyncSession | None = None, *, bypass: bool = False
    ) -> OcuSkillReadableModel:
        async with _locked_package(name, user_id, db) as (db, _):
            readable = await _readable_skills(db, user_id, bypass, [name], switch=enabled)
            if not readable:
                raise SkillUnavailable(name)
            if enabled:
                disable = OcuSkillUserDisable
                await db.execute(delete(disable).where(disable.user_id == user_id, disable.skill_name == name))
            else:
                await db.execute(
                    text(
                        'INSERT INTO ocu_skill_user_disable (user_id, skill_name) VALUES (:user, :name) '
                        'ON CONFLICT (user_id, skill_name) DO NOTHING'
                    ),
                    {'user': user_id, 'name': name},
                )
            return readable[0]

    async def get_all(self, db: AsyncSession | None = None) -> list[OcuSkillModel]:
        async with get_async_db_context(db) as db:
            result = await db.execute(select(OcuSkill).order_by(OcuSkill.name))
            return [OcuSkillModel.model_validate(row) for row in result.scalars().all()]

    async def delete_with_grants_and_disables(
        self,
        name: str,
        *,
        actor: str,
        is_admin: bool,
        check_management: ManagementCheck | None = None,
        db: AsyncSession | None = None,
    ) -> bool:
        """Serialize with uploads and never let an old delete follow a name across generations."""
        async with get_async_db_context(db) as db:
            try:
                owner, reserved, row = await _lock_upload_name(db, name, actor)
                await _require_manager(db, row, actor, is_admin, check_management)

                if row is not None:
                    await db.delete(row)
                elif not reserved:
                    # An administrator can purge orphaned state without reserving an unknown name.
                    await db.delete(owner)
                await _purge_package_state(db, name)
                await db.commit()
                return row is not None
            except SkillUnavailable:
                await db.rollback()
                return False
            except Exception:
                await db.rollback()
                raise

    async def upsert(
        self,
        *,
        name: str,
        description: str,
        data: bytes,
        created_by: str,
        is_admin: bool = False,
        db: AsyncSession | None = None,
    ) -> OcuSkillModel:
        """Commit the name, owner and ZIP together. Only administrators can act for another owner."""
        digest = hashlib.sha256(data).hexdigest()
        async with get_async_db_context(db) as db:
            try:
                owner, reserved, row = await _lock_upload_name(db, name, created_by)
                if not is_admin and owner.owner_id != created_by:
                    raise SkillNameConflict(name)
                now = int(time.time())
                if row is None:
                    if reserved:
                        if is_admin and not await db.scalar(select(User.id).where(User.id == owner.owner_id)):
                            owner.owner_id = created_by
                        owner.generation = uuid.uuid4().hex
                    await _purge_package_state(db, name)
                    row = OcuSkill(name=name, created_by=owner.owner_id, created_at=now)
                    db.add(row)

                row.description, row.data, row.zip_sha256 = description, data, digest
                row.size, row.updated_at = len(data), now
                await db.flush()
                result = OcuSkillModel.model_validate(row)
                await db.commit()
                return result
            except Exception:
                await db.rollback()
                raise


OcuSkills = OcuSkillTable()
