# Confluence Vector Connector with RBAC

A Mastra-based connector that ingests Confluence pages, generates OpenAI embeddings, and stores them in Neon PostgreSQL with pgvector. Includes comprehensive Role-Based Access Control (RBAC) that mirrors Confluence permissions.

## Features

- **Confluence Integration**: Fetches pages from Confluence spaces via REST API v2
- **Permission Mirroring**: Captures page-level and space-level permissions during ingestion
- **Vector Search**: Semantic search using OpenAI embeddings (1536 dimensions)
- **RBAC Enforcement**: Pre-filter search results based on user permissions
- **PostgreSQL with pgvector**: Efficient vector storage and similarity search
- **Group-based Access**: Supports both user and group-level permissions
- **Permission Caching**: Caches user group memberships with configurable TTL

## Architecture

```
Confluence API → Fetch Pages & Permissions → Transform & Chunk
                                                    ↓
                                              Generate Embeddings (OpenAI)
                                                    ↓
                                              Store in Neon DB (pgvector)
                                                    ↓
User Search → Auth Middleware → Resolve Groups → Pre-filter by Permissions → Return Results
```

## Setup

### 1. Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

```bash
# Confluence API - Get token from https://id.atlassian.com/manage-profile/security/api-tokens
CONFLUENCE_DOMAIN=your-domain.atlassian.net
CONFLUENCE_EMAIL=your-email@example.com
CONFLUENCE_API_TOKEN=your-confluence-api-token

# OpenAI API
OPENAI_API_KEY=sk-...

# Neon PostgreSQL - Get from https://neon.tech
POSTGRES_URL=postgresql://user:password@host:5432/database

# Authentication
AUTH_METHOD=jwt
JWT_SECRET=your-secret-key
GROUP_CACHE_TTL=3600  # Cache user groups for 1 hour
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Initialize Database

The system will automatically:
- Enable pgvector extension
- Create `confluence_vectors` table with vector column
- Create `user_group_cache` table for permission caching
- Set up necessary indexes (GIN for metadata, IVFFlat for vectors)

## Usage

### Start the Server

```bash
npm run dev
```

Server runs on `http://localhost:3000`

### 1. Ingest Confluence Space

Trigger ingestion for a specific Confluence space:

```bash
curl -X POST http://localhost:3000/api/confluence/ingest \
  -H "Content-Type: application/json" \
  -d '{"spaceKey": "DOCS"}'
```

This will:
1. Fetch all pages from the space
2. Retrieve read permissions for each page
3. Chunk content (4000 chars per chunk, 200 char overlap)
4. Generate OpenAI embeddings
5. Store vectors with permission metadata

### 2. Search with RBAC

Search requires authentication. Users only see content they have permission to access:

```bash
curl -X POST http://localhost:3000/api/confluence/search \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "query": "How to deploy the application?",
    "limit": 10
  }'
```

**Anonymous Search** (only public content):
```bash
curl -X POST http://localhost:3000/api/confluence/search \
  -H "Content-Type: application/json" \
  -d '{"query": "deployment guide"}'
```

### 3. Check Status

```bash
curl http://localhost:3000/api/confluence/status
```

## RBAC Implementation

### Permission Model

Permissions are stored in the `metadata.permissions` JSONB field:

```json
{
  "isRestricted": true,
  "allowedUsers": ["557058:abc123...", "557058:def456..."],
  "allowedGroups": ["group-id-1", "group-id-2"],
  "spaceKey": "DOCS",
  "inheritedFromSpace": false
}
```

### Access Control Rules

Content is visible to a user if:
1. **Not restricted** (`isRestricted = false`) - Public content
2. **OR** User's Confluence `accountId` is in `allowedUsers`
3. **OR** Any of user's groups is in `allowedGroups`

### SQL Pre-filtering

Permissions are enforced at the database level using efficient JSONB operators:

```sql
WHERE 
  -- Public content
  (metadata->'permissions'->>'isRestricted' = 'false')
  OR
  -- User has direct permission
  metadata->'permissions'->'allowedUsers' ? 'user-account-id'
  OR
  -- User's group has permission
  metadata->'permissions'->'allowedGroups' ?| ARRAY['group-1', 'group-2']
```

### Authentication

The system supports multiple authentication methods (configured via `AUTH_METHOD`):

#### JWT (Recommended)
```javascript
// JWT payload should include:
{
  "accountId": "557058:abc123...",  // Confluence account ID
  "exp": 1234567890
}
```

Send with:
```
Authorization: Bearer <jwt-token>
```

#### API Key
Configure API key → accountId mapping in `auth.ts`

```
Authorization: ApiKey <your-api-key>
```

