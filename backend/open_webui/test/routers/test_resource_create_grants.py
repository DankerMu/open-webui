"""A calendar's, channel's, note's or prompt's row and grants are written in one transaction, on create (#1200)
and on update (#1211); a note update that sends no grants keeps the note's grants (#1213).

The route cases write in the harness database shared with the development server; the ``rows`` fixture turns
calendars and channels on for the case, deletes every calendar, channel (with its members), note, prompt and user a
case wrote, with their grants, and puts both flags back. The caller is an administrator, so the failing grant
(principal ``\\ud800``, which the database cannot bind) reaches the store unfiltered. An update fails on its row
instead: the column it sets to ``\\ud800``. The store cases run on group 41's isolated engine with session sharing on.
The note route matrix pins each note route's 401, 404 and 403 answers and their order (#1213). A failed note delete
answers 400, publishes nothing and keeps the note's grants and pins (#1220).
"""

from __future__ import annotations

import asyncio
import json
from contextlib import closing, contextmanager
from dataclasses import dataclass

import pytest
from open_webui.constants import ERROR_MESSAGES
from open_webui.test.ocu_harness import _delete_user, _insert_user, _session_headers, _unique, get_client
from open_webui.test.routers import test_models_access_update, test_models_write_transaction
from open_webui.test.routers.test_models_access_update import PUBLIC, _read
from open_webui.test.routers.test_models_write_transaction import BAD, _raw, _usable
from open_webui.test.routers.test_resource_write_transaction import _admin, _all, _grants

# Group 41's fixture, bound by name so pytest resolves it here; its module owns its definition.
isolated = test_models_write_transaction.isolated
# Its module's per-process permission override: the stored ``user.permissions`` row stays as the dev server needs it.
denied = test_models_access_update.denied

FLAGS = ('calendar.enable', 'channels.enable')  # channels default to off; each route answers 403 without its flag
_ABSENT = object()


@dataclass(frozen=True)
class Kind:
    name: str  # resource type of the grants and key of the ``rows`` fixture
    url: str
    column: str  # the stored column that holds the name a case sends
    failed: tuple  # the status and body the route answers when the grant write fails


DEFAULT = {'detail': ERROR_MESSAGES.DEFAULT()}
# The calendar route has no ``try``: the exception reaches Starlette's server error handler.
CALENDAR = Kind('calendar', '/api/v1/calendars/create', 'name', (500, 'Internal Server Error'))
CHANNEL = Kind('channel', '/api/v1/channels/create', 'name', (400, DEFAULT))
NOTE = Kind('note', '/api/v1/notes/create', 'title', (400, DEFAULT))
PROMPT = Kind('prompt', '/api/v1/prompts/create', 'command', (400, DEFAULT))
KINDS = pytest.mark.parametrize('kind', [CALENDAR, CHANNEL, NOTE, PROMPT], ids=lambda kind: kind.name)


def _table(kind):
    from open_webui.models.calendar import Calendar
    from open_webui.models.channels import Channel
    from open_webui.models.notes import Note
    from open_webui.models.prompts import Prompt

    return {'calendar': Calendar, 'channel': Channel, 'note': Note, 'prompt': Prompt}[kind.name]


async def _flags():
    from open_webui.internal.db import get_async_db
    from open_webui.models.config import Config

    async with get_async_db() as db:
        found = {key: await db.get(Config, key) for key in FLAGS}
        return {key: (row.value if row else _ABSENT) for key, row in found.items()}


async def _cleanup(rows, flags):
    from open_webui.internal.db import get_async_db
    from open_webui.models.calendar import Calendars
    from open_webui.models.channels import ChannelMember, Channels
    from open_webui.models.config import Config
    from open_webui.models.notes import Notes
    from open_webui.models.prompts import Prompts
    from sqlalchemy import delete

    for calendar_id in rows['calendar']:
        await Calendars.delete_calendar_by_id(calendar_id)
    for channel_id in rows['channel']:
        async with get_async_db() as db:  # delete_channel_by_id leaves the members
            await db.execute(delete(ChannelMember).filter_by(channel_id=channel_id))
            await db.commit()
        await Channels.delete_channel_by_id(channel_id)
    for note_id in rows['note']:
        await Notes.delete_note_by_id(note_id)
    for prompt_id in rows['prompt']:
        await Prompts.delete_prompt_by_id(prompt_id)
    for user_id in rows['users']:
        await _delete_user(user_id)
    for key, value in flags.items():
        await (Config.delete(key) if value is _ABSENT else Config.upsert({key: value}))


