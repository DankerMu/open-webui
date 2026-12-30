"""Exercise personal agent selections through the real SQLite Alembic chain (#1440)."""

import sqlite3

import pytest
import sqlalchemy as sa
from alembic import command
from open_webui.test.models import test_skill_install_migration
from open_webui.test.models.test_skill_install_migration import _deny_sqlite

parent_database = test_skill_install_migration.parent_database

_PARENT = '38ca76f0726d'
_REVISION = '01958c1598f3'
_TABLE = 'agent_knowledge_config'
_INDEX = 'ix_agent_knowledge_config_agent_id'
_CHOICES = [{'type': 'note', 'id': 'z'}, {'type': 'collection', 'id': 'a'}, {'type': 'file', 'id': 'a'}]


@pytest.fixture
def existing_database(parent_database):
    config, engine = parent_database
    command.upgrade(config, _PARENT)
    with engine.begin() as conn:
        conn.exec_driver_sql(
            """INSERT INTO user (id, name, email, role, created_at, updated_at)
            VALUES ('alice', '甲', 'alice@example.org', 'user', 10, 11),
                   ('bob', '乙', 'bob@example.org', 'user', 12, 13)"""
        )
        conn.exec_driver_sql(
            """INSERT INTO model (id, user_id, base_model_id, name, params, meta, created_at, updated_at)
            VALUES ('team/a b', 'alice', 'base', '助手', '{}', '{"knowledgeMode":"user"}', 14, 15),
                   ('second', 'alice', 'base', '助理', '{}', '{}', 16, 17)"""
        )
        conn.exec_driver_sql(
            """INSERT INTO access_grant
            (id, resource_type, resource_id, principal_type, principal_id, permission, created_at)
            VALUES ('shared', 'model', 'team/a b', 'user', 'bob', 'read', 18)"""
        )
    assert _TABLE not in sa.inspect(engine).get_table_names()
    assert _version(engine) == _PARENT
    return config, engine


def _version(engine):
    with engine.connect() as conn:
        return conn.exec_driver_sql('SELECT version_num FROM alembic_version').scalar_one()


def _business_rows(engine):
    with engine.connect() as conn:
        return {
            table: conn.exec_driver_sql(f'SELECT * FROM {table} ORDER BY id').all()
            for table in ('user', 'model', 'access_grant')
        }


def _check_schema(engine):
    assert _version(engine) == _REVISION
    schema = sa.inspect(engine)
    columns = schema.get_columns(_TABLE)
    assert {col['name']: str(col['type']) for col in columns} == {
        'user_id': 'TEXT',
        'agent_id': 'TEXT',
        'knowledge': 'JSON',
        'updated_at': 'BIGINT',
    }
    assert all(not col['nullable'] for col in columns)
    assert schema.get_pk_constraint(_TABLE)['constrained_columns'] == ['user_id', 'agent_id']
    assert not schema.get_foreign_keys(_TABLE)
    (index,) = schema.get_indexes(_TABLE)
    assert index['column_names'] == ['agent_id'] and not index['unique']
    return sa.Table(_TABLE, sa.MetaData(), autoload_with=engine)


def test_round_trip_preserves_users_agents_and_grants_but_discards_choices(existing_database):
    config, engine = existing_database
    tables = set(sa.inspect(engine).get_table_names())
    original = _business_rows(engine)

    def upgrade_into_empty_table():
        command.upgrade(config, _REVISION)
        assert set(sa.inspect(engine).get_table_names()) == tables | {_TABLE}
        assert _business_rows(engine) == original
        selections = _check_schema(engine)
        with engine.connect() as conn:
            assert conn.execute(selections.select()).all() == []
        return selections

    selections = upgrade_into_empty_table()
    with engine.begin() as conn:
        conn.execute(selections.insert().values(user_id='alice', agent_id='second', knowledge=[], updated_at=20))
    command.downgrade(config, _PARENT)
    assert _version(engine) == _PARENT
    assert set(sa.inspect(engine).get_table_names()) == tables
    assert _business_rows(engine) == original
    upgrade_into_empty_table()


def test_selections_preserve_order_time_and_independent_keys(existing_database):
    config, engine = existing_database
    command.upgrade(config, _REVISION)
    selections = _check_schema(engine)
    first = dict(user_id='alice', agent_id='team/a b', knowledge=_CHOICES, updated_at=2_200_000_000)
    with engine.begin() as conn:
        conn.execute(
            selections.insert(),
            [
                first,
                dict(user_id='bob', agent_id='team/a b', knowledge=_CHOICES[:1], updated_at=21),
                dict(user_id='alice', agent_id='second', knowledge=[], updated_at=22),
            ],
        )
        with pytest.raises(sa.exc.IntegrityError, match='UNIQUE constraint failed'):
            conn.execute(selections.insert(), {**first, 'knowledge': [], 'updated_at': 23})
        for column in first:
            invalid = {**first, 'agent_id': 'unused', column: sa.null()}
            with pytest.raises(sa.exc.IntegrityError, match=f'NOT NULL constraint failed: {_TABLE}.{column}'):
                conn.execute(selections.insert().values(**invalid))
    with engine.connect() as conn:
        by_agent = selections.select().where(selections.c.agent_id == 'team/a b').order_by(selections.c.user_id)
        assert conn.execute(by_agent).all() == [
            ('alice', 'team/a b', _CHOICES, 2_200_000_000),
            ('bob', 'team/a b', _CHOICES[:1], 21),
        ]
        assert conn.execute(selections.select().where(selections.c.agent_id == 'second')).one() == (
            'alice',
            'second',
            [],
            22,
        )


def test_interrupted_schema_changes_keep_version_and_rows_retryable(existing_database):
    config, engine = existing_database
    tables = set(sa.inspect(engine).get_table_names())
    original = _business_rows(engine)
    with _deny_sqlite(sqlite3.SQLITE_CREATE_INDEX, _INDEX, _TABLE), pytest.raises(sa.exc.DatabaseError):
        command.upgrade(config, _REVISION)
    assert _version(engine) == _PARENT
    assert set(sa.inspect(engine).get_table_names()) == tables
    assert _business_rows(engine) == original

    command.upgrade(config, _REVISION)
    selections = _check_schema(engine)
    with engine.begin() as conn:
        conn.execute(
            selections.insert().values(user_id='alice', agent_id='team/a b', knowledge=_CHOICES, updated_at=21)
        )
    # Fail after DROP TABLE so both the structure and stored selection must roll back with the version.
    with _deny_sqlite(sqlite3.SQLITE_UPDATE, 'alembic_version', 'version_num'), pytest.raises(sa.exc.DatabaseError):
        command.downgrade(config, _PARENT)
    _check_schema(engine)
    with engine.connect() as conn:
        assert conn.execute(selections.select()).one() == ('alice', 'team/a b', _CHOICES, 21)
    assert _business_rows(engine) == original

    command.downgrade(config, _PARENT)
    assert _version(engine) == _PARENT
    assert set(sa.inspect(engine).get_table_names()) == tables
    assert _business_rows(engine) == original
