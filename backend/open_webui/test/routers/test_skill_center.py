"""Real session, database and merged pagination for the skill center (#1294)."""

import asyncio

import pytest
from open_webui.test.ocu_harness import _installed, _SelectRecorder, _session_headers, get_client
from open_webui.test.routers import test_ocu_skill_user_routes, test_skill_management
from open_webui.test.routers.test_models_access_update import PUBLIC, _read
from open_webui.test.routers.test_ocu_skill_download import _fetch_zip
from open_webui.test.routers.test_ocu_skill_user_routes import _set_bypass, _toggle, _user_listing
from open_webui.test.routers.test_ocu_skills import _group_read, _listing
from open_webui.test.routers.test_skill_installs import _grant
from sqlalchemy import text

made = test_skill_management.made
denied = test_skill_management.denied
user_matrix = test_ocu_skill_user_routes.user_matrix
URL = '/api/v1/skill-center/'


def _center(user, status=200, **params):
    response = get_client().get(URL, params=params, headers=_session_headers(user.id) if user else {})
    assert response.status_code == status, response.text
    return response.json()


def _native(made, owner, key, grants=(), active=True):
    from open_webui.models.skills import SkillForm, Skills

    form = SkillForm(id=key, name=f'原生 {key}', content='private body', is_active=active, access_grants=list(grants))
    assert asyncio.run(Skills.insert_new_skill(owner.id, form))
    made['skills'].append(key)


def test_shared_key_and_personal_state_are_independent(user_matrix, made, denied):
    from open_webui.internal.db import engine

    user, owner = user_matrix['M'], user_matrix['A']
    _native(made, user, 'team', active=False)
    _native(made, owner, 'team-private')
    denied['workspace', 'skills'] = True
    with engine.begin() as conn:
        conn.execute(text("UPDATE skill SET updated_at=123 WHERE id='team'"))
        conn.execute(text("UPDATE ocu_skill SET updated_at=456, display_name='组内' WHERE name='team'"))
    with _SelectRecorder() as recorder:
        response = _center(user, query=' TEAM ')
    recorder.assert_no_skill_data_select()
    assert not any('skill.content' in sql for sql in recorder.statements)
    assert response['total'] == 2
    package, native = response['items']
    assert package == {
        'kind': 'uploaded',
        'key': 'team',
        'name': 'team',
        'description': 'team description',
        'display_name': '组内',
        'owner': {'id': owner.id, 'name': owner.name},
        'owned': False,
        'published': False,
        'added': True,
        'default_enabled': False,
        'disabled': False,
        'enabled': True,
        'write_access': False,
        'updated_at': 456,
    }
    assert native == {
        'kind': 'native',
        'key': 'team',
        'name': '原生 team',
        'description': None,
        'display_name': None,
        'owner': {'id': user.id, 'name': user.name},
        'owned': True,
        'published': False,
        'added': False,
        'default_enabled': True,
        'is_active': False,
        'enabled': False,
        'write_access': True,
        'updated_at': 123,
    }
    assert _center(user, view='mine', query='team') == response
    with _installed(user.id, 'team', 'native'):
        assert _center(user, view='mine', kind='native', query='team')['items'] == [{**native, 'added': True}]
    assert _center(user, query='原生', usable='false') == {'total': 1, 'items': [native]}
    assert _center(user, kind='uploaded', query=' deSCription ', usable='true', view='mine')['items'] == [package]
    assert _toggle(user, 'team', False).status_code == 200
    assert _center(user, query='组内', usable='false')['items'] == [{**package, 'disabled': True, 'enabled': False}]
    assert _center(user, view='mine', query='open')['total'] == 0
    assert _center(user, query='open')['items'][0]['default_enabled']
    _grant(user_matrix['X'], 'team', [])
    assert _center(user, view='mine', query='team')['items'] == [native]


