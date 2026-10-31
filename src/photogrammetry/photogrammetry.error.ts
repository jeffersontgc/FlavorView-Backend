/**
 * A provider call that did not succeed. `retryable` tells the worker whether
 * the same step may be tried again later (rate limit, provider outage) or the
 * scan must fail now with `failureReason` (Spanish, shown to the owner).
 */
export class PhotogrammetryError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly failureReason: string,
  ) {
    super(message);
    this.name = PhotogrammetryError.name;
  }
}
