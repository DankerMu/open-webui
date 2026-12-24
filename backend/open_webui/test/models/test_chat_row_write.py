"""Writes of one chat row keep each other's changes; writes of two chats do not wait (#1269)."""

from __future__ import annotations

import asyncio
import gc
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from open_webui.models import chat_row_write
from open_webui.models.chat_row_write import chat_row_for_update, serialized_by_chat
from open_webui.test.ocu_harness import _delete_chat, _delete_user, _insert_chat, _insert_user

# Long enough for an unordered second write to commit on the harness database; a pass waits it once per case.
HELD_WAIT = 0.5
# Bound for a wait that must end (a read, another chat's write); a pass returns as soon as it ends.
FREE_WAIT = 10

PARAMS = {'tool_approval_mode': 'full'}
STATUS = {'action': 'row-write', 'done': True}
FILE = {'type': 'file', 'id': 'row-write-file'}


def _history() -> dict:
    user = {'id': 'u1', 'parentId': None, 'childrenIds': ['a1'], 'role': 'user', 'content': 'hi'}
    reply = {'id': 'a1', 'parentId': 'u1', 'childrenIds': [], 'role': 'assistant', 'content': '', 'done': False}
    return {'messages': {'u1': user, 'a1': reply}, 'currentId': 'a1'}


def _reply(chat: dict) -> dict:
    return chat['history']['messages']['a1']


class _Hold:
    """Hold the first session entered after construction in its commit, after its read, until released."""

    def __init__(self, monkeypatch):
        from open_webui.models import chats as module

        self.read_done = asyncio.Event()
        self.release = asyncio.Event()
        self._taken = False
        original = module.get_async_db_context

        @asynccontextmanager
        async def held_context(db=None):
            async with original(db) as session:
                if not self._taken:
                    self._taken = True
                    commit = session.commit

                    async def held_commit():
                        self.read_done.set()
                        await self.release.wait()
                        await commit()

                    session.commit = held_commit
                yield session

        monkeypatch.setattr(module, 'get_async_db_context', held_context)


async def _race(monkeypatch, held, second, wait: float) -> tuple[bool, list]:
    """Run `held` up to its commit, start `second`, wait at most `wait` for it, then release `held`."""
    hold = _Hold(monkeypatch)
    first = asyncio.create_task(held())
    await asyncio.wait_for(hold.read_done.wait(), FREE_WAIT)
    other = asyncio.create_task(second())
    done, _ = await asyncio.wait([other], timeout=wait)
    hold.release.set()
    results = await asyncio.gather(first, other)
    return bool(done), results


async def _with_chats(prefix: str, count: int, scenario):
    from open_webui.models.chats import Chats

    user = await _insert_user(role='user', prefix=prefix)
    chat_ids: list[str] = []
    try:
        for _ in range(count):
            chat_ids.append((await _insert_chat(user.id)).id)
            await Chats.update_chat_by_id(chat_ids[-1], {'history': _history()})
        return await scenario(*chat_ids)
    finally:
        for chat_id in chat_ids:
            await _delete_chat(chat_id)
        await _delete_user(user.id)


async def _stored(chat_id: str) -> dict:
    from open_webui.models.chats import Chats

    return (await Chats.get_chat_by_id(chat_id)).chat


def _update_params(chat_id: str):
    from open_webui.models.chats import Chats

    return lambda: Chats.update_chat_by_id(chat_id, {'params': dict(PARAMS)})


def _save_reply(chat_id: str):
    from open_webui.models.chats import Chats

    return lambda: Chats.upsert_message_to_chat_by_id_and_message_id(
        chat_id, 'a1', {'content': 'the reply text', 'done': True}
    )


def test_w1_reply_saved_while_a_params_update_is_held_keeps_both(monkeypatch):
    async def scenario(chat_id):
        _, results = await _race(monkeypatch, _update_params(chat_id), _save_reply(chat_id), HELD_WAIT)
        return results, await _stored(chat_id)

    results, chat = asyncio.run(_with_chats('row-write-w1', 1, scenario))
    assert None not in results
    assert (_reply(chat)['content'], _reply(chat)['done'], chat.get('params')) == ('the reply text', True, PARAMS)


