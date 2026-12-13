"""POST /api/v1/chats/{id} answers 404 when the chat is deleted between the ownership check and its update (#1157)."""

from __future__ import annotations

import asyncio
from contextlib import closing

import pytest
from fastapi.testclient import TestClient
from open_webui.constants import ERROR_MESSAGES
from open_webui.test.ocu_harness import _insert_chat, _insert_user, _session_headers, get_client

MESSAGES = {'m1': {'id': 'm1', 'parentId': None, 'childrenIds': [], 'role': 'user', 'content': 'hello'}}
BODY = {'chat': {'title': 'renamed', 'history': {'messages': MESSAGES, 'currentId': 'm1'}}}


@pytest.fixture
def users():
    created: list[str] = []
    yield created

    async def purge():
        from open_webui.models.users import Users

        for user_id in created:
            await Users.delete_user_by_id(user_id)

    asyncio.run(purge())


def _user(users: list[str]):
    user = asyncio.run(_insert_user(role='user', prefix='chat-update-vanished'))
    users.append(user.id)
    return user


def _chat(owner_id: str) -> str:
    return asyncio.run(_insert_chat(owner_id)).id


def _exists(chat_id: str) -> bool:
    from open_webui.models.chats import Chats

    return asyncio.run(Chats.get_chat_by_id(chat_id)) is not None


def _spy(monkeypatch, name: str) -> list[tuple]:
    """Record every call to a Chats method while still running it."""
    from open_webui.models.chats import Chats

    original = getattr(Chats, name)
    calls: list[tuple] = []

    async def spy(*args, **kwargs):
        calls.append(args)
        return await original(*args, **kwargs)

    monkeypatch.setattr(Chats, name, spy)
    return calls


@pytest.fixture
def events(monkeypatch):
    from open_webui.routers import chats as router

    published: list[tuple] = []

    async def record(request, event, **kwargs):
        published.append((event.name, kwargs.get('subject_id'), kwargs.get('data')))

    monkeypatch.setattr(router, 'publish_event', record)
    return published


def _delete_before_update(monkeypatch) -> list:
    """Delete the chat for real, outside the request's session, right before the route's update step runs."""
    from open_webui.models.chats import Chats

    original = Chats.update_chat_by_id
    seen: list = []

    async def wrapped(id, chat, db=None, *, touch=True):
        assert await Chats.delete_chat_by_id(id) is True
        result = await original(id, chat, db=db, touch=touch)
        seen.append(result)
        return result

    monkeypatch.setattr(Chats, 'update_chat_by_id', wrapped)
    return seen


def _post(chat_id: str, user_id: str, body: dict):
    with closing(TestClient(get_client().app, raise_server_exceptions=False)) as client:
        return client.post(f'/api/v1/chats/{chat_id}', json=body, headers=_session_headers(user_id))


@pytest.mark.parametrize('variables', [None, {'name': 'value'}], ids=['without-variables', 'with-variables'])
def test_a_chat_deleted_before_its_update_answers_404_and_does_nothing_more(users, events, monkeypatch, variables):
    owner = _user(users)
    chat = _chat(owner.id)
    seen = _delete_before_update(monkeypatch)
    reconciled = _spy(monkeypatch, 'reconcile_messages_by_chat_id')
    variables_set = _spy(monkeypatch, 'update_chat_variables_by_id')
    body = BODY if variables is None else {**BODY, 'variables': variables}

    response = _post(chat, owner.id, body)

    assert seen == [None]
    assert response.status_code == 404, response.text
    assert response.json() == {'detail': ERROR_MESSAGES.NOT_FOUND}
    assert not _exists(chat)
    assert events == []
    assert reconciled == []
    assert variables_set == []


def test_a_normal_update_answers_200_reconciles_once_and_publishes_once(users, events, monkeypatch):
    owner = _user(users)
    chat = _chat(owner.id)
    reconciled = _spy(monkeypatch, 'reconcile_messages_by_chat_id')

    response = _post(chat, owner.id, BODY)

    assert response.status_code == 200, response.text
    assert response.json()['id'] == chat
    assert response.json()['title'] == 'renamed'
    assert [args[:2] for args in reconciled] == [(chat, owner.id)]
    assert events == [('chat.updated', chat, {'title': 'renamed'})]


@pytest.mark.parametrize('case', ['gone', 'other-users'])
def test_a_chat_gone_or_not_owned_at_the_ownership_check_still_answers_401(users, events, monkeypatch, case):
    owner = _user(users)
    chat = _chat(owner.id)
    caller = owner if case == 'gone' else _user(users)
    if case == 'gone':
        from open_webui.models.chats import Chats

        assert asyncio.run(Chats.delete_chat_by_id(chat)) is True
    updated = _spy(monkeypatch, 'update_chat_by_id')

    response = _post(chat, caller.id, BODY)

    assert response.status_code == 401, response.text
    assert response.json() == {'detail': ERROR_MESSAGES.ACCESS_PROHIBITED}
    assert updated == []
    assert events == []
    assert _exists(chat) is (case == 'other-users')
