/**
 * Confluence DataSource
 * Following connectors-main datasource.py pattern
 *
 * Handles business logic layer:
 * - Document orchestration
 * - Data formatting
 * - Access control
 * - Configuration validation
 */
import { ConfluenceClient } from './client.js';
import { SPACE_QUERY, CONTENT_QUERY, ATTACHMENT_QUERY, BLOGPOST, PAGE, WILDCARD, CONFLUENCE_CLOUD, } from './constants.js';
import { htmlToText, joinUrl } from '../../utils/http.js';
export class ConfluenceDataSource {
    client;
    config;
    connected = false;
    constructor(config) {
        this.config = config;
        this.client = new ConfluenceClient(config);
    }
    /**
     * Connect to Confluence
     * Entry point for establishing connection
     */
    async connect() {
        if (this.connected) {
            console.log('[ConfluenceDataSource] Already connected to Confluence');
            return;
        }
        try {
            await this.client.connect();
            this.connected = true;
            console.log('[ConfluenceDataSource] Successfully connected to Confluence');
        }
        catch (error) {
            this.connected = false;
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`Failed to connect to Confluence: ${message}`);
        }
    }
    /**
     * Disconnect and cleanup
     */
    async disconnect() {
        await this.client.closeSession();
        this.connected = false;
        console.log('[ConfluenceDataSource] Disconnected from Confluence');
    }
    /**
     * Validate configuration
     * Similar to Python's validate_config()
     */
    async validateConfig() {
        await this.remoteValidation();
    }
    /**
     * Remote validation - check configured spaces exist
     * Similar to Python's _remote_validation()
     */
    async remoteValidation() {
        await this.client.ping();
        const spaces = this.config.spaces || [WILDCARD];
        if (spaces.includes(WILDCARD)) {
            console.log('[ConfluenceDataSource] Wildcard space configuration - skipping validation');
            return;
        }
        // Fetch all available spaces
        const availableSpaces = [];
        for await (const response of this.client['paginatedApiCall']('space', {
            api_query: SPACE_QUERY,
        })) {
            const spaceKeys = (response.results || []).map((s) => s.key);
            availableSpaces.push(...spaceKeys);
        }
        // Check if configured spaces exist
        const unavailable = spaces.filter((s) => !availableSpaces.includes(s));
        if (unavailable.length > 0) {
            throw new Error(`Spaces '${unavailable.join(', ')}' are not available. ` +
                `Available spaces: '${availableSpaces.join(', ')}'`);
        }
        console.log('[ConfluenceDataSource] Configuration validated successfully');
    }
    /**
     * Ensure connected before operations
     */
    ensureConnected() {
        if (!this.connected) {
            throw new Error('Not connected to Confluence. Call connect() first.');
        }
    }
    /**
     * Initialize - alias for connect (backward compatibility)
     * @deprecated Use connect() instead
     */
    async initialize() {
        return this.connect();
    }
    /**
     * Fetch all spaces
     * Similar to Python's _space_coro()
     */
    async *fetchSpaces() {
        this.ensureConnected();
        console.log('[ConfluenceDataSource] Fetching spaces from Confluence');
        for await (const space of this.client.fetchSpaces(SPACE_QUERY)) {
            const formattedSpace = this.formatSpace(space);
            yield formattedSpace;
        }
    }
    /**
     * Format space document for ingestion
     */
    formatSpace(space) {
        const hostUrl = this.client.getHostUrl();
        const webuiPath = space._links?.webui || '';
        const spaceUrl = webuiPath ? joinUrl(hostUrl, webuiPath.startsWith('/') ? webuiPath.substring(1) : webuiPath) : '';
        const document = {
            _id: space.id,
            type: 'Space',
            title: space.name,
            _timestamp: new Date().toISOString(),
            url: spaceUrl,
            key: space.key,
        };
        // Add cloud-specific fields
        if (this.config.data_source === CONFLUENCE_CLOUD) {
            if (space.history?.createdDate) {
                document.createdDate = space.history.createdDate;
            }
            if (space.history?.createdBy?.publicName) {
                document.author = space.history.createdBy.publicName;
            }
        }
        return document;
    }
    /**
     * Fetch pages and blogs for a space
     * Similar to Python's _page_blog_coro()
     */
    async *fetchPagesAndBlogs(spaceKey) {
        this.ensureConnected();
        const contentTypes = [PAGE, BLOGPOST];
        for (const contentType of contentTypes) {
            const query = `cql=space in ('${spaceKey}') AND type=${contentType}&${CONTENT_QUERY}`;
            console.log(`[ConfluenceDataSource] Fetching ${contentType} from space ${spaceKey}`);
            for await (const [document, attachmentCount] of this.client.fetchPageBlogDocuments(query)) {
                const formattedDoc = this.formatDocument(document);
                yield {
                    document: formattedDoc,
                    attachmentCount,
                    spaceKey: document.space?.key,
                    restrictions: document.restrictions,
                };
            }
        }
    }
    /**
     * Format document for ingestion
     */
    formatDocument(doc) {
        const hostUrl = this.client.getHostUrl();
        const webuiPath = doc._links?.webui || '';
        const documentUrl = webuiPath ? joinUrl(hostUrl, webuiPath.startsWith('/') ? webuiPath.substring(1) : webuiPath) : '';
        const ancestorTitles = (doc.ancestors || []).map((a) => ({ title: a.title }));
        const formatted = {
            _id: doc.id,
            type: doc.type,
            _timestamp: doc.history?.lastUpdated?.when || new Date().toISOString(),
            title: doc.title,
            ancestors: ancestorTitles,
            space: doc.space?.name,
            body: htmlToText(doc.body?.storage?.value || ''),
            url: documentUrl,
            author: doc.history?.createdBy?.publicName || doc.history?.createdBy?.username,
            createdDate: doc.history?.createdDate,
        };
        // Add labels if enabled
        if (this.config.index_labels && doc.labels) {
            formatted.labels = doc.labels;
        }
        return formatted;
    }
    /**
     * Main method to fetch all documents
     * Similar to Python's get_docs()
     */
    async *getDocs() {
        this.ensureConnected();
        console.log('[ConfluenceDataSource] Fetching documents from Confluence');
        for await (const space of this.fetchSpaces()) {
            yield { document: space, type: 'space' };
            console.log(`[ConfluenceDataSource] Fetching docs from space: ${space.key}`);
            for await (const item of this.fetchPagesAndBlogs(space.key)) {
                yield { document: item.document, type: 'content' };
            }
        }
    }
    /**
     * Get space key from space ID
     * Helper method to convert numeric space ID to space key
     */
    async getSpaceKeyFromId(spaceId) {
        this.ensureConnected();
        try {
            // Check if it's already a space key (non-numeric or has letters)
            if (!/^\d+$/.test(spaceId)) {
                return spaceId; // Already a key
            }
            // Fetch spaces from client (raw API response, not formatted)
            // Use fetchAllSpaces to avoid filtering by config.spaces
            console.log(`[ConfluenceDataSource] Looking for space with ID: ${spaceId}`);
            const foundSpaces = [];
            for await (const space of this.client.fetchAllSpaces(SPACE_QUERY)) {
                foundSpaces.push({ id: String(space.id), key: space.key, name: space.name });
                // Check both 'id' field from API response
                if (space.id === spaceId || String(space.id) === spaceId) {
                    console.log(`[ConfluenceDataSource] ✓ Resolved space ID ${spaceId} to key: ${space.key} (${space.name})`);
                    return space.key;
                }
            }
            console.warn(`[ConfluenceDataSource] ✗ Could not find space with ID: ${spaceId}`);
            console.warn(`[ConfluenceDataSource] Available spaces:`, foundSpaces);
            console.warn(`[ConfluenceDataSource] Tip: Use the 'key' field, not 'id' (e.g., '${foundSpaces[0]?.key}' instead of '${spaceId}')`);
            return null;
        }
        catch (error) {
            console.error(`[ConfluenceDataSource] Error resolving space ID: ${error}`);
            return null;
        }
    }
    /**
     * Get pages by space key (original method for backward compatibility)
     * Automatically resolves space ID to space key if needed
     */
    async getPagesBySpace(spaceKeyOrId, limit = 250) {
        this.ensureConnected();
        // Resolve space ID to key if needed
        let spaceKey = spaceKeyOrId;
        if (/^\d+$/.test(spaceKeyOrId)) {
            console.log(`[ConfluenceDataSource] Detected numeric space ID, resolving to key...`);
            const resolvedKey = await this.getSpaceKeyFromId(spaceKeyOrId);
            if (!resolvedKey) {
                throw new Error(`Could not resolve space ID ${spaceKeyOrId} to a space key. Please use the space key (e.g., 'DEMO') instead of the space ID.`);
            }
            spaceKey = resolvedKey;
        }
        const pages = [];
        console.log(`[ConfluenceDataSource] Fetching pages from space: ${spaceKey}`);
        for await (const item of this.fetchPagesAndBlogs(spaceKey)) {
            // Convert to ConfluencePage format
            const page = {
                id: item.document._id,
                title: item.document.title,
                spaceKey: spaceKey,
                body: {
                    storage: {
                        value: item.document.body || '',
                        representation: 'storage',
                    },
                },
                version: {
                    number: 1, // Not available in formatted doc
                    when: item.document._timestamp,
                },
                _links: {
                    webui: item.document.url,
                    self: '',
                },
            };
            pages.push(page);
        }
        console.log(`[ConfluenceDataSource] Fetched ${pages.length} pages from space ${spaceKey}`);
        return pages;
    }
    /**
     * Get page restrictions (permissions)
     */
    async getPageRestrictions(pageId) {
        this.ensureConnected();
        try {
            const data = await this.client.getPageRestrictions(pageId);
            const restrictions = [];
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
            console.warn(`[ConfluenceDataSource] Failed to fetch restrictions for page ${pageId}: ${error}`);
            return [];
        }
    }
    /**
     * Extract and normalize permissions from restrictions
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
        // Focus on 'read' restrictions for access control
        const readRestriction = restrictions.find((r) => r.operation === 'read');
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
        const allowedUsers = readRestriction.restrictions.user?.results.map((u) => u.accountId) || [];
        const allowedGroups = readRestriction.restrictions.group?.results.map((g) => g.id) || [];
        const isRestricted = allowedUsers.length > 0 || allowedGroups.length > 0;
        return {
            isRestricted,
            allowedUsers,
            allowedGroups,
            spaceKey: spaceKey,
            inheritedFromSpace: false,
        };
    }
    /**
     * Get space permissions
     */
    async getSpacePermissions(spaceKey) {
        this.ensureConnected();
        try {
            const data = await this.client.getSpacePermissions(spaceKey);
            // Space permissions structure is different - this is a simplified version
            return {
                isRestricted: false,
                allowedUsers: [],
                allowedGroups: [],
                spaceKey: spaceKey,
                inheritedFromSpace: true,
            };
        }
        catch (error) {
            console.warn(`[ConfluenceDataSource] Failed to fetch space permissions for ${spaceKey}: ${error}`);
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
     * Search pages by CQL query
     */
    async searchPages(cql, limit = 100) {
        this.ensureConnected();
        const pages = [];
        console.log(`[ConfluenceDataSource] Searching with CQL: ${cql}`);
        for await (const entity of this.client.searchByQuery(cql)) {
            // Transform search result to page format
            const page = {
                id: entity.content?.id || entity.id,
                title: entity.title,
                spaceKey: entity.content?.space?.key || '',
                body: {
                    storage: {
                        value: entity.content?.body?.storage?.value || '',
                        representation: 'storage',
                    },
                },
                version: {
                    number: 1,
                    when: entity.lastModified || new Date().toISOString(),
                },
                _links: {
                    webui: entity.url || '',
                    self: '',
                },
            };
            pages.push(page);
            if (pages.length >= limit) {
                break;
            }
        }
        console.log(`[ConfluenceDataSource] Found ${pages.length} pages matching query`);
        return pages;
    }
    /**
     * Get page content by ID
     */
    async getPageContent(pageId) {
        this.ensureConnected();
        const hostUrl = this.client.getHostUrl();
        const url = joinUrl(hostUrl, `rest/api/v2/pages/${pageId}?body-format=storage`);
        // Use apiCall directly for single resource fetch
        const response = await this.client['apiCall'](url);
        const page = await response.json();
        return {
            id: page.id,
            title: page.title,
            spaceKey: page.spaceId || '',
            body: {
                storage: {
                    value: page.body?.storage?.value || '',
                    representation: 'storage',
                },
            },
            version: {
                number: page.version?.number || 1,
                when: page.version?.when || new Date().toISOString(),
            },
            _links: {
                webui: page._links?.webui || '',
                self: page._links?.self || '',
            },
        };
    }
}
