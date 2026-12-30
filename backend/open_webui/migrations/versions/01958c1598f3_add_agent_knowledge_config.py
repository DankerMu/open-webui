"""Store personal knowledge selections per agent.

Revision ID: 01958c1598f3
Revises: 38ca76f0726d
Create Date: 2026-12-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '01958c1598f3'
down_revision: str = '38ca76f0726d'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = 'agent_knowledge_config'
_INDEX = 'ix_agent_knowledge_config_agent_id'


def _begin_ddl() -> None:
    # Reuse the parent revision's SQLite transaction guard so DDL rolls back with alembic_version.
    context = op.get_context()
    if not context.as_sql and context.dialect.name == 'sqlite':
        context.script.get_revision(down_revision).module._begin_sqlite_ddl()


def upgrade() -> None:
    _begin_ddl()
    op.create_table(
        _TABLE,
        sa.Column('user_id', sa.Text(), primary_key=True),
        sa.Column('agent_id', sa.Text(), primary_key=True),
        sa.Column('knowledge', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.BigInteger(), nullable=False),
    )
    op.create_index(_INDEX, _TABLE, ['agent_id'])


def downgrade() -> None:
    _begin_ddl()
    op.drop_index(_INDEX, table_name=_TABLE)
    op.drop_table(_TABLE)
