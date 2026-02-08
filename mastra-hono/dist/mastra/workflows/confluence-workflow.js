import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { ConfluenceDataSource } from '../services/confluence/index.js';
import { EmbeddingService } from '../services/embedding-service.js';
import { PostgresService } from '../services/postgres-service.js';
import { TextChunker } from '../utils/text-chunker.js';
const fetchPagesWithPermissions = createStep({
    id: 'fetch-pages-with-permissions',
    description: 'Fetches pages from Confluence with their permission restrictions',
    inputSchema: z.object({
        spaceKey: z.string().describe('The Confluence space key to fetch pages from'),
    }),
    outputSchema: z.object({
        pagesWithPermissions: z.array(z.any()),
    }),
    execute: async ({ inputData }) => {
        if (!inputData) {
            throw new Error('Input data not found');
        }
        console.log(`Fetching pages from space: ${inputData.spaceKey}`);
        // Create Confluence datasource with configuration
        const config = {
            data_source: 'confluence_cloud',
            confluence_url: `https://${process.env.CONFLUENCE_DOMAIN}`,
            account_email: process.env.CONFLUENCE_EMAIL,
            api_token: process.env.CONFLUENCE_API_TOKEN,
            spaces: [inputData.spaceKey],
            index_labels: false,
            retry_count: 3,
        };
        const datasource = new ConfluenceDataSource(config);
        try {
            // Connect to Confluence
            await datasource.connect();
            // Fetch all pages from the space
            const pages = await datasource.getPagesBySpace(inputData.spaceKey);
            console.log(`Fetched ${pages.length} pages`);
            // Fetch permissions for each page
            const pagesWithPermissions = [];
            for (const page of pages) {
                try {
                    console.log(`Fetching permissions for page: ${page.title} (${page.id})`);
                    // Fetch page restrictions
                    const restrictions = await datasource.getPageRestrictions(page.id);
                    // Extract and normalize permissions
                    const permissions = datasource.extractPermissions(restrictions, inputData.spaceKey);
                    pagesWithPermissions.push({
                        page,
                        permissions,
                    });
                    // Log permission info
                    if (permissions.isRestricted) {
                        console.log(`  - Restricted: ${permissions.allowedUsers.length} users, ${permissions.allowedGroups.length} groups`);
                    }
                    else {
                        console.log(`  - Public (no restrictions)`);
                    }
                    // Small delay to respect rate limits
                    await new Promise(resolve => setTimeout(resolve, 50));
                }
                catch (error) {
                    console.error(`Error fetching permissions for page ${page.id}:`, error);
                    // Default to unrestricted if we can't fetch permissions
                    pagesWithPermissions.push({
                        page,
                        permissions: {
                            isRestricted: false,
                            allowedUsers: [],
                            allowedGroups: [],
                            spaceKey: inputData.spaceKey,
                            inheritedFromSpace: false,
                        },
                    });
                }
            }
            return { pagesWithPermissions };
        }
        finally {
            // Always disconnect to clean up resources
            await datasource.disconnect();
        }
    },
});
const transformAndChunk = createStep({
    id: 'transform-and-chunk',
    description: 'Transforms pages into chunks with permission metadata',
    inputSchema: z.object({
        pagesWithPermissions: z.array(z.any()),
    }),
    outputSchema: z.object({
        chunks: z.array(z.any()),
    }),
    execute: async ({ inputData }) => {
        if (!inputData) {
            throw new Error('Input data not found');
        }
        console.log(`Processing ${inputData.pagesWithPermissions.length} pages into chunks`);
        const chunker = new TextChunker({
            maxChunkSize: 4000,
            overlap: 200,
            minChunkSize: 100,
        });
        const chunks = chunker.processPages(inputData.pagesWithPermissions);
        console.log(`Created ${chunks.length} chunks`);
        return { chunks };
    },
});
const generateEmbeddings = createStep({
    id: 'generate-embeddings',
    description: 'Generates OpenAI embeddings for each chunk',
    inputSchema: z.object({
        chunks: z.array(z.any()),
    }),
    outputSchema: z.object({
        vectorDocuments: z.array(z.any()),
    }),
    execute: async ({ inputData }) => {
        if (!inputData) {
            throw new Error('Input data not found');
        }
        console.log(`Generating embeddings for ${inputData.chunks.length} chunks`);
        const embeddingService = new EmbeddingService();
        await embeddingService.initialize();
        const chunks = inputData.chunks;
        // Extract text content
        const texts = chunks.map(chunk => chunk.content);
        // Generate embeddings in batches
        const embeddings = await embeddingService.generateEmbeddings(texts);
        console.log(`Generated ${embeddings.length} embeddings`);
        // Create vector documents
        const vectorDocuments = chunks.map((chunk, index) => ({
            id: `${chunk.metadata.pageId}_${chunk.metadata.chunkIndex}`,
            pageId: chunk.metadata.pageId,
            pageTitle: chunk.metadata.pageTitle,
            content: chunk.content,
            embedding: embeddings[index],
            metadata: chunk.metadata,
        }));
        return { vectorDocuments };
    },
});
const storeVectors = createStep({
    id: 'store-vectors',
    description: 'Stores vector embeddings in PostgreSQL with pgvector',
    inputSchema: z.object({
        vectorDocuments: z.array(z.any()),
    }),
    outputSchema: z.object({
        success: z.boolean(),
        count: z.number(),
    }),
    execute: async ({ inputData }) => {
        if (!inputData) {
            throw new Error('Input data not found');
        }
        console.log(`Storing ${inputData.vectorDocuments.length} vector documents`);
        const postgresService = new PostgresService();
        await postgresService.initialize();
        // Ensure pgvector extension is enabled
        await postgresService.ensurePgvectorExtension();
        // Create vector table if it doesn't exist
        await postgresService.createVectorTable('confluence_vectors');
        // Insert vectors
        const count = await postgresService.insertVectors('confluence_vectors', inputData.vectorDocuments);
        console.log(`Successfully stored ${count} vector documents`);
        return {
            success: true,
            count,
        };
    },
});
const confluenceWorkflow = createWorkflow({
    id: 'confluenceWorkflow',
    inputSchema: z.object({
        spaceKey: z.string().describe('The Confluence space key to ingest'),
    }),
    outputSchema: z.object({
        success: z.boolean(),
        count: z.number(),
    }),
})
    .then(fetchPagesWithPermissions)
    .then(transformAndChunk)
    .then(generateEmbeddings)
    .then(storeVectors);
confluenceWorkflow.commit();
export { confluenceWorkflow };
