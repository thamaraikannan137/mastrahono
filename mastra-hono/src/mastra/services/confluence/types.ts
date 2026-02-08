/**
 * Confluence Service Type Definitions
 * Migrated and extended from doc_types.ts
 */

// Re-export embedding provider type
export type EmbeddingProvider = 'cohere' | 'openai' | 'google' | 'google-vertex';

// Configuration
export interface ConfluenceConfig {
  data_source: 'confluence_cloud' | 'confluence_server' | 'confluence_data_center';
  confluence_url: string;
  
  // Cloud credentials
  account_email?: string;
  api_token?: string;
  
  // Server credentials
  username?: string;
  password?: string;
  
  // Data Center credentials
  data_center_username?: string;
  data_center_password?: string;
  
  // Options
  ssl_enabled?: boolean;
  ssl_ca?: string;
  retry_count?: number;
  index_labels?: boolean;
  spaces?: string[];
  concurrent_downloads?: number;
  use_document_level_security?: boolean;
}

// Confluence API types
export interface ConfluencePage {
  id: string;
  title: string;
  spaceKey: string;
  body: {
    storage: {
      value: string;
      representation: string;
    };
  };
  version: {
    number: number;
    when: string;
  };
  _links: {
    webui: string;
    self: string;
  };
}

export interface ConfluenceSpace {
  id: string;
  key: string;
  name: string;
  type: string;
}

// Document processing types
export interface DocumentChunk {
  content: string;
  metadata: {
    pageId: string;
    pageTitle: string;
    spaceKey: string;
    pageUrl: string;
    chunkIndex: number;
    lastModified: string;
    permissions?: PagePermissions;
  };
}

export interface VectorDocument {
  id: string;
  pageId: string;
  pageTitle: string;
  content: string;
  embedding: number[];
  metadata: {
    spaceKey: string;
    pageUrl: string;
    chunkIndex: number;
    lastModified: string;
    permissions?: PagePermissions;
    [key: string]: any;
  };
}

// Permission types
export interface ConfluenceRestrictions {
  operation: 'read' | 'update';
  restrictions: {
    user?: {
      results: Array<{
        accountId: string;
        displayName?: string;
      }>;
    };
    group?: {
      results: Array<{
        id: string;
        name: string;
      }>;
    };
  };
}

export interface PagePermissions {
  isRestricted: boolean;
  allowedUsers: string[];  // Confluence accountIds
  allowedGroups: string[];  // Confluence group IDs
  spaceKey: string;
  inheritedFromSpace: boolean;
}

// Search result types
export interface SearchResult {
  id: string;
  pageId: string;
  pageTitle: string;
  content: string;
  score: number;
  metadata: {
    spaceKey: string;
    pageUrl: string;
    chunkIndex: number;
    lastModified: string;
    permissions?: PagePermissions;
  };
}

// Custom error classes
export class ConfluenceError extends Error {
  constructor(
    message: string,
    public statusCode?: number,
    public response?: any
  ) {
    super(message);
    this.name = 'ConfluenceError';
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ThrottledError extends ConfluenceError {
  constructor(message: string = 'Request was throttled', public retryAfter?: number) {
    super(message, 429);
    this.name = 'ThrottledError';
  }
}

export class UnauthorizedError extends ConfluenceError {
  constructor(message: string = 'Unauthorized') {
    super(message, 401);
    this.name = 'UnauthorizedError';
  }
}

export class NotFoundError extends ConfluenceError {
  constructor(message: string = 'Resource not found') {
    super(message, 404);
    this.name = 'NotFoundError';
  }
}

export class ForbiddenError extends ConfluenceError {
  constructor(message: string = 'Forbidden') {
    super(message, 403);
    this.name = 'ForbiddenError';
  }
}

export class InternalServerError extends ConfluenceError {
  constructor(message: string = 'Internal server error') {
    super(message, 500);
    this.name = 'InternalServerError';
  }
}

export class BadRequestError extends ConfluenceError {
  constructor(message: string = 'Bad request') {
    super(message, 400);
    this.name = 'BadRequestError';
  }
}
