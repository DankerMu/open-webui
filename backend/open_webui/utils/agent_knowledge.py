from copy import deepcopy
from dataclasses import dataclass, replace
from functools import partial
from html import escape
from types import SimpleNamespace

from open_webui.internal.db import get_async_db_context
from open_webui.models.chats import Chats
from open_webui.models.files import File
from open_webui.models.folders import FolderModel, Folders
from open_webui.models.knowledge import KnowledgeFile
from open_webui.models.models import Model, ModelMeta, uses_personal_knowledge
from open_webui.models.notes import Notes
from open_webui.models.users import UserModel
from open_webui.utils.access_control.files import get_owner_accessible_folder_files
from open_webui.utils.access_control.folders import has_folder_access
from open_webui.utils.chat_id import is_saved_chat_id, is_temporary_chat_id
from open_webui.utils.misc import get_output_text
from pydantic import ValidationError
from sqlalchemy import select

READERS = frozenset(
    'edit_image kb_exec list_knowledge search_knowledge_files grep_knowledge_files query_knowledge_files '
    'list_knowledge_bases search_knowledge_bases query_knowledge_bases view_knowledge_file '
    'list_chat_files query_chat_files grep_chat_files view_file search_notes view_note replace_note_content'.split()
)


def chat_file_entries(files, scope=None):
    # Streaming and resumed tool calls rebind __files__ from chat metadata. Keep the verified turn instead.
    entries = {}
    for item in scope.items if scope else files or []:
        if isinstance(item, dict) and item.get('type', 'file') == 'file':
            fid = item.get('id') or item.get('url')
            if isinstance(fid, str) and fid and not fid.startswith(('http://', 'https://', 'data:')):
                entries.setdefault(fid, item)
    return entries


def distinct_files(files, scope):
    """Keep every library path until the directory filter runs, then count each scoped file once."""
    return list({f['id']: f for f in files}.values()) if scope else files


class AmbiguousDirectory(Exception):
    """Several distinct directories in one library share the same display path."""


