/**
 * Cancellable Sleeps utility
 * Following connectors-main CancellableSleeps pattern
 * 
 * Allows tracking and cancelling multiple concurrent sleep operations,
 * useful for rate limiting and graceful shutdown.
 */

interface SleepItem {
  controller: AbortController;
  timeout: NodeJS.Timeout;
  promise: Promise<void>;
}

export class CancellableSleeps {
  private sleeps: Set<SleepItem> = new Set();

  /**
   * Sleep for specified milliseconds, can be cancelled
   * 
   * @param ms - Milliseconds to sleep
   * @returns Promise that resolves after delay or rejects if cancelled
   */
  async sleep(ms: number): Promise<void> {
    const controller = new AbortController();
    let timeout: NodeJS.Timeout;

    const promise = new Promise<void>((resolve, reject) => {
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

    const sleepItem: SleepItem = { controller, timeout: timeout!, promise };
    this.sleeps.add(sleepItem);

    try {
      await promise;
    } catch (error) {
      // Sleep was cancelled
      console.debug('[CancellableSleeps] Sleep cancelled');
      throw error;
    }
  }

  /**
   * Cancel all active sleeps
   * Useful for graceful shutdown or error handling
   */
  cancel(): void {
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
  get activeCount(): number {
    return this.sleeps.size;
  }
}
