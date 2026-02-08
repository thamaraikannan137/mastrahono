/**
 * @deprecated This file is kept for backward compatibility.
 * Import from '../services/confluence/types.js' instead for Confluence types.
 * 
 * Confluence-related types have been moved to the new modular architecture.
 * This file now re-exports them for backward compatibility.
 */

// Re-export Confluence types from new location
export type {
  EmbeddingProvider,
  ConfluencePage,
  ConfluenceSpace,
  ConfluenceRestrictions,
  PagePermissions,
} from './confluence/types.js';

// Document processing types (still defined here as they're workflow-specific)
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

// Import PagePermissions for the interface definitions above
import type { PagePermissions } from './confluence/types.js';