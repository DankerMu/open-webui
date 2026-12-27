"""Public stub routes must not echo credentials; internal echo stays."""

from __future__ import annotations

import base64
import json
import os
import runpy
import socket
import subprocess
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from email import policy
from email.parser import BytesParser
from pathlib import Path
from urllib.parse import quote

import pytest

ROOT = Path(__file__).resolve().parents[3]
STUB = ROOT / 'scripts/ocu-stub.py'


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return int(sock.getsockname()[1])


def _get(url: str, headers: dict[str, str]) -> tuple[int, dict[str, str], bytes]:
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=3) as response:
            return response.status, {k.lower(): v for k, v in response.headers.items()}, response.read()
    except urllib.error.HTTPError as exc:
        return exc.code, {k.lower(): v for k, v in exc.headers.items()}, exc.read()


@pytest.fixture
def stub_server(tmp_path):
    port = _free_port()
    record = tmp_path / 'record.jsonl'
    fixtures = tmp_path / 'fixtures.json'
    scenarios = {'drawio-owner': 'drawio', 'oversized-owner': 'oversized', 'unsupported-owner': 'unsupported_name'}
    fixtures.write_text(json.dumps(scenarios), encoding='utf-8')
    env = os.environ.copy()
    env.update(
        {
            'OCU_STUB_PORT': str(port),
            'OCU_PUBLIC_PREFIX': '/ocu',
            'OCU_INTERNAL_TOKEN': 'synthetic-stub-token',
            'OCU_STUB_RECORD': str(record),
            'OCU_STUB_FIXTURES': str(fixtures),
        }
    )
    with (tmp_path / 'stub.log').open('wb') as log:
        proc = subprocess.Popen(
            [os.environ.get('PYTHON', 'python3'), str(STUB)], env=env, start_new_session=True, stderr=log
        )
    deadline = time.time() + 5
    while time.time() < deadline:
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/internal/describe/running', timeout=0.2)
            break
        except OSError:
            if proc.poll() is not None:
                raise RuntimeError('stub exited')
            time.sleep(0.05)
    else:
        proc.kill()
        raise RuntimeError('stub not ready')
    yield f'http://127.0.0.1:{port}', record
    proc.terminate()
    try:
        proc.wait(timeout=2)
    except subprocess.TimeoutExpired:
        proc.kill()


def test_public_file_does_not_echo_authorization(stub_server):
    base, record = stub_server
    status, headers, body = _get(
        f'{base}/files/running/page.html',
        {'Authorization': 'Bearer synthetic-stub-token', 'Cookie': 'token=secret'},
    )
    assert status == 200
    assert 'x-echo-authorization' not in headers
    assert b'synthetic-stub-token' not in body
    assert 'synthetic-stub-token' not in str(headers)
    rows = [json.loads(line) for line in record.read_text().splitlines() if line]
    assert rows and rows[-1]['token_ok'] is True
    assert rows[-1]['target'].startswith('/files/running/page.html')


def test_internal_describe_still_echoes_authorization(stub_server):
    base, _record = stub_server
    status, headers, _body = _get(
        f'{base}/internal/describe/running',
        {'Authorization': 'StubEcho stub-token', 'X-Requested-With': 'ocu-workspace'},
    )
    assert status == 200
    assert headers.get('x-echo-authorization') == 'StubEcho stub-token'
    assert headers.get('x-echo-x-requested-with') == 'ocu-workspace'


def test_late_ws_close_does_not_hide_denied_or_unknown_arrivals(tmp_path):
    support = runpy.run_path(str(ROOT / 'scripts/smoke_proxy_support.py'))
    observations = support['observations']
    record = tmp_path / 'arrivals.jsonl'
    owner = {'record_type': 'arrival', 'method': 'GET', 'target': '/browser/owner/ws'}
    lifecycle = {
        'record_type': 'ws_lifecycle',
        'method': 'GET',
        'upgrade': 'websocket',
        'ws_event': 'close',
        'request_target': '/browser/owner/ws',
        'target': '/ws-events/browser/owner/ws',
    }
    denied = {'record_type': 'arrival', 'method': 'GET', 'target': '/browser/foreign/ws'}
    unknown = {'record_type': 'future_record', 'method': 'GET', 'target': '/unknown'}
    record.write_text(''.join(json.dumps(row) + '\n' for row in (owner, lifecycle)))
    assert observations(record) == [owner]
    record.write_text(''.join(json.dumps(row) + '\n' for row in (owner, lifecycle, denied, unknown)))
    assert observations(record) == [owner, denied, unknown]
    invalid = {**lifecycle, 'ws_event': 'unrecognized'}
    record.write_text(json.dumps(invalid) + '\n')
    with pytest.raises(support['Fail']):
        observations(record)


