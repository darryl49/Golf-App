import { PAPHOS_COURSES } from './paphosCourses.js';

function holesFrom(pars, sis, lengths = null, unit = 'yards') {
  return pars.map((par, i) => ({
    number: i + 1,
    par,
    strokeIndex: sis[i],
    yards: unit === 'yards' ? (lengths ? lengths[i] : null) : null,
    length: lengths ? lengths[i] : null,
    unit,
  }));
}

function tee(id, name, colour, slopeRating, courseRating, par, yards, sis, holePars) {
  return {
    id,
    name,
    colour,
    gender: null,
    slopeRating,
    courseRating,
    par,
    yards,
    length: yards,
    unit: 'yards',
    parByHole: holePars,
    strokeIndexByHole: sis,
    holes: holesFrom(holePars, sis),
  };
}

const SI_A = [7, 11, 3, 15, 1, 13, 9, 17, 5, 8, 12, 4, 16, 2, 14, 10, 18, 6];
const SI_B = [5, 13, 1, 9, 17, 3, 11, 15, 7, 6, 14, 2, 10, 18, 4, 12, 16, 8];
const SI_C = [9, 3, 13, 1, 11, 17, 5, 15, 7, 10, 4, 14, 2, 12, 18, 6, 16, 8];
const SI_D = [4, 12, 8, 16, 2, 10, 18, 6, 14, 5, 13, 1, 9, 17, 3, 11, 15, 7];

