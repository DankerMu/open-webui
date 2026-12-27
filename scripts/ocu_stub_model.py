"""OCU /system-prompt and an OpenAI-compatible model, so a browser send runs the real filter chain."""

from __future__ import annotations

import base64
import json
import re
import struct
import zlib
from collections import Counter
from collections.abc import Callable, Iterator

STUB_MODEL = 'ocu-stub-model'
PROMPT_RE = re.compile(r'OCU stub system prompt \(features: (?:none|video)\)\.')
PACKAGE_NAME = re.compile(r'[a-z0-9][a-z0-9-]{0,63}')

# The browser fixtures use the same names across kinds. Never echo arbitrary model input.
SAMPLES = ('probe-invoice', 'probe-report', 'probe-summary')
LEGACY_SAMPLE = 'Harness native skill'
BODY_TAGS = {f'<skill name="{name}">': name for name in (*SAMPLES, LEGACY_SAMPLE)}
# WebUI interpolates raw field text. Line boundaries delimit the id and name, while
# descriptions can contain newlines, comparisons and quoted package instructions.
NATIVE_ENTRY = re.compile(
    r'<skill>\n<id>([^\n]+)</id>\n<name>(?P<name>[^\n]+)</name>\n<description>(.*?)</description>\n</skill>\n',
    re.DOTALL,
)
NATIVE_TAG = re.compile(r'</?(?:skill|id|name|description)>')
INSTRUCTIONS = {
    sentence.format(name=name): (source, name)
    for source, sentence in (
        ('package-manual', '用户通过 / 指定使用 skill `{name}`，先阅读 `<available_skills>` 中它的 `SKILL.md` 再动手'),
        (
            'package-binding',
            'The agent binds skill `{name}`. Read its `SKILL.md` in `<available_skills>` before starting.',
        ),
    )
    for name in SAMPLES
}


def _manifest(scenario: str) -> str:
    if scenario == 'none':
        return ''
    if not isinstance(scenario, str):
        raise ValueError('Invalid manifest scenario')
    mode, _, values = scenario.partition(':')
    names = [] if scenario == 'empty' else values.split(',')
    if scenario != 'empty' and mode not in ('marked', 'unmarked', 'wrong-path'):
        raise ValueError('Unknown manifest scenario')
    # Only fixture slugs reach XML. Never interpolate query values or free-form prompt fragments.
    if len(set(names)) != len(names) or not all(PACKAGE_NAME.fullmatch(name) for name in names):
        raise ValueError('Invalid manifest names')
    lines = ['<available_skills>']
    if mode != 'unmarked':
        lines.append('<!-- ocu-skill-list: escaped -->')
    category = 'public' if mode == 'wrong-path' else 'user'
    for name in names:
        lines.append(
            f'<skill>\n<name>\n{name}\n</name>\n<description>\nTest package\n</description>\n'
            f'<location>\n/mnt/skills/{category}/{name}/SKILL.md\n</location>\n</skill>\n'
        )
    lines.append('</available_skills>')
    return '\n' + '\n'.join(lines)


def _prompt_scenario(query: dict[str, list[str]], scenarios: Callable[[], dict]) -> str:
    chat = query.get('chat_id', [])
    user = query.get('user_email', [])
    if len(chat) != 1 or len(user) != 1 or not chat[0] or not user[0]:
        return 'none'
    # Match JSON.stringify in the browser fixtures, with no fallback across chats or users.
    key = json.dumps(['system-prompt', chat[0], user[0]], ensure_ascii=False, separators=(',', ':'))
    return scenarios().get(key, 'none')


def system_prompt(
    header: str | None, prefix: str, query: dict[str, list[str]], scenarios: Callable[[], dict]
) -> tuple[int, bytes, str, dict[str, str]]:
    """Mirror OCU's parse_prompt_features: only video is known, anything else fails loud."""
    names = [name.strip() for name in header.split(',')] if header and header.strip() else []
    if any(name != 'video' for name in names):
        return 400, b'{"detail": "unknown prompt feature"}', 'application/json; charset=utf-8', {}
    prompt = f'OCU stub system prompt (features: {",".join(names) or "none"}).'
    try:
        prompt += _manifest(_prompt_scenario(query, scenarios))
    except (ValueError, OSError, RecursionError):
        return 500, b'Invalid skill prompt fixture', 'text/plain; charset=utf-8', {}
    return 200, prompt.encode(), 'text/plain; charset=utf-8', {'X-Public-Base-URL': prefix}


# The call a native-function-calling model makes when WebUI offers generate_image.
IMAGE_CALL = {
    'index': 0,
    'id': 'call_stub_generate_image',
    'type': 'function',
    'function': {'name': 'generate_image', 'arguments': '{"prompt": "A stub image", "aspect_ratio": "16:9"}'},
}


# A reasoning model's thinking before the call; WebUI groups it with the call into one collapsed row.
THINKING = 'Planning the picture before drawing it.'


def _last_turn(request: dict) -> list[dict]:
    """The latest user message and everything after it."""
    messages = request.get('messages', [])
    users = [index for index, message in enumerate(messages) if message.get('role') == 'user']
    return messages[users[-1] :] if users else messages


def _calls_image_tool(request: dict) -> bool:
    """Call generate_image once per user turn when it is offered; after the tool result, answer in text."""
    offered = {tool.get('function', {}).get('name') for tool in request.get('tools') or []}
    answered = any(message.get('role') == 'tool' for message in _last_turn(request))
    return 'generate_image' in offered and not answered


