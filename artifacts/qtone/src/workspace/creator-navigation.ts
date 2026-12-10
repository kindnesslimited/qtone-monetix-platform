import type { QtoneDiscoveryCreator } from '@workspace/api-client-react';

/** QTONE calls its creator picker Qcreators; Monetix keeps its own market name. */
export function creatorNavigationLabel(brand: string): string {
  return brand.toUpperCase() === 'QTONE' ? 'Qcreators' : 'Monetix Creators';
}

export const OPEN_CREATOR_PICKER_EVENT = 'qtone:open-creator-picker';

export function announceCreatorPickerOpen(dispatch: (event: Event) => unknown): void {
  dispatch(new Event(OPEN_CREATOR_PICKER_EVENT));
}

/** Keep discovery ordering (top, then latest, then featured) while showing each creator once. */
export function mergeDiscoveryCreators(
  ...groups: Array<QtoneDiscoveryCreator[] | null | undefined>
): QtoneDiscoveryCreator[] {
  const seen = new Set<string>();
  return groups.flatMap(group => group ?? []).filter(creator => {
    const key = creator.handle.trim().toLowerCase() || creator.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
