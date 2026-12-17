"""Update, access update and delete ask before they unpublish or delete a member of a published team (#1072).

Rows live in the harness database shared with the development server; the fixtures of
``test_models_access_update`` delete every user, group, model row and grant a case wrote.
Every member stands on a public LLM, so the publish rules refuse only the write that moves one off it.
"""

from __future__ import annotations

import asyncio

import pytest
from open_webui.constants import ERROR_MESSAGES
from open_webui.test.ocu_harness import _unique
from open_webui.test.routers import test_models_access_update
from open_webui.test.routers.test_models_access_update import (
    PUBLIC,
    UPDATE,
    URL,
    _blocked,
    _form,
    _import,
    _row,
    _send,
    _stored,
    _user,
)

# Shared fixtures, bound by name so pytest resolves them here; their module owns their definitions.
made = test_models_access_update.made
denied = test_models_access_update.denied
events = test_models_access_update.events

DELETE = '/api/v1/models/model/delete'
WILDCARD = [('user', '*', 'read')]


def _request(path, caller, model_id, base, grants, flag=None):
    """Unpublish (``grants`` ``[]``), keep (``PUBLIC``) or leave out the grants (``None``); delete ignores them."""
    params = {} if flag is None else {'confirm_dependents': flag}
    if path == 'delete':
        return _send(caller, DELETE, {'id': model_id}, **params)
    if path == 'access':
        return _send(caller, URL, {'id': model_id, 'access_grants': grants}, **params)
    body = _form(model_id, base, **({} if grants is None else {'access_grants': grants}))
    return _send(caller, UPDATE, {**body, 'name': 'renamed', 'meta': {'description': 'edited'}}, **params)


def _kept(model_id):
    """The row's name, base, ``meta`` and grants; ``None`` when it is gone."""
    from open_webui.models.models import Models

    row = asyncio.run(Models.get_model_by_id(model_id))
    return row and (row.name, row.meta.model_dump(), _stored(model_id))


def _members(team_id):
    return _kept(team_id)[1]['team']['members']


def _listed(made, owner, *published, member_owner=None):
    """A published agent on a public LLM and one team of ``owner`` per flag that lists it; ``True`` publishes."""
    llm = _row(made, owner, grants=PUBLIC).id
    member = _row(made, member_owner or owner, base=llm, grants=PUBLIC, meta={'description': 'stored'})
    meta = {'team': {'members': [member.id]}}
    teams = [_row(made, owner, base=llm, grants=PUBLIC if flag else [], meta=meta) for flag in published]
    return member, teams


CASES = [
    *[(path, 'listed', flag) for path in ('update', 'access', 'delete') for flag in (None, False, True)],
    *[(path, 'private-team', None) for path in ('update', 'access', 'delete')],
    *[(path, 'no-team', flag) for path in ('update', 'access', 'delete') for flag in (None, True)],
    *[(path, 'keeps-published', flag) for path in ('update', 'access') for flag in (None, True)],
    ('update', 'no-grants', None),
]
TEAMS = {'listed': (True, True), 'private-team': (False,), 'no-team': ()}
GRANTS = {'keeps-published': PUBLIC, 'no-grants': None}


@pytest.mark.parametrize('path, scenario, flag', CASES, ids=[f'{p}-{s}-{f}' for p, s, f in CASES])
def test_unpublishing_or_deleting_a_listed_member_asks_first(made, events, path, scenario, flag):
    admin = _user(made, 'admin')
    member, teams = _listed(made, admin, *TEAMS.get(scenario, (True,)))
    grants = GRANTS.get(scenario, [])
    after = None if path == 'delete' else (member.base_model_id, [] if grants == [] else WILDCARD)
    before = _kept(member.id)

    response = _request(path, admin, member.id, member.base_model_id, grants, flag)

    if scenario == 'listed' and not flag:
        assert response.status_code == 409 and set(response.json()) == {'detail'}
        detail = response.json()['detail']
        assert set(detail) == {'code', 'message', 'dependents'} and detail['message']
        assert detail['code'] == 'agent_has_dependents'
        assert detail['dependents'] == sorted(({'id': t.id, 'name': t.name} for t in teams), key=lambda t: t['id'])
        assert _kept(member.id) == before and events == []
        return
    assert response.status_code == 200
    assert _stored(member.id) == after
    assert all(_members(team.id) == [member.id] for team in teams)


def test_deleting_an_unpublished_listed_member_does_not_ask(made):
    admin = _user(made, 'admin')
    member, (team,) = _listed(made, admin, True)
    assert _request('access', admin, member.id, member.base_model_id, [], True).status_code == 200
    assert _stored(member.id) == (member.base_model_id, [])

    assert _request('delete', admin, member.id, member.base_model_id, None).status_code == 200
    assert _kept(member.id) is None
    assert _members(team.id) == [member.id]


@pytest.mark.parametrize('path', ['update', 'access'])
def test_the_grants_checked_are_the_grants_the_filter_leaves(made, denied, events, path):
    denied['sharing', 'public_models'] = False
    admin, employee = _user(made, 'admin'), _user(made)
    member, (team,) = _listed(made, admin, True, member_owner=employee)
    before = _kept(member.id)

    response = _request(path, employee, member.id, member.base_model_id, PUBLIC)
    assert response.status_code == 409
    assert response.json()['detail']['dependents'] == [{'id': team.id, 'name': team.name}]
    assert _kept(member.id) == before and events == []
    if path == 'update':
        assert _request(path, employee, member.id, member.base_model_id, None).status_code == 200
        assert _stored(member.id) == (member.base_model_id, WILDCARD)
    assert _request(path, employee, member.id, member.base_model_id, PUBLIC, True).status_code == 200
    assert _stored(member.id) == (member.base_model_id, [])


def test_a_confirmed_update_is_still_refused_by_the_publish_rules(made):
    admin, other = _user(made, 'admin'), _user(made)
    member, _teams = _listed(made, admin, True)
    llm = _row(made, other)
    before = _kept(member.id)

    _blocked(_request('update', admin, member.id, llm.id, PUBLIC, True), member.id, llm.id)
    assert _kept(member.id) == before


@pytest.mark.parametrize('flag', [None, True], ids=['no-flag', 'confirmed'])
def test_a_caller_who_may_not_write_gets_the_answer_given_before(made, events, flag):
    admin, employee = _user(made, 'admin'), _user(made)
    member, _teams = _listed(made, admin, True)
    made['models'].append(absent := _unique('dependents-absent'))
    before = _kept(member.id)

    for path, model_id, status, detail in (
        ('update', member.id, 400, ERROR_MESSAGES.ACCESS_PROHIBITED),
        ('access', member.id, 400, ERROR_MESSAGES.ACCESS_PROHIBITED),
        ('delete', member.id, 401, ERROR_MESSAGES.UNAUTHORIZED),
        ('update', absent, 401, ERROR_MESSAGES.NOT_FOUND),
        ('access', absent, 403, ERROR_MESSAGES.ACCESS_PROHIBITED),
        ('delete', absent, 401, ERROR_MESSAGES.NOT_FOUND),
    ):
        response = _request(path, employee, model_id, member.base_model_id, [], flag)
        assert (response.status_code, response.json()) == (status, {'detail': detail})
    assert _kept(member.id) == before and _stored(absent) is None and events == []


def test_import_unpublishes_a_listed_member_without_asking(made):
    admin = _user(made, 'admin')
    member, _teams = _listed(made, admin, True)

    assert _import(admin, _form(member.id, member.base_model_id, access_grants=[])).json() is True
    assert _stored(member.id) == (member.base_model_id, [])