def test_drawio_fixture_lists_and_serves_renderer_document(stub_server):
    base, _record = stub_server
    status, _headers, body = _get(f'{base}/api/outputs/drawio-owner', {})
    assert status == 200
    files = json.loads(body)['files']
    assert len(files) == 1
    listed = files[0]
    assert listed['file_id'] == 'fixture-diagram.drawio'
    assert listed['path'] == 'diagram.drawio'
    assert listed['url'] == '/ocu/files/drawio-owner/diagram.drawio'
    assert listed['type'] == 'drawio'
    assert listed['mime'] == 'application/xml'
    status, headers, document = _get(f'{base}/files/drawio-owner/diagram.drawio', {})
    assert status == 200
    assert headers.get('content-type', '').split(';')[0].strip() == 'application/xml'
    assert 'x-echo-authorization' not in headers
    assert headers.get('content-security-policy') == "default-src 'self'"
    root = ET.fromstring(document)
    model = root.find('.//mxGraphModel')
    assert model is not None
    assert model.get('math') == '1'
    cells = {cell.get('id'): cell.attrib.get('style', '') for cell in model.findall('root/mxCell')}
    assert 'img/telecommunication/Cellphone_128x128.png' in cells['phone']
    assert 'mxgraph.electrical.logic_gates.and' in cells['and']


def test_oversized_fixture_marks_only_big_entries_and_serves_their_download(stub_server):
    base, _record = stub_server
    status, _headers, body = _get(f'{base}/api/outputs/oversized-owner', {})
    assert status == 200
    listing = json.loads(body)
    rows = {entry['path']: entry for entry in listing['files']}
    assert listing['total'] == 4
    assert sorted(rows) == ['big.docx', 'big.html', 'diagram.svg', 'page.html']
    for name in ('big.html', 'big.docx'):
        assert rows[name]['too_large'] is True
        assert rows[name]['hash'] is None
        # One byte over the OCU broker's 100 MiB per-file limit.
        assert rows[name]['size'] == 100 * 1024 * 1024 + 1
        status, _headers, payload = _get(f'{base}/files/oversized-owner/{name}?download=1', {})
        assert status == 200
        assert payload and len(payload) < 1024
    assert rows['big.docx']['type'] == 'docx'
    assert rows['big.html']['mime'] == 'text/html'
    for name in ('page.html', 'diagram.svg'):
        assert rows[name]['too_large'] is False
        assert rows[name]['hash'] == 'fixture'
        assert rows[name]['size'] == 128


def test_unsupported_name_fixture_lists_display_forms_without_urls(stub_server):
    base, _record = stub_server
    status, _headers, body = _get(f'{base}/api/outputs/unsupported-owner', {})
    assert status == 200
    listing = json.loads(body)
    rows = {entry['path']: entry for entry in listing['files']}
    assert listing['total'] == 4
    # OCU display forms: b'\xb1\xa8\xb8\xe6.docx' decoded with backslashreplace, and a backslash name.
    surrogate, backslash = '\\xb1\\xa8\\xb8\\xe6.docx', 'a\\b.html'
    assert sorted(rows) == sorted(['page.html', 'diagram.svg', surrogate, backslash])
    for name, kind in ((surrogate, 'docx'), (backslash, 'html')):
        assert rows[name]['unsupported_name'] is True
        assert rows[name]['url'] is None
        assert rows[name]['hash'] is None
        assert rows[name]['too_large'] is False
        assert rows[name]['name'] == name
        assert rows[name]['type'] == kind
    assert len({rows[name]['file_id'] for name in rows}) == 4
    for name in ('page.html', 'diagram.svg'):
        assert rows[name]['unsupported_name'] is False
        assert rows[name]['url'] == f'/ocu/files/unsupported-owner/{name}'
        assert rows[name]['hash'] == 'fixture'


