"""Personal knowledge selections keyed by user and agent, independent of grants."""

from open_webui.internal.db import Base
from sqlalchemy import JSON, BigInteger, Column, Text, delete
from sqlalchemy.ext.asyncio import AsyncSession


class AgentKnowledgeConfig(Base):
    __tablename__ = 'agent_knowledge_config'

    user_id = Column(Text, primary_key=True)
    agent_id = Column(Text, primary_key=True, index=True)
    knowledge = Column(JSON, nullable=False)
    updated_at = Column(BigInteger, nullable=False)


async def clear_agent_choices(db: AsyncSession, agent_id: str) -> None:
    """The model writer holds the identity lock and owns the transaction."""
    await db.execute(delete(AgentKnowledgeConfig).filter_by(agent_id=agent_id))