@dataclass
class RequestKnowledge:
    folder: FolderModel | None
    items: list[dict]
    delegated: set[tuple[str, str]]
    attachments: set[str]
    native: bool

    def chat_only(self):
        items = [i for i in self.items if i['type'] == 'file' and i['id'] in self.attachments]
        return replace(self, items=items)

    def attach_files(self, message):
        tags = [
            f'<file type="file" id="{escape(item["id"])}" name="{escape(item["name"])}"/>'
            for item in self.chat_only().items
        ]
        if tags and message:
            text = '<attached_files>\n' + '\n'.join(tags) + '\n</attached_files>\n\n'
            body = message.get('content') or ''
            message['content'] = [dict(type='text', text=text), *body] if isinstance(body, list) else text + body

    @staticmethod
    def directory_id(path, display_paths):
        ids = [key for key, display in display_paths.items() if display.strip('/') == path]
        if len(ids) > 1:
            raise AmbiguousDirectory
        return next(iter(ids), None)

    async def directory_files(self, library=None):
        """Only metadata until commands finish filtering, disambiguation and limit checks."""
        query = select(File.id, File.filename, File.meta, File.updated_at)
        if library is None:
            ids = [i['id'] for i in self.items if i['type'] == 'file']
            query = query.where(File.id.in_(ids))
        elif not any(i['type'] == 'collection' and i['id'] == library for i in self.items):
            return []
        else:
            query = query.add_columns(KnowledgeFile.directory_id).join(KnowledgeFile)
            query = query.where(KnowledgeFile.knowledge_id == library)
        async with get_async_db_context() as db:
            return [(row, None if library is None else row.directory_id) for row in await db.execute(query)]

    async def _readable_notes(self, user, db, target=None):
        from open_webui.routers.agents import read_attached_knowledge

        refs = [r for r in _references(self.items) if r.type == 'note' and (target is None or target == r.id)]
        if not refs:
            return []
        names = await read_attached_knowledge(refs, UserModel(**user), db, ())
        return [key for _, key in names]

    async def matching_note(self, note_id, user):
        from open_webui.routers.agents import knowledge_snapshot

        if not isinstance(note_id, str):
            return None
        async with knowledge_snapshot() as db:
            if note_id not in await self._readable_notes(user, db, note_id):
                return None
            return await Notes.get_note_by_id(note_id, db=db)

    async def search_notes(self, user, filters, count):
        from open_webui.routers.agents import knowledge_snapshot

        if count <= 0:
            return []
        async with knowledge_snapshot() as db:
            ids = await self._readable_notes(user, db)
            if not ids:
                return []
            result = await Notes.search_notes(user['id'], dict(filters, note_ids=ids), limit=count * 3, db=db)
            return result.items

    async def matching_file(self, file_id):
        query = select(File).where(File.id == file_id)
        if not any(item['type'] == 'file' and item['id'] == file_id for item in self.items):
            libraries = [item['id'] for item in self.items if item['type'] == 'collection']
            query = query.join(KnowledgeFile).where(KnowledgeFile.knowledge_id.in_(libraries))
        async with get_async_db_context() as db:
            return await db.scalar(query)

    async def query(self, request, user, query, targets, count):
        from open_webui.retrieval.utils import get_sources_from_items, merge_and_sort_query_results

        if count <= 0 or (targets and not isinstance(targets, list)):
            return []
        items = [i for i in self.items if not targets or (i['type'] == 'collection' and i['id'] in targets)]

        def embed(q, prefix):
            return request.app.state.EMBEDDING_FUNCTION(q, prefix=prefix, user=user)

        sources = await get_sources_from_items(
            request, items, [query], embed, count, None, None, None, None, False, user=user, scope=self
        )
        chunks, ranked, external = [], [], []
        for source in sources:
            docs, metas, scores = source['document'], source['metadata'], source.get('distances')
            item = source['source']
            if scores and not metas[0].get('external'):
                ranked.append(dict(documents=[docs], metadatas=[metas], distances=[scores]))
                continue
            for i, (doc, meta) in enumerate(zip(docs, metas, strict=True)):
                if item['type'] == 'note':
                    chunk = dict(type='note', note_id=item['id'], source=item['name'])
                elif meta.get('external'):
                    key = item['id']
                    chunk = dict(type='external', knowledge_id=key, file_id=f'external-{key}', source=item['name'])
                else:
                    chunk = dict(file_id=meta['file_id'], source=meta['source'])
                if scores:
                    chunk['distance'] = scores[i]
                (external if meta.get('external') else chunks).append(dict(chunk, content=doc))
        merged = merge_and_sort_query_results(ranked, count)
        for doc, meta, score in zip(*(merged[k][0] for k in ('documents', 'metadatas', 'distances')), strict=True):
            chunks.append(dict(content=doc, file_id=meta['file_id'], source=meta['source'], distance=score))
        return (chunks + external)[:count]

    def index(self, item, client):
        async def read(operation, **kwargs):
            method = getattr(client, operation)
            # Only raw index pages signal exhaustion. Dedupe, BM25 and reranking must see valid rows only.
            k = kwargs.get('limit')
            while result := await method(**kwargs):
                raw = result.model_dump()
                hits = await self.current_hits(item, raw)
                exhausted = not k or len((result.documents or [[]])[0]) < kwargs['limit']
                if exhausted or (hits and len(hits['documents'][0]) >= k):
                    clean = hits or {key: [[]] for key in raw}
                    return result.model_copy(update={key: [rows[0][:k]] for key, rows in clean.items()})
                kwargs['limit'] *= 2
            return None

        return SimpleNamespace(**{name: partial(read, name) for name in ('get', 'search', 'hybrid_search')})

    async def current_hits(self, item, result):
        # A removal can commit before vector cleanup. Keep only provable, positionally aligned hits.
        fields = ('documents', 'metadatas', 'distances') if result.get('distances') else ('documents', 'metadatas')
        if self.native and 'ids' in result:
            fields += ('ids',)
        metadata = (result.get('metadatas') or [[]])[0]
        if not metadata or any(not result.get(field) or len(result[field][0]) != len(metadata) for field in fields):
            return None
        ids = [m.get('file_id') if isinstance(m, dict) else None for m in metadata]
        query = select(File.id, File.filename).where(File.id.in_({key for key in ids if isinstance(key, str)}))
        if item['type'] == 'file':
            query = query.where(File.id == item['id'])
        else:
            query = query.join(KnowledgeFile).where(KnowledgeFile.knowledge_id == item['id'])
        async with get_async_db_context() as db:
            members = dict((await db.execute(query)).all())
        keep = [i for i, key in enumerate(ids) if isinstance(key, str) and key in members]
        if keep:
            hits = {field: [[result[field][0][i] for i in keep]] for field in fields}
            if self.native:
                hits['metadatas'] = [[dict(metadata[i], source=members[ids[i]], external=False) for i in keep]]
            return hits
        return None


async def chat_folder(metadata, user, *, restricted=False, db=None):
    chat_id = metadata.get('chat_id')
    saved = is_saved_chat_id(chat_id)
    folder_id = await Chats.get_chat_folder_id(chat_id, user.id, db=db) if user and saved else None
    if not folder_id and (not restricted or is_temporary_chat_id(chat_id)):
        folder_id = metadata.get('folder_id')
    if user and folder_id:
        folder = await Folders.get_folder_by_id(folder_id, db=db)
        if folder and (user.role == 'admin' or await has_folder_access(user.id, folder, 'read', db=db)):
            return folder
    return None


def _turn_files(form_data, metadata, history):
    if not history and is_saved_chat_id(metadata['chat_id']):
        return []
    message = history[-1] if history else metadata.get('user_message')
    target = metadata.get('user_message_id')
    if message is None and not metadata['chat_id'] and not target:
        return form_data.get('files')
    if isinstance(message, dict) and message.get('role') == 'user' and message.get('id') == target:
        return message.get('files')
    return []