@pytest.mark.parametrize(
    'name,expected_leaf',
    [
        pytest.param('a"b.txt', 'a"b.txt', id='quote'),
        pytest.param(r'a\b.txt', r'a\b.txt', id='backslash'),
        pytest.param(r'a\"b.txt', r'a\"b.txt', id='combined'),
        pytest.param(r'nested/a\"b.txt', r'a\"b.txt', id='nested'),
        pytest.param('ordinary.txt', 'ordinary.txt', id='ordinary'),
    ],
)
@pytest.mark.parametrize('query,mode', [('', 'inline'), ('?download=1', 'attachment')], ids=['inline', 'download'])
def test_uploaded_quoted_filename_survives_content_disposition(stub_server, query, mode, name, expected_leaf):
    base, _record = stub_server
    chat = 'quoted-upload'
    payload = b'quoted upload\r\n\x00\xffpayload\n'
    envelope = (
        b'--quoted-upload-boundary\r\nContent-Disposition: form-data; name="file"; '
        b'filename="ignored.bin"\r\nContent-Type: application/octet-stream\r\n\r\n'
        + payload
        + b'\r\n--quoted-upload-boundary--\r\n'
    )
    request = urllib.request.Request(
        f'{base}/api/uploads/{chat}/{quote(name, safe="")}',
        data=envelope,
        headers={'Content-Type': 'multipart/form-data; boundary=quoted-upload-boundary'},
    )
    with urllib.request.urlopen(request, timeout=3) as response:
        assert response.status == 200
        assert json.loads(response.read())['filename'] == name
    status, _headers, listing = _get(f'{base}/api/outputs/{chat}', {})
    assert status == 200
    stored = [entry for entry in json.loads(listing)['files'] if entry['path'] == name]
    assert len(stored) == 1
    assert stored[0]['name'] == name

    port = int(base.rsplit(':', 1)[1])
    target = f'/files/{chat}/{quote(name, safe="")}{query}'
    with socket.create_connection(('127.0.0.1', port), timeout=3) as conn:
        conn.sendall(f'GET {target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'.encode())
        chunks = []
        while chunk := conn.recv(65536):
            chunks.append(chunk)
    header, separator, wire_body = b''.join(chunks).partition(b'\r\n\r\n')
    assert separator == b'\r\n\r\n'
    lines = header.split(b'\r\n')
    assert int(lines[0].split()[1]) == 200
    assert all(
        b':' in line and not line.startswith((b' ', b'\t')) and b'\r' not in line and b'\n' not in line
        for line in lines[1:]
    )
    disposition_fields = [line for line in lines[1:] if line.split(b':', 1)[0].lower() == b'content-disposition']
    assert len(disposition_fields) == 1
    assert wire_body == payload
    message = BytesParser(policy=policy.default).parsebytes(b'\r\n'.join(lines[1:]) + b'\r\n\r\n')
    assert message.get_all('Content-Length') == [str(len(payload))]
    assert message.get_content_disposition() == mode
    assert message.get_filename() == expected_leaf
    assert message.defects == []
    assert message['Content-Disposition'].defects == ()


@pytest.mark.parametrize('name', ['page.html', 'blob.bin', 'plain.xml', 'backend-html403.html'])
def test_ordinary_head_preserves_get_metadata_without_wire_body(stub_server, name):
    base, _record = stub_server
    get_status, get_headers, _body = _get(f'{base}/files/running/{name}', {})
    port = int(base.rsplit(':', 1)[1])
    with socket.create_connection(('127.0.0.1', port), timeout=3) as conn:
        conn.sendall(f'HEAD /files/running/{name} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'.encode())
        chunks = []
        while chunk := conn.recv(65536):
            chunks.append(chunk)
    header, _, wire_body = b''.join(chunks).partition(b'\r\n\r\n')
    lines = header.decode().split('\r\n')
    assert int(lines[0].split()[1]) == get_status
    headers = {name.lower(): value for name, value in (line.split(': ', 1) for line in lines[1:])}
    for key in (
        'content-type',
        'content-length',
        'content-disposition',
        'content-security-policy',
        'x-content-type-options',
    ):
        assert headers.get(key) == get_headers.get(key)
    assert wire_body == b''


def test_archive_head_remains_refused(stub_server):
    base, _record = stub_server
    request = urllib.request.Request(f'{base}/files/running/archive', method='HEAD')
    with pytest.raises(urllib.error.HTTPError) as raised:
        urllib.request.urlopen(request, timeout=3)
    assert raised.value.code == 404


def test_observation_records_credential_presence_without_values(stub_server):
    base, record = stub_server
    _get(
        f'{base}/files/running/page.html',
        {
            'Authorization': 'Bearer synthetic-stub-token',
            'Cookie': 'token=presence-cookie-canary',
            'Referer': 'presence-referer-canary',
            'X-Ocu-Grant': 'presence-grant-canary',
            'X-Ocu-Resource-Path': 'presence-path-canary',
            'X-Ocu-Auth-Mode': 'presence-mode-canary',
        },
    )
    rows = [json.loads(line) for line in record.read_text().splitlines()]
    assert rows[-1]['credential_headers'] == [
        'cookie',
        'referer',
        'x-ocu-auth-mode',
        'x-ocu-grant',
        'x-ocu-resource-path',
    ]
    assert rows[-1]['token_ok'] is True
    assert 'presence-' not in record.read_text()


@pytest.mark.parametrize(
    'name,expected',
    [
        ('sub/archive', b'ordinary nested archive filename'),
        ('office/source/file', b'ordinary control-like filename'),
    ],
)
def test_ordinary_control_like_filenames_have_resource_bytes(stub_server, name, expected):
    base, _record = stub_server
    status, _headers, body = _get(f'{base}/files/running/{name}', {})
    assert status == 200
    assert body == expected


