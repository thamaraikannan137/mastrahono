# Migration Guide: Confluence Service Refactoring

## Quick Start

The Confluence service has been refactored to follow enterprise-grade patterns. Here's how to use the new architecture.

## Basic Usage

### Old Way ❌
```typescript
import { ConfluenceService } from './services/confluence-service';

const service = new ConfluenceService();
await service.initialize();
const pages = await service.getPagesBySpace('MYSPACE');
```

### New Way ✅
```typescript
import { ConfluenceDataSource, ConfluenceConfig } from './services/confluence';

const config: ConfluenceConfig = {
  data_source: 'confluence_cloud',
  confluence_url: `https://${process.env.CONFLUENCE_DOMAIN}`,
  account_email: process.env.CONFLUENCE_EMAIL!,
  api_token: process.env.CONFLUENCE_API_TOKEN!,
  spaces: ['MYSPACE'],
  retry_count: 3,
};

const datasource = new ConfluenceDataSource(config);

try {
  await datasource.connect();
  const pages = await datasource.getPagesBySpace('MYSPACE');
  
  // Your logic here
  
} finally {
  await datasource.disconnect(); // Always cleanup
}
```

## Configuration Options

```typescript
interface ConfluenceConfig {
  // Required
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
  
  // Optional settings
  ssl_enabled?: boolean;
  ssl_ca?: string;
  retry_count?: number;
  index_labels?: boolean;
  spaces?: string[];
  concurrent_downloads?: number;
  use_document_level_security?: boolean;
}
```

## Common Patterns

### Pattern 1: Fetch Pages with Permissions
```typescript
const config: ConfluenceConfig = { /* ... */ };
const datasource = new ConfluenceDataSource(config);

try {
  await datasource.connect();
  
  const pages = await datasource.getPagesBySpace('MYSPACE');
  
  for (const page of pages) {
    const restrictions = await datasource.getPageRestrictions(page.id);
    const permissions = datasource.extractPermissions(restrictions, 'MYSPACE');
    
    if (permissions.isRestricted) {
      console.log(`Page ${page.title} is restricted to ${permissions.allowedUsers.length} users`);
    }
  }
} finally {
  await datasource.disconnect();
}
```

### Pattern 2: Stream All Documents (Memory Efficient)
```typescript
const datasource = new ConfluenceDataSource(config);

try {
  await datasource.connect();
  
  for await (const item of datasource.getDocs()) {
    if (item.type === 'space') {
      console.log(`Processing space: ${item.document.title}`);
    } else if (item.type === 'content') {
      console.log(`Processing page: ${item.document.title}`);
    }
  }
} finally {
  await datasource.disconnect();
}
```

### Pattern 3: Search with CQL
```typescript
const datasource = new ConfluenceDataSource(config);

try {
  await datasource.connect();
  
  const results = await datasource.searchPages(
    'space=MYSPACE AND type=page AND label="important"',
    20
  );
  
  console.log(`Found ${results.length} pages`);
} finally {
  await datasource.disconnect();
}
```

### Pattern 4: Configuration Validation
```typescript
const datasource = new ConfluenceDataSource(config);

try {
  await datasource.connect();
  
  // Validate that configured spaces exist
  await datasource.validateConfig();
  
  // If we get here, config is valid
  const pages = await datasource.getPagesBySpace('MYSPACE');
} catch (error) {
  console.error('Invalid configuration:', error.message);
} finally {
  await datasource.disconnect();
}
```

## Error Handling

The new architecture provides specific error types:

```typescript
import {
  ConfluenceError,
  ThrottledError,
  UnauthorizedError,
  NotFoundError,
  ForbiddenError,
  InternalServerError,
} from './services/confluence';

try {
  await datasource.connect();
  // ... operations
} catch (error) {
  if (error instanceof UnauthorizedError) {
    console.error('Invalid credentials');
  } else if (error instanceof ThrottledError) {
    console.error('Rate limited - will auto-retry');
  } else if (error instanceof NotFoundError) {
    console.error('Resource not found');
  } else if (error instanceof ConfluenceError) {
    console.error(`API error: ${error.statusCode} - ${error.message}`);
  }
} finally {
  await datasource.disconnect();
}
```

## API Reference

### ConfluenceDataSource Methods

#### Connection Management
- `async connect(): Promise<void>` - Establish connection (required before operations)
- `async disconnect(): Promise<void>` - Cleanup resources (always call in finally block)
- `async validateConfig(): Promise<void>` - Validate configuration and check spaces exist

#### Fetching Data
- `async getPagesBySpace(spaceKey: string): Promise<ConfluencePage[]>` - Fetch all pages from a space
- `async getPageContent(pageId: string): Promise<ConfluencePage>` - Fetch single page by ID
- `async searchPages(cql: string, limit?: number): Promise<ConfluencePage[]>` - Search with CQL query

#### Permissions
- `async getPageRestrictions(pageId: string): Promise<ConfluenceRestrictions[]>` - Get page restrictions
- `extractPermissions(restrictions, spaceKey): PagePermissions` - Extract normalized permissions
- `async getSpacePermissions(spaceKey: string): Promise<PagePermissions>` - Get space-level permissions

#### Streaming (Async Generators)
- `async *fetchSpaces(): AsyncGenerator<any>` - Stream spaces
- `async *fetchPagesAndBlogs(spaceKey): AsyncGenerator<any>` - Stream pages/blogs
- `async *getDocs(): AsyncGenerator<any>` - Stream all documents (spaces + content)

## Breaking Changes

1. **Constructor**: Now requires config object instead of reading from env vars
2. **Initialization**: `initialize()` renamed to `connect()` (old name still works but deprecated)
3. **Import Path**: Changed from `./services/confluence-service` to `./services/confluence`
4. **Lifecycle**: Must call `disconnect()` to cleanup resources
5. **Types**: Import from `./services/confluence` instead of `./services/doc_types`

## Backward Compatibility

The old `doc_types.ts` now re-exports from the new location, so existing imports will continue to work:

```typescript
// Still works (but deprecated)
import type { ConfluencePage } from './services/doc_types';

// Preferred
import type { ConfluencePage } from './services/confluence';
```

## Performance Tips

1. **Reuse DataSource**: Create once, use multiple times, then disconnect
2. **Use Streaming**: For large datasets, use async generators (`getDocs()`, `fetchSpaces()`)
3. **Batch Operations**: The client automatically handles rate limiting and retries
4. **Configure Retries**: Adjust `retry_count` in config based on your needs

## Troubleshooting

### "Not connected" Error
Make sure to call `connect()` before any operations:
```typescript
await datasource.connect(); // ← Don't forget this!
const pages = await datasource.getPagesBySpace('MYSPACE');
```

### Rate Limiting
The client automatically handles rate limits with exponential backoff. If you see throttle warnings, it's working correctly.

### Connection Cleanup
Always use try/finally to ensure cleanup:
```typescript
try {
  await datasource.connect();
  // operations
} finally {
  await datasource.disconnect(); // ← Always cleanup
}
```

## Testing

For testing, you can now easily mock the DataSource:

```typescript
// Mock for testing
class MockConfluenceDataSource {
  async connect() { /* no-op */ }
  async disconnect() { /* no-op */ }
  async getPagesBySpace(spaceKey: string) {
    return [{ id: '123', title: 'Test Page', /* ... */ }];
  }
}
```

## Support

If you encounter issues:
1. Check that `experimentalDecorators: true` is in `tsconfig.json`
2. Verify all environment variables are set
3. Check the build output for TypeScript errors
4. Review the [REFACTOR_SUMMARY.md](./REFACTOR_SUMMARY.md) for architecture details