@pytest.fixture
def rows():
    from open_webui.models.config import Config

    flags = asyncio.run(_flags())
    asyncio.run(Config.upsert(dict.fromkeys(FLAGS, True)))
    rows = {'users': [], 'calendar': [], 'channel': [], 'note': [], 'prompt': []}
    yield rows
    asyncio.run(_cleanup(rows, flags))


def _invited(rows):
    user = asyncio.run(_insert_user(role='user', prefix='resource-create'))
    rows['users'].append(user.id)
    return user


def _body(kind, name, grants, invited):
    body = {'calendar': {'name': name}, 'channel': {'name': name, 'type': 'group', 'user_ids': [invited]}}
    body |= {'note': {'title': name}, 'prompt': {'command': name, 'name': name, 'content': 'content'}}
    return body[kind.name] | ({} if grants is None else {'access_grants': grants})


def _post(caller, url, body):
    """Post as ``_raw`` does, through a client that answers a server exception as 500 instead of raising it."""
    from fastapi.testclient import TestClient

    headers = {**_session_headers(caller.id), 'Content-Type': 'application/json'}
    with closing(TestClient(get_client().app, raise_server_exceptions=False)) as client:
        return client.post(url, content=json.dumps(body).encode('ascii'), headers=headers)


def _create(rows, kind, admin, name, grants, invited=None):
    """Post a create of ``name``; return the answer and the ids of the rows stored under that name.

    The rows found go into the cleanup before any assertion. A channel's name is stored lowercased.
    """
    from sqlalchemy import select

    send = _post if kind is CALENDAR else _raw
    response = send(admin, kind.url, _body(kind, name, grants, invited))
    table = _table(kind)
    found = [row.id for row in _all(select(table.id).where(getattr(table, kind.column) == name.lower()))]
    rows[kind.name].extend(found)
    return response, found


def _answer(response):
    try:
        return response.status_code, response.json()
    except ValueError:  # the server error handler answers plain text
        return response.status_code, response.text


def _members(user_id):
    from open_webui.models.channels import ChannelMember
    from sqlalchemy import select

    return [row.id for row in _all(select(ChannelMember.id).filter_by(user_id=user_id))]


@KINDS
def test_a_failed_grant_write_on_create_answers_as_before_and_stores_nothing(rows, kind):
    admin = _admin(rows)
    invited = _invited(rows) if kind is CHANNEL else None
    name = _unique('resource-create')

    response, found = _create(rows, kind, admin, name, [*PUBLIC, BAD], invited and invited.id)

    assert (_answer(response), found) == (kind.failed, [])
    if kind is CHANNEL:
        assert _members(invited.id) == []
    if kind is PROMPT:
        retried, found = _create(rows, kind, admin, name, PUBLIC)
        assert (retried.status_code, len(found)) == (200, 1)


@KINDS
def test_a_valid_create_stores_the_row_with_exactly_its_grants(rows, kind):
    admin = _admin(rows)
    invited = _invited(rows).id if kind is CHANNEL else None

    response, found = _create(rows, kind, admin, _unique('resource-create'), PUBLIC, invited)

    assert response.status_code == 200
    assert ([response.json()['id']], [_grants(kind, each) for each in found]) == (found, [[('*', 'read')]])


# The update route of each kind and the stored column its failing update sets. A prompt fails on its name: a
# '\ud800' command fails in the route's own command lookup before any grant is written.
UPDATES = {'calendar': ('/api/v1/calendars/{}/update', 'name'), 'channel': ('/api/v1/channels/{}/update', 'name')}
UPDATES |= {'note': ('/api/v1/notes/{}/update', 'title'), 'prompt': ('/api/v1/prompts/id/{}/update', 'name')}


def _made(rows, kind, admin, invited):
    """Create a row of ``kind`` readable by ``invited`` through its create route; return its id."""
    response, found = _create(rows, kind, admin, _unique('resource-update'), [_read(invited.id)], invited.id)
    assert (response.status_code, len(found)) == (200, 1)
    return found[0]