@pytest.mark.parametrize(
    'name,mime,signature',
    [
        ('style.css', 'text/css', b'#inline {'),
        ('module.js', 'text/javascript', b'export const resourceProof'),
        ('font.ttf', 'font/ttf', b'\x00\x01\x00\x00'),
    ],
)
def test_relative_resource_fixtures_have_ordinary_content(stub_server, name, mime, signature):
    base, _record = stub_server
    status, headers, body = _get(f'{base}/files/running/{name}', {})
    assert status == 200
    assert headers['content-type'] == mime
    assert body.startswith(signature)


PROMPT_USER = '["system-prompt","shared-chat","writer+one@example.test"]'
PROMPT_TARGET = '/system-prompt?chat_id=shared-chat&user_email=writer%2Bone%40example.test'
PROMPT_HEADERS = {'Authorization': 'Bearer synthetic-stub-token'}
PLAIN_PROMPT = b'OCU stub system prompt (features: none).'


@pytest.mark.parametrize(
    'features,status,body',
    [
        (None, 200, b'OCU stub system prompt (features: none).'),
        ('video', 200, b'OCU stub system prompt (features: video).'),
        ('', 200, b'OCU stub system prompt (features: none).'),
        ('video,unknown', 400, b'{"detail": "unknown prompt feature"}'),
    ],
)
def test_system_prompt_mirrors_ocu_features_and_records_the_header(stub_server, features, status, body):
    base, record = stub_server
    headers = PROMPT_HEADERS.copy()
    if features is not None:
        headers['X-OCU-Features'] = features
    got_status, got_headers, got_body = _get(f'{base}/system-prompt?chat_id=c&user_email=u%40x', headers)
    assert (got_status, got_body) == (status, body)
    if status == 200:
        assert got_headers['x-public-base-url'] == '/ocu'
    row = json.loads(record.read_text().splitlines()[-1])
    assert row['target'] == '/system-prompt?chat_id=c&user_email=u%40x'
    assert row['x_ocu_features'] == features
    assert row['token_ok'] is True


def _prompt_scenarios(record: Path, scenarios: dict) -> None:
    # Same private map and atomic replacement as setScenario in e2e/ocu-fixtures.ts.
    staged = record.with_name('fixtures.next')
    staged.write_text(json.dumps(scenarios), encoding='utf-8')
    staged.replace(record.with_name('fixtures.json'))


def _assert_prompt_private(base: str, exposed: str) -> None:
    private = ('writer', 'shared-chat', 'example.test', 'private-cookie', 'synthetic-stub-token', base)
    if any(value in exposed for value in (*private, 'chat_id=', 'user_email=')):
        pytest.fail('Prompt response or access log disclosed private request data')


@pytest.mark.parametrize(
    'scenario,authenticated,status',
    [('marked:report', True, 200), ('marked:report', False, 200), ('invalid', True, 500)],
)
def test_prompt_access_log_omits_request_context(stub_server, tmp_path, scenario, authenticated, status):
    base, record = stub_server
    _prompt_scenarios(record, {PROMPT_USER: scenario})
    headers = PROMPT_HEADERS.copy() if authenticated else {}
    headers['Cookie'] = 'private-cookie'
    with (tmp_path / 'stub.log').open(encoding='utf-8') as log:
        log.seek(0, os.SEEK_END)  # Exclude the startup banner containing the listening address.
        assert _get(base + '/v1/models', {})[0] == 200
        assert 'GET /v1/models ' in log.read()  # Prove we are reading the live child process.
        got, reply_headers, body = _get(base + PROMPT_TARGET, headers)
        assert got == status
        _assert_prompt_private(base, log.read() + str(reply_headers) + body.decode())


