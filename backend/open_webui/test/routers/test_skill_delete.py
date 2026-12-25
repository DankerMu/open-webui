"""A native delete cleans up its own resource and every addition, or nothing (#1288)."""

import asyncio

import pytest
from open_webui.test.ocu_harness import _installed
from open_webui.test.routers import test_ocu_skill_delete, test_skill_publication
from open_webui.test.routers.test_models_access_update import _read
from open_webui.test.routers.test_ocu_skill_delete import _choices, _hold_first_write, _snapshot
from open_webui.test.routers.test_ocu_skills import INVOICE, USER_U, _grants
from open_webui.test.routers.test_skill_content_publication import _submit
from open_webui.test.routers.test_skill_management import _stored, _subject, _write
from open_webui.test.routers.test_skill_publication import _set
from sqlalchemy import event, text
from sqlalchemy.exc import OperationalError

made = test_skill_publication.made
denied = test_skill_publication.denied
permissions = test_skill_publication.permissions
published = test_skill_publication.published
sharing = test_skill_publication.sharing
package = test_ocu_skill_delete.package
user_matrix = test_ocu_skill_delete.user_matrix


@pytest.fixture
def same_key(made, package, user_matrix, published):
    """The package fixture seeds both native and uploaded additions for two readers."""
    from open_webui.models.ocu_skills import OcuSkills

    asyncio.run(OcuSkills.upsert(name=INVOICE, description='script', data=b'PK', created_by=package.id))
    writer = user_matrix['M']
    grants = [_read(writer.id), {**_read(writer.id), 'permission': 'write'}]
    assert _submit(user_matrix['X'], INVOICE, True, {'access_grants': grants}).status_code == 200
    made['skills'].append(INVOICE)
    assert len(_choices()) == 4 and len(_grants('skill', INVOICE)) == 2
    published.clear()
    return writer


def _remove(caller):
    return _write(caller, INVOICE, 'delete', None)


@pytest.mark.usefixtures('sharing')
def test_deletion_and_id_reuse_leave_no_native_choices_and_keep_other_resources(
    same_key, made, package, published, user_matrix
):
    from open_webui.internal.db import engine

    _, other = _subject(made, 'writer')
    untouched = _stored(other)
    reservation, state, _, row = _snapshot()
    assert reservation.owner_id == package.id and row.display_name == '发票'
    with _installed(same_key.id, other, 'native'):
        response = _remove(same_key)
        assert response.status_code == 200 and response.json() is True
        assert _stored(INVOICE) is None and _grants('skill', INVOICE) == []
        remaining = {(package.id, 'uploaded'), (USER_U, 'uploaded')}
        assert _snapshot() == (reservation, state, remaining, row)
        assert _remove(same_key).status_code == 404
        assert published == [('skill.deleted', INVOICE, INVOICE)]
        assert _submit(user_matrix['A'], INVOICE, True, {}).status_code == 200
        assert _stored(INVOICE).user_id == user_matrix['A'].id and not _grants('skill', INVOICE)
        assert _snapshot() == (reservation, state, remaining, row)
        assert _stored(other) == untouched
        with engine.connect() as conn:
            assert (
                conn.scalar(
                    text("SELECT user_id FROM skill_user_install WHERE skill_kind='native' AND skill_key=:key"),
                    {'key': other},
                )
                == same_key.id
            )


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('failure', ['cleanup', 'commit'])
@pytest.mark.parametrize('direct', [True, False], ids=['model', 'api'])
def test_delete_failure_preserves_the_skill_grants_and_choices_and_emits_no_event(same_key, published, failure, direct):
    from open_webui.internal.db import async_engine, get_async_db
    from open_webui.models.skills import Skills

    before = _stored(INVOICE), _snapshot()
    connections = set()

    async def delete_directly():
        async with get_async_db() as db:
            assert await Skills.delete_skill_by_id(INVOICE, db=db) is False
            assert not db.in_transaction()

    def observe(conn, _cursor, statement, *_args):
        if statement.startswith('DELETE FROM skill WHERE'):
            connections.add(conn)
            if failure == 'cleanup':
                raise OperationalError('delete', {}, RuntimeError('injected cleanup error'))

    def fail_commit(conn):
        if conn in connections:
            raise OperationalError('commit', {}, RuntimeError('injected commit error'))

    engine = async_engine.sync_engine
    event.listen(engine, 'after_cursor_execute', observe)
    event.listen(engine, 'commit', fail_commit)
    try:
        if direct:
            asyncio.run(delete_directly())
        else:
            response = _remove(same_key)
    finally:
        event.remove(engine, 'commit', fail_commit)
        event.remove(engine, 'after_cursor_execute', observe)
    assert connections and not published
    assert (_stored(INVOICE), _snapshot()) == before
    if not direct:
        assert response.status_code == 400 and response.json()['detail']
    assert _remove(same_key).status_code == 200


@pytest.mark.usefixtures('sharing')
@pytest.mark.parametrize('change', ['revoke-write', 'revoke-management', 'already-deleted'])
def test_waiting_delete_rechecks_the_locked_row(same_key, user_matrix, denied, published, change):
    admin = user_matrix['X']
    with _hold_first_write(_remove, same_key) as delayed:
        if change == 'already-deleted':
            assert _remove(admin).status_code == 200
        elif change == 'revoke-write':
            assert _set(admin, INVOICE, {'access_grants': [_read(same_key.id)]}).status_code == 200
        else:
            denied['workspace', 'skills'] = False
        before = _stored(INVOICE), _snapshot()
        published.clear()
    assert delayed.result().status_code == (404 if change == 'already-deleted' else 401)
    assert not published and (_stored(INVOICE), _snapshot()) == before
