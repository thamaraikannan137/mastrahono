export class ConfluenceService {
    domain;
    email;
    apiToken;
    baseUrl;
    authHeader;
    constructor() {
        if (!process.env.CONFLUENCE_DOMAIN) {
            throw new Error('CONFLUENCE_DOMAIN is not set');
        }
        if (!process.env.CONFLUENCE_EMAIL) {
            throw new Error('CONFLUENCE_EMAIL is not set');
        }
        if (!process.env.CONFLUENCE_API_TOKEN) {
            throw new Error('CONFLUENCE_API_TOKEN is not set');
        }
        this.domain = process.env.CONFLUENCE_DOMAIN;
        this.email = process.env.CONFLUENCE_EMAIL;
        this.apiToken = process.env.CONFLUENCE_API_TOKEN;
        this.baseUrl = `https://${this.domain}/wiki/api/v2`;
        // Create basic auth header
        const auth = Buffer.from(`${this.email}:${this.apiToken}`).toString('base64');
        this.authHeader = `Basic ${auth}`;
    }
    async initialize() {
        try {
            // Test the connection by fetching spaces
            const response = await fetch(`${this.baseUrl}/spaces?limit=1`, {
                method: 'GET',
                headers: {
                    'Authorization': this.authHeader,
                    'Accept': 'application/json',
                },
            });
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(`Confluence API error: ${response.status} - ${JSON.stringify(errorData)}`);
            }
            console.log('Connected to Confluence successfully');
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : 'Failed to initialize Confluence connection';
            console.error('Error initializing Confluence', errorMessage);
            throw new Error(errorMessage);
        }
    }
    async getPagesBySpace(spaceKey, limit = 250) {
        try {
            const pages = [];
            let cursor = null;
            do {
                const url = cursor
                    ? `${this.baseUrl}/spaces/${spaceKey}/pages?limit=${limit}&cursor=${cursor}&body-format=storage`
                    : `${this.baseUrl}/spaces/${spaceKey}/pages?limit=${limit}&body-format=storage`;
                const response = await fetch(url, {
                    method: 'GET',
                    headers: {
                        'Authorization': this.authHeader,
                        'Accept': 'application/json',
                    },
                });
                if (!response.ok) {
                    const errorData = await response.json().catch(() => ({}));
                    throw new Error(`Confluence API error: ${response.status} - ${JSON.stringify(errorData)}`);
                }
                const data = await response.json();
                pages.push(...(data.results || []));
                // Check for next page
                cursor = data._links?.next ? new URL(data._links.next).searchParams.get('cursor') : null;
                // Add delay to respect rate limits
                if (cursor) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
            } while (cursor);
            console.log(`Fetched ${pages.length} pages from space ${spaceKey}`);
            return pages;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : `Failed to fetch pages from space ${spaceKey}`;
            console.error('Error fetching pages', errorMessage);
            throw new Error(errorMessage);
        }
    }
    async getPageContent(pageId) {
        try {
            const response = await fetch(`${this.baseUrl}/pages/${pageId}?body-format=storage`, {
                method: 'GET',
                headers: {
                    'Authorization': this.authHeader,
                    'Accept': 'application/json',
                },
            });
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(`Confluence API error: ${response.status} - ${JSON.stringify(errorData)}`);
            }
            const page = await response.json();
            return page;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : `Failed to fetch page ${pageId}`;
            console.error('Error fetching page content', errorMessage);
            throw new Error(errorMessage);
        }
    }
    async searchPages(cql, limit = 100) {
        try {
            const pages = [];
            let start = 0;
            while (true) {
                const url = `${this.baseUrl}/search?cql=${encodeURIComponent(cql)}&start=${start}&limit=${limit}&expand=body.storage,version`;
                const response = await fetch(url, {
                    method: 'GET',
                    headers: {
                        'Authorization': this.authHeader,
                        'Accept': 'application/json',
                    },
                });
                if (!response.ok) {
                    const errorData = await response.json().catch(() => ({}));
                    throw new Error(`Confluence API error: ${response.status} - ${JSON.stringify(errorData)}`);
                }
                const data = await response.json();
                const results = data.results || [];
                if (results.length === 0)
                    break;
                pages.push(...results);
                if (results.length < limit)
                    break;
                start += limit;
                // Add delay to respect rate limits
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            console.log(`Found ${pages.length} pages matching query: ${cql}`);
            return pages;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : 'Failed to search pages';
            console.error('Error searching pages', errorMessage);
            throw new Error(errorMessage);
        }
    }
    /**
     * Fetch page restrictions (read/update permissions)
     * Uses REST API v1 for detailed restriction information
     */
    async getPageRestrictions(pageId) {
        try {
            const v1BaseUrl = `https://${this.domain}/wiki/rest/api`;
            const response = await fetch(`${v1BaseUrl}/content/${pageId}/restriction?expand=read.restrictions.user,read.restrictions.group,update.restrictions.user,update.restrictions.group`, {
                method: 'GET',
                headers: {
                    'Authorization': this.authHeader,
                    'Accept': 'application/json',
                },
            });
            if (!response.ok) {
                // If 404, page might not have restrictions
                if (response.status === 404) {
                    return [];
                }
                const errorData = await response.json().catch(() => ({}));
                throw new Error(`Confluence API error: ${response.status} - ${JSON.stringify(errorData)}`);
            }
            const data = await response.json();
            const restrictions = [];
            // Parse read restrictions
            if (data.results) {
                for (const result of data.results) {
                    if (result.operation === 'read' || result.operation === 'update') {
                        restrictions.push({
                            operation: result.operation,
                            restrictions: {
                                user: result.restrictions?.user || { results: [] },
                                group: result.restrictions?.group || { results: [] },
                            },
                        });
                    }
                }
            }
            return restrictions;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : `Failed to fetch restrictions for page ${pageId}`;
            console.error('Error fetching page restrictions', errorMessage);
            // Don't throw - return empty array to allow ingestion to continue
            return [];
        }
    }
    /**
     * Get space permissions
     */
    async getSpacePermissions(spaceKey) {
        try {
            const v1BaseUrl = `https://${this.domain}/wiki/rest/api`;
            const response = await fetch(`${v1BaseUrl}/space/${spaceKey}/content?limit=1&expand=space.permissions`, {
                method: 'GET',
                headers: {
                    'Authorization': this.authHeader,
                    'Accept': 'application/json',
                },
            });
            if (!response.ok) {
                return {
                    isRestricted: false,
                    allowedUsers: [],
                    allowedGroups: [],
                    spaceKey: spaceKey,
                    inheritedFromSpace: true,
                };
            }
            const data = await response.json();
            // Space permissions structure is different - this is a simplified version
            // In practice, you may need to parse space-level permissions differently
            return {
                isRestricted: false,
                allowedUsers: [],
                allowedGroups: [],
                spaceKey: spaceKey,
                inheritedFromSpace: true,
            };
        }
        catch (error) {
            console.error('Error fetching space permissions', error);
            return {
                isRestricted: false,
                allowedUsers: [],
                allowedGroups: [],
                spaceKey: spaceKey,
                inheritedFromSpace: true,
            };
        }
    }
    /**
     * Extract and normalize permissions from Confluence restrictions
     */
    extractPermissions(restrictions, spaceKey) {
        // If no restrictions, content is public
        if (!restrictions || restrictions.length === 0) {
            return {
                isRestricted: false,
                allowedUsers: [],
                allowedGroups: [],
                spaceKey: spaceKey,
                inheritedFromSpace: false,
            };
        }
        // Focus on 'read' restrictions for search access control
        const readRestriction = restrictions.find(r => r.operation === 'read');
        if (!readRestriction) {
            // No read restrictions means content is readable by all
            return {
                isRestricted: false,
                allowedUsers: [],
                allowedGroups: [],
                spaceKey: spaceKey,
                inheritedFromSpace: false,
            };
        }
        const allowedUsers = readRestriction.restrictions.user?.results.map(u => u.accountId) || [];
        const allowedGroups = readRestriction.restrictions.group?.results.map(g => g.id) || [];
        // If there are restrictions but no users or groups, it's restricted but empty
        const isRestricted = allowedUsers.length > 0 || allowedGroups.length > 0;
        return {
            isRestricted,
            allowedUsers,
            allowedGroups,
            spaceKey: spaceKey,
            inheritedFromSpace: false,
        };
    }
}