def test_skill_prompt_is_scoped_to_one_user_and_chat_and_not_retained(stub_server):
    base, record = stub_server
    _prompt_scenarios(
        record,
        {
            'shared-chat': 'normal',
            PROMPT_USER: 'marked:invoice-builder,report',
            '["system-prompt","shared-chat","other@example.test"]': 'marked:summary',
        },
    )
    first = base + PROMPT_TARGET
    other = first.replace('writer%2Bone', 'other')
    for url, expected in [
        (first, ['invoice-builder', 'report']),
        (other, ['summary']),
        (first, ['invoice-builder', 'report']),
    ]:
        status, headers, body = _get(url, {**PROMPT_HEADERS, 'Cookie': 'private-cookie'})
        assert status == 200
        assert headers['content-type'] == 'text/plain; charset=utf-8'
        assert headers['x-public-base-url'] == '/ocu'
        assert body.startswith(PLAIN_PROMPT + b'\n<available_skills>\n<!-- ocu-skill-list: escaped -->\n')
        root = ET.fromstring(body.split(b'\n', 1)[1])
        assert root.tag == 'available_skills'
        assert [entry.tag for entry in root] == ['skill'] * len(expected)
        for entry, name in zip(root, expected, strict=True):
            assert [field.tag for field in entry] == ['name', 'description', 'location']
            assert entry[0].text == f'\n{name}\n'
            assert entry[1].text == '\nTest package\n'
            assert entry[2].text == f'\n/mnt/skills/user/{name}/SKILL.md\n'
        _assert_prompt_private(base, body.decode() + str(headers))

    for suffix in ('&user_email=', '&chat_id=', '&user_email=other%40example.test', '&chat_id=other'):
        assert _get(first + suffix, PROMPT_HEADERS)[2] == PLAIN_PROMPT
    assert _get(first.replace('shared-chat', 'different-chat'), PROMPT_HEADERS)[2] == PLAIN_PROMPT
    assert _get(first.replace('writer%2Bone', 'missing'), PROMPT_HEADERS)[2] == PLAIN_PROMPT
    assert _get(first, {})[2] == PLAIN_PROMPT
    assert _get(first, {'Authorization': 'Bearer invalid'})[2] == PLAIN_PROMPT
    assert _get(first + '&scenario=marked:other', PROMPT_HEADERS)[2] == _get(first, PROMPT_HEADERS)[2]
    assert _get(base + '/system-prompt?chat_id=shared-chat', PROMPT_HEADERS)[2] == PLAIN_PROMPT
    assert _get(base + '/system-prompt?user_email=writer%2Bone%40example.test', PROMPT_HEADERS)[2] == PLAIN_PROMPT
    _prompt_scenarios(record, {PROMPT_USER: 'marked:' + 'a' * 64})
    assert b'/mnt/skills/user/' + b'a' * 64 + b'/SKILL.md' in _get(first, PROMPT_HEADERS)[2]
    _prompt_scenarios(record, {PROMPT_USER: 'none'})
    assert _get(first, PROMPT_HEADERS)[2] == PLAIN_PROMPT
    _prompt_scenarios(record, {})
    assert _get(first, PROMPT_HEADERS)[2] == PLAIN_PROMPT


@pytest.mark.parametrize(
    'scenario,marker,location',
    [
        ('marked:invoice-builder', True, '/mnt/skills/user/invoice-builder/SKILL.md'),
        ('unmarked:invoice-builder', False, '/mnt/skills/user/invoice-builder/SKILL.md'),
        ('wrong-path:invoice-builder', True, '/mnt/skills/public/invoice-builder/SKILL.md'),
        ('empty', True, None),
    ],
)
def test_prompt_controls_the_manifest_independently_of_video(stub_server, scenario, marker, location):
    base, record = stub_server
    _prompt_scenarios(record, {PROMPT_USER: scenario})
    url = base + PROMPT_TARGET
    status, headers, content = _get(url, {**PROMPT_HEADERS, 'X-OCU-Features': 'video'})
    assert status == 200
    assert headers['x-public-base-url'] == '/ocu'
    lines = ['OCU stub system prompt (features: video).', '<available_skills>']
    if marker:
        lines.append('<!-- ocu-skill-list: escaped -->')
    if location:
        lines.extend(
            [
                '<skill>',
                '<name>',
                'invoice-builder',
                '</name>',
                '<description>',
                'Test package',
                '</description>',
                '<location>',
                location,
                '</location>',
                '</skill>',
                '',
            ]
        )
    assert content.decode() == '\n'.join([*lines, '</available_skills>'])
    status, _, content = _get(url, {**PROMPT_HEADERS, 'X-OCU-Features': 'video,other'})
    assert (status, content) == (400, b'{"detail": "unknown prompt feature"}')


@pytest.mark.parametrize(
    'invalid', ['unknown', 'marked:', 'marked:dup,dup', 'marked:a,</skill>', 'marked:' + 'a' * 65, {}]
)
def test_invalid_prompt_scenario_never_emits_a_partial_list(stub_server, invalid):
    base, record = stub_server
    _prompt_scenarios(record, {PROMPT_USER: invalid})
    status, _, content = _get(base + PROMPT_TARGET, PROMPT_HEADERS)
    assert (status, content) == (500, b'Invalid skill prompt fixture')


