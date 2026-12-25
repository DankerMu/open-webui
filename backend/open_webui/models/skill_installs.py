"""Explicit personal choices, keyed independently of read grants and per-package disables."""

from open_webui.internal.db import Base
from open_webui.models.access_grants import AccessGrant
from open_webui.models.users import User
from sqlalchemy import Column, Text, and_, func, or_, select


class SkillUserInstall(Base):
    __tablename__ = 'skill_user_install'

    user_id = Column(Text, primary_key=True)
    skill_kind = Column(Text, primary_key=True)
    skill_key = Column(Text, primary_key=True)

    @classmethod
    def for_skill(cls, kind: str, key):
        """Match a single resource, including when the key is a correlated SQL column."""
        return and_(cls.skill_kind == kind, cls.skill_key == key)


def public_grants(model, key):
    return and_(
        AccessGrant.resource_type == model.__tablename__,
        AccessGrant.resource_id == key,
        AccessGrant.principal_type == 'user',
        AccessGrant.principal_id == '*',
    )


def public_read_grant(model, key):
    return select(AccessGrant.id).where(public_grants(model, key), AccessGrant.permission == 'read').exists()


def skill_state(model, kind: str, user_id: str, active):
    """SQL expressions shared by the center, personal switches and registry. Read authority is separate."""
    owned = func.coalesce(model.user_id == user_id, False)
    added = (
        select(SkillUserInstall.user_id)
        .where(SkillUserInstall.user_id == user_id, SkillUserInstall.for_skill(kind, model.id))
        .exists()
    )
    public = public_read_grant(model, model.id)
    admin_owner = select(User.id).where(User.id == model.user_id, User.role == 'admin').correlate(model).exists()
    default = or_(owned, and_(admin_owner, public))
    return dict(
        owned=owned, added=added, published=public, default_enabled=default, enabled=and_(or_(default, added), active)
    )