def _row(kind, resource_id):
    """The stored value of the column an update of ``kind`` sets, with the stored grants."""
    from sqlalchemy import select

    table = _table(kind)
    (row,) = _all(select(getattr(table, UPDATES[kind.name][1])).filter_by(id=resource_id))
    return row[0], _grants(kind, resource_id)


def _update(admin, kind, resource_id, value, grants):
    """Post the update route of ``kind`` setting its column to ``value`` and its grants; a prompt keeps its command."""
    from sqlalchemy import select

    url, column = UPDATES[kind.name]
    body = {column: value, 'access_grants': grants}
    if kind is PROMPT:
        (row,) = _all(select(_table(kind).command).filter_by(id=resource_id))
        body |= {'command': row.command, 'content': 'content'}
    send = _post if kind is CALENDAR else _raw
    return send(admin, url.format(resource_id), body)


@KINDS
def test_an_update_whose_row_write_fails_keeps_the_row_and_its_grants(rows, kind):
    admin, invited = _admin(rows), _invited(rows)
    resource_id = _made(rows, kind, admin, invited)
    before = _row(kind, resource_id)

    response = _update(admin, kind, resource_id, '\ud800', PUBLIC)

    assert before[1] == [(invited.id, 'read')]
    assert (_answer(response), _row(kind, resource_id)) == (kind.failed, before)


@KINDS
def test_a_valid_update_stores_the_row_and_its_new_grants_together(rows, kind):
    admin, invited = _admin(rows), _invited(rows)
    resource_id = _made(rows, kind, admin, invited)
    renamed = _unique('resource-update')

    response = _update(admin, kind, resource_id, renamed, PUBLIC)

    assert (response.status_code, _row(kind, resource_id)) == (200, (renamed, [('*', 'read')]))


def test_a_note_update_without_access_grants_keeps_the_notes_grants(rows):
    admin, invited = _admin(rows), _invited(rows)
    resource_id = _made(rows, NOTE, admin, invited)
    before = _row(NOTE, resource_id)
    renamed = _unique('resource-update')

    response = _raw(admin, f'/api/v1/notes/{resource_id}/update', {'title': renamed})

    assert before[1] == [(invited.id, 'read')]
    assert (response.status_code, _row(NOTE, resource_id)) == (200, (renamed, before[1]))


# Every note route, as (method, url, body); a body is the smallest valid one, so validation never answers first.
NOTE_LIST_ROUTES = [('GET', '/api/v1/notes/', None), ('GET', '/api/v1/notes/pinned', None)]
NOTE_LIST_ROUTES += [('GET', '/api/v1/notes/search', None), ('POST', '/api/v1/notes/create', {'title': 'matrix'})]
# The ``{id}`` routes, writers first so the read-grant case keeps its note until the readers ran.
NOTE_WRITE_ROUTES = [('POST', '/api/v1/notes/{}/update', {'title': 'matrix'})]
NOTE_WRITE_ROUTES += [('POST', '/api/v1/notes/{}/access/update', {'access_grants': []})]
NOTE_WRITE_ROUTES += [('DELETE', '/api/v1/notes/{}/delete', None)]
NOTE_READ_ROUTES = [('GET', '/api/v1/notes/{}', None), ('GET', '/api/v1/notes/{}/chat', None)]
NOTE_READ_ROUTES += [('GET', '/api/v1/notes/{}/chats', None), ('POST', '/api/v1/notes/{}/chat', None)]
NOTE_READ_ROUTES += [('POST', '/api/v1/notes/{}/pin', None)]
UNAUTHORIZED = (401, {'detail': ERROR_MESSAGES.UNAUTHORIZED})
NOT_FOUND = (404, {'detail': ERROR_MESSAGES.NOT_FOUND})
FORBIDDEN = (403, DEFAULT)


def _note_answers(caller, routes, note_id):
    """``(method, url)`` to the answer of each route sent by ``caller``; a 200 answers its status alone."""
    answers = {}
    for method, url, body in routes:
        response = get_client().request(method, url.format(note_id), json=body, headers=_session_headers(caller.id))
        answers[method, url] = 200 if response.status_code == 200 else _answer(response)
    return answers


def test_every_note_route_answers_401_without_the_notes_feature_before_looking_up_the_note(rows, denied):
    denied['features', 'notes'] = False
    routes = NOTE_LIST_ROUTES + NOTE_WRITE_ROUTES + NOTE_READ_ROUTES

    answers = _note_answers(_invited(rows), routes, _unique('missing-note'))

    assert answers == {(method, url): UNAUTHORIZED for method, url, _body in routes}


