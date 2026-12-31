"""The application's router registrations, moved out of ``main.py`` so it can shrink.

Order is part of the contract: FastAPI matches routes in registration order, and
``test/routers/test_route_table.py`` compares the resulting table with a snapshot.
The two flags are read here, as module globals, so a test can patch the names this
function reads.
"""

from __future__ import annotations

from fastapi import FastAPI
from open_webui.config import ENABLE_ADMIN_ANALYTICS
from open_webui.env import ENABLE_SCIM
from open_webui.routers import (
    agents,
    analytics,
    audio,
    auths,
    automations,
    calendar,
    channels,
    chats,
    configs,
    evaluations,
    files,
    folders,
    functions,
    groups,
    images,
    knowledge,
    memories,
    models,
    notes,
    notifications,
    ocu_resource_grants,
    ocu_workspaces,
    ollama,
    openai,
    pipelines,
    prompts,
    retrieval,
    scim,
    skill_center,
    skills,
    tasks,
    terminals,
    tools,
    users,
    utils,
)


def register_routers(app: FastAPI) -> None:
    app.include_router(ollama.router, prefix='/ollama', tags=['ollama'])
    app.include_router(openai.router, prefix='/openai', tags=['openai'])

    app.include_router(pipelines.router, prefix='/api/v1/pipelines', tags=['pipelines'])
    app.include_router(tasks.router, prefix='/api/v1/tasks', tags=['tasks'])
    app.include_router(images.router, prefix='/api/v1/images', tags=['images'])

    app.include_router(audio.router, prefix='/api/v1/audio', tags=['audio'])
    app.include_router(retrieval.router, prefix='/api/v1/retrieval', tags=['retrieval'])

    app.include_router(configs.router, prefix='/api/v1/configs', tags=['configs'])

    app.include_router(auths.router, prefix='/api/v1/auths', tags=['auths'])
    app.include_router(users.router, prefix='/api/v1/users', tags=['users'])

    app.include_router(channels.router, prefix='/api/v1/channels', tags=['channels'])
    app.include_router(chats.router, prefix='/api/v1/chats', tags=['chats'])
    app.include_router(notes.router, prefix='/api/v1/notes', tags=['notes'])

    app.include_router(models.router, prefix='/api/v1/models', tags=['models'])
    app.include_router(agents.router, prefix='/api/v1/agents', tags=['agents'])
    app.include_router(notifications.router, prefix='/api/v1/notifications', tags=['notifications'])
    app.include_router(knowledge.router, prefix='/api/v1/knowledge', tags=['knowledge'])
    app.include_router(prompts.router, prefix='/api/v1/prompts', tags=['prompts'])
    app.include_router(tools.router, prefix='/api/v1/tools', tags=['tools'])
    app.include_router(skill_center.router, prefix='/api/v1/skill-center', tags=['skill-center'])
    app.include_router(skills.router, prefix='/api/v1/skills', tags=['skills'])

    app.include_router(memories.router, prefix='/api/v1/memories', tags=['memories'])
    app.include_router(folders.router, prefix='/api/v1/folders', tags=['folders'])
    app.include_router(groups.router, prefix='/api/v1/groups', tags=['groups'])
    app.include_router(files.router, prefix='/api/v1/files', tags=['files'])
    app.include_router(functions.router, prefix='/api/v1/functions', tags=['functions'])
    app.include_router(evaluations.router, prefix='/api/v1/evaluations', tags=['evaluations'])
    if ENABLE_ADMIN_ANALYTICS:
        app.include_router(analytics.router, prefix='/api/v1/analytics', tags=['analytics'])
    app.include_router(utils.router, prefix='/api/v1/utils', tags=['utils'])
    app.include_router(terminals.router, prefix='/api/v1/terminals', tags=['terminals'])
    app.include_router(automations.router, prefix='/api/v1/automations', tags=['automations'])
    app.include_router(calendar.router, prefix='/api/v1/calendars', tags=['calendars'])
    app.include_router(ocu_workspaces.router, prefix='/api/v1/ocu', tags=['ocu'])
    app.include_router(ocu_resource_grants.router, prefix='/api/v1/ocu/resource-grants', tags=['ocu'])

    # SCIM 2.0 API for identity management
    if ENABLE_SCIM:
        app.include_router(scim.router, prefix='/api/v1/scim/v2', tags=['scim'])
