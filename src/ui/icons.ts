import type { TurretKind } from '../turrets/specs';

/** Side views of the turrets, 32 by 32. */
export const ICONS: Record<TurretKind, string> = {
  pulse: '<path d="M6 27h20v3H6zM12 20h8v6h-8zM8 9h11v10H8zM20 10h10v2.500H20zM20 15h10v2.500H20zM3 11h4v6H3z"/>',
  tesla: '<path d="M6 27h20v3H6zM13 12h6l2 14H11zM9 20h14v2H9zM10 16h12v2H10z"/><circle cx="16" cy="7" r="4.500"/><path d="m21 5 4-3-1 4 5-1-7 6 1-4z"/>',
  laser: '<path d="M6 27h20v3H6zM11 21h10v5H11zM7 7h4v14H7zM21 7h4v14h-4zM16 4l4 7-4 8-4-8z"/>',
  cryo: '<path d="M6 27h20v3H6zM10 22h12v4H10zM16 1l4 9-4 11-4-11zM8 8l3 6-1 7-4-7zM24 8l-3 6 1 7 4-7z"/>',
  mortar: '<path d="M6 27h20v3H6zM8 20h15v6H8zM10 19 21 5l6 5-10 12z"/><circle cx="27" cy="4" r="2.500"/>',
  rail: '<path d="M6 27h20v3H6zM12 20h7v6h-7zM2 10h10v9H2zM13 11h18v2.500H13zM13 16h18v2.500H13zM15 9h2v11h-2zM20 9h2v11h-2z"/>',
};
