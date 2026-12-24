"""Exercise the real Alembic chain with existing skills and permissions (#1283)."""

import hashlib
import os
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from open_webui.test.ocu_harness import skill_zip

_PARENT = '2a539b1fba23'
_REVISION = '38ca76f0726d'
_NEW_TABLES = {'skill_user_install', 'ocu_skill_name_owner'}


@pytest.fixture
def parent_database(monkeypatch):
    from open_webui import env
    from open_webui.internal import db  # Bind application engines to the harness before redirecting Alembic.

    assert db.DATABASE_URL == env.DATABASE_URL
    config = Config()
    config.set_main_option('script_location', str(Path(__file__).resolve().parents[2] / 'migrations'))
    with TemporaryDirectory(dir=os.environ['DATA_DIR']) as directory:
        url = f'sqlite:///{directory}/migration.db'
        monkeypatch.setattr(env, 'DATABASE_URL', url)
        command.upgrade(config, _PARENT)
        engine = sa.create_engine(url)
        try:
            with engine.begin() as conn:
                _seed_existing_skills(conn)
            yield config, engine
        finally:
            engine.dispose()


def _seed_existing_skills(conn):
    conn.exec_driver_sql(
        """INSERT INTO skill (id, user_id, name, content, is_active, updated_at, created_at)
        VALUES ('alpha', 'alice', 'Native', 'original instructions', 1, 12, 10)"""
    )
    for name, creator, label in [('alpha', 'alice', '发票'), ('beta', 'bob', None)]:
        data = skill_zip([(f'{name}/SKILL.md', f'---\nname: {name}\ndescription: Build reports\n---\n')])
        conn.exec_driver_sql(
            """INSERT INTO ocu_skill
            (name, description, zip_sha256, size, data, created_by, created_at, updated_at, display_name)
            VALUES (?, 'Build reports', ?, ?, ?, ?, 10, 13, ?)""",
            (name, hashlib.sha256(data).hexdigest(), len(data), data, creator, label),
        )
    conn.exec_driver_sql(
        """INSERT INTO access_grant
        (id, resource_type, resource_id, principal_type, principal_id, permission, created_at) VALUES
        ('1', 'skill', 'alpha', 'user', 'bob', 'write', 12),
        ('2', 'ocu_skill', 'alpha', 'user', '*', 'read', 13),
        ('3', 'ocu_skill', 'beta', 'user', 'alice', 'read', 14)"""
    )
    conn.exec_driver_sql("INSERT INTO ocu_skill_user_disable (user_id, skill_name) VALUES ('alice', 'beta')")


def _original_rows(engine):
    with engine.connect() as conn:
        return {
            table: conn.exec_driver_sql(f'SELECT * FROM {table} ORDER BY 1, 2').all()
            for table in ('skill', 'ocu_skill', 'access_grant', 'ocu_skill_user_disable')
        }


@contextmanager
def _deny_sqlite(action, table, column=None):
    # Alembic creates a fresh engine on every call. Deny the actual SQLite operation, independent of SQL spelling.
    def authorize(code, target, field, _schema, _trigger):
        if code == action and target == table and (column is None or field == column):
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    def install(dbapi, _record):
        dbapi.set_authorizer(authorize)

    sa.event.listen(sa.Engine, 'connect', install)
    try:
        yield
    finally:
        sa.event.remove(sa.Engine, 'connect', install)


def _check_backfill(engine):
    with engine.connect() as conn:
        assert not conn.exec_driver_sql('SELECT * FROM skill_user_install').all()
        rows = conn.exec_driver_sql('SELECT name, owner_id, generation FROM ocu_skill_name_owner').all()
    assert {row.name: row.owner_id for row in rows} == {'alpha': 'alice', 'beta': 'bob'}
    generations = {row.generation for row in rows}
    assert len(generations) == 2
    for value in generations:
        parsed = uuid.UUID(value)
        assert parsed.version == 4 and parsed.hex == value
    return generations


def test_upgrade_downgrade_and_reupgrade_preserve_existing_skills(parent_database):
    config, engine = parent_database
    original = _original_rows(engine)
    tables = set(sa.inspect(engine).get_table_names())
    assert tables.isdisjoint(_NEW_TABLES)
    with _deny_sqlite(sqlite3.SQLITE_READ, 'ocu_skill', 'data'):
        command.upgrade(config, _REVISION)
    assert set(sa.inspect(engine).get_table_names()) == tables | _NEW_TABLES
    assert _original_rows(engine) == original
    first = _check_backfill(engine)
    with engine.begin() as conn:
        conn.exec_driver_sql("INSERT INTO skill_user_install VALUES ('bob', 'uploaded', 'alpha')")
    command.downgrade(config, _PARENT)
    assert set(sa.inspect(engine).get_table_names()) == tables
    assert _original_rows(engine) == original
    command.upgrade(config, _REVISION)
    assert _original_rows(engine) == original
    assert first.isdisjoint(_check_backfill(engine))


def test_install_and_reservation_keys_are_independent_and_constrained(parent_database):
    config, engine = parent_database
    command.upgrade(config, _REVISION)
    schema = sa.inspect(engine)
    install_key = schema.get_pk_constraint('skill_user_install')['constrained_columns']
    assert install_key == ['user_id', 'skill_kind', 'skill_key']
    assert schema.get_pk_constraint('ocu_skill_name_owner')['constrained_columns'] == ['name']
    assert not schema.get_foreign_keys('ocu_skill_name_owner')
    install = 'INSERT INTO skill_user_install (user_id, skill_kind, skill_key) VALUES (?, ?, ?)'
    reserve = 'INSERT INTO ocu_skill_name_owner (name, owner_id, generation) VALUES (?, ?, ?)'
    generation = uuid.uuid4().hex
    with engine.begin() as conn:
        conn.exec_driver_sql(
            install,
            [('alice', 'native', 'alpha'), ('alice', 'uploaded', 'alpha'), ('bob', 'uploaded', 'alpha')],
        )
        for values in [
            ('alice', 'native', 'alpha'),
            ('bob', 'unknown', 'beta'),
            (None, 'native', 'beta'),
            ('bob', None, 'beta'),
            ('bob', 'native', None),
            ('', 'native', 'beta'),
            ('bob', 'native', ''),
        ]:
            with pytest.raises(sa.exc.IntegrityError):
                conn.exec_driver_sql(install, values)
        for values in [
            ('alpha', 'bob', generation),
            (None, 'bob', generation),
            ('', 'bob', generation),
            ('gamma', None, generation),
            ('gamma', 'bob', None),
        ]:
            with pytest.raises(sa.exc.IntegrityError):
                conn.exec_driver_sql(reserve, values)


def test_failed_backfill_and_downgrade_leave_the_previous_revision_retryable(parent_database):
    config, engine = parent_database
    original = _original_rows(engine)
    with _deny_sqlite(sqlite3.SQLITE_INSERT, 'ocu_skill_name_owner'), pytest.raises(sa.exc.DatabaseError):
        command.upgrade(config, _REVISION)
    assert set(sa.inspect(engine).get_table_names()).isdisjoint(_NEW_TABLES)
    assert _original_rows(engine) == original
    command.upgrade(config, _REVISION)
    first = _check_backfill(engine)
    with _deny_sqlite(sqlite3.SQLITE_DROP_TABLE, 'skill_user_install'), pytest.raises(sa.exc.DatabaseError):
        command.downgrade(config, _PARENT)
    assert _check_backfill(engine) == first
    command.downgrade(config, _PARENT)
    assert set(sa.inspect(engine).get_table_names()).isdisjoint(_NEW_TABLES)
    assert _original_rows(engine) == original