def test_every_note_id_route_answers_404_for_a_missing_note(rows, denied):
    denied['features', 'notes'] = True
    routes = NOTE_WRITE_ROUTES + NOTE_READ_ROUTES

    answers = _note_answers(_invited(rows), routes, _unique('missing-note'))

    assert answers == {(method, url): NOT_FOUND for method, url, _body in routes}


def test_every_note_id_route_answers_403_for_another_users_note_without_a_grant(rows, denied):
    denied['features', 'notes'] = True
    admin, caller = _admin(rows), _invited(rows)
    response, found = _create(rows, NOTE, admin, _unique('resource-matrix'), None)
    routes = NOTE_WRITE_ROUTES + NOTE_READ_ROUTES

    answers = _note_answers(caller, routes, found[0])

    assert (response.status_code, _grants(NOTE, found[0])) == (200, [])
    assert answers == {(method, url): FORBIDDEN for method, url, _body in routes}


def test_a_read_grant_opens_the_note_reading_routes_and_no_writing_route(rows, denied):
    denied['features', 'notes'] = True
    admin, invited = _admin(rows), _invited(rows)
    resource_id = _made(rows, NOTE, admin, invited)

    answers = _note_answers(invited, NOTE_WRITE_ROUTES + NOTE_READ_ROUTES, resource_id)

    expected = {(method, url): FORBIDDEN for method, url, _body in NOTE_WRITE_ROUTES}
    assert answers == expected | {(method, url): 200 for method, url, _body in NOTE_READ_ROUTES}


@contextmanager
def _failing_note_delete(engine, note_id):
    """Fail every ``DELETE FROM note`` of ``note_id`` on ``engine`` while open; yield the list of its hits.

    The listener is removed on exit, inside the case, so the ``rows`` cleanup deletes the note.
    """
    from sqlalchemy import event

    hits = []

    def fail(_conn, _cursor, statement, parameters, _context, _many):
        if statement.lstrip().upper().startswith('DELETE FROM NOTE WHERE') and note_id in parameters:
            hits.append(statement)
            raise RuntimeError('injected note delete failure')

    event.listen(engine, 'before_cursor_execute', fail)
    try:
        yield hits
    finally:
        event.remove(engine, 'before_cursor_execute', fail)


def _pins(note_id):
    from open_webui.models.notes import PinnedNote
    from sqlalchemy import select

    return [row.id for row in _all(select(PinnedNote.id).filter_by(note_id=note_id))]


def _pinned_note(rows, monkeypatch):
    """The admin, the invited reader and the admin's note that reader may read, pinned once by the admin, with the
    ids of the notes the delete route announces as deleted from then on."""
    from open_webui.events import EVENTS
    from open_webui.routers import notes as router

    admin, invited = _admin(rows), _invited(rows)
    note_id = _made(rows, NOTE, admin, invited)
    pinned = get_client().post(f'/api/v1/notes/{note_id}/pin', headers=_session_headers(admin.id))
    assert (pinned.status_code, len(_pins(note_id))) == (200, 1)
    deleted = []

    async def record(_request, event, **kwargs):
        if event == EVENTS.NOTE_DELETED:  # pin publishes too
            deleted.append(kwargs.get('subject_id'))

    monkeypatch.setattr(router, 'publish_event', record)
    return admin, invited, note_id, deleted


def _delete_note(caller, note_id):
    return get_client().request('DELETE', f'/api/v1/notes/{note_id}/delete', headers=_session_headers(caller.id))


def test_a_failed_note_delete_answers_400_publishes_nothing_and_keeps_the_notes_grants_and_pins(rows, monkeypatch):
    from open_webui.internal.db import async_engine

    admin, invited, note_id, deleted = _pinned_note(rows, monkeypatch)
    before = _row(NOTE, note_id)

    with _failing_note_delete(async_engine.sync_engine, note_id) as hits:
        response = _delete_note(admin, note_id)

    assert before[1] == [(invited.id, 'read')]
    after = (_answer(response), deleted, len(hits), _row(NOTE, note_id), len(_pins(note_id)))
    assert after == ((400, DEFAULT), [], 1, before, 1)