def test_w2_params_updated_while_a_reply_save_is_held_keeps_both(monkeypatch):
    async def scenario(chat_id):
        _, results = await _race(monkeypatch, _save_reply(chat_id), _update_params(chat_id), HELD_WAIT)
        return results, await _stored(chat_id)

    results, chat = asyncio.run(_with_chats('row-write-w2', 1, scenario))
    assert None not in results
    assert (_reply(chat)['content'], _reply(chat)['done'], chat.get('params')) == ('the reply text', True, PARAMS)


# Each second write: how it is called and how its change reads back from the stored chat.
SECOND_WRITES = {
    'update_chat_by_id': (
        lambda chats, chat_id: chats.update_chat_by_id(chat_id, {'models': ['row-write']}),
        lambda chat: chat.get('models') == ['row-write'],
    ),
    'update_chat_title_by_id': (
        lambda chats, chat_id: chats.update_chat_title_by_id(chat_id, 'renamed'),
        lambda chat: chat.get('title') == 'renamed',
    ),
    'upsert_message_to_chat_by_id_and_message_id': (
        lambda chats, chat_id: chats.upsert_message_to_chat_by_id_and_message_id(
            chat_id, 'a1', {'content': 'the reply text', 'done': True}
        ),
        lambda chat: _reply(chat)['content'] == 'the reply text',
    ),
    'delete_message_from_chat_by_id_and_message_id': (
        lambda chats, chat_id: chats.delete_message_from_chat_by_id_and_message_id(chat_id, 'a1'),
        lambda chat: 'a1' not in chat['history']['messages'],
    ),
    'add_message_status_to_chat_by_id_and_message_id': (
        lambda chats, chat_id: chats.add_message_status_to_chat_by_id_and_message_id(chat_id, 'a1', dict(STATUS)),
        lambda chat: _reply(chat).get('statusHistory') == [STATUS],
    ),
    'add_message_files_by_id_and_message_id': (
        lambda chats, chat_id: chats.add_message_files_by_id_and_message_id(chat_id, 'a1', [dict(FILE)]),
        lambda chat: _reply(chat).get('files') == [FILE],
    ),
}


@pytest.mark.parametrize('name', list(SECOND_WRITES))
def test_w3_each_write_waits_for_a_held_params_update_and_keeps_both(monkeypatch, name):
    from open_webui.models.chats import Chats

    call, kept = SECOND_WRITES[name]

    async def scenario(chat_id):
        finished, results = await _race(monkeypatch, _update_params(chat_id), lambda: call(Chats, chat_id), HELD_WAIT)
        return finished, results, await _stored(chat_id)

    finished, results, chat = asyncio.run(_with_chats(f'row-write-w3-{name}', 1, scenario))
    assert None not in results
    outcome = {'finished_while_held': finished, 'params_kept': chat.get('params') == PARAMS, 'change_kept': kept(chat)}
    assert outcome == {'finished_while_held': False, 'params_kept': True, 'change_kept': True}


def test_w4_a_write_of_another_chat_does_not_wait(monkeypatch):
    async def scenario(held_id, free_id):
        finished, results = await _race(monkeypatch, _update_params(held_id), _save_reply(free_id), FREE_WAIT)
        return finished, results, await _stored(held_id), await _stored(free_id)

    finished, results, held, free = asyncio.run(_with_chats('row-write-w4', 2, scenario))
    assert finished
    assert None not in results
    assert (held.get('params'), _reply(free)['content']) == (PARAMS, 'the reply text')


class _Store:
    """A small class whose serialized method records whether its own lock is registered during each call."""

    def __init__(self):
        self.registered: list[bool] = []

    @serialized_by_chat
    async def write(self, id, *, entered=None, release=None, fail=False):
        self.registered.append(id in chat_row_write._locks)
        if entered is not None:
            entered.set()
            await release.wait()
        if fail:
            raise ValueError(id)
        return id


