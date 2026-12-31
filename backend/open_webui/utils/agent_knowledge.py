"""Resolve the selected agent before filters, retrieval and built-in tool registration."""

from open_webui.internal.db import get_async_db_context
from open_webui.models.models import Model, ModelMeta, uses_personal_knowledge
from sqlalchemy import select

READERS = frozenset(
    'edit_image kb_exec list_knowledge search_knowledge_files grep_knowledge_files query_knowledge_files '
    'list_knowledge_bases search_knowledge_bases query_knowledge_bases view_knowledge_file '
    'list_chat_files query_chat_files grep_chat_files view_file search_notes view_note replace_note_content'.split()
)


async def prepare_agent_knowledge(form_data: dict, metadata: dict, model: dict) -> tuple[dict, bool]:
    # Cache entries can predate a mode change. A DB error must propagate, not look like a provider-only model.
    async with get_async_db_context() as db:
        row = (await db.execute(select(Model.base_model_id, Model.meta).filter_by(id=form_data['model']))).first()

    info = model.get('info') or {}
    if row is None and (info.get('base_model_id') or model.get('preset')):
        raise ValueError('Agent no longer available')
    if row is None or not row.base_model_id:
        return model, False

    # A stale personal entry has no bindings. When bundled again, restore only the stored bindings.
    meta = dict(info.get('meta') or {})
    restricted = uses_personal_knowledge(row.base_model_id, row.meta)
    if not restricted and not uses_personal_knowledge(row.base_model_id, meta):
        return model, False
    meta.pop('knowledge', None)
    meta['knowledgeMode'] = row.meta.get('knowledgeMode', 'bundled')
    model = {**model, 'info': {**info, 'base_model_id': row.base_model_id, 'meta': meta}}
    metadata['model'] = model
    if not restricted:
        meta['knowledge'] = ModelMeta.model_validate(row.meta).knowledge
        return model, False

    # Empty is restricted until individual readers implement the request scope.
    metadata['knowledge_restricted'] = True
    metadata.pop('files', None)
    metadata.pop('folder_knowledge', None)
    if metadata.get('user_message'):
        metadata['user_message'] = without_attachments(metadata['user_message'])
    form_data.pop('files', None)
    form_data['metadata'] = metadata
    return model, True


def without_attachments(message: dict) -> dict:
    message = {k: v for k, v in message.items() if k not in ('files', 'contextSummary', 'context_summary')}
    if message.get('tool_calls'):
        message['tool_calls'] = [c for c in message['tool_calls'] if c['function']['name'] not in READERS]
    if message.get('role') == 'assistant' and message.get('output'):
        output = message['output']
        blocked = {item.get('call_id') for item in output if item.get('name') in READERS}
        # Rendered content can contain the very results we removed. Replay the structured text only.
        message['content'] = ''
        message['output'] = [without_attachments(item) for item in output if item.get('call_id') not in blocked]
    attachments = ('image_url', 'input_image', 'file', 'input_file')
    for field in ('content', 'output'):
        if isinstance(message.get(field), list):
            message[field] = [part for part in message[field] if part.get('type') not in attachments]
    return message
