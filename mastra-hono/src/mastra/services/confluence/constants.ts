/**
 * Confluence Service Constants
 * Following connectors-main pattern
 */

// Retry configuration
export const RETRIES = 3;
export const RETRY_INTERVAL = 2; // seconds
export const DEFAULT_RETRY_SECONDS = 30;

// Pagination limits
export const LIMIT = 50;
export const SPACE_LIMIT = 100;
export const ATTACHMENT_LIMIT = 100;

// Data source types
export const CONFLUENCE_CLOUD = 'confluence_cloud';
export const CONFLUENCE_SERVER = 'confluence_server';
export const CONFLUENCE_DATA_CENTER = 'confluence_data_center';

// Entity types
export const SPACE = 'space';
export const SPACE_PERMISSION = 'space_permission';
export const BLOGPOST = 'blogpost';
export const PAGE = 'page';
export const ATTACHMENT = 'attachment';
export const CONTENT = 'content';
export const SEARCH = 'search';
export const USER = 'user';
export const LABEL = 'label';
export const WILDCARD = '*';

// API query strings with expand parameters
export const SPACE_QUERY = 'limit=100&expand=permissions,history';
export const ATTACHMENT_QUERY = 'limit=100&expand=version,history';
export const CONTENT_QUERY = 
  'limit=50&expand=ancestors,children.attachment,history.lastUpdated,body.storage,space,space.permissions,restrictions.read.restrictions.user,restrictions.read.restrictions.group';
export const SEARCH_QUERY = 
  'limit=100&expand=content.history,content.extensions,content.container,content.space,content.body.storage,space.description,space.history';
export const USER_QUERY = 'expand=groups,applicationRoles';

// URL templates - use {param} for placeholder replacement
export const URLS = {
  [SPACE]: 'rest/api/space?{api_query}',
  [SPACE_PERMISSION]: 'rest/extender/1.0/permission/space/{space_key}/getSpacePermissionActors/VIEWSPACE',
  [CONTENT]: 'rest/api/content/search?{api_query}',
  [ATTACHMENT]: 'rest/api/content/{id}/child/attachment?{api_query}',
  [SEARCH]: 'rest/api/search?cql={query}',
  [USER]: 'rest/api/3/users/search',
  [LABEL]: 'rest/api/content/{id}/label',
} as const;

// Ping endpoint for connection testing
export const PING_URL = 'rest/api/space?limit=1';

// Concurrency limits
export const MAX_CONCURRENT_DOWNLOADS = 50;
export const MAX_CONCURRENCY = 50;
export const QUEUE_SIZE = 1024;
export const QUEUE_MEM_SIZE = 25 * 1024 * 1024; // 25MB

// Signals
export const END_SIGNAL = 'FINISHED_TASK';