def test_w5_a_raising_write_releases_its_lock_and_the_registry_empties():
    store = _Store()
    seen: list = []

    async def scenario():
        entered, release = asyncio.Event(), asyncio.Event()
        failing = asyncio.create_task(store.write('row-write-w5', entered=entered, release=release, fail=True))
        await asyncio.wait_for(entered.wait(), FREE_WAIT)
        waiting = asyncio.create_task(store.write(id='row-write-w5'))
        done, _ = await asyncio.wait([waiting], timeout=HELD_WAIT)
        seen.append(bool(done))
        release.set()
        seen.append(await asyncio.wait_for(waiting, FREE_WAIT))
        await failing

    with pytest.raises(ValueError):
        asyncio.run(scenario())
    # The exception's traceback held the wrapper's frame and with it the lock. asyncio.run leaves the
    # traceback in a cycle with the finished task, so the cycle collector frees them, as it would in the server.
    # The registry is process-wide: only this test's id is checked, another test may leave its own until collected.
    gc.collect()
    assert 'row-write-w5' not in chat_row_write._locks
    assert seen == [False, 'row-write-w5']
    assert store.registered == [True, True]
    assert _Store.write.__name__ == 'write'


@pytest.mark.parametrize('first_cancelled', ['waiter', 'holder'])
def test_w7_a_cancelled_write_releases_its_lock(first_cancelled):
    store = _Store()
    chat_id = f'row-write-w7-{first_cancelled}'

    async def scenario():
        entered, release = asyncio.Event(), asyncio.Event()
        holder = asyncio.create_task(store.write(chat_id, entered=entered, release=release))
        await asyncio.wait_for(entered.wait(), FREE_WAIT)
        # Kept so a lock left acquired stays in the registry and blocks the next call instead of being dropped.
        lock = chat_row_write._locks[chat_id]
        waiter = asyncio.create_task(store.write(chat_id))
        done, _ = await asyncio.wait([waiter], timeout=HELD_WAIT)
        outcome = {'waiter_finished_while_held': bool(done)}
        if first_cancelled == 'waiter':
            waiter.cancel()
            holder.cancel()
            ended = await asyncio.gather(holder, waiter, return_exceptions=True)
            outcome['cancelled'] = [isinstance(result, asyncio.CancelledError) for result in ended]
            outcome['locked_after_cancel'] = lock.locked()
            outcome['next'] = await asyncio.wait_for(store.write(chat_id), FREE_WAIT)
        else:
            holder.cancel()
            outcome['next'] = await asyncio.wait_for(waiter, FREE_WAIT)
            ended = await asyncio.gather(holder, return_exceptions=True)
            outcome['cancelled'] = [isinstance(result, asyncio.CancelledError) for result in ended]
            outcome['locked_after_cancel'] = lock.locked()
        return outcome

    outcome = asyncio.run(scenario())
    cancelled = [True, True] if first_cancelled == 'waiter' else [True]
    assert outcome == {
        'waiter_finished_while_held': False,
        'cancelled': cancelled,
        'locked_after_cancel': False,
        'next': chat_id,
    }
    gc.collect()
    assert chat_id not in chat_row_write._locks


class _RecordingSession:
    def __init__(self, dialect: str):
        self.bind = SimpleNamespace(dialect=SimpleNamespace(name=dialect))
        self.calls: list[tuple] = []

    async def get(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        return 'row'


@pytest.mark.parametrize(('dialect', 'locked'), [('postgresql', True), ('sqlite', False)])
def test_w6_the_row_read_is_fresh_and_row_locked_on_postgresql_only(dialect, locked):
    session = _RecordingSession(dialect)
    model = object()

    assert asyncio.run(chat_row_for_update(session, model, 'row-write-w6')) == 'row'
    assert session.calls == [((model, 'row-write-w6'), {'populate_existing': True, 'with_for_update': locked})]
