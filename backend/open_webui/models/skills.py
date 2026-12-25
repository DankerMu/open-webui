import logging
import time
from contextlib import nullcontext
from typing import Optional
from uuid import uuid4

from open_webui.internal.db import Base, get_async_db_context
from open_webui.models.access_grants import AccessGrant, AccessGrantModel, AccessGrants
from open_webui.models.groups import Groups
from open_webui.models.skill_installs import SkillUserInstall
from open_webui.models.users import User, UserModel, UserResponse, Users
from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator
from sqlalchemy import JSON, BigInteger, Boolean, Column, String, Text, delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

log = logging.getLogger(__name__)
_CREATION_ID = '_creation_id'

####################
# Skills DB Schema
####################


class Skill(Base):
    __tablename__ = 'skill'

    id = Column(String, primary_key=True, unique=True)
    user_id = Column(String)
    name = Column(Text, unique=True)
    description = Column(Text, nullable=True)
    content = Column(Text)
    meta = Column(JSON)
    is_active = Column(Boolean, default=True)

    updated_at = Column(BigInteger)
    created_at = Column(BigInteger)


class SkillMeta(BaseModel):
    tags: Optional[list[str]] = []


class SkillModel(BaseModel):
    id: str
    user_id: str
    name: str
    description: Optional[str] = None
    content: str
    meta: SkillMeta
    is_active: bool = True
    access_grants: list[AccessGrantModel] = Field(default_factory=list)

    updated_at: int  # timestamp in epoch
    created_at: int  # timestamp in epoch

    model_config = ConfigDict(from_attributes=True)


####################
# Forms
####################


class SkillUserModel(SkillModel):
    user: Optional[UserResponse] = None


class SkillResponse(BaseModel):
    id: str
    user_id: str
    name: str
    description: Optional[str] = None
    meta: SkillMeta
    is_active: bool = True
    access_grants: list[AccessGrantModel] = Field(default_factory=list)
    updated_at: int  # timestamp in epoch
    created_at: int  # timestamp in epoch


class SkillUserResponse(SkillResponse):
    user: Optional[UserResponse] = None

    model_config = ConfigDict(extra='allow')


class SkillAccessResponse(SkillUserResponse):
    write_access: Optional[bool] = False


