/**
 * The job id of a KIRI notification. The docs only promise a JSON body with
 * `status` and `serialize` (https://docs.kiriengine.app/webhooks/creating-webhooks/),
 * so the body is read leniently instead of through a strict DTO: an extra
 * field must not turn into a 400 that KIRI keeps retrying.
 */
export const readKiriJobId = (body: unknown): string | null => {
  const serialize = (body as { serialize?: unknown } | null)?.serialize;
  return typeof serialize === 'string' && serialize.trim() !== ''
    ? serialize.trim()
    : null;
};