def test_a_note_delete_removes_the_note_its_pins_and_its_grants(rows, monkeypatch):
    from open_webui.models.notes import Note
    from sqlalchemy import select

    admin, _invited_user, note_id, deleted = _pinned_note(rows, monkeypatch)

    response = _delete_note(admin, note_id)

    assert (response.status_code, response.json(), deleted) == (200, True, [note_id])
    assert (_all(select(Note.id).filter_by(id=note_id)), _pins(note_id), _grants(NOTE, note_id)) == ([], [], [])


def test_a_prompt_updates_history_snapshot_records_the_new_grants(rows):
    from open_webui.models.prompt_history import PromptHistories

    admin, invited = _admin(rows), _invited(rows)
    resource_id = _made(rows, PROMPT, admin, invited)

    response = _update(admin, PROMPT, resource_id, _unique('resource-update'), PUBLIC)

    assert response.status_code == 200
    entry = asyncio.run(PromptHistories.get_history_entry_by_id(response.json()['version_id']))
    grants = [(grant['principal_id'], grant['permission']) for grant in entry.snapshot['access_grants']]
    assert grants == [('*', 'read')]


def test_a_calendar_created_without_grants_stores_no_grant(rows):
    admin = _admin(rows)

    response, found = _create(rows, CALENDAR, admin, _unique('resource-create'), None)

    assert (response.status_code, [response.json()['id']]) == (200, found)
    assert _grants(CALENDAR, found[0]) == []


def _ns(hour):
    """2026-01-01 at ``hour`` UTC in nanoseconds, as the events route converts its range."""
    import datetime as dt

    return int(dt.datetime(2026, 1, 1, hour, tzinfo=dt.UTC).timestamp() * 1000) * 1_000_000


def _stored_events(rows, admin):
    """The admin's calendar with an event at 9:00 with one attendee and one at 10:00 without; return the calendar id
    and the expected (id, title, attendees, user id) of each event in time order.

    The calendar goes into the cleanup before its events are stored; deleting it deletes its events and attendees.
    """
    from open_webui.models.calendar import CalendarEventForm, CalendarEvents, CalendarForm, Calendars

    invited, marker = _invited(rows), _unique('resource-create')

    async def store():
        calendar = await Calendars.insert_new_calendar(admin.id, CalendarForm(name=marker))
        rows['calendar'].append(calendar.id)
        expected = []
        for hour, attendees in ((9, [(invited.id, 'pending')]), (10, [])):
            title = f'{marker} {hour}'
            form = CalendarEventForm(
                calendar_id=calendar.id,
                title=title,
                start_at=_ns(hour),
                end_at=_ns(hour + 1),
                attendees=[{'user_id': user_id} for user_id, _status in attendees],
            )
            event = await CalendarEvents.insert_new_event(admin.id, form)
            expected.append((event.id, title, attendees, admin.id))
        return calendar.id, marker, expected

    return asyncio.run(store())


def _event(item):
    attendees = [(attendee['user_id'], attendee['status']) for attendee in item['attendees']]
    return item['id'], item['title'], attendees, item['user']['id']


def test_the_events_in_a_range_come_with_their_attendees_and_user(rows):
    admin = _admin(rows)
    calendar_id, _marker, expected = _stored_events(rows, admin)
    query = {'start': '2026-01-01T00:00:00Z', 'end': '2026-01-02T00:00:00Z', 'calendar_ids': calendar_id}

    response = get_client().get('/api/v1/calendars/events', params=query, headers=_session_headers(admin.id))

    assert response.status_code == 200
    assert [_event(item) for item in response.json()] == expected


def test_the_events_found_by_a_search_come_with_their_attendees_user_and_total(rows):
    admin = _admin(rows)
    _calendar_id, marker, expected = _stored_events(rows, admin)
    headers = _session_headers(admin.id)

    response = get_client().get('/api/v1/calendars/events/search', params={'query': marker}, headers=headers)

    assert response.status_code == 200
    found = response.json()
    assert ([_event(item) for item in found['items']], found['total']) == (expected[::-1], 2)


async def _tables(session):
    """Create the tables the inserts write on the isolated connection, committed so a rollback keeps them."""
    from open_webui.internal.db import Base
    from open_webui.models.access_grants import AccessGrant
    from open_webui.models.channels import ChannelMember
    from open_webui.models.notes import PinnedNote
    from open_webui.models.prompt_history import PromptHistory

    kinds = [_table(each) for each in (CALENDAR, CHANNEL, NOTE, PROMPT)]
    tables = [table.__table__ for table in [*kinds, ChannelMember, PinnedNote, PromptHistory, AccessGrant]]
    await (await session.connection()).run_sync(Base.metadata.create_all, tables=tables)
    await session.commit()


