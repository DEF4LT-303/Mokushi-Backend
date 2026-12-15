export const API_KEY_SCOPES = [
  "modules:read",
  "modules:write",
  "questions:read",
  "questions:write",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_PREFIX = "mk_";
