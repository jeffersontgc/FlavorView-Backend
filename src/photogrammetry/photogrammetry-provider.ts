export type PhotogrammetryJobState = 'processing' | 'done' | 'failed';

export interface PhotogrammetryJob {
  jobId: string;
}

export interface PhotogrammetryJobStatus {
  state: PhotogrammetryJobState;
  // Spanish, shown to the owner as is.
  failureReason?: string;
  // 0-100, only when the provider reports one (KIRI does not).
  progress?: number;
}

/**
 * Port of the 3D reconstruction service (KIRI Engine in production, a fake in
 * development). Abstract class so it doubles as the DI token.
 */
export abstract class PhotogrammetryProvider {
  // Stored in `dish_scans.provider`.
  abstract readonly name: string;
  abstract createJob(photos: Buffer[]): Promise<PhotogrammetryJob>;
  abstract getJob(jobId: string): Promise<PhotogrammetryJobStatus>;
  // A .glb buffer (unzipped when the provider returns a zip).
  abstract downloadModel(jobId: string): Promise<Buffer>;
}
