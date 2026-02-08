/**
 * Confluence HTTP Client
 * Following connectors-main client.py pattern
 *
 * Handles all HTTP communication with Confluence API:
 * - Session management
 * - Authentication
 * - Error handling with retry logic
 * - Rate limiting
 * - Pagination
 */
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { ThrottledError, UnauthorizedError, NotFoundError, ForbiddenError, InternalServerError, BadRequestError, ConfluenceError, } from './types.js';
import { RETRIES, RETRY_INTERVAL, DEFAULT_RETRY_SECONDS, CONFLUENCE_CLOUD, URLS, PING_URL, WILDCARD, } from './constants.js';
import { retryable, RetryStrategy } from '../../utils/retry.js';
import { CancellableSleeps } from '../../utils/sleeps.js';
import { formatUrl, parseRetryAfter, joinUrl } from '../../utils/http.js';
export class ConfluenceClient {
    config;
    hostUrl;
    authHeader;
    session = false;
    sleeps;
    constructor(config) {
        this.config = config;
        this.sleeps = new CancellableSleeps();
        // Setup host URL
        this.hostUrl = config.confluence_url;
        if (config.data_source === CONFLUENCE_CLOUD) {
            this.hostUrl = joinUrl(config.confluence_url, 'wiki');
        }
        // Setup authentication
        this.authHeader = this.createAuthHeader();
    }
    /**
     * Create Basic Auth header based on data source type
     */
    createAuthHeader() {
        const { data_source, account_email, api_token, username, password, data_center_username, data_center_password } = this.config;
        let credentials;
        if (data_source === CONFLUENCE_CLOUD) {
            if (!account_email || !api_token) {
                throw new Error('account_email and api_token are required for Confluence Cloud');
            }
            credentials = `${account_email}:${api_token}`;
        }
        else if (data_source === 'confluence_server') {
            if (!username || !password) {
                throw new Error('username and password are required for Confluence Server');
            }
            credentials = `${username}:${password}`;
        }
        else if (data_source === 'confluence_data_center') {
            if (!data_center_username || !data_center_password) {
                throw new Error('data_center_username and data_center_password are required for Confluence Data Center');
            }
            credentials = `${data_center_username}:${data_center_password}`;
        }
        else {
            throw new Error(`Unknown data source type: ${data_source}`);
        }
        const encoded = Buffer.from(credentials).toString('base64');
        return `Basic ${encoded}`;
    }
    /**
     * Establish session and validate connection
     * Similar to Python's _get_session() and initialization
     */
    async connect() {
        if (this.session) {
            console.log('[ConfluenceClient] Session already established');
            return;
        }
        console.log(`[ConfluenceClient] Creating '${this.config.data_source}' client session`);
        // Test connection
        await this.ping();
        this.session = true;
        console.log('[ConfluenceClient] Successfully connected to Confluence');
    }
    /**
     * Close session and cleanup resources
     * Similar to Python's close_session()
     */
    async closeSession() {
        this.sleeps.cancel();
        this.session = false;
        console.log('[ConfluenceClient] Session closed');
    }
    /**
     * Handle HTTP client errors and throw appropriate exceptions
     * Similar to Python's _handle_client_errors()
     */
    async handleClientErrors(url, response) {
        const status = response.status;
        // Rate limiting (429)
        if (status === 429) {
            const retryAfterHeader = response.headers.get('Retry-After');
            const retrySeconds = parseRetryAfter(retryAfterHeader) ?? DEFAULT_RETRY_SECONDS;
            console.log(`[ConfluenceClient] Rate limit reached. Retrying in ${retrySeconds} seconds...`);
            await this.sleeps.sleep(retrySeconds * 1000);
            throw new ThrottledError('Rate limit reached', retrySeconds);
        }
        // Parse error response body
        let errorData = {};
        try {
            errorData = await response.json();
        }
        catch {
            // Response body is not JSON
        }
        const errorMessage = errorData.message || response.statusText || 'Unknown error';
        // Throw specific error types
        if (status === 400) {
            throw new BadRequestError(`Bad request for URL ${url}: ${errorMessage}`);
        }
        else if (status === 401) {
            throw new UnauthorizedError(`Unauthorized for URL ${url}: ${errorMessage}`);
        }
        else if (status === 403) {
            throw new ForbiddenError(`Forbidden for URL ${url}: ${errorMessage}`);
        }
        else if (status === 404) {
            throw new NotFoundError(`Not found: ${url}`);
        }
        else if (status === 500) {
            throw new InternalServerError(`Internal server error for URL ${url}: ${errorMessage}`);
        }
        else {
            throw new ConfluenceError(`HTTP ${status} error for URL ${url}: ${errorMessage}`, status, errorData);
        }
    }
    /**
     * Make API call with retry logic
     * Similar to Python's api_call() with @retryable decorator
     */
    async apiCall(url) {
        return this._apiCallWithRetry(url);
    }
    async _apiCallWithRetry(url) {
        console.log(`[ConfluenceClient] GET ${url}`);
        try {
            const response = await fetch(url, {
                method: 'GET',
                headers: {
                    'Authorization': this.authHeader,
                    'Accept': 'application/json',
                    'Content-Type': 'application/json',
                },
            });
            if (!response.ok) {
                await this.handleClientErrors(url, response);
            }
            return response;
        }
        catch (error) {
            // Handle network errors
            if (error instanceof TypeError && error.message.includes('fetch')) {
                console.error(`[ConfluenceClient] Network error for URL: ${url}. Closing session.`);
                await this.closeSession();
            }
            throw error;
        }
    }
    /**
     * Make paginated API call using async generator
     * Similar to Python's paginated_api_call()
     *
     * @yields JSON response objects from each page
     */
    async *paginatedApiCall(urlName, urlParams = {}) {
        const urlTemplate = URLS[urlName];
        if (!urlTemplate) {
            throw new Error(`Unknown URL name: ${urlName}`);
        }
        let url = joinUrl(this.hostUrl, formatUrl(urlTemplate, urlParams));
        while (true) {
            try {
                console.log(`[ConfluenceClient] Paginating: ${urlName}`);
                const response = await this.apiCall(url);
                const jsonResponse = await response.json();
                yield jsonResponse;
                // Check for next page
                const nextLink = jsonResponse._links?.next;
                if (!nextLink) {
                    return; // No more pages
                }
                // Build next URL
                const nextPath = nextLink.startsWith('/') ? nextLink.substring(1) : nextLink;
                url = joinUrl(this.hostUrl, nextPath);
            }
            catch (error) {
                // Re-throw throttle errors for retry
                if (error instanceof ThrottledError) {
                    throw error;
                }
                // Skip and log other errors
                console.warn(`[ConfluenceClient] Skipping data for ${urlName} from ${url}. Error: ${error instanceof Error ? error.message : String(error)}`);
                break;
            }
        }
    }
    /**
     * Test connection to Confluence
     */
    async ping() {
        const url = joinUrl(this.hostUrl, PING_URL);
        await this.apiCall(url);
    }
    /**
     * Fetch spaces with optional filtering
     */
    async *fetchSpaces(apiQuery) {
        const configuredSpaces = this.config.spaces || [WILDCARD];
        for await (const response of this.paginatedApiCall('space', { api_query: apiQuery })) {
            for (const space of response.results || []) {
                // Filter by configured spaces
                if (configuredSpaces.includes(WILDCARD) || configuredSpaces.includes(space.key)) {
                    yield space;
                }
            }
        }
    }
    /**
     * Fetch ALL spaces without filtering (used for ID resolution)
     */
    async *fetchAllSpaces(apiQuery) {
        for await (const response of this.paginatedApiCall('space', { api_query: apiQuery })) {
            for (const space of response.results || []) {
                yield space;
            }
        }
    }
    /**
     * Search using CQL query
     */
    async *searchByQuery(query) {
        for await (const response of this.paginatedApiCall('search', { query })) {
            for (const entity of response.results || []) {
                yield entity;
            }
        }
    }
    /**
     * Fetch pages/blogs with metadata
     * Returns tuple of [document, attachmentCount]
     */
    async *fetchPageBlogDocuments(apiQuery) {
        for await (const response of this.paginatedApiCall('content', { api_query: apiQuery })) {
            for (const document of response.results || []) {
                const attachmentCount = document.children?.attachment?.size || 0;
                // Fetch labels if enabled
                if (this.config.index_labels && document.id) {
                    try {
                        const labels = await this.fetchLabels(document.id);
                        document.labels = labels;
                    }
                    catch (error) {
                        console.warn(`[ConfluenceClient] Failed to fetch labels for ${document.id}: ${error}`);
                        document.labels = [];
                    }
                }
                yield [document, attachmentCount];
            }
        }
    }
    /**
     * Fetch attachments for a page
     */
    async *fetchAttachments(contentId, apiQuery) {
        for await (const response of this.paginatedApiCall('attachment', {
            id: contentId,
            api_query: apiQuery,
        })) {
            for (const attachment of response.results || []) {
                yield attachment;
            }
        }
    }
    /**
     * Fetch page restrictions (permissions)
     */
    async getPageRestrictions(pageId) {
        const url = joinUrl(this.hostUrl, `rest/api/content/${pageId}/restriction?expand=read.restrictions.user,read.restrictions.group,update.restrictions.user,update.restrictions.group`);
        try {
            const response = await this.apiCall(url);
            return await response.json();
        }
        catch (error) {
            if (error instanceof NotFoundError) {
                // No restrictions
                return { results: [] };
            }
            throw error;
        }
    }
    /**
     * Fetch space permissions (for server/data center)
     */
    async getSpacePermissions(spaceKey) {
        const url = joinUrl(this.hostUrl, formatUrl(URLS['space_permission'], { space_key: spaceKey }));
        try {
            const response = await this.apiCall(url);
            return await response.json();
        }
        catch (error) {
            console.warn(`[ConfluenceClient] Failed to fetch space permissions for ${spaceKey}: ${error}`);
            return {};
        }
    }
    /**
     * Fetch labels for content (private helper)
     */
    async fetchLabels(contentId) {
        const url = joinUrl(this.hostUrl, formatUrl(URLS['label'], { id: contentId }));
        const response = await this.apiCall(url);
        const data = await response.json();
        return (data.results || []).map((label) => label.name);
    }
    /**
     * Get host URL (for datasource to build document URLs)
     */
    getHostUrl() {
        return this.hostUrl;
    }
}
__decorate([
    retryable({
        retries: RETRIES,
        interval: RETRY_INTERVAL,
        strategy: RetryStrategy.EXPONENTIAL_BACKOFF,
        skipExceptions: [NotFoundError, BadRequestError, UnauthorizedError, ForbiddenError],
    })
], ConfluenceClient.prototype, "_apiCallWithRetry", null);
