"""Add explicit skill installs and reserve each existing uploaded skill's name.

Revision ID: 38ca76f0726d
Revises: 2a539b1fba23
Create Date: 2026-12-24
"""

import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '38ca76f0726d'
down_revision: str = '2a539b1fba23'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _begin_sqlite_ddl() -> None:
    # SQLite's legacy driver waits for DML to begin, leaving preceding DDL outside Alembic's rollback.
    conn = op.get_bind()
    if conn.dialect.name == 'sqlite' and not conn.connection.driver_connection.in_transaction:
        conn.exec_driver_sql('BEGIN IMMEDIATE')


def upgrade() -> None:
    _begin_sqlite_ddl()
    op.create_table(
        'skill_user_install',
        sa.Column('user_id', sa.Text(), primary_key=True),
        sa.Column('skill_kind', sa.Text(), primary_key=True),
        sa.Column('skill_key', sa.Text(), primary_key=True),
        sa.CheckConstraint("skill_kind IN ('native', 'uploaded')", name='ck_skill_user_install_kind'),
        sa.CheckConstraint("trim(user_id) <> '' AND trim(skill_key) <> ''", name='ck_skill_user_install_key'),
    )
    # The reservation has to outlive both the uploaded package and the creator's account.
    owners = op.create_table(
        'ocu_skill_name_owner',
        sa.Column('name', sa.Text(), primary_key=True),
        sa.Column('owner_id', sa.Text(), nullable=False),
        sa.Column('generation', sa.Text(), nullable=False),
        sa.CheckConstraint("trim(name) <> '' AND trim(owner_id) <> ''", name='ck_ocu_skill_name_owner_identity'),
        sa.CheckConstraint('length(generation) = 32', name='ck_ocu_skill_generation_length'),
    )
    conn = op.get_bind()
    for batch in conn.execute(sa.text('SELECT name, created_by FROM ocu_skill')).partitions(500):
        conn.execute(
            owners.insert(),
            [{'name': name, 'owner_id': creator, 'generation': uuid.uuid4().hex} for name, creator in batch],
        )


def downgrade() -> None:
    _begin_sqlite_ddl()
    op.drop_table('ocu_skill_name_owner')
    op.drop_table('skill_user_install')