def _thinks_first(request: dict) -> bool:
    """A user message that says "think" gets the call after a reasoning block."""
    content = _last_turn(request)[0].get('content') if _last_turn(request) else None
    return isinstance(content, str) and 'think' in content.lower()


def _png(width: int, height: int, rgb: tuple[int, int, int]) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))

    rows = b''.join(b'\x00' + bytes(rgb) * width for _ in range(height))
    header = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def image_generation() -> tuple[bytes, str]:
    """An OpenAI /images/generations reply: one 320x180 (16:9) orange PNG as b64_json."""
    image = base64.b64encode(_png(320, 180, (251, 146, 60))).decode()
    return json.dumps({'created': 0, 'data': [{'b64_json': image}]}).encode(), 'application/json; charset=utf-8'


def model_list() -> dict:
    return {'object': 'list', 'data': [{'id': STUB_MODEL, 'object': 'model', 'owned_by': 'ocu-stub'}]}


def _system_texts(messages: list[dict]) -> Iterator[str]:
    for message in messages:
        if message.get('role') != 'system':
            continue
        content = message.get('content')
        if isinstance(content, str):
            yield content
        elif isinstance(content, list):
            for part in content:
                if isinstance(part, dict) and part.get('type') == 'text' and isinstance(part.get('text'), str):
                    yield part['text']


def _system_sections(text: str) -> Iterator[tuple[str, str]]:
    """Pair standalone delimiters before counting, without rescanning nested examples."""
    lines = text.split('\n')
    openings: list[tuple[int, str]] = []
    ends: dict[int, int] = {}
    for i, line in enumerate(lines):
        if line.startswith('<skill name="'):
            openings.append((i, '</skill>'))
        elif line == '<available_skills>':
            openings.append((i, '</available_skills>'))
        elif openings and line == openings[-1][1]:
            start, _ = openings.pop()
            ends[start] = i

    # An intact outer block owns any quoted blocks. For a truncated one, ignore
    # loose text (including quoted instructions) until the next complete block.
    incomplete = {start for start, _ in openings}
    skip_text = False
    i = 0
    while i < len(lines):
        if i in ends:
            end = ends[i]
            yield lines[i], ''.join(line + '\n' for line in lines[i + 1 : end])
            skip_text = False
            i = end
        elif i in incomplete:
            skip_text = True
        elif not skip_text:
            yield lines[i], ''
        i += 1


def _native_entries(block: str) -> list[str]:
    # WebUI's manifest has an id and an inline name. OCU's path listing is not a binding.
    names = []
    pos = 0
    while pos < len(block):
        entry = NATIVE_ENTRY.match(block, pos)
        # A missing closing tag must not let this match absorb the next entry.
        if not entry or any(NATIVE_TAG.search(value) for value in entry.groups()):
            return []
        if entry['name'] in SAMPLES:
            names.append(entry['name'])
        pos = entry.end()
    return names


def _model_reply(messages: list[dict]) -> str:
    counts = Counter()
    seen = None
    for text in _system_texts(messages):
        for line, block in _system_sections(text):
            if line in BODY_TAGS and block.strip():
                counts['native-body', BODY_TAGS[line]] += 1
            elif line == '<available_skills>':
                for name in _native_entries(block):
                    counts['native-list', name] += 1
            elif line in INSTRUCTIONS:
                counts[INSTRUCTIONS[line]] += 1
            else:
                seen = seen or PROMPT_RE.search(line)
    reply = f'Stub reply. Saw: {seen.group(0) if seen else "no OCU system prompt."}'
    if counts.pop(('native-body', LEGACY_SAMPLE), 0):
        reply += f' Skills: {LEGACY_SAMPLE}.'
    if counts:
        values = [
            f'{source}:{name}={counts[source, name]}'
            for source in ('native-body', 'native-list', 'package-manual', 'package-binding')
            for name in SAMPLES
            if counts[source, name]
        ]
        reply += f' Skill counts: {", ".join(values)}.'
    return reply


def chat_completion(payload: bytes) -> tuple[bytes, str]:
    """Expose only controlled system-message observations in ordinary and streaming text replies."""
    request = json.loads(payload or b'{}')
    reply = _model_reply(request.get('messages', []))
    message, finish = {'role': 'assistant', 'content': reply}, 'stop'
    if _calls_image_tool(request):
        message, finish = {'role': 'assistant', 'content': None, 'tool_calls': [IMAGE_CALL]}, 'tool_calls'
        if _thinks_first(request):
            message['reasoning_content'] = THINKING
    if not request.get('stream'):
        choice = {'index': 0, 'message': message, 'finish_reason': finish}
        body = {'object': 'chat.completion', 'model': STUB_MODEL, 'choices': [choice]}
        return json.dumps(body).encode(), 'application/json; charset=utf-8'
    # Streamed, the reasoning arrives in its own chunk before the call, as a reasoning model sends it.
    deltas = [{'role': 'assistant', 'reasoning_content': THINKING}] if 'reasoning_content' in message else []
    deltas.append({key: value for key, value in message.items() if value is not None and key != 'reasoning_content'})
    chunks = (
        *({'index': 0, 'delta': delta, 'finish_reason': None} for delta in deltas),
        {'index': 0, 'delta': {}, 'finish_reason': finish},
    )
    events = ''.join(
        f'data: {json.dumps({"object": "chat.completion.chunk", "model": STUB_MODEL, "choices": [chunk]})}\n\n'
        for chunk in chunks
    )
    return (events + 'data: [DONE]\n\n').encode(), 'text/event-stream'
