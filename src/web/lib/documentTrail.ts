/**
 * The document list as it was shown last, so that an opened document can lead on to the next one of
 * the same search, filters and order. Kept per tab: it survives a reload of the document page.
 */
import type { DocumentListResponse } from '@shared/api';

const KEY = 'pai-document-trail';
/** Documents per request, in the list and when paging goes past what the list had loaded. */
export const LIST_PAGE = 50;

/** History state of a document opened from the list. Documents opened by a link have no neighbours. */
export const FROM_LIST = { fromList: true } as const;

export interface DocumentTrail {
  /** Filters and sort of the list, as the API takes them. */
  params: Record<string, string>;
  ids: number[];
  /** Where the list goes on after `ids`; null at its end. */
  cursor: string | null;
  /** Documents in the whole list; null when not counted. */
  count: number | null;
}

/** The list with one more page of results. */
export function extendTrail(trail: DocumentTrail, page: Pick<DocumentListResponse, 'results' | 'nextCursor'>): DocumentTrail {
  return { ...trail, ids: [...new Set([...trail.ids, ...page.results.map((d) => d.id)])], cursor: page.nextCursor };
}

export function saveTrail(trail: DocumentTrail): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    /* quota / private mode: documents open without paging */
  }
}

export function readTrail(): DocumentTrail | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as DocumentTrail | null;
  } catch {
    return null;
  }
}
