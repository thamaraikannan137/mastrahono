export class TextChunker {
    maxChunkSize;
    overlap;
    minChunkSize;
    constructor(options = {}) {
        this.maxChunkSize = options.maxChunkSize || 4000; // ~1000 tokens
        this.overlap = options.overlap || 200;
        this.minChunkSize = options.minChunkSize || 100;
    }
    /**
     * Strip HTML tags from Confluence content
     */
    stripHtmlTags(html) {
        if (!html)
            return '';
        // Remove script and style elements
        let text = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
        text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');
        // Remove HTML comments
        text = text.replace(/<!--[\s\S]*?-->/g, '');
        // Replace common block elements with newlines
        text = text.replace(/<\/(div|p|br|h[1-6]|li|tr)>/gi, '\n');
        text = text.replace(/<br\s*\/?>/gi, '\n');
        // Remove remaining HTML tags
        text = text.replace(/<[^>]+>/g, ' ');
        // Decode HTML entities
        text = text
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&apos;/g, "'");
        // Clean up whitespace
        text = text.replace(/\n\s*\n/g, '\n\n'); // Remove multiple blank lines
        text = text.replace(/[ \t]+/g, ' '); // Normalize spaces
        text = text.trim();
        return text;
    }
    /**
     * Split text into chunks with overlap
     */
    chunkText(text, metadata) {
        if (!text || text.length < this.minChunkSize) {
            return [];
        }
        const chunks = [];
        // First, try to split by paragraphs
        const paragraphs = text.split(/\n\n+/);
        let currentChunk = '';
        let chunkIndex = 0;
        for (let i = 0; i < paragraphs.length; i++) {
            const paragraph = paragraphs[i].trim();
            if (!paragraph)
                continue;
            // If adding this paragraph would exceed max size, save current chunk
            if (currentChunk.length + paragraph.length > this.maxChunkSize && currentChunk.length > 0) {
                chunks.push({
                    content: currentChunk.trim(),
                    metadata: {
                        ...metadata,
                        chunkIndex,
                    },
                });
                chunkIndex++;
                // Start new chunk with overlap from previous chunk
                const overlapText = this.getOverlapText(currentChunk);
                currentChunk = overlapText ? overlapText + '\n\n' + paragraph : paragraph;
            }
            else {
                currentChunk += (currentChunk ? '\n\n' : '') + paragraph;
            }
        }
        // Add the last chunk
        if (currentChunk.trim().length >= this.minChunkSize) {
            chunks.push({
                content: currentChunk.trim(),
                metadata: {
                    ...metadata,
                    chunkIndex,
                },
            });
        }
        // If no chunks were created (text too small), create one chunk
        if (chunks.length === 0 && text.trim().length > 0) {
            chunks.push({
                content: text.trim(),
                metadata: {
                    ...metadata,
                    chunkIndex: 0,
                },
            });
        }
        return chunks;
    }
    /**
     * Get overlap text from the end of a chunk
     */
    getOverlapText(text) {
        if (text.length <= this.overlap) {
            return text;
        }
        // Try to find a sentence boundary within the overlap region
        const overlapStart = text.length - this.overlap;
        const overlapText = text.substring(overlapStart);
        // Look for sentence endings
        const sentenceMatch = overlapText.match(/[.!?]\s+/);
        if (sentenceMatch && sentenceMatch.index !== undefined) {
            return overlapText.substring(sentenceMatch.index + sentenceMatch[0].length);
        }
        // If no sentence boundary, return the overlap as-is
        return overlapText;
    }
    /**
     * Process a Confluence page into chunks
     */
    processPage(page, permissions) {
        try {
            // Extract HTML content
            const htmlContent = page.body?.storage?.value || '';
            // Strip HTML tags
            const plainText = this.stripHtmlTags(htmlContent);
            // Extract metadata
            const pageUrl = page._links?.webui
                ? `https://${process.env.CONFLUENCE_DOMAIN}/wiki${page._links.webui}`
                : '';
            // Get space key - handle different API response formats
            let spaceKey = '';
            if (typeof page.spaceKey === 'string') {
                spaceKey = page.spaceKey;
            }
            else if (page.spaceId) {
                spaceKey = page.spaceId;
            }
            const metadata = {
                pageId: page.id,
                pageTitle: page.title,
                spaceKey: spaceKey,
                pageUrl: pageUrl,
                lastModified: page.version?.when || new Date().toISOString(),
                permissions: permissions,
            };
            // Create title chunk separately if title exists
            const chunks = [];
            if (page.title) {
                chunks.push({
                    content: `# ${page.title}\n\n${plainText.substring(0, Math.min(500, plainText.length))}`,
                    metadata: {
                        ...metadata,
                        chunkIndex: 0,
                    },
                });
            }
            // Chunk the content
            const contentChunks = this.chunkText(plainText, metadata);
            // Adjust chunk indices if we added a title chunk
            if (page.title && contentChunks.length > 0) {
                contentChunks.forEach(chunk => {
                    chunk.metadata.chunkIndex += 1;
                });
            }
            chunks.push(...contentChunks);
            return chunks;
        }
        catch (error) {
            console.error(`Error processing page ${page.id}:`, error);
            return [];
        }
    }
    /**
     * Process multiple pages into chunks
     */
    processPages(pages) {
        const allChunks = [];
        for (const { page, permissions } of pages) {
            const chunks = this.processPage(page, permissions);
            allChunks.push(...chunks);
        }
        console.log(`Processed ${pages.length} pages into ${allChunks.length} chunks`);
        return allChunks;
    }
}
