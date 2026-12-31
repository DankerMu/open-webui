"""Resolve the selected agent before filters, retrieval and built-in tool registration."""

from open_webui.internal.db import get_async_db_context
from open_webui.models.models import Model, ModelMeta, uses_personal_knowledge
from sqlalchemy import select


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
    meta.pop('knowledgeMode', None)
    if 'knowledgeMode' in row.meta:
        meta['knowledgeMode'] = row.meta['knowledgeMode']
    model = {**model, 'info': {**info, 'base_model_id': row.base_model_id, 'meta': meta}}
    metadata['model'] = model
    if not restricted:
        meta['knowledge'] = ModelMeta.model_validate(row.meta).knowledge
        return model, False

    # Empty is restricted until individual readers implement the request scope.
    metadata.pop('files', None)
    metadata.pop('folder_knowledge', None)
    if metadata.get('user_message'):
        metadata['user_message'] = without_attachments(metadata['user_message'])
    form_data.pop('files', None)
    form_data['metadata'] = metadata
    return model, True


def without_attachments(message: dict) -> dict:
    message = message.copy()
    message.pop('files', None)
    if isinstance(message.get('content'), list):
        message['content'] = [
            part
            for part in message['content']
            if not isinstance(part, dict) or part.get('type') not in ('image_url', 'file', 'input_file', 'input_image')
        ]
    return message
