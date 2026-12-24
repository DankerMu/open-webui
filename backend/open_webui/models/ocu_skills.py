"""Administrator-uploaded OCU skills: ZIP bytes in the DB, per-user disables."""

from __future__ import annotations

import hashlib
import time
import uuid

from open_webui.internal.db import Base, get_async_db_context
from open_webui.models.access_grants import AccessGrant, AccessGrants
from open_webui.models.users import User
from pydantic import BaseModel, ConfigDict
from sqlalchemy import BigInteger, Column, LargeBinary, Text, delete, insert, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import deferred, undefer

OCU_SKILL_RESOURCE_TYPE = 'ocu_skill'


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


class OcuSkillNameOwner(Base):
    __tablename__ = 'ocu_skill_name_owner'

    name = Column(Text, primary_key=True)
    owner_id = Column(Text, nullable=False)
    generation = Column(Text, nullable=False)


class SkillNameConflict(Exception):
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
    await db.execute(
        text("DELETE FROM skill_user_install WHERE skill_kind = 'uploaded' AND skill_key = :name"), {'name': name}
    )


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


class OcuSkillTable:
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
        columns = (OcuSkill.name, OcuSkill.description, OcuSkill.display_name, OcuSkill.zip_sha256)
        owned = (OcuSkill.created_by == user_id).label('owned')
        query = select(*columns, owned).order_by(OcuSkill.name)
        if names is not None:
            query = query.where(OcuSkill.name.in_(names))
        async with get_async_db_context(db) as db:
            rows = (await db.execute(query)).all()
            if not bypass:
                granted = await AccessGrants.get_accessible_resource_ids(
                    user_id, OCU_SKILL_RESOURCE_TYPE, [row.name for row in rows if not row.owned], 'read', db=db
                )
                rows = [row for row in rows if row.owned or row.name in granted]
            disable = OcuSkillUserDisable
            readable = [row.name for row in rows]
            query = select(disable.skill_name).where(disable.user_id == user_id, disable.skill_name.in_(readable))
            disabled = set(await db.scalars(query))
            return [OcuSkillReadableModel(**row._mapping, enabled=row.name not in disabled) for row in rows]

    async def set_enabled(self, user_id: str, name: str, enabled: bool, db: AsyncSession | None = None) -> None:
        """Delete (enable) or insert (disable) the user's disable row; both are idempotent.

        The disable INSERTs without reading first, so a concurrent double toggle is safe on any database.
        """
        async with get_async_db_context(db) as db:
            if enabled:
                disable = OcuSkillUserDisable
                await db.execute(delete(disable).where(disable.user_id == user_id, disable.skill_name == name))
                await db.commit()
                return
            try:
                await db.execute(insert(OcuSkillUserDisable).values(user_id=user_id, skill_name=name))
                await db.commit()
            except IntegrityError:
                # Only the (user_id, skill_name) primary key can conflict: the row is already there.
                await db.rollback()

    async def get_all(self, db: AsyncSession | None = None) -> list[OcuSkillModel]:
        async with get_async_db_context(db) as db:
            result = await db.execute(select(OcuSkill).order_by(OcuSkill.name))
            return [OcuSkillModel.model_validate(row) for row in result.scalars().all()]

    async def delete_with_grants_and_disables(
        self, name: str, *, actor: str, is_admin: bool, can_manage: bool = False, db: AsyncSession | None = None
    ) -> bool:
        """Serialize with uploads and never let an old delete follow a name across generations."""
        async with get_async_db_context(db) as db:
            try:
                owner, reserved, row = await _lock_upload_name(db, name, actor)
                if not is_admin and not (row and row.created_by == actor and can_manage):
                    if row and (
                        row.created_by == actor
                        or await AccessGrants.has_access(actor, OCU_SKILL_RESOURCE_TYPE, name, db=db)
                    ):
                        raise SkillManagementDenied(name)
                    await db.rollback()
                    return False

                if row is not None:
                    await db.delete(row)
                elif not reserved:
                    # An administrator can purge orphaned state without reserving an unknown name.
                    await db.delete(owner)
                await _purge_package_state(db, name)
                await db.commit()
                return row is not None
            except SkillNameConflict:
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
