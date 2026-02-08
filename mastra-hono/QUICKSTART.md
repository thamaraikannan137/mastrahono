# Confluence Connector - Quick Start Guide

## What Was Implemented

A complete Confluence vector database connector with comprehensive RBAC (Role-Based Access Control) that:

1. **Fetches Confluence pages** with their permissions
2. **Transforms content** into searchable chunks
3. **Generates embeddings** using OpenAI (1536 dimensions)
4. **Stores vectors** in Neon PostgreSQL with pgvector
5. **Enforces permissions** during search (users only see what they can access in Confluence)

## Components Created

### Core Services
- `confluence-service.ts` - Confluence API integration with permission fetching
- `embedding-service.ts` - OpenAI embedding generation
- `postgres-service.ts` - PostgreSQL with pgvector + RBAC search
- `user-service.ts` - User group membership caching
- `doc_types.ts` - TypeScript types for all components

### Utilities & Middleware
- `text-chunker.ts` - Content chunking with metadata
- `auth.ts` - Authentication middleware (JWT/API Key)

### Workflow
- `confluence-workflow.ts` - 4-step ingestion pipeline:
  1. Fetch pages with permissions
  2. Transform and chunk content
  3. Generate embeddings
  4. Store in vector database

### API Endpoints
- `POST /api/confluence/ingest` - Start ingestion
- `POST /api/confluence/search` - Semantic search with RBAC
- `GET /api/confluence/status` - Check system status

## Setup Steps

### 1. Configure Environment

```bash
cp .env.example .env
```

Edit `.env`:
```bash
# Get Confluence API token: https://id.atlassian.com/manage-profile/security/api-tokens
CONFLUENCE_DOMAIN=your-domain.atlassian.net
CONFLUENCE_EMAIL=your-email@example.com
CONFLUENCE_API_TOKEN=your-token

# Get OpenAI key: https://platform.openai.com/api-keys
OPENAI_API_KEY=sk-...

# Get Neon PostgreSQL URL: https://neon.tech
POSTGRES_URL=postgresql://...

# Generate JWT secret (run: openssl rand -base64 32)
JWT_SECRET=your-random-secret
AUTH_METHOD=jwt
GROUP_CACHE_TTL=3600
```

### 2. Install & Start

```bash
npm install
npm run dev
```

Server starts on `http://localhost:3000`

### 3. Ingest Content

```bash
curl -X POST http://localhost:3000/api/confluence/ingest \
  -H "Content-Type: application/json" \
  -d '{"spaceKey": "YOUR_SPACE_KEY"}'
```

Replace `YOUR_SPACE_KEY` with your Confluence space key (e.g., "DOCS", "TEAM", etc.)

This will:
- Fetch all pages from the space
- Get read permissions for each page
- Generate embeddings
- Store in database

### 4. Test Search

**Anonymous search** (public content only):
```bash
curl -X POST http://localhost:3000/api/confluence/search \
  -H "Content-Type: application/json" \
  -d '{"query": "deployment guide", "limit": 5}'
```

**Authenticated search** (with JWT):
```bash
curl -X POST http://localhost:3000/api/confluence/search \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{"query": "deployment guide", "limit": 5}'
```

## How RBAC Works

### Permission Capture (During Ingestion)
1. For each Confluence page, fetch restrictions via API
2. Extract allowed users (accountIds) and groups (groupIds)
3. Store in `metadata.permissions` JSONB field

### Permission Enforcement (During Search)
1. User authenticates (JWT contains Confluence accountId)
2. System fetches user's group memberships (cached for 1 hour)
3. SQL query pre-filters vectors:
   ```sql
   WHERE 
     metadata->'permissions'->>'isRestricted' = 'false'
     OR metadata->'permissions'->'allowedUsers' ? 'user-account-id'
     OR metadata->'permissions'->'allowedGroups' ?| ARRAY['group-1', 'group-2']
   ```
4. Only authorized content is searched

### JWT Token Format

Your JWT should include:
```json
{
  "accountId": "557058:abc123-def456-...",  // Confluence account ID
  "exp": 1234567890
}
```

You can get your Confluence accountId from:
- Confluence profile URL
- Confluence REST API: `GET /wiki/rest/api/user/current`

## Testing Without Authentication

For testing, you can temporarily disable RBAC by:

1. Make all content public during ingestion
2. Use anonymous search (no Authorization header)
3. System returns only unrestricted content

## Database Schema

### confluence_vectors table
```sql
CREATE TABLE confluence_vectors (
  id TEXT PRIMARY KEY,                    -- page_id + chunk_index
  page_id TEXT,                           -- Confluence page ID
  page_title TEXT,                        -- Page title
  content TEXT,                           -- Chunk content
  embedding vector(1536),                 -- OpenAI embedding
  metadata JSONB,                         -- Includes permissions
  created_at TIMESTAMPTZ
);

-- Indexes
CREATE INDEX ON confluence_vectors USING ivfflat (embedding vector_cosine_ops);
CREATE INDEX ON confluence_vectors USING gin (metadata);
```

### user_group_cache table
```sql
CREATE TABLE user_group_cache (
  account_id TEXT PRIMARY KEY,
  group_ids TEXT[],
  updated_at TIMESTAMPTZ
);
```

## Next Steps

1. **Test with your Confluence space**: Replace `YOUR_SPACE_KEY` with an actual space
2. **Configure authentication**: Set up JWT generation for your users
3. **Monitor performance**: Check search latency and cache hit rates
4. **Set up periodic sync**: Schedule re-ingestion to update permissions
5. **Add more spaces**: Ingest multiple spaces by calling ingest endpoint repeatedly

## Troubleshooting

### "CONFLUENCE_DOMAIN is not set"
- Check `.env` file exists and has correct values
- Restart server after updating `.env`

### "pgvector extension not found"
- Ensure you're using Neon PostgreSQL (has pgvector pre-installed)
- Or manually enable: `CREATE EXTENSION vector;`

### "No results found"
- Check if ingestion completed successfully
- Verify content is not restricted (test with anonymous search first)
- Check JWT token is valid and contains correct accountId

### Rate limiting from Confluence
- System adds 100ms delay between API calls
- For large spaces (>1000 pages), ingestion may take time
- Monitor Confluence API rate limits in your Atlassian admin

## Architecture Summary

```
┌─────────────────────────────────────────────────────────────┐
│                     Ingestion Flow                           │
├─────────────────────────────────────────────────────────────┤
│ Confluence API → Fetch Pages + Permissions                  │
│        ↓                                                      │
│ Text Chunker → Split into chunks (preserve permissions)     │
│        ↓                                                      │
│ OpenAI API → Generate embeddings (1536d)                    │
│        ↓                                                      │
│ Neon DB → Store vectors + metadata (with permissions)       │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│                      Search Flow                             │
├─────────────────────────────────────────────────────────────┤
│ User Request → Auth Middleware (extract accountId)          │
│        ↓                                                      │
│ User Service → Resolve groups (cached)                      │
│        ↓                                                      │
│ Embedding Service → Generate query vector                   │
│        ↓                                                      │
│ Postgres Service → Pre-filter by permissions                │
│        ↓                                                      │
│ Vector Search → Find similar (on filtered set)              │
│        ↓                                                      │
│ Return Results → Only authorized content                    │
└─────────────────────────────────────────────────────────────┘
```

## Support

For detailed documentation, see [`CONFLUENCE_RBAC.md`](./CONFLUENCE_RBAC.md)
