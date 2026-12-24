"""Explicit personal choices, keyed independently of read grants and per-package disables."""

from open_webui.internal.db import Base
from sqlalchemy import Column, Text, and_


class SkillUserInstall(Base):
    __tablename__ = 'skill_user_install'

    user_id = Column(Text, primary_key=True)
    skill_kind = Column(Text, primary_key=True)
    skill_key = Column(Text, primary_key=True)

    @classmethod
    def for_skill(cls, kind: str, key):
        """Match a single resource, including when the key is a correlated SQL column."""
        return and_(cls.skill_kind == kind, cls.skill_key == key)
