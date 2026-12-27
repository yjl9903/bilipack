export type AttachmentEdit =
  | { kind: 'subtitle'; language: string; action: 'added' | 'removed' | 'replaced' }
  | { kind: 'cover'; action: 'added' | 'removed' | 'replaced' | 'changed' };

export interface AttachmentWatch {
  subtitles: boolean;
  cover?: 'single' | 'dual';
}