async def _state(sessions, kind):
    """The ids of every row of ``kind``, grant and channel member, read in a fresh session."""
    from open_webui.models.access_grants import AccessGrant
    from open_webui.models.channels import ChannelMember
    from sqlalchemy import select

    async with sessions() as db:
        statements = [select(_table(kind).id), select(AccessGrant.id), select(ChannelMember.id)]
        return [(await db.execute(statement)).scalars().all() for statement in statements]


def _insert(kind, grants, session):
    from open_webui.models.calendar import CalendarForm, Calendars
    from open_webui.models.channels import Channels, CreateChannelForm
    from open_webui.models.notes import NoteForm, Notes
    from open_webui.models.prompts import PromptForm, Prompts

    if kind is CALENDAR:
        return Calendars.insert_new_calendar('owner', CalendarForm(name='created', access_grants=grants), db=session)
    if kind is CHANNEL:
        form = CreateChannelForm(name='created', type='group', user_ids=['invited'], access_grants=grants)
        return Channels.insert_new_channel(form, 'owner', db=session)
    if kind is NOTE:
        return Notes.insert_new_note('owner', NoteForm(title='created', access_grants=grants), db=session)
    form = PromptForm(command='created', name='created', content='', access_grants=grants)
    return Prompts.insert_new_prompt('owner', form, db=session)


def test_a_failed_grant_write_on_prompt_create_rolls_the_shared_session_back(isolated):
    async def scenario(session, sessions):
        await _tables(session)
        result = await _insert(PROMPT, [_read('other'), BAD], session)
        return result, await _state(sessions, PROMPT), await _usable(session)

    assert isolated(scenario) == (None, [[], [], []], 'usable')


def test_a_failed_prompt_update_rolls_the_shared_session_back(isolated):
    from open_webui.models.prompts import PromptForm, Prompts

    async def scenario(session, sessions):
        await _tables(session)
        prompt = await _insert(PROMPT, [_read('other')], session)
        before = await _state(sessions, PROMPT)
        form = PromptForm(command=prompt.command, name='\ud800', content='', access_grants=PUBLIC)
        result = await Prompts.update_prompt_by_id(prompt.id, form, 'owner', db=session)
        return result, before, await _state(sessions, PROMPT), await _usable(session)

    result, before, after, usable = isolated(scenario)
    assert [len(ids) for ids in before] == [1, 1, 0]
    assert (result, after, usable) == (None, before, 'usable')


def test_a_failed_note_delete_rolls_the_shared_session_back(isolated):
    from open_webui.models.notes import Notes, PinnedNote
    from sqlalchemy import select

    async def pins(sessions):
        async with sessions() as db:
            return (await db.execute(select(PinnedNote.id))).scalars().all()

    async def scenario(session, sessions):
        await _tables(session)
        note_id = (await _insert(NOTE, [_read('other')], session)).id
        session.add(PinnedNote(id=_unique('pin'), user_id='owner', note_id=note_id, created_at=0))
        await session.commit()
        before = await _state(sessions, NOTE), await pins(sessions)
        with _failing_note_delete(session.bind.sync_engine, note_id) as hits:
            result = await Notes.delete_note_by_id(note_id, db=session)
        after = await _state(sessions, NOTE)  # read first: closing a fresh session may reset the shared connection
        return result, len(hits), before, (after, await pins(sessions))

    result, hits, before, after = isolated(scenario)
    assert [len(ids) for ids in before[0]] + [len(before[1])] == [1, 1, 0, 1]
    assert (result, hits, after) == (False, 1, before)


@pytest.mark.parametrize('kind', [CALENDAR, CHANNEL, NOTE], ids=lambda kind: kind.name)
def test_a_failed_grant_write_on_create_commits_nothing(isolated, kind):
    async def scenario(session, sessions):
        await _tables(session)
        with pytest.raises(UnicodeEncodeError):  # the driver cannot bind the lone surrogate
            await _insert(kind, [_read('other'), BAD], session)
        await session.rollback()
        return await _state(sessions, kind)

    assert isolated(scenario) == [[], [], []]