#### Anonymous Access
No `Authorization` header → only public content visible

### Group Resolution

User groups are fetched from Confluence API and cached:

1. **First request**: Fetch from Confluence `/wiki/rest/api/user/memberof`
2. **Cached**: Store in PostgreSQL for TTL duration (default 1 hour)
3. **Subsequent requests**: Use cached groups
4. **Expiry**: Re-fetch after TTL expires

Clear cache for a user:
```typescript
const userService = new UserService();
await userService.invalidateUserCache('accountId');
```

## API Reference

### POST `/api/confluence/ingest`
Ingest pages from a Confluence space

**Request:**
```json
{
  "spaceKey": "DOCS"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Ingestion completed for space DOCS",
  "result": {
    "success": true,
    "count": 150
  }
}
```

### POST `/api/confluence/search`
Semantic search with RBAC

**Headers:**
- `Authorization: Bearer <token>` (optional, omit for anonymous)

**Request:**
```json
{
  "query": "deployment process",
  "limit": 10
}
```

**Response:**
```json
{
  "query": "deployment process",
  "userId": "557058:abc123...",
  "resultCount": 5,
  "results": [
    {
      "id": "page123_0",
      "pageId": "page123",
      "pageTitle": "Deployment Guide",
      "content": "To deploy the application...",
      "score": 0.89,
      "metadata": {
        "spaceKey": "DOCS",
        "pageUrl": "https://your-domain.atlassian.net/wiki/spaces/DOCS/pages/123",
        "chunkIndex": 0,
        "lastModified": "2024-01-15T10:30:00Z"
      }
    }
  ]
}
```

### GET `/api/confluence/status`
Get ingestion status

**Response:**
```json
{
  "status": "ready",
  "vectorCount": 1250
}
```

## Performance

### Indexing Strategy
- **GIN index** on `metadata` for fast JSONB queries (~10ms)
- **IVFFlat index** on `embedding` for approximate vector search (~20-50ms)
- Pre-filtering reduces search space before vector similarity

### Typical Latencies
- Permission check: 5-10ms (GIN index)
- Vector search (filtered): 20-50ms (depends on result set size)
- Group resolution: <5ms (cached) or 100-200ms (Confluence API)
- **Total search latency**: 30-100ms

### Scaling Considerations
- Batch embedding generation: 100 texts per API call
- Batch vector insertion: 50 documents per transaction
- Group cache reduces Confluence API load
- Rate limiting: 100ms delay between Confluence API calls

## Security

### Best Practices
1. **Never bypass RBAC**: Always use `searchSimilarWithPermissions`
2. **Validate JWT tokens**: Use proper JWT libraries in production
3. **Secure JWT secret**: Use strong random string, never commit to git
4. **HTTPS only**: Use TLS in production
5. **Audit logging**: Log all search requests with user context
6. **Regular re-ingestion**: Update permissions when Confluence changes

### Permission Sync
Permissions are captured during ingestion. To update:

1. **Re-ingest space**: Trigger `/api/confluence/ingest` again
2. **Automated sync**: Set up cron job for periodic re-ingestion
3. **Webhook**: Listen for Confluence permission changes (requires Confluence webhook setup)

## Troubleshooting

### No search results despite having permissions
- Check JWT payload includes correct `accountId`
- Verify user groups are being cached: check `user_group_cache` table
- Confirm permissions were captured during ingestion
- Test with anonymous access to verify content exists

### Slow search performance
- Check `metadata` GIN index exists: `\d confluence_vectors`
- Verify `embedding` IVFFlat index created
- Monitor group cache hit rate
- Consider increasing cache TTL for read-heavy workloads

### Confluence API rate limits
- Increase delay between API calls (currently 100ms)
- Batch ingestion during off-peak hours
- Use pagination limits (currently 250 pages per request)

## Development

### Run Tests
```bash
npm test
```

### Type Checking
```bash
npm run build
```

### Project Structure
```
src/
├── index.ts                           # Main server
├── mastra/
│   ├── index.ts                       # Mastra configuration
│   ├── services/
│   │   ├── confluence-service.ts      # Confluence API client + permissions
│   │   ├── embedding-service.ts       # OpenAI embeddings
│   │   ├── postgres-service.ts        # PostgreSQL + pgvector + RBAC
│   │   ├── user-service.ts            # Group membership management
│   │   └── doc_types.ts               # TypeScript types
│   ├── utils/
│   │   └── text-chunker.ts            # Content chunking
│   ├── middleware/
│   │   └── auth.ts                    # Authentication & authorization
│   └── workflows/
│       └── confluence-workflow.ts     # Ingestion pipeline
```

## License

MIT