def _references(files, full=None):
    from open_webui.routers.agents import Reference

    for item in files if isinstance(files, list) else ():
        if isinstance(item, dict):
            try:
                ref = Reference(type=item.get('type'), id=item.get('id'))
                if full is not None and ref.type != 'note' and item.get('context') == 'full':
                    full.add((ref.type, ref.id))
                yield ref
            except ValidationError:
                continue  # Malformed and non-knowledge attachments cannot establish a readable identity.


async def _scope(choice, files, metadata, user, db):
    from open_webui.routers.agents import read_attached_knowledge

    folder = await chat_folder(metadata, user, restricted=True, db=db)
    full = set()
    refs = dict.fromkeys(_references(files, full))
    attachments = {r.id for r in refs if r.type == 'file'}
    delegated = set()
    if folder and folder.data:
        clean = [r.model_dump() for r in dict.fromkeys(_references(folder.data.get('files')))]
        checked = folder.model_copy(update={'data': {'files': clean}})
        for ref in _references(await get_owner_accessible_folder_files(checked, db=db)):
            refs[ref] = None
            if ref.type != 'note':
                delegated.add((ref.type, ref.id))
    names = {(item.type, item.id): item.name for item in choice.knowledge}
    if refs:
        names.update(await read_attached_knowledge(list(refs), user, db, delegated))
    items = [dict(type=kind, id=key, name=name) for (kind, key), name in names.items()]
    for item in items:
        if (item['type'], item['id']) in full:
            item['context'] = 'full'
    native = metadata.get('params', {}).get('function_calling') != 'legacy'
    return RequestKnowledge(folder, items, delegated.intersection(names), attachments, native)


async def _request_knowledge(form_data, metadata, user, history):
    from open_webui.routers.agents import knowledge_snapshot, read_personal_knowledge

    model_id = form_data['model']

    try:
        async with knowledge_snapshot() as db:
            row = (await db.execute(select(Model.base_model_id, Model.meta).filter_by(id=model_id))).first()
            if row is None or not uses_personal_knowledge(row.base_model_id, row.meta):
                return row, None, None
            _, choice = await read_personal_knowledge(model_id, user, db)
            scope = await _scope(choice, _turn_files(form_data, metadata, history), metadata, user, db)
            return row, [item.model_dump() for item in choice.knowledge], scope
    except Exception as exc:
        # Chat forwards exception text to the caller. Never include SQL, private IDs or validation inputs.
        raise RuntimeError('Agent model unavailable') from exc


async def prepare_agent_knowledge(
    form_data: dict, metadata: dict, model: dict, user: UserModel, history
) -> tuple[dict, RequestKnowledge | None]:
    row, choice, scope = await _request_knowledge(form_data, metadata, user, history)
    info = model.get('info') or {}
    if row is None and (info.get('base_model_id') or model.get('preset')):
        raise ValueError('Agent no longer available')
    if row is None or not row.base_model_id:
        return model, None

    meta = info.get('meta') or {}
    if choice is None and not uses_personal_knowledge(row.base_model_id, meta):
        return model, None
    meta = deepcopy({key: value for key, value in meta.items() if key != 'knowledge'})
    meta['knowledgeMode'] = row.meta.get('knowledgeMode', 'bundled')
    metadata['model'] = model = {**model, 'info': {**info, 'base_model_id': row.base_model_id, 'meta': meta}}
    if choice is None:
        meta['knowledge'] = ModelMeta.model_validate(row.meta).knowledge
        return model, None

    # An empty selection is still restricted. Keep the absent binding expected by existing filters.
    if choice:
        meta['knowledge'] = choice
    scope.native = scope.native and (meta.get('capabilities') or {}).get('builtin_tools', True)
    metadata['knowledge_restricted'] = True
    metadata.pop('files', None)
    metadata.pop('folder_knowledge', None)
    if metadata.get('user_message'):
        metadata['user_message'] = without_attachments(metadata['user_message'])
    form_data.pop('files', None)
    form_data['metadata'] = metadata
    return model, scope


def without_attachments(message: dict) -> dict:
    message = {k: v for k, v in message.items() if k not in ('files', 'sources', 'contextSummary', 'context_summary')}
    if message.get('tool_calls'):
        message['tool_calls'] = [c for c in message['tool_calls'] if c['function']['name'] not in READERS]
    if message.get('role') == 'assistant' and message.get('output'):
        blocked = {item.get('call_id') for item in message['output'] if item.get('name') in READERS}
        # Rendered content can contain the very results we removed. Replay the structured text only.
        message['output'] = [without_attachments(it) for it in message['output'] if it.get('call_id') not in blocked]
        message['content'] = get_output_text(message['output'])
    attachments = ('image_url', 'input_image', 'file', 'input_file')
    for field in ('content', 'output'):
        if isinstance(message.get(field), list):
            message[field] = [part for part in message[field] if part.get('type') not in attachments]
    return message


async def response_history(metadata: dict):
    history = await Chats.get_messages_map_by_chat_id(metadata['chat_id'])
    if not history or not metadata.get('knowledge_restricted'):
        return history
    current = None if metadata.get('assistant_message_id') else metadata.get('message_id')
    return {key: m if key == current else without_attachments(m) for key, m in history.items()}
