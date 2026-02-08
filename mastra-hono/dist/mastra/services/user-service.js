import { Pool } from "@neondatabase/serverless";
export class UserService {
    pool;
    cacheTTL; // in seconds
    confluenceDomain;
    authHeader;
    constructor() {
        if (!process.env.POSTGRES_URL) {
            throw new Error("POSTGRES_URL is not set");
        }
        if (!process.env.CONFLUENCE_DOMAIN) {
            throw new Error("CONFLUENCE_DOMAIN is not set");
        }
        if (!process.env.CONFLUENCE_EMAIL || !process.env.CONFLUENCE_API_TOKEN) {
            throw new Error("CONFLUENCE_EMAIL and CONFLUENCE_API_TOKEN must be set");
        }
        this.pool = new Pool({ connectionString: process.env.POSTGRES_URL });
        this.cacheTTL = parseInt(process.env.GROUP_CACHE_TTL || '3600', 10);
        this.confluenceDomain = process.env.CONFLUENCE_DOMAIN;
        const auth = Buffer.from(`${process.env.CONFLUENCE_EMAIL}:${process.env.CONFLUENCE_API_TOKEN}`).toString('base64');
        this.authHeader = `Basic ${auth}`;
    }
    async initialize() {
        let client = null;
        try {
            client = await this.pool.connect();
            // Create user_group_cache table if it doesn't exist
            await client.query(`
        CREATE TABLE IF NOT EXISTS user_group_cache (
          account_id TEXT PRIMARY KEY,
          group_ids TEXT[],
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
            await client.query(`
        CREATE INDEX IF NOT EXISTS user_group_cache_updated_at_idx 
        ON user_group_cache (updated_at)
      `);
            console.log('UserService initialized successfully');
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : 'Failed to initialize UserService';
            console.error('Error initializing UserService', errorMessage);
            throw new Error(errorMessage);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Get user's group memberships from cache or Confluence API
     */
    async getUserGroups(accountId) {
        try {
            // Try to get from cache first
            const cachedGroups = await this.getCachedGroups(accountId);
            if (cachedGroups !== null) {
                return cachedGroups;
            }
            // Fetch from Confluence API
            const groups = await this.fetchUserGroupsFromConfluence(accountId);
            // Cache the result
            await this.cacheUserGroups(accountId, groups);
            return groups;
        }
        catch (error) {
            console.error(`Error getting groups for user ${accountId}:`, error);
            // Return empty array on error rather than failing the request
            return [];
        }
    }
    /**
     * Get cached groups if available and not expired
     */
    async getCachedGroups(accountId) {
        let client = null;
        try {
            client = await this.pool.connect();
            const result = await client.query(`SELECT group_ids, updated_at 
         FROM user_group_cache 
         WHERE account_id = $1`, [accountId]);
            if (result.rows.length === 0) {
                return null;
            }
            const row = result.rows[0];
            const updatedAt = new Date(row.updated_at);
            const now = new Date();
            const ageInSeconds = (now.getTime() - updatedAt.getTime()) / 1000;
            // Check if cache is still valid
            if (ageInSeconds < this.cacheTTL) {
                return row.group_ids;
            }
            return null;
        }
        catch (error) {
            console.error('Error getting cached groups:', error);
            return null;
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Fetch user groups from Confluence API
     */
    async fetchUserGroupsFromConfluence(accountId) {
        try {
            const v1BaseUrl = `https://${this.confluenceDomain}/wiki/rest/api`;
            const response = await fetch(`${v1BaseUrl}/user/memberof?accountId=${encodeURIComponent(accountId)}&limit=200`, {
                method: 'GET',
                headers: {
                    'Authorization': this.authHeader,
                    'Accept': 'application/json',
                },
            });
            if (!response.ok) {
                console.error(`Failed to fetch groups for user ${accountId}: ${response.status}`);
                return [];
            }
            const data = await response.json();
            const groups = data.results || [];
            // Extract group IDs
            const groupIds = groups.map((g) => g.id || g.groupId).filter(Boolean);
            return groupIds;
        }
        catch (error) {
            console.error(`Error fetching groups from Confluence for ${accountId}:`, error);
            return [];
        }
    }
    /**
     * Cache user groups
     */
    async cacheUserGroups(accountId, groupIds) {
        let client = null;
        try {
            client = await this.pool.connect();
            await client.query(`INSERT INTO user_group_cache (account_id, group_ids, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (account_id) 
         DO UPDATE SET group_ids = $2, updated_at = NOW()`, [accountId, groupIds]);
        }
        catch (error) {
            console.error('Error caching user groups:', error);
            // Don't throw - caching failure shouldn't break the flow
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Clear expired cache entries
     */
    async clearExpiredCache() {
        let client = null;
        try {
            client = await this.pool.connect();
            const result = await client.query(`DELETE FROM user_group_cache 
         WHERE updated_at < NOW() - INTERVAL '${this.cacheTTL} seconds'`);
            return result.rowCount || 0;
        }
        catch (error) {
            console.error('Error clearing expired cache:', error);
            return 0;
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
    /**
     * Invalidate cache for a specific user
     */
    async invalidateUserCache(accountId) {
        let client = null;
        try {
            client = await this.pool.connect();
            await client.query(`DELETE FROM user_group_cache WHERE account_id = $1`, [accountId]);
        }
        catch (error) {
            console.error('Error invalidating user cache:', error);
        }
        finally {
            if (client) {
                client.release();
            }
        }
    }
}