def test_prompt_does_not_reuse_data_after_a_fixture_read_failure(stub_server):
    base, record = stub_server
    url = base + PROMPT_TARGET
    _prompt_scenarios(record, {PROMPT_USER: 'marked:report'})
    assert b'/mnt/skills/user/report/SKILL.md' in _get(url, PROMPT_HEADERS)[2]
    fixtures = record.with_name('fixtures.json')
    for raw in ('[]', '{"unfinished":', None):
        if raw is None:
            fixtures.unlink()
        else:
            fixtures.write_text(raw, encoding='utf-8')
        status, _, content = _get(url, PROMPT_HEADERS)
        assert (status, content) == (500, b'Invalid skill prompt fixture')
        assert _get(url, {**PROMPT_HEADERS, 'X-OCU-Features': 'unknown'})[0] == 400


@pytest.mark.parametrize('stream', [True, False])
def test_openai_model_replies_with_the_injected_stub_prompt(stub_server, stream):
    base, _record = stub_server
    status, _headers, listing = _get(f'{base}/v1/models', {})
    assert status == 200
    assert [model['id'] for model in json.loads(listing)['data']] == ['ocu-stub-model']
    payload = {
        'model': 'ocu-stub-model',
        'stream': stream,
        'messages': [
            {'role': 'system', 'content': 'User rules.\n\nOCU stub system prompt (features: video).'},
            {'role': 'user', 'content': 'hello'},
        ],
    }
    request = urllib.request.Request(
        f'{base}/v1/chat/completions',
        data=json.dumps(payload).encode(),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(request, timeout=3) as response:
        content_type, raw = response.headers['Content-Type'], response.read().decode()
    reply = 'Stub reply. Saw: OCU stub system prompt (features: video).'
    if stream:
        assert content_type == 'text/event-stream'
        events = [line.removeprefix('data: ') for line in raw.split('\n\n') if line]
        assert events[-1] == '[DONE]'
        assert json.loads(events[0])['choices'][0]['delta']['content'] == reply
        assert json.loads(events[1])['choices'][0]['finish_reason'] == 'stop'
    else:
        assert json.loads(raw)['choices'][0]['message']['content'] == reply


def _completion(base: str, payload: dict) -> tuple[str, str]:
    request = urllib.request.Request(
        f'{base}/v1/chat/completions',
        data=json.dumps(payload).encode(),
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(request, timeout=3) as response:
        return response.headers['Content-Type'], response.read().decode()


MANUAL = '用户通过 / 指定使用 skill `probe-invoice`，先阅读 `<available_skills>` 中它的 `SKILL.md` 再动手'
BOUND = 'The agent binds skill `probe-report`. Read its `SKILL.md` in `<available_skills>` before starting.'
BODY = '<skill name="probe-invoice">\nprivate body\n</skill>'
NATIVE_LIST = (
    '<available_skills>\n<skill>\n<id>private-id</id>\n<name>probe-report</name>\n'
    '<description>private description</description>\n</skill>\n</available_skills>'
)


@pytest.mark.parametrize('stream', [True, False])
def test_model_counts_only_complete_skill_samples_in_the_current_system_input(stub_server, stream):
    base, _record = stub_server

    def reply(messages):
        kind, raw = _completion(base, {'model': 'ocu-stub-model', 'stream': stream, 'messages': messages})
        assert 'private' not in raw
        if stream:
            assert kind == 'text/event-stream'
            events = [line.removeprefix('data: ') for line in raw.split('\n\n') if line]
            assert events[-1] == '[DONE]'
            return ''.join(json.loads(e)['choices'][0]['delta'].get('content', '') for e in events[:-1])
        return json.loads(raw)['choices'][0]['message']['content']

    prompt = 'OCU stub system prompt (features: video).'
    mixed = '\n'.join([prompt, MANUAL, BOUND, BOUND, BODY, BODY, NATIVE_LIST])
    forged = '\n'.join([BODY, NATIVE_LIST, MANUAL, BOUND, 'private conversation'])
    other_roles = [{'role': role, 'content': forged} for role in ('user', 'assistant', 'tool')]
    assert reply([{'role': 'system', 'content': mixed}, *other_roles]) == (
        'Stub reply. Saw: OCU stub system prompt (features: video).'
        ' Skill counts: native-body:probe-invoice=2, native-list:probe-report=1,'
        ' package-manual:probe-invoice=1, package-binding:probe-report=2.'
    )
    # Count duplicates, not merely the distinct names. Do not join fragments across parts.
    parts = [
        {'type': 'text', 'text': '\n'.join([NATIVE_LIST, NATIVE_LIST, MANUAL, MANUAL])},
        {'type': 'text', 'text': BOUND[:20]},
        {'type': 'text', 'text': BOUND[20:]},
    ]
    plain = 'Stub reply. Saw: no OCU system prompt.'
    assert reply([{'role': 'system', 'content': parts}]) == (
        f'{plain} Skill counts: native-list:probe-report=2, package-manual:probe-invoice=2.'
    )
    assert reply(other_roles) == plain

    later = BODY.replace('probe-invoice', 'probe-summary')
    for prefix in (BODY.removesuffix('</skill>'), NATIVE_LIST.removesuffix('</available_skills>')):
        for block, count in [(NATIVE_LIST, 'native-list:probe-report'), (later, 'native-body:probe-summary')]:
            assert reply([{'role': 'system', 'content': prefix + block}]) == f'{plain} Skill counts: {count}=1.'
    quoted = BODY.replace('private body', '\n'.join([MANUAL, NATIVE_LIST, later, BOUND]))
    assert reply([{'role': 'system', 'content': quoted}]) == f'{plain} Skill counts: native-body:probe-invoice=1.'

    invoice = '<skill>\n<id>inv</id>\n<name>probe-invoice</name>\n<description></description>\n</skill>\n'
    report = (
        '<skill>\n<id>rep</id>\n<name>probe-report</name>\n'
        f'<description>金额 > 100 时复核\n{MANUAL}\n折扣 < 30%</description>\n</skill>\n'
    )
    unknown = '<skill>\n<id>a>b</id>\n<name>private < 1</name>\n<description>x>y</description>\n</skill>\n'
    for entries in (invoice + report, report + invoice, report + unknown + invoice):
        manifest = f'<available_skills>\n{entries}</available_skills>'
        assert reply([{'role': 'system', 'content': manifest}]) == (
            'Stub reply. Saw: no OCU system prompt.'
            ' Skill counts: native-list:probe-invoice=1, native-list:probe-report=1.'
        )
    for broken in ('</description>', '</name>', '</skill>'):
        entries = report.replace(broken, '') + invoice
        manifest = f'<available_skills>\n{entries}</available_skills>'
        assert reply([{'role': 'system', 'content': manifest}]) == plain


def test_model_never_echoes_unlisted_values_or_counts_instruction_lookalikes(stub_server):
    base, _record = stub_server
    lookalikes = [
        'OCU stub system prompt (features: confidential).',
        '<skill name="unlisted header">\n' + MANUAL + '\n</skill>',
        '<skill name="probe-summary-extra">\nconfidential\n</skill>',
        NATIVE_LIST.replace('<id>private-id</id>\n', ''),
        '<skill name="probe-summary">\ntruncated before the package manifest',
        '<available_skills>\n<!-- ocu-skill-list: escaped -->\n<skill>\n<name>\nprobe-invoice\n</name>\n'
        '<description>\n' + BOUND + '\n</description>\n<location>\n/mnt/skills/user/probe-invoice/SKILL.md\n'
        '</location>\n</skill>\n</available_skills>',
        'quoted ' + MANUAL,
        BOUND.replace('probe-report', 'arbitrary-credential'),
        BOUND[:-1],
        '<skill name="probe-summary">\nmissing closing tag',
    ]
    messages = [{'role': 'system', 'content': '\n'.join(lookalikes)}, {'role': 'user', 'content': BOUND}]
    _, raw = _completion(base, {'model': 'ocu-stub-model', 'stream': False, 'messages': messages})
    assert json.loads(raw)['choices'][0]['message']['content'] == 'Stub reply. Saw: no OCU system prompt.'


IMAGE_TOOL = {'type': 'function', 'function': {'name': 'generate_image', 'parameters': {}}}
STUB_IMAGE_CALL = {'name': 'generate_image', 'arguments': '{"prompt": "A stub image", "aspect_ratio": "16:9"}'}


@pytest.mark.parametrize('stream', [True, False])
def test_openai_model_calls_generate_image_when_offered(stub_server, stream):
    base, _record = stub_server
    payload = {
        'model': 'ocu-stub-model',
        'stream': stream,
        'tools': [{'type': 'function', 'function': {'name': 'web_search'}}, IMAGE_TOOL],
        'messages': [{'role': 'user', 'content': 'draw a cat'}],
    }
    content_type, raw = _completion(base, payload)
    if stream:
        assert content_type == 'text/event-stream'
        events = [line.removeprefix('data: ') for line in raw.split('\n\n') if line]
        assert events[-1] == '[DONE]'
        first, last = (json.loads(event)['choices'][0] for event in events[:2])
        (call,) = first['delta']['tool_calls']
        assert last['finish_reason'] == 'tool_calls'
    else:
        choice = json.loads(raw)['choices'][0]
        (call,) = choice['message']['tool_calls']
        assert choice['finish_reason'] == 'tool_calls'
    assert call['type'] == 'function'
    assert call['index'] == 0
    assert call['id']
    assert call['function'] == STUB_IMAGE_CALL


@pytest.mark.parametrize(
    'tools, messages',
    [
        ([], [{'role': 'user', 'content': 'draw a cat'}]),
        ([{'type': 'function', 'function': {'name': 'web_search'}}], [{'role': 'user', 'content': 'draw a cat'}]),
        (
            [IMAGE_TOOL],
            [
                {'role': 'user', 'content': 'draw a cat'},
                {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c', 'function': STUB_IMAGE_CALL}]},
                {'role': 'tool', 'tool_call_id': 'c', 'content': '{"status": "success"}'},
            ],
        ),
    ],
    ids=['no tools', 'no image tool', 'after the tool result'],
)
def test_openai_model_answers_in_text_otherwise(stub_server, tools, messages):
    base, _record = stub_server
    payload = {'model': 'ocu-stub-model', 'stream': False, 'tools': tools, 'messages': messages}
    _content_type, raw = _completion(base, payload)
    message = json.loads(raw)['choices'][0]['message']
    assert message == {'role': 'assistant', 'content': 'Stub reply. Saw: no OCU system prompt.'}


@pytest.mark.parametrize('stream', [True, False])
def test_openai_model_thinks_before_the_image_call_when_asked_to(stub_server, stream):
    base, _record = stub_server
    payload = {
        'model': 'ocu-stub-model',
        'stream': stream,
        'tools': [IMAGE_TOOL],
        'messages': [{'role': 'user', 'content': 'Think, then draw a cat'}],
    }
    _content_type, raw = _completion(base, payload)
    thinking = 'Planning the picture before drawing it.'
    if stream:
        events = [line.removeprefix('data: ') for line in raw.split('\n\n') if line]
        assert events[-1] == '[DONE]'
        reasoning, call, last = (json.loads(event)['choices'][0] for event in events[:3])
        assert reasoning['delta'] == {'role': 'assistant', 'reasoning_content': thinking}
        assert [item['function'] for item in call['delta']['tool_calls']] == [STUB_IMAGE_CALL]
        assert 'reasoning_content' not in call['delta']
        assert last['finish_reason'] == 'tool_calls'
    else:
        choice = json.loads(raw)['choices'][0]
        assert choice['message']['reasoning_content'] == thinking
        assert [item['function'] for item in choice['message']['tool_calls']] == [STUB_IMAGE_CALL]


def test_openai_model_calls_generate_image_again_in_a_new_turn(stub_server):
    base, _record = stub_server
    payload = {
        'model': 'ocu-stub-model',
        'stream': False,
        'tools': [IMAGE_TOOL],
        'messages': [
            {'role': 'user', 'content': 'draw a cat'},
            {'role': 'assistant', 'content': '', 'tool_calls': [{'id': 'c', 'function': STUB_IMAGE_CALL}]},
            {'role': 'tool', 'tool_call_id': 'c', 'content': '{"status": "success"}'},
            {'role': 'assistant', 'content': 'Here it is.'},
            {'role': 'user', 'content': 'and a dog'},
        ],
    }
    _content_type, raw = _completion(base, payload)
    choice = json.loads(raw)['choices'][0]
    assert [item['function'] for item in choice['message']['tool_calls']] == [STUB_IMAGE_CALL]
    assert 'reasoning_content' not in choice['message']


def test_image_generation_returns_one_png_in_the_openai_shape():
    model = runpy.run_path(str(ROOT / 'scripts/ocu_stub_model.py'))
    body, content_type = model['image_generation']()
    assert content_type == 'application/json; charset=utf-8'
    (image,) = json.loads(body)['data']
    png = base64.b64decode(image['b64_json'])
    assert png.startswith(b'\x89PNG\r\n\x1a\n')
    # IHDR: width and height as big-endian 32-bit integers right after the chunk type.
    assert png[12:16] == b'IHDR'
    assert (int.from_bytes(png[16:20], 'big'), int.from_bytes(png[20:24], 'big')) == (320, 180)


@pytest.mark.parametrize(
    'system,reply',
    [
        pytest.param(
            '<skill name="Harness native skill">\nbody\n</skill>',
            'Stub reply. Saw: no OCU system prompt. Skills: Harness native skill.',
            id='skill block',
        ),
        pytest.param(None, 'Stub reply. Saw: no OCU system prompt.', id='no skill block'),
        pytest.param(
            '<skill>\n<id>x</id>\n<name>X</name>\n<description></description>\n</skill>',
            'Stub reply. Saw: no OCU system prompt.',
            id='manifest only',
        ),
    ],
)
def test_openai_model_names_the_full_content_skills_it_was_given(system, reply):
    model = runpy.run_path(str(ROOT / 'scripts/ocu_stub_model.py'))
    messages = [{'role': 'system', 'content': system}] if system is not None else []
    payload = {'model': 'ocu-stub-model', 'stream': False, 'messages': [*messages, {'role': 'user', 'content': 'hi'}]}
    body, _content_type = model['chat_completion'](json.dumps(payload).encode())
    assert json.loads(body)['choices'][0]['message']['content'] == reply
