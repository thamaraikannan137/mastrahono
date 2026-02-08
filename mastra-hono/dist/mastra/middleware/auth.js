import { UserService } from '../services/user-service.js';
/**
 * Simple JWT verification (you can use a library like jsonwebtoken for production)
 */
function verifyJWT(token) {
    try {
        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET not configured');
        }
        // This is a simplified implementation
        // In production, use a proper JWT library like 'jsonwebtoken'
        const parts = token.split('.');
        if (parts.length !== 3) {
            return null;
        }
        const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf-8'));
        // Basic validation
        if (!payload.accountId) {
            return null;
        }
        // Check expiration
        if (payload.exp && Date.now() >= payload.exp * 1000) {
            return null;
        }
        return { accountId: payload.accountId };
    }
    catch (error) {
        console.error('JWT verification error:', error);
        return null;
    }
}
/**
 * Extract API key and map to Confluence account ID
 * In a real implementation, you'd have a mapping table
 */
function verifyApiKey(apiKey) {
    // This is a placeholder - implement your own API key validation
    // You could store API key -> accountId mappings in PostgreSQL
    if (!apiKey || apiKey.length < 10) {
        return null;
    }
    // For now, return null - you'll need to implement this based on your auth system
    return null;
}
/**
 * Authentication middleware
 * Extracts user identity and resolves their group memberships
 */
export async function authMiddleware(c, next) {
    try {
        const authMethod = process.env.AUTH_METHOD || 'jwt';
        let accountId = null;
        // Extract authentication token
        const authHeader = c.req.header('Authorization');
        if (!authHeader) {
            // Allow anonymous access for public content
            c.set('userId', null);
            c.set('userGroups', []);
            await next();
            return;
        }
        // Parse authentication based on method
        if (authMethod === 'jwt' && authHeader.startsWith('Bearer ')) {
            const token = authHeader.substring(7);
            const verified = verifyJWT(token);
            if (verified) {
                accountId = verified.accountId;
            }
        }
        else if (authMethod === 'api_key' && authHeader.startsWith('ApiKey ')) {
            const apiKey = authHeader.substring(7);
            const verified = verifyApiKey(apiKey);
            if (verified) {
                accountId = verified.accountId;
            }
        }
        else if (authHeader.startsWith('Bearer ')) {
            // Try JWT by default
            const token = authHeader.substring(7);
            const verified = verifyJWT(token);
            if (verified) {
                accountId = verified.accountId;
            }
        }
        // Set user context
        c.set('userId', accountId);
        // Fetch user groups if authenticated
        if (accountId) {
            const userService = new UserService();
            await userService.initialize();
            const groups = await userService.getUserGroups(accountId);
            c.set('userGroups', groups);
        }
        else {
            c.set('userGroups', []);
        }
        await next();
    }
    catch (error) {
        console.error('Auth middleware error:', error);
        // Continue with anonymous access on error
        c.set('userId', null);
        c.set('userGroups', []);
        await next();
    }
}
/**
 * Optional: Require authentication middleware
 * Rejects requests without valid authentication
 */
export async function requireAuth(c, next) {
    const userId = c.get('userId');
    if (!userId) {
        return c.json({ error: 'Authentication required' }, 401);
    }
    await next();
}
