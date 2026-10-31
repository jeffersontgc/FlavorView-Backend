import { DISH_SCAN_FAILURE_REASONS } from '../../utils/constants.js';
import { PhotogrammetryError } from '../photogrammetry.error.js';
import { KIRI_ERROR_CODES, KIRI_HTTP_STATUS } from './kiri.constants.js';

interface KiriFailureRule {
  retryable: boolean;
  failureReason: string;
}

const retryable = (failureReason: string): KiriFailureRule => ({
  retryable: true,
  failureReason,
});
const final = (failureReason: string): KiriFailureRule => ({
  retryable: false,
  failureReason,
});

// Body codes of https://docs.kiriengine.app/code-details/ (sent with HTTP 500).
const RULE_BY_BODY_CODE: Record<number, KiriFailureRule> = {
  // The model is not finished yet: the zip is asked for again later.
  [KIRI_ERROR_CODES.MODEL_PROCESSING]: retryable(
    DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
  ),
  [KIRI_ERROR_CODES.MODEL_QUEUED]: retryable(
    DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
  ),
  [KIRI_ERROR_CODES.STATUS_UNAVAILABLE]: retryable(
    DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
  ),
  [KIRI_ERROR_CODES.MODEL_FAILED]: final(
    DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
  ),
  [KIRI_ERROR_CODES.MODEL_EXPIRED]: final(
    DISH_SCAN_FAILURE_REASONS.MODEL_EXPIRED,
  ),
  [KIRI_ERROR_CODES.MODEL_NOT_FOUND]: final(
    DISH_SCAN_FAILURE_REASONS.JOB_NOT_FOUND,
  ),
  [KIRI_ERROR_CODES.EMPTY_PHOTOSET]: final(
    DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
  ),
  [KIRI_ERROR_CODES.TOO_MANY_PHOTOS]: final(
    DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
  ),
  [KIRI_ERROR_CODES.NOT_ENOUGH_PHOTOS]: final(
    DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
  ),
  [KIRI_ERROR_CODES.INVALID_VIDEO]: final(
    DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
  ),
  [KIRI_ERROR_CODES.INVALID_FILE_FORMAT]: final(
    DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
  ),
};

// HTTP statuses of https://docs.kiriengine.app/status-code/.
const RULE_BY_HTTP_STATUS: Record<number, KiriFailureRule> = {
  [KIRI_HTTP_STATUS.BAD_REQUEST]: final(
    DISH_SCAN_FAILURE_REASONS.REJECTED_PHOTOS,
  ),
  // A bad or revoked key: retried, so fixing the key rescues scans in flight.
  [KIRI_HTTP_STATUS.UNAUTHORIZED]: retryable(
    DISH_SCAN_FAILURE_REASONS.PROVIDER_AUTH,
  ),
  [KIRI_HTTP_STATUS.NOT_ENOUGH_CREDITS]: final(
    DISH_SCAN_FAILURE_REASONS.NO_CREDITS,
  ),
  [KIRI_HTTP_STATUS.NOT_FOUND]: final(DISH_SCAN_FAILURE_REASONS.JOB_NOT_FOUND),
  [KIRI_HTTP_STATUS.TOO_MANY_REQUESTS]: retryable(
    DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
  ),
};

const OUTAGE_RULE = retryable(DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE);

// An upload answer we cannot read as a known refusal: the job may exist (and be paid).
const UNCONFIRMED_UPLOAD_RULE = final(
  DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
);

const findKnownRule = (
  httpStatus: number,
  bodyCode: number | undefined,
): KiriFailureRule | undefined =>
  (bodyCode !== undefined ? RULE_BY_BODY_CODE[bodyCode] : undefined) ??
  RULE_BY_HTTP_STATUS[httpStatus];

const buildKiriError = (
  operation: string,
  httpStatus: number,
  bodyCode: number | undefined,
  bodyMessage: string | undefined,
  rule: KiriFailureRule,
): PhotogrammetryError =>
  new PhotogrammetryError(
    `KIRI ${operation} failed: HTTP ${httpStatus}, code ${bodyCode ?? '-'}, ${bodyMessage ?? 'no message'}`,
    rule.retryable,
    rule.failureReason,
  );

/**
 * Error for a KIRI answer that is not a success. The body code wins (it is
 * the precise one); then the HTTP status; any other 5xx or an unreadable
 * answer is an outage, retried later.
 */
export const toKiriError = (
  operation: string,
  httpStatus: number,
  bodyCode: number | undefined,
  bodyMessage: string | undefined,
): PhotogrammetryError =>
  buildKiriError(
    operation,
    httpStatus,
    bodyCode,
    bodyMessage,
    findKnownRule(httpStatus, bodyCode) ?? OUTAGE_RULE,
  );

/**
 * Error for a non-success answer to the upload, which creates a paid job.
 * Nothing is ever retried automatically once the request was sent: a known
 * refusal keeps its reason, and any other answer (a 5xx, a gateway error, an
 * unreadable body) is "unconfirmed", since the job may exist.
 */
export const toKiriUploadError = (
  httpStatus: number,
  bodyCode: number | undefined,
  bodyMessage: string | undefined,
): PhotogrammetryError => {
  const knownRule = findKnownRule(httpStatus, bodyCode);
  return buildKiriError(
    'upload',
    httpStatus,
    bodyCode,
    bodyMessage,
    knownRule ? final(knownRule.failureReason) : UNCONFIRMED_UPLOAD_RULE,
  );
};
