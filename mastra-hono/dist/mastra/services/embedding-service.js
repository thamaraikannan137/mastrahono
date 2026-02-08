export class EmbeddingService {
    apiKey;
    model = 'text-embedding-3-small';
    dimensions = 1536;
    baseUrl = 'https://api.openai.com/v1';
    constructor() {
        if (!process.env.OPENAI_API_KEY) {
            throw new Error('OPENAI_API_KEY is not set');
        }
        this.apiKey = process.env.OPENAI_API_KEY;
    }
    async initialize() {
        try {
            // Test the API key with a simple embedding
            await this.generateEmbedding('test');
            console.log('EmbeddingService initialized successfully');
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : 'Failed to initialize EmbeddingService';
            console.error('Error initializing EmbeddingService', errorMessage);
            throw new Error(errorMessage);
        }
    }
    async generateEmbedding(text) {
        try {
            const response = await fetch(`${this.baseUrl}/embeddings`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.apiKey}`,
                },
                body: JSON.stringify({
                    model: this.model,
                    input: text,
                    dimensions: this.dimensions,
                }),
            });
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(`OpenAI API error: ${response.status} - ${JSON.stringify(errorData)}`);
            }
            const data = await response.json();
            return data.data[0].embedding;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : 'Failed to generate embedding';
            console.error('Error generating embedding', errorMessage);
            throw new Error(errorMessage);
        }
    }
    async generateEmbeddings(texts) {
        try {
            // OpenAI allows up to 2048 inputs per request, but we'll batch at 100 for safety
            const batchSize = 100;
            const results = [];
            for (let i = 0; i < texts.length; i += batchSize) {
                const batch = texts.slice(i, i + batchSize);
                const response = await fetch(`${this.baseUrl}/embeddings`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${this.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: this.model,
                        input: batch,
                        dimensions: this.dimensions,
                    }),
                });
                if (!response.ok) {
                    const errorData = await response.json().catch(() => ({}));
                    throw new Error(`OpenAI API error: ${response.status} - ${JSON.stringify(errorData)}`);
                }
                const data = await response.json();
                const embeddings = data.data.map((item) => item.embedding);
                results.push(...embeddings);
                // Add a small delay between batches to respect rate limits
                if (i + batchSize < texts.length) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
            }
            return results;
        }
        catch (error) {
            const errorMessage = error instanceof Error
                ? error.message
                : 'Failed to generate embeddings';
            console.error('Error generating embeddings', errorMessage);
            throw new Error(errorMessage);
        }
    }
}