def test_native_collaboration_defaults_and_role_changes(user_matrix, made, denied):
    from open_webui.models.groups import Groups
    from open_webui.models.users import Users

    reader, owner = user_matrix['N'], user_matrix['A']
    grants = [_read(reader.id), {**_read(reader.id), 'permission': 'write'}]
    _native(made, owner, 'direct', grants)
    _native(made, owner, 'public', PUBLIC)
    denied['workspace', 'skills'] = False
    item = _center(reader, query='direct')['items'][0]
    assert not item['enabled'] and not item['write_access'] and not item['added']
    denied['workspace', 'skills'] = True
    assert _center(reader, query='direct')['items'][0]['write_access']
    assert _center(owner, query='hidden')['items'][0]['write_access']
    member = user_matrix['M']
    (group,) = asyncio.run(Groups.get_groups_by_member_id(member.id))
    grant = _group_read(group.id)
    _native(made, owner, 'private-group', [grant, {**grant, 'permission': 'write'}])
    assert _center(reader, query='private-group')['total'] == 0
    (collaborator,) = _center(member, query='private-group')['items']
    assert collaborator['write_access'] and not collaborator['enabled']
    for role, expected in [('user', False), ('admin', True), ('user', False)]:
        assert asyncio.run(Users.update_user_role_by_id(owner.id, role))
        public = _center(reader, query='public')['items'][0]
        assert public['published'] and not public['write_access'] and not public['added']
        assert public['default_enabled'] is expected and public['enabled'] is expected
        with _installed(reader.id, 'public', 'native'):
            added = _center(reader, view='mine', query='public')['items'][0]
            assert added['added'] and added['enabled'] and added['default_enabled'] is expected


def test_merged_order_count_unicode_and_literal_matching(user_matrix, made):
    from open_webui.internal.db import engine
    from open_webui.models.skills import Skill

    user = user_matrix['M']
    keys = [f'mixed-{i:02}' for i in range(29)]
    with engine.begin() as conn:
        fields = dict(content='body', user_id=user.id, description='Straße %_', updated_at=23, created_at=10)
        conn.execute(Skill.__table__.insert(), [dict(id=k, name=k, **fields) for k in reversed(keys)])
        conn.execute(text("UPDATE ocu_skill SET display_name='Mixed', updated_at=23"))
    made['skills'].extend(keys)
    with _SelectRecorder() as recorder:
        first = _center(user, query='mixed')
    second = _center(user, query='MIXED', page=2)
    assert first['total'] == second['total'] == 31
    assert [item['key'] for item in first['items']] == [*keys, 'open']
    assert [item['key'] for item in second['items']] == ['team']
    assert _center(user, page=3, query='mixed') == {'items': [], 'total': 31}
    assert _center(user, page=10**30, query='mixed') == {'items': [], 'total': 31}
    assert _center(user, query=' STRASSE %_ ')['total'] == 29
    assert _center(user, query='%_')['total'] == 29
    assert _center(user, query='   ') == _center(user) == first
    assert _center(user, page=2) == second and _center(user, page=3) == {'items': [], 'total': 31}
    assert len([sql for sql in recorder.statements if sql.startswith('SELECT')]) < 20


@pytest.mark.parametrize('bypass', [True, False])
def test_admin_management_is_not_personal_read_access(user_matrix, made, monkeypatch, bypass):
    admin = user_matrix['X']
    _native(made, user_matrix['A'], 'hidden')
    _set_bypass(monkeypatch, bypass)
    assert 'hidden' in _listing(get_client(), admin)
    assert ('hidden' in [s['name'] for s in _user_listing(admin)]) is bypass
    assert _fetch_zip(admin, 'hidden').status_code == (200 if bypass else 404)
    result = _center(admin, query='hidden')
    assert result['total'] == (2 if bypass else 0)
    assert all(s['write_access'] and not s['enabled'] for s in result['items'])


def test_missing_owner_and_workspace_disabled(user_matrix, made, monkeypatch):
    from open_webui.internal.db import engine
    from open_webui.routers import ocu_workspaces

    reader = user_matrix['N']
    _native(made, reader, 'missing-owner', PUBLIC)
    with engine.begin() as conn:
        conn.execute(text("UPDATE skill SET user_id='removed' WHERE id='missing-owner'"))
    monkeypatch.setattr(ocu_workspaces, 'ENABLE_OCU_WORKSPACE', False)
    with _SelectRecorder() as recorder:
        result = _center(reader)
    assert not any('ocu_skill' in sql for sql in recorder.statements)
    assert result['total'] == 1
    (item,) = result['items']
    assert item['owner'] is None and not item['enabled'] and not item['default_enabled']
    _center(reader, kind='uploaded', status=404)


def test_verified_only_and_strict_parameters(user_matrix):
    _center(None, status=401)
    _center(user_matrix['P'], status=401)
    for key, value in [('view', 'bad'), ('kind', 'all'), ('usable', 'yes'), ('usable', 1), ('usable', '')]:
        _center(user_matrix['M'], status=422, **{key: value})
    for page in (0, -1, '1.5', '1.0', 'abc', ''):
        _center(user_matrix['M'], status=422, page=page)
