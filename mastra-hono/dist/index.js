import 'dotenv/config';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { MastraServer } from '@mastra/hono';
import { mastra } from './mastra/index.js';
import { PostgresService } from './mastra/services/postgres-service.js';
import { EmbeddingService } from './mastra/services/embedding-service.js';
import { authMiddleware } from './mastra/middleware/auth.js';
const app = new Hono();
// Middleware before init
app.use('*', async (c, next) => {
    console.log(`test:${c.req.method} ${c.req.url}`);
    await next();
});
const server = new MastraServer({ app, mastra });
await server.init();
app.get('/', (c) => {
    return c.text('Hello Hono!');
});
app.post("/api/:index_id/documents", async (c) => {
    const index_id = c.req.param('index_id');
    const postgresService = new PostgresService();
    await postgresService.initialize();
    const documents = await postgresService.getDocuments(index_id);
    return c.json({ documents }, 200);
});
// Confluence ingestion endpoint - trigger the workflow
app.post("/api/confluence/ingest", async (c) => {
    try {
        const body = await c.req.json();
        const { spaceKey } = body;
        if (!spaceKey) {
            return c.json({ error: 'spaceKey is required' }, 400);
        }
        console.log(`Starting Confluence ingestion for space: ${spaceKey}`);
        // Import services directly and run the pipeline
        const { ConfluenceDataSource } = await import('./mastra/services/confluence/index.js');
        const { EmbeddingService } = await import('./mastra/services/embedding-service.js');
        const { PostgresService } = await import('./mastra/services/postgres-service.js');
        const { TextChunker } = await import('./mastra/utils/text-chunker.js');
        console.log(`hello billa`);
        // Step 1: Fetch pages with permissions
        const config = {
            data_source: 'confluence_cloud',
            confluence_url: `https://${process.env.CONFLUENCE_DOMAIN}`,
            account_email: process.env.CONFLUENCE_EMAIL,
            api_token: process.env.CONFLUENCE_API_TOKEN,
            spaces: [spaceKey],
            index_labels: false,
            retry_count: 3,
        };
        const datasource = new ConfluenceDataSource(config);
        try {
            await datasource.connect();
            const pages = await datasource.getPagesBySpace(spaceKey);
            const pagesWithPermissions = [];
            for (const page of pages) {
                const restrictions = await datasource.getPageRestrictions(page.id);
                const permissions = datasource.extractPermissions(restrictions, spaceKey);
                pagesWithPermissions.push({ page, permissions });
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            // Step 2: Transform and chunk
            const chunker = new TextChunker({ maxChunkSize: 4000, overlap: 200 });
            const chunks = chunker.processPages(pagesWithPermissions);
            // Step 3: Generate embeddings
            const embeddingService = new EmbeddingService();
            await embeddingService.initialize();
            const texts = chunks.map(chunk => chunk.content);
            const embeddings = await embeddingService.generateEmbeddings(texts);
            // Step 4: Create vector documents and store
            const vectorDocuments = chunks.map((chunk, index) => ({
                id: `${chunk.metadata.pageId}_${chunk.metadata.chunkIndex}`,
                pageId: chunk.metadata.pageId,
                pageTitle: chunk.metadata.pageTitle,
                content: chunk.content,
                embedding: embeddings[index],
                metadata: chunk.metadata,
            }));
            const postgresService = new PostgresService();
            await postgresService.initialize();
            await postgresService.ensurePgvectorExtension();
            await postgresService.createVectorTable('confluence_vectors');
            const count = await postgresService.insertVectors('confluence_vectors', vectorDocuments);
            return c.json({
                success: true,
                message: `Ingestion completed for space ${spaceKey}`,
                pagesProcessed: pages.length,
                chunksCreated: chunks.length,
                vectorsStored: count,
            }, 200);
        }
        finally {
            await datasource.disconnect();
        }
    }
    catch (error) {
        console.error('Ingestion error:', error);
        return c.json({
            error: 'Ingestion failed',
            message: error instanceof Error ? error.message : 'Unknown error',
        }, 500);
    }
});
// RBAC-enabled semantic search endpoint
app.post("/api/confluence/search", authMiddleware, async (c) => {
    try {
        const body = await c.req.json();
        const { query, limit = 10 } = body;
        if (!query) {
            return c.json({ error: 'query is required' }, 400);
        }
        // Get user context from auth middleware
        const userId = c.get('userId');
        const userGroups = c.get('userGroups') || [];
        console.log(`Search request - User: ${userId || 'anonymous'}, Groups: ${userGroups.length}`);
        // Generate embedding for the search query
        const embeddingService = new EmbeddingService();
        await embeddingService.initialize();
        const queryVector = await embeddingService.generateEmbedding(query);
        // Search with permission filtering
        const postgresService = new PostgresService();
        await postgresService.initialize();
        const results = await postgresService.searchSimilarWithPermissions('confluence_vectors', queryVector, userId, userGroups, limit);
        console.log(`Found ${results.length} results for query: "${query}"`);
        return c.json({
            query,
            results,
            userId: userId || 'anonymous',
            resultCount: results.length,
        }, 200);
    }
    catch (error) {
        console.error('Search error:', error);
        return c.json({
            error: 'Search failed',
            message: error instanceof Error ? error.message : 'Unknown error',
        }, 500);
    }
});
// Get ingestion status
app.get("/api/confluence/status", async (c) => {
    try {
        const postgresService = new PostgresService();
        await postgresService.initialize();
        // Get count of stored vectors
        const result = await postgresService.getDocuments('confluence_vectors');
        return c.json({
            status: 'ready',
            vectorCount: result.length,
        }, 200);
    }
    catch (error) {
        console.error('Status check error:', error);
        return c.json({
            status: 'error',
            message: error instanceof Error ? error.message : 'Unknown error',
        }, 500);
    }
});
// List available Confluence spaces
app.get("/api/confluence/spaces", async (c) => {
    try {
        const { ConfluenceDataSource } = await import('./mastra/services/confluence/index.js');
        const config = {
            data_source: 'confluence_cloud',
            confluence_url: `https://${process.env.CONFLUENCE_DOMAIN}`,
            account_email: process.env.CONFLUENCE_EMAIL,
            api_token: process.env.CONFLUENCE_API_TOKEN,
            retry_count: 3,
        };
        const datasource = new ConfluenceDataSource(config);
        try {
            await datasource.connect();
            // Fetch spaces using the datasource
            const spaces = [];
            for await (const space of datasource.fetchSpaces()) {
                spaces.push({
                    id: space._id,
                    key: space.key,
                    name: space.title,
                    type: space.type || 'global',
                });
            }
            return c.json({ spaces }, 200);
        }
        finally {
            await datasource.disconnect();
        }
    }
    catch (error) {
        console.error('Error fetching spaces:', error);
        return c.json({
            error: 'Failed to fetch spaces',
            message: error instanceof Error ? error.message : 'Unknown error',
        }, 500);
    }
});
serve({
    fetch: app.fetch,
    port: 3000
}, (info) => {
    console.log(`Server is running on http://localhost:${info.port}`);
});