const PAR_72_A = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 5, 3, 4, 4, 4, 3, 5, 4];
const PAR_71_A = [4, 4, 3, 4, 5, 4, 3, 4, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const PAR_72_B = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const PAR_70 = [4, 4, 3, 4, 4, 5, 3, 4, 4, 4, 3, 4, 5, 4, 4, 3, 4, 4];

export const CYPRUS_COURSE_IDS = ['secret-valley', 'elea-estate', 'aphrodite-hills', 'minthis'];
export const DEFAULT_SELECTABLE_COURSE_ID = 'secret-valley';

export function isCyprusCourse(course) {
  if (!course) return false;
  if (CYPRUS_COURSE_IDS.includes(course.id)) return true;
  const haystack = `${course.country || ''} ${course.location || ''}`.toLowerCase();
  return haystack.includes('cyprus');
}

export function isSelectableCourse(course) {
  return CYPRUS_COURSE_IDS.includes(course?.id);
}

export const COURSES = [
  {
    id: 'sunningdale-old',
    name: 'Sunningdale (Old)',
    location: 'Berkshire, England',
    tees: [
      tee('white', 'White / Championship', 'white', 136, 73.4, 70, 6600, SI_A, PAR_70),
      tee('yellow', 'Yellow / Medal', 'yellow', 131, 71.2, 70, 6280, SI_A, PAR_70),
      tee('red', 'Red / Forward', 'red', 128, 72.8, 70, 5620, SI_A, PAR_70),
    ],
  },
  {
    id: 'wentworth-west',
    name: 'Wentworth (West)',
    location: 'Surrey, England',
    tees: [
      tee('white', 'White / Championship', 'white', 140, 74.6, 72, 7308, SI_B, PAR_72_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 134, 72.1, 72, 6850, SI_B, PAR_72_A),
      tee('red', 'Red / Forward', 'red', 130, 73.9, 72, 6010, SI_B, PAR_72_A),
    ],
  },
  {
    id: 'st-andrews-old',
    name: 'St Andrews (Old)',
    location: 'Fife, Scotland',
    tees: [
      tee('white', 'White / Championship', 'white', 132, 73.1, 72, 7305, SI_C, PAR_72_B),
      tee('yellow', 'Yellow / Medal', 'yellow', 127, 71.0, 72, 6721, SI_C, PAR_72_B),
      tee('red', 'Red / Forward', 'red', 124, 72.4, 72, 5840, SI_C, PAR_72_B),
    ],
  },
  {
    id: 'royal-birkdale',
    name: 'Royal Birkdale',
    location: 'Merseyside, England',
    tees: [
      tee('white', 'White / Championship', 'white', 143, 75.1, 70, 7173, SI_D, PAR_70),
      tee('yellow', 'Yellow / Medal', 'yellow', 137, 72.8, 70, 6680, SI_D, PAR_70),
      tee('red', 'Red / Forward', 'red', 133, 74.2, 70, 5890, SI_D, PAR_70),
    ],
  },
  {
    id: 'carnoustie-champ',
    name: 'Carnoustie (Championship)',
    location: 'Angus, Scotland',
    tees: [
      tee('white', 'White / Championship', 'white', 145, 76.2, 72, 7402, SI_A, PAR_72_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 138, 73.4, 72, 6910, SI_A, PAR_72_A),
      tee('red', 'Red / Forward', 'red', 132, 74.0, 72, 6055, SI_A, PAR_72_A),
    ],
  },
  {
    id: 'belfry-brabazon',
    name: 'The Belfry (Brabazon)',
    location: 'Warwickshire, England',
    tees: [
      tee('white', 'White / Championship', 'white', 139, 74.8, 72, 7311, SI_B, PAR_72_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 132, 71.9, 72, 6702, SI_B, PAR_72_A),
      tee('red', 'Red / Forward', 'red', 127, 73.1, 72, 5820, SI_B, PAR_72_A),
    ],
  },
  {
    id: 'celtic-manor-2010',
    name: 'Celtic Manor (Twenty Ten)',
    location: 'Newport, Wales',
    tees: [
      tee('white', 'White / Championship', 'white', 144, 76.0, 71, 7493, SI_C, PAR_71_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 136, 73.0, 71, 6890, SI_C, PAR_71_A),
      tee('red', 'Red / Forward', 'red', 131, 74.1, 71, 5988, SI_C, PAR_71_A),
    ],
  },
  {
    id: 'gleneagles-kings',
    name: "Gleneagles (King's)",
    location: 'Perthshire, Scotland',
    tees: [
      tee('white', 'White / Championship', 'white', 134, 73.0, 71, 6800, SI_D, PAR_71_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 128, 70.8, 71, 6420, SI_D, PAR_71_A),
      tee('red', 'Red / Forward', 'red', 125, 72.6, 71, 5610, SI_D, PAR_71_A),
    ],
  },
  {
    id: 'royal-st-georges',
    name: "Royal St George's",
    location: 'Kent, England',
    tees: [
      tee('white', 'White / Championship', 'white', 141, 74.9, 70, 7204, SI_A, PAR_70),
      tee('yellow', 'Yellow / Medal', 'yellow', 135, 72.2, 70, 6640, SI_A, PAR_70),
      tee('red', 'Red / Forward', 'red', 130, 73.6, 70, 5788, SI_A, PAR_70),
    ],
  },
  {
    id: 'woodhall-spa',
    name: 'Woodhall Spa (Hotchkin)',
    location: 'Lincolnshire, England',
    tees: [
      tee('white', 'White / Championship', 'white', 138, 74.4, 72, 7222, SI_B, PAR_72_B),
      tee('yellow', 'Yellow / Medal', 'yellow', 133, 71.8, 72, 6655, SI_B, PAR_72_B),
      tee('red', 'Red / Forward', 'red', 128, 73.0, 72, 5790, SI_B, PAR_72_B),
    ],
  },
  {
    id: 'walton-heath-old',
    name: 'Walton Heath (Old)',
    location: 'Surrey, England',
    tees: [
      tee('white', 'White / Championship', 'white', 137, 74.0, 72, 7240, SI_C, PAR_72_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 131, 71.6, 72, 6688, SI_C, PAR_72_A),
      tee('red', 'Red / Forward', 'red', 126, 72.9, 72, 5812, SI_C, PAR_72_A),
    ],
  },
  {
    id: 'muirfield',
    name: 'Muirfield',
    location: 'East Lothian, Scotland',
    tees: [
      tee('white', 'White / Championship', 'white', 142, 75.0, 71, 7245, SI_D, PAR_71_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 136, 72.5, 71, 6710, SI_D, PAR_71_A),
      tee('red', 'Red / Forward', 'red', 131, 73.8, 71, 5895, SI_D, PAR_71_A),
    ],
  },
  {
    id: 'royal-county-down',
    name: 'Royal County Down',
    location: 'County Down, Northern Ireland',
    tees: [
      tee('white', 'White / Championship', 'white', 144, 75.6, 71, 7186, SI_A, PAR_71_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 137, 72.9, 71, 6620, SI_A, PAR_71_A),
      tee('red', 'Red / Forward', 'red', 132, 74.0, 71, 5744, SI_A, PAR_71_A),
    ],
  },
  {
    id: 'portmarnock',
    name: 'Portmarnock',
    location: 'County Dublin, Ireland',
    tees: [
      tee('white', 'White / Championship', 'white', 140, 74.7, 72, 7306, SI_B, PAR_72_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 134, 72.0, 72, 6688, SI_B, PAR_72_A),
      tee('red', 'Red / Forward', 'red', 129, 73.4, 72, 5810, SI_B, PAR_72_A),
    ],
  },
  {
    id: 'lahinch-old',
    name: 'Lahinch (Old)',
    location: 'County Clare, Ireland',
    tees: [
      tee('white', 'White / Championship', 'white', 135, 73.2, 72, 7010, SI_C, PAR_72_B),
      tee('yellow', 'Yellow / Medal', 'yellow', 129, 70.9, 72, 6488, SI_C, PAR_72_B),
      tee('red', 'Red / Forward', 'red', 125, 72.2, 72, 5624, SI_C, PAR_72_B),
    ],
  },
  {
    id: 'turnberry-ailsa',
    name: 'Turnberry (Ailsa)',
    location: 'Ayrshire, Scotland',
    tees: [
      tee('white', 'White / Championship', 'white', 141, 74.8, 70, 7203, SI_D, PAR_70),
      tee('yellow', 'Yellow / Medal', 'yellow', 135, 72.3, 70, 6612, SI_D, PAR_70),
      tee('red', 'Red / Forward', 'red', 130, 73.5, 70, 5760, SI_D, PAR_70),
    ],
  },
  {
    id: 'ganton',
    name: 'Ganton',
    location: 'North Yorkshire, England',
    tees: [
      tee('white', 'White / Championship', 'white', 136, 73.6, 71, 6876, SI_A, PAR_71_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 130, 71.1, 71, 6402, SI_A, PAR_71_A),
      tee('red', 'Red / Forward', 'red', 126, 72.5, 71, 5588, SI_A, PAR_71_A),
    ],
  },
  {
    id: 'saunton-east',
    name: 'Saunton (East)',
    location: 'Devon, England',
    tees: [
      tee('white', 'White / Championship', 'white', 138, 74.2, 72, 7165, SI_B, PAR_72_A),
      tee('yellow', 'Yellow / Medal', 'yellow', 132, 71.7, 72, 6590, SI_B, PAR_72_A),
      tee('red', 'Red / Forward', 'red', 127, 73.0, 72, 5722, SI_B, PAR_72_A),
    ],
  },
  {
    id: 'royal-liverpool',
    name: 'Royal Liverpool (Hoylake)',
    location: 'Merseyside, England',
    tees: [
      tee('white', 'White / Championship', 'white', 139, 74.5, 72, 7312, SI_C, PAR_72_B),
      tee('yellow', 'Yellow / Medal', 'yellow', 133, 72.0, 72, 6704, SI_C, PAR_72_B),
      tee('red', 'Red / Forward', 'red', 128, 73.3, 72, 5844, SI_C, PAR_72_B),
    ],
  },
  ...PAPHOS_COURSES,
];

export function courseSearchText(course) {
  return [course?.name, course?.location, ...(course?.aliases || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function courseMatchesQuery(course, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return courseSearchText(course).includes(needle);
}

export function findCourse(courseId, customCourses = []) {
  return [...COURSES, ...customCourses].find((c) => c.id === courseId) || null;
}

export function findCourseByQuery(query, customCourses = []) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return null;
  return [...COURSES, ...customCourses].find((course) => courseMatchesQuery(course, needle)) || null;
}

export function normalizeTee(teeRow) {
  if (!teeRow) return null;
  const holes = Array.isArray(teeRow.holes) && teeRow.holes.length
    ? teeRow.holes
    : holesFrom(
      teeRow.parByHole || [],
      teeRow.strokeIndexByHole || [],
      teeRow.holeLengths || null,
      teeRow.unit || 'yards',
    );
  const parByHole = teeRow.parByHole || holes.map((hole) => hole.par);
  const strokeIndexByHole = teeRow.strokeIndexByHole || holes.map((hole) => hole.strokeIndex);
  return {
    ...teeRow,
    parByHole,
    strokeIndexByHole,
    holes: holes.map((hole, index) => ({
      ...hole,
      number: hole.number || index + 1,
      par: hole.par ?? parByHole[index],
      strokeIndex: hole.strokeIndex ?? strokeIndexByHole[index],
    })),
  };
}

export function defaultTeeId(course) {
  const tees = course?.tees || [];
  if (!tees.length) return 'yellow';
  return (
    tees.find((item) => item.id === 'yellow')
    || tees.find((item) => item.id === 'yellow-men')
    || tees.find((item) => item.colour === 'yellow' && item.gender !== 'Women')
    || tees[0]
  ).id;
}

export function findTee(course, teeId) {
  if (!course?.tees?.length) return null;
  const tees = course.tees;
  const exact = tees.find((item) => item.id === teeId);
  if (exact) return normalizeTee(exact);

  if (teeId) {
    const needle = String(teeId).toLowerCase();
    const aliased = tees.find((item) => item.id === `${needle}-men`)
      || tees.find((item) => item.colour === needle && item.gender !== 'Women')
      || tees.find((item) => item.colour === needle);
    if (aliased) return normalizeTee(aliased);
  }

  return normalizeTee(tees[0]);
}

export function teeShortName(tee) {
  if (!tee) return '';
  const name = String(tee.name || tee.id || '').trim();
  return name.replace(/\s*\/\s*(Championship|Medal|Forward)$/i, '').trim() || name;
}

export function formatTeeSummary(tee) {
  if (!tee) return '';
  return `${teeShortName(tee)} · Slope ${tee.slopeRating} · CR ${tee.courseRating} · Par ${tee.par}`;
}

export function formatCourseTeeBanner(course, tee) {
  if (!course && !tee) return '';
  if (!tee) return course?.name || '';
  if (!course) return formatTeeSummary(tee);
  return `${course.name} · ${formatTeeSummary(tee)}`;
}