class SkillForm(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    content: str
    meta: SkillMeta = SkillMeta()
    is_active: bool = True
    access_grants: Optional[list[dict]] = None
    published: StrictBool = False

    @model_validator(mode='after')
    def _one_grant_intent(self) -> 'SkillForm':
        if {'published', 'access_grants'} <= self.model_fields_set:
            raise ValueError('Provide either published or access_grants')
        return self


class SkillListResponse(BaseModel):
    items: list[SkillUserResponse] = []
    total: int = 0


class SkillAccessListResponse(BaseModel):
    items: list[SkillAccessResponse] = []
    total: int = 0


class SkillsTable:
    async def lock_for_write(self, id: str, db: AsyncSession, *, for_install: bool = False) -> Skill | None:
        """Take write authority before reading the current owner and grants."""
        if for_install:
            # A choice queued before deletion must not follow the ID to a replacement.
            before = (await db.execute(select(Skill.meta).where(Skill.id == id))).first()
            if before is None:
                return None
            creation_id = (before.meta or {}).get(_CREATION_ID)
        if db.get_bind().dialect.name == 'sqlite':
            # SELECT FOR UPDATE has no effect on SQLite. Reserve the writer without changing content or timestamps.
            await db.execute(update(Skill).where(Skill.id == id).values(updated_at=Skill.updated_at))
        options = [load_only(Skill.id, Skill.meta)] if for_install else ()
        row = await db.get(Skill, id, populate_existing=True, with_for_update=True, options=options)
        if for_install and row is not None and (row.meta or {}).get(_CREATION_ID) != creation_id:
            return None
        return row

    async def apply_grants(self, skill: Skill, change: bool | list[dict] | None, db: AsyncSession) -> SkillModel:
        """Apply an authorized intent to the locked row. Read the result before releasing the lock."""
        grants = select(AccessGrant).filter_by(resource_type='skill', resource_id=skill.id)
        if isinstance(change, list):
            await AccessGrants.set_access_grants('skill', skill.id, change, db=db, commit=False)
        elif change:
            await AccessGrants.grant_access('skill', skill.id, 'user', '*', 'read', db=db, commit=False)
        elif change is False:
            await db.execute(
                delete(AccessGrant).filter_by(
                    resource_type='skill', resource_id=skill.id, principal_type='user', principal_id='*'
                )
            )
        # get_async_db_context may allocate a different connection when session sharing is disabled.
        stored = [AccessGrantModel.model_validate(row) for row in await db.scalars(grants)]
        return await self._to_skill_model(skill, access_grants=stored)

    async def _get_access_grants(self, skill_id: str, db: Optional[AsyncSession] = None) -> list[AccessGrantModel]:
        return await AccessGrants.get_grants_by_resource('skill', skill_id, db=db)

    async def _to_skill_model(
        self,
        skill: Skill,
        access_grants: Optional[list[AccessGrantModel]] = None,
        db: Optional[AsyncSession] = None,
    ) -> SkillModel:
        skill_model = SkillModel.model_validate(skill)
        skill_model.access_grants = (
            access_grants if access_grants is not None else await self._get_access_grants(skill_model.id, db=db)
        )
        return skill_model

    async def insert_new_skill(
        self,
        user_id: str,
        form_data: SkillForm,
        db: Optional[AsyncSession] = None,
    ) -> Optional[SkillModel]:
        async with get_async_db_context(db) as db:
            try:
                result = Skill(
                    **{
                        **form_data.model_dump(exclude={'access_grants', 'published'}),
                        'user_id': user_id,
                        'updated_at': int(time.time()),
                        'created_at': int(time.time()),
                    }
                )
                # SkillMeta excludes this server-only identity from client input and responses.
                result.meta[_CREATION_ID] = uuid4().hex
                db.add(result)
                # A reused ID must start without grants left by the previous resource.
                await AccessGrants.set_access_grants('skill', result.id, form_data.access_grants, db=db, commit=False)
                saved = await self.apply_grants(result, True if form_data.published else None, db)
                await db.commit()
                return saved
            except Exception as e:
                await db.rollback()
                log.exception(f'Error creating a new skill: {e}')
                return None

    async def get_skill_by_id(self, id: str, db: Optional[AsyncSession] = None) -> Optional[SkillModel]:
        try:
            async with get_async_db_context(db) as db:
                skill = await db.get(Skill, id)
                return await self._to_skill_model(skill, db=db) if skill else None
        except Exception:
            return None

    async def get_skill_by_name(self, name: str, db: Optional[AsyncSession] = None) -> Optional[SkillModel]:
        try:
            async with get_async_db_context(db) as db:
                result = await db.execute(select(Skill).filter_by(name=name))
                skill = result.scalars().first()
                return await self._to_skill_model(skill, db=db) if skill else None
        except Exception:
            return None

    async def get_skills(
        self,
        user_id: str | None = None,
        ids: list[str] | None = None,
        db: AsyncSession | None = None,
    ) -> list[SkillUserModel]:
        async with get_async_db_context(db) as db:
            stmt = select(Skill).order_by(Skill.updated_at.desc())

            if ids is not None:
                stmt = stmt.filter(Skill.id.in_(ids))

            if user_id is not None:
                user_group_ids = {group.id for group in await Groups.get_groups_by_member_id(user_id, db=db)}
                stmt = AccessGrants.has_permission_filter(
                    db=db,
                    query=stmt,
                    DocumentModel=Skill,
                    filter={'user_id': user_id, 'group_ids': user_group_ids},
                    resource_type='skill',
                    permission='read',
                )

            result = await db.execute(stmt)
            all_skills = result.scalars().all()

            user_ids = list(set(skill.user_id for skill in all_skills))
            skill_ids = [skill.id for skill in all_skills]

            users = await Users.get_users_by_user_ids(user_ids, db=db) if user_ids else []
            users_dict = {user.id: user for user in users}
            grants_map = await AccessGrants.get_grants_by_resources('skill', skill_ids, db=db)

            skills = []
            for skill in all_skills:
                user = users_dict.get(skill.user_id)
                skills.append(
                    SkillUserModel.model_validate(
                        {
                            **(
                                await self._to_skill_model(
                                    skill,
                                    access_grants=grants_map.get(skill.id, []),
                                    db=db,
                                )
                            ).model_dump(),
                            'user': user.model_dump() if user else None,
                        }
                    )
                )
            return skills

    async def search_skills(
        self,
        user_id: str,
        filter: dict = {},
        skip: int = 0,
        limit: int = 30,
        db: Optional[AsyncSession] = None,
    ) -> SkillListResponse:
        try:
            async with get_async_db_context(db) as db:
                # Join with User table for user filtering
                stmt = select(Skill, User).outerjoin(User, User.id == Skill.user_id)

                if filter:
                    query_key = filter.get('query')
                    if query_key:
                        stmt = stmt.filter(
                            or_(
                                Skill.name.ilike(f'%{query_key}%'),
                                Skill.description.ilike(f'%{query_key}%'),
                                Skill.id.ilike(f'%{query_key}%'),
                                User.name.ilike(f'%{query_key}%'),
                                User.email.ilike(f'%{query_key}%'),
                            )
                        )

                    view_option = filter.get('view_option')
                    if view_option == 'created':
                        stmt = stmt.filter(Skill.user_id == user_id)
                    elif view_option == 'shared':
                        stmt = stmt.filter(Skill.user_id != user_id)

                    # Apply access grant filtering
                    stmt = AccessGrants.has_permission_filter(
                        db=db,
                        query=stmt,
                        DocumentModel=Skill,
                        filter=filter,
                        resource_type='skill',
                        permission='read',
                    )

                order_by = filter.get('order_by')
                direction = filter.get('direction')

                if order_by == 'name':
                    if direction == 'asc':
                        stmt = stmt.order_by(Skill.name.asc())
                    else:
                        stmt = stmt.order_by(Skill.name.desc())
                elif order_by == 'created_at':
                    if direction == 'asc':
                        stmt = stmt.order_by(Skill.created_at.asc())
                    else:
                        stmt = stmt.order_by(Skill.created_at.desc())
                elif order_by == 'updated_at':
                    if direction == 'asc':
                        stmt = stmt.order_by(Skill.updated_at.asc())
                    else:
                        stmt = stmt.order_by(Skill.updated_at.desc())
                else:
                    stmt = stmt.order_by(Skill.updated_at.desc())

                # Count BEFORE pagination
                count_result = await db.execute(select(func.count()).select_from(stmt.subquery()))
                total = count_result.scalar()

                if skip:
                    stmt = stmt.offset(skip)
                if limit:
                    stmt = stmt.limit(limit)

                result = await db.execute(stmt)
                items = result.all()

                skill_ids = [skill.id for skill, _ in items]
                grants_map = await AccessGrants.get_grants_by_resources('skill', skill_ids, db=db)

                skills = []
                for skill, user in items:
                    skills.append(
                        SkillUserResponse(
                            **(
                                await self._to_skill_model(
                                    skill,
                                    access_grants=grants_map.get(skill.id, []),
                                    db=db,
                                )
                            ).model_dump(),
                            user=(UserResponse(**UserModel.model_validate(user).model_dump()) if user else None),
                        )
                    )

                return SkillListResponse(items=skills, total=total)
        except Exception as e:
            log.exception(f'Error searching skills: {e}')
            return SkillListResponse(items=[], total=0)

    async def update_skill_by_id(
        self, id: str, updated: dict, db: Optional[AsyncSession] = None, *, commit: bool = True
    ) -> Optional[SkillModel]:
        """With commit=False the caller holds the skill lock and owns the transaction."""
        async with get_async_db_context(db) if commit else nullcontext(db) as db:
            try:
                changes = updated.copy()
                intent = changes.pop('published', changes.pop('access_grants', None))
                await db.execute(update(Skill).filter_by(id=id).values(**changes, updated_at=int(time.time())))
                skill = await db.get(Skill, id, populate_existing=True)
                if skill is None:
                    raise ValueError('Skill no longer exists')
                saved = await self.apply_grants(skill, intent, db)
                if commit:
                    await db.commit()
                return saved
            except Exception as e:
                if not commit:
                    raise
                await db.rollback()
                log.exception(f'Failed to update the skill by id {id}: {e}')
                return None

    async def toggle_skill_by_id(self, id: str, db: Optional[AsyncSession] = None) -> Optional[SkillModel]:
        async with get_async_db_context(db) as db:
            try:
                result = await db.execute(select(Skill).filter_by(id=id))
                skill = result.scalars().first()
                if not skill:
                    return None

                skill.is_active = not skill.is_active
                skill.updated_at = int(time.time())
                await db.commit()

                return await self._to_skill_model(skill, db=db)
            except Exception:
                return None

    async def delete_skill_by_id(self, id: str, db: Optional[AsyncSession] = None, *, commit: bool = True) -> bool:
        """With commit=False, use the caller's locked row and transaction even without session sharing."""
        async with get_async_db_context(db) if commit else nullcontext(db) as db:
            try:
                if commit:
                    await self.lock_for_write(id, db)
                await AccessGrants.revoke_all_access('skill', id, db=db, commit=False)
                await db.execute(delete(SkillUserInstall).where(SkillUserInstall.for_skill('native', id)))
                await db.execute(delete(Skill).filter_by(id=id))
                if commit:
                    await db.commit()
                return True
            except Exception:
                if not commit:
                    raise
                await db.rollback()
                log.exception('Failed to delete skill %s', id)
                return False


Skills = SkillsTable()
