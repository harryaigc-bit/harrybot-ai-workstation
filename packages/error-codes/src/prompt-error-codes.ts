/** M09 Prompt-owned errors. Wire identities stay independent from source domains. */
export const PROMPT_ERROR_CODES = {
  PROMPT_INVALID_SELECTION: 'HAIRUIBO_PRM_E_0001',
  PROMPT_MISSING_SOURCE: 'HAIRUIBO_PRM_E_0002',
  PROMPT_REQUIRED_GAP: 'HAIRUIBO_PRM_E_0003',
  PROMPT_OWNERSHIP_MISMATCH: 'HAIRUIBO_PRM_E_0004',
  PROMPT_INVALID_CONFIGURATION: 'HAIRUIBO_PRM_E_0005',
  PROMPT_CAPABILITY_UNAVAILABLE: 'HAIRUIBO_PRM_E_0006',
  PROMPT_STALE_SESSION: 'HAIRUIBO_PRM_E_0007',
  PROMPT_READ_ONLY: 'HAIRUIBO_PRM_E_0008',
  PROMPT_VERSION_INVALID: 'HAIRUIBO_PRM_E_0009',
  PROMPT_PERSISTENCE_INVALID: 'HAIRUIBO_PRM_E_0010',
  PROMPT_TRANSPORT_FAILURE: 'HAIRUIBO_PRM_E_0011',
  PROMPT_CREDENTIAL_UNAVAILABLE: 'HAIRUIBO_PRM_E_0012',
  PROMPT_INVALID_MEDIA: 'HAIRUIBO_PRM_E_0013',
  /** The prompt service refused the API Key. */
  PROMPT_PROVIDER_AUTH_REJECTED: 'HAIRUIBO_PRM_E_0014',
  /** The prompt service does not offer (or has not opened) the configured model for this key. */
  PROMPT_PROVIDER_MODEL_UNAVAILABLE: 'HAIRUIBO_PRM_E_0015',
  /** The prompt service does not know the configured call address. */
  PROMPT_PROVIDER_ENDPOINT_INVALID: 'HAIRUIBO_PRM_E_0016',
  /** The prompt service reports an exhausted balance, quota or rate limit. */
  PROMPT_PROVIDER_QUOTA_EXCEEDED: 'HAIRUIBO_PRM_E_0017',
  /** The prompt service could not be reached in time (network, DNS, TLS, timeout, 5xx). */
  PROMPT_PROVIDER_UNREACHABLE: 'HAIRUIBO_PRM_E_0018',
  /** The prompt service answered, but not in a form that can be used. */
  PROMPT_PROVIDER_BAD_REPLY: 'HAIRUIBO_PRM_E_0019',
  /** The prompt service did not answer within the allowed time (slow or deep-thinking model). */
  PROMPT_PROVIDER_TIMEOUT: 'HAIRUIBO_PRM_E_0020',
  /** The Director Core rejected the model's understanding of the request (schema, parse or safety rule). */
  PROMPT_DIRECTOR_REJECTED: 'HAIRUIBO_PRM_E_0021',
} as const;
