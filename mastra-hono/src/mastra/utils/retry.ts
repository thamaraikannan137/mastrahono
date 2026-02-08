/**
 * Retry utility with exponential backoff
 * Following connectors-main retryable decorator pattern
 */

export enum RetryStrategy {
  EXPONENTIAL_BACKOFF = 'exponential',
  LINEAR = 'linear',
}

interface RetryOptions {
  retries: number;
  interval: number; // in seconds
  strategy: RetryStrategy;
  skipExceptions?: Array<new (...args: any[]) => Error>;
}

/**
 * Decorator for retrying async methods with configurable strategy
 * 
 * @example
 * ```typescript
 * class MyClient {
 *   @retryable({
 *     retries: 3,
 *     interval: 2,
 *     strategy: RetryStrategy.EXPONENTIAL_BACKOFF,
 *     skipExceptions: [NotFoundError]
 *   })
 *   async apiCall(url: string) {
 *     // This method will retry up to 3 times with exponential backoff
 *   }
 * }
 * ```
 */
export function retryable(options: RetryOptions) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ): PropertyDescriptor {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      let lastError: Error | unknown;
      const { retries, interval, strategy, skipExceptions = [] } = options;

      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          return await originalMethod.apply(this, args);
        } catch (error) {
          lastError = error;

          // Check if this exception type should skip retries
          const shouldSkip = skipExceptions.some(
            (ExceptionClass) => error instanceof ExceptionClass
          );

          if (shouldSkip) {
            console.log(
              `[Retry] Skipping retry for ${error instanceof Error ? error.constructor.name : 'unknown'}: ${error instanceof Error ? error.message : String(error)}`
            );
            throw error;
          }

          // Don't retry if we've exhausted attempts
          if (attempt >= retries) {
            console.error(
              `[Retry] Failed after ${retries + 1} attempts: ${error instanceof Error ? error.message : String(error)}`
            );
            throw error;
          }

          // Calculate delay based on strategy
          const delay =
            strategy === RetryStrategy.EXPONENTIAL_BACKOFF
              ? interval * Math.pow(2, attempt) * 1000 // Convert to ms
              : interval * 1000;

          console.log(
            `[Retry] Attempt ${attempt + 1}/${retries + 1} failed. Retrying in ${
              delay / 1000
            }s... Error: ${error instanceof Error ? error.message : String(error)}`
          );

          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }

      throw lastError;
    };

    return descriptor;
  };
}

/**
 * Simple retry function (non-decorator version)
 */
export async function retry<T>(
  fn: () => Promise<T>,
  options: RetryOptions
): Promise<T> {
  let lastError: Error | unknown;
  const { retries, interval, strategy, skipExceptions = [] } = options;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      const shouldSkip = skipExceptions.some(
        (ExceptionClass) => error instanceof ExceptionClass
      );

      if (shouldSkip || attempt >= retries) {
        throw error;
      }

      const delay =
        strategy === RetryStrategy.EXPONENTIAL_BACKOFF
          ? interval * Math.pow(2, attempt) * 1000
          : interval * 1000;

      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}
