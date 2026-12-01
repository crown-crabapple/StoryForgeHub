// @storyforge/shared - optional shared mode (M07-J03): identity, sessions, roles, invitations and read-only shares.
// Personal mode never loads this package's data. No filesystem access here; the shared-data files go through @storyforge/store.
export { hashPassword, passwordProblem, verifyPassword, PASSWORD_MAX, PASSWORD_MIN, SCRYPT } from './passwords.mjs';
export { hashToken, isTokenShape, newId, newToken } from './tokens.mjs';
export { createSessionTable, SESSION_ABSOLUTE_MS, SESSION_IDLE_MS } from './sessions.mjs';
export { createLimiter } from './ratelimit.mjs';
export { openSharedData, SharedDataError, ROLES, USERNAME_RE, INVITE_DEFAULT_MS, INVITE_MAX_MS, SHARE_MAX_MS, SETUP_MS } from './shared-data.mjs';
export { createAudit } from './audit.mjs';
export { openSettings, settingsProblem } from './settings.mjs';
export { openWorkspaces, workspaceProblem, WORKSPACE_MAX_BYTES, WORKSPACE_MAX_USERS } from './workspaces.mjs';
export { openAiRuns, AI_RUNS_MAX_PER_BOOK } from './ai-runs.mjs';
export { openExportLog, exportRowProblem, EXPORT_LOG_MAX_PER_BOOK, EXPORT_LOG_FORMATS, EXPORT_LOG_INCLUDES } from './export-log.mjs';
export { openAgentRuns, agentRunRowProblem, AGENT_RUNS_MAX_PER_BOOK, AGENT_RUN_STATUSES } from './agent-runs.mjs';
export { openNotifications, notificationProblem, NOTIFICATIONS_MAX_PER_USER, NOTIFICATION_KINDS } from './notifications.mjs';
export { openPluginTokens, PLUGIN_PERMISSIONS } from './plugin-tokens.mjs';
export { openOAuth, isAccessToken, redirectProblem, s256, ACCESS_TTL_MS, REFRESH_TTL_MS, CODE_TTL_MS, MAX_CLIENTS, AUTH_METHODS } from './oauth.mjs';
export { openSyncKeys, isSyncKeyShape, syncKeyNameProblem, SYNC_KEY_PREFIX, SYNC_KEYS_MAX_PER_USER } from './sync-keys.mjs';
export { openExtensionApprovals, approvalProblem, EXTENSION_APPROVALS_MAX } from './extensions.mjs';
