import { Client, Pool } from "@neondatabase/serverless";
export class PostgresService {
    pool;
    isInitialized = false;
    constructor() {
        if (!process.env.POSTGRES_URL) {
            throw new Error("POSTGRES_URL is not set");
        }
        try {
            this.pool = new Pool({ connectionString: process.env.POSTGRES_URL });
            this.pool.on("error", (err) => {
                this.isInitialized = false;
                console.error("Error from Postgres", err);
            });
            this.pool.on("connect", () => {
                this.isInitialized = true;
                console.log("Connected to Postgres");
            });
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : "Failed to create PostgreSQL connection pool";
            console.error("Error connecting to Postgres", errorMessage);
            throw new Error(errorMessage);
        }
    }
    async initialize() {
        let client = null;
        try {
            if (!this.pool) {
                throw new Error("PostgreSQL connection pool not initialized");
            }
            client = await this.pool.connect();
            this.isInitialized = true;
            //test connection
            const result = await client.query("SELECT 1 as test");
            if (!result || result.rows.length === 0) {
                throw new Error("Connection test query returned no results");
            }
            client.release();
            client = null;
            this.isInitialized = true;
        }
        catch (error) {
            if (client) {
                client.release();
                client = null;
            }
            this.isInitialized = false;
            const errorMessage = error instanceof Error
                ? error.message
                : "Failed to initialize PostgreSQL connection pool";
            console.error("Error initializing PostgreSQL connection pool", errorMessage);
            throw new Error(errorMessage);
        }
    }
    ;
    getDocuments = async (index_id) => {
        let client = null;
        if (!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
        client = await this.pool.connect();
        try {
            const result = await client.query(`SELECT * FROM ${index_id} `);
            return result.rows;
        }
        catch (error) {
            throw new Error("Failed to get documents");
        }
        finally {
            if (client) {
                client.release();
            }
        }
    };
    /**
     * Enable pgvector extension if not already enabled
     */
    async ensurePgvectorExtension() {
        let client = null;
        if (!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
        try {
            client = await this.pool.connect();
            await client.query("CREATE EXTENSION IF NOT EXISTS vector");
            console.log("pgvector extension enabled");
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : "Failed to enable pgvector extension";
            console.error("Error enabling pgvector", errorMessage);
            throw new Error(errorMessage);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Create a vector table for storing embeddings
     */
    async createVectorTable(tableName = "confluence_vectors") {
        let client = null;
        if (!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
        try {
            client = await this.pool.connect();
            // Create table
            await client.query(`
        CREATE TABLE IF NOT EXISTS ${tableName} (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL,
          page_title TEXT,
          content TEXT NOT NULL,
          embedding vector(1536),
          metadata JSONB,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
            // Create indexes
            await client.query(`
        CREATE INDEX IF NOT EXISTS ${tableName}_page_id_idx ON ${tableName} (page_id)
      `);
            await client.query(`
        CREATE INDEX IF NOT EXISTS ${tableName}_embedding_idx 
        ON ${tableName} USING ivfflat (embedding vector_cosine_ops)
        WITH (lists = 100)
      `);
            await client.query(`
        CREATE INDEX IF NOT EXISTS ${tableName}_metadata_idx ON ${tableName} USING gin (metadata)
      `);
            console.log(`Vector table '${tableName}' created successfully`);
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : `Failed to create vector table ${tableName}`;
            console.error("Error creating vector table", errorMessage);
            throw new Error(errorMessage);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Insert vector documents into the database
     */
    async insertVectors(tableName = "confluence_vectors", documents) {
        let client = null;
        if (!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
        try {
            client = await this.pool.connect();
            let insertedCount = 0;
            // Insert in batches of 50
            const batchSize = 50;
            for (let i = 0; i < documents.length; i += batchSize) {
                const batch = documents.slice(i, i + batchSize);
                for (const doc of batch) {
                    await client.query(`INSERT INTO ${tableName} (id, page_id, page_title, content, embedding, metadata)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO UPDATE SET
               content = EXCLUDED.content,
               embedding = EXCLUDED.embedding,
               metadata = EXCLUDED.metadata,
               created_at = NOW()`, [
                        doc.id,
                        doc.pageId,
                        doc.pageTitle,
                        doc.content,
                        JSON.stringify(doc.embedding),
                        JSON.stringify(doc.metadata),
                    ]);
                    insertedCount++;
                }
                console.log(`Inserted batch ${Math.floor(i / batchSize) + 1} (${insertedCount}/${documents.length} documents)`);
            }
            return insertedCount;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : "Failed to insert vectors";
            console.error("Error inserting vectors", errorMessage);
            throw new Error(errorMessage);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Search for similar documents using vector similarity
     */
    async searchSimilar(tableName = "confluence_vectors", queryVector, limit = 10) {
        let client = null;
        if (!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
        try {
            client = await this.pool.connect();
            const result = await client.query(`SELECT 
           id,
           page_id,
           page_title,
           content,
           metadata,
           1 - (embedding <=> $1::vector) as score
         FROM ${tableName}
         ORDER BY embedding <=> $1::vector
         LIMIT $2`, [JSON.stringify(queryVector), limit]);
            return result.rows.map(row => ({
                id: row.id,
                pageId: row.page_id,
                pageTitle: row.page_title,
                content: row.content,
                score: row.score,
                metadata: row.metadata,
            }));
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : "Failed to search similar documents";
            console.error("Error searching similar documents", errorMessage);
            throw new Error(errorMessage);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Delete all vectors for a specific page
     */
    async deletePageVectors(tableName = "confluence_vectors", pageId) {
        let client = null;
        if (!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
        try {
            client = await this.pool.connect();
            const result = await client.query(`DELETE FROM ${tableName} WHERE page_id = $1`, [pageId]);
            return result.rowCount || 0;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : "Failed to delete page vectors";
            console.error("Error deleting page vectors", errorMessage);
            throw new Error(errorMessage);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Search for similar documents with RBAC permission filtering
     * Pre-filters results based on user permissions before vector search
     */
    async searchSimilarWithPermissions(tableName = "confluence_vectors", queryVector, userId, userGroups = [], limit = 10) {
        let client = null;
        if (!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
        try {
            client = await this.pool.connect();
            // Build the permission filter SQL
            // Content is visible if:
            // 1. Not restricted (isRestricted = false or null)
            // 2. OR user is in allowedUsers
            // 3. OR user's group is in allowedGroups
            const query = `
        SELECT 
          id,
          page_id,
          page_title,
          content,
          metadata,
          1 - (embedding <=> $1::vector) as score
        FROM ${tableName}
        WHERE 
          (
            -- Content is not restricted
            (metadata->'permissions'->>'isRestricted' = 'false' OR metadata->'permissions' IS NULL)
            ${userId ? `
            OR
            -- User has direct permission
            metadata->'permissions'->'allowedUsers' ? $2
            ` : ''}
            ${userGroups.length > 0 ? `
            OR
            -- User's group has permission (check if any group matches)
            metadata->'permissions'->'allowedGroups' ?| $3
            ` : ''}
          )
        ORDER BY embedding <=> $1::vector
        LIMIT $${userGroups.length > 0 ? '4' : userId ? '3' : '2'}
      `;
            const params = [JSON.stringify(queryVector)];
            if (userId) {
                params.push(userId);
            }
            if (userGroups.length > 0) {
                params.push(userGroups);
            }
            params.push(limit);
            const result = await client.query(query, params);
            return result.rows.map(row => ({
                id: row.id,
                pageId: row.page_id,
                pageTitle: row.page_title,
                content: row.content,
                score: row.score,
                metadata: row.metadata,
            }));
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : "Failed to search similar documents with permissions";
            console.error("Error searching with permissions", errorMessage);
            throw new Error(errorMessage);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
}
