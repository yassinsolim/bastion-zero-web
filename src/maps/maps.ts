import { Grid } from '../pathing/grid';

export type MapId = 'canyon' | 'citadel' | 'magma';

export interface MapDef {
  id: MapId;
  name: string;
  brief: string;
  credits: number;
  rows: readonly string[];
}

export const MAPS: readonly MapDef[] = [
  {
    id: 'canyon',
    name: 'Open Canyon',
    brief: 'One portal and a wide open floor. The maze is all yours.',
    credits: 420,
    rows: [
      '....................',
      '....#...............',
      '....#.........#.....',
      '....#.........#.....',
      '..........#...#.....',
      'P.........#........C',
      '..........#.........',
      '......#...#.........',
      '......#.........#...',
      '......#.........#...',
      '....................',
    ],
  },
  {
    id: 'citadel',
    name: 'Twin-Portal Citadel',
    brief: 'Two portals, one core between them, and two gates to choose from.',
    credits: 420,
    rows: [
      '.......................',
      '.......................',
      '....##...........##....',
      '....#.............#....',
      '.......................',
      '........###.###........',
      '........#.....#........',
      'P.......#..C..#.......P',
      '........#.....#........',
      '........###.###........',
      '.......................',
      '....#.............#....',
      '....##...........##....',
      '.......................',
      '.......................',
    ],
  },
  {
    id: 'magma',
    name: 'Magma Bridge',
    brief: 'Four bridges over lava. Turrets on the high ledges reach further.',
    credits: 300,
    rows: [
      '~~~~~~~~~~~~~~~~~~~~~~~~',
      '~^^^^^~~^^^^^^^^~~^^^^^~',
      '~.....++........++.....~',
      '~.....~~........~~.....~',
      '~.....^^........^^.....~',
      'P+....^^...##...^^.....~',
      '~.....~~...##...~~.....~',
      '~.....~~...##...~~.....~',
      '~.....^^...##...^^.....~',
      '~.....^^........^^....+C',
      '~.....~~........~~.....~',
      '~.....++........++.....~',
      '~^^^^^~~^^^^^^^^~~^^^^^~',
      '~~~~~~~~~~~~~~~~~~~~~~~~',
    ],
  },
];

export const mapById = (id: string): MapDef => MAPS.find((m) => m.id === id) ?? MAPS[0]!;
export const makeGrid = (m: MapDef): Grid => new Grid(m.rows[0]!.length, m.rows.length, m.rows);
