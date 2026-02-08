/**
 * Cancellable Sleeps utility
 * Following connectors-main CancellableSleeps pattern
 *
 * Allows tracking and cancelling multiple concurrent sleep operations,
 * useful for rate limiting and graceful shutdown.
 */
export class CancellableSleeps {
    sleeps = new Set();
    /**
     * Sleep for specified milliseconds, can be cancelled
     *
     * @param ms - Milliseconds to sleep
     * @returns Promise that resolves after delay or rejects if cancelled
     */
    async sleep(ms) {
        const controller = new AbortController();
        let timeout;
        const promise = new Promise((resolve, reject) => {
            timeout = setTimeout(() => {
                this.sleeps.delete(sleepItem);
                resolve();
            }, ms);
            controller.signal.addEventListener('abort', () => {
                clearTimeout(timeout);
                this.sleeps.delete(sleepItem);
                reject(new Error('Sleep cancelled'));
            });
        });
        const sleepItem = { controller, timeout: timeout, promise };
        this.sleeps.add(sleepItem);
        try {
            await promise;
        }
        catch (error) {
            // Sleep was cancelled
            console.debug('[CancellableSleeps] Sleep cancelled');
            throw error;
        }
    }
    /**
     * Cancel all active sleeps
     * Useful for graceful shutdown or error handling
     */
    cancel() {
        if (this.sleeps.size === 0) {
            return;
        }
        console.debug(`[CancellableSleeps] Cancelling ${this.sleeps.size} active sleeps...`);
        for (const { controller, timeout } of this.sleeps) {
            clearTimeout(timeout);
            controller.abort();
        }
        this.sleeps.clear();
    }
    /**
     * Get count of active sleeps
     */
    get activeCount() {
        return this.sleeps.size;
    }
}
