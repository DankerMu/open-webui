"""How a chat row is taken for a read-modify-write of its JSON (#1269)."""

from __future__ import annotations

import asyncio
import functools
import weakref

_locks: weakref.WeakValueDictionary[str, asyncio.Lock] = weakref.WeakValueDictionary()


def serialized_by_chat(method):
    """Run `method(self, id, …)` alone among the serialized writes of chat `id` in this process.

    The methods read the chat's JSON, change it and write all of it back; two of them at once
    would each write over the other's change. PostgreSQL orders them by the row lock of
    `chat_row_for_update`; SQLite has none. Not reentrant: a serialized method must not call
    another one for the same chat. The registry keeps a lock only while a write uses or waits for it
    (after an exception, until its traceback is collected), so it does not grow with the number of chats.
    """

    @functools.wraps(method)
    async def wrapper(self, id, *args, **kwargs):
        lock = _locks.get(id)
        if lock is None:
            lock = _locks[id] = asyncio.Lock()
        async with lock:
            return await method(self, id, *args, **kwargs)

    return wrapper


async def chat_row_for_update(session, model, id):
    """The row as stored now, row-locked until the commit where the database can (PostgreSQL)."""
    return await session.get(
        model, id, populate_existing=True, with_for_update=session.bind.dialect.name == 'postgresql'
    )
