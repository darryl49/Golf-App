function holesFrom(pars, sis, lengths, unit) {
  return pars.map((par, i) => ({
    number: i + 1,
    par,
    strokeIndex: sis[i],
    yards: unit === 'yards' ? lengths[i] : null,
    length: lengths[i],
    unit,
  }));
}

function ratedTee({
  id,
  name,
  colour,
  gender,
  par,
  courseRating,
  slopeRating,
  length,
  unit,
  holeLengths,
  parByHole,
  strokeIndexByHole,
}) {
  return {
    id,
    name,
    colour,
    gender,
    slopeRating,
    courseRating,
    par,
    yards: unit === 'yards' ? length : null,
    length,
    unit,
    parByHole,
    strokeIndexByHole,
    holeLengths,
    holes: holesFrom(parByHole, strokeIndexByHole, holeLengths, unit),
  };
}

function colourFromName(name) {
  return String(name).split(' ')[0].toLowerCase();
}

function teeIdFromName(name) {
  return String(name)
    .toLowerCase()
    .replace(/[()]/g, '')
    .replace(/\s+/g, '-');
}

function buildCourse(spec) {
  const mensStrokeIndex = spec.mens_stroke_index;
  const ladiesStrokeIndex = spec.ladies_stroke_index;
  const defaultParByHole = spec.par_by_hole;

  return {
    id: spec.id,
    name: spec.name,
    location: spec.location,
    country: 'Cyprus',
    aliases: spec.aliases,
    holesCount: spec.holes,
    par: spec.par,
    distanceUnit: spec.distance_unit,
    parByHole: defaultParByHole,
    mensStrokeIndex,
    ladiesStrokeIndex,
    tees: spec.tees.map((tee) => {
      const gender = tee.gender;
      const parByHole = tee.par_by_hole || defaultParByHole;
      const strokeIndexByHole = gender === 'Women' ? ladiesStrokeIndex : mensStrokeIndex;
      return ratedTee({
        id: teeIdFromName(tee.tee),
        name: tee.tee,
        colour: colourFromName(tee.tee),
        gender,
        par: tee.par,
        courseRating: tee.course_rating,
        slopeRating: tee.slope_rating,
        length: tee.length,
        unit: tee.unit,
        holeLengths: tee.hole_lengths,
        parByHole,
        strokeIndexByHole,
      });
    }),
  };
}

const SECRET_VALLEY_PAR = [4, 5, 4, 3, 4, 3, 4, 4, 5, 3, 4, 4, 5, 3, 4, 3, 4, 5];
const ELEA_MEN_PAR = [4, 5, 3, 4, 4, 4, 3, 4, 5, 4, 3, 5, 4, 3, 4, 4, 4, 4];
const ELEA_LADIES_YELLOW_PAR = [4, 5, 3, 4, 5, 4, 3, 4, 5, 4, 3, 5, 4, 3, 4, 4, 5, 5];
const ELEA_LADIES_RED_PAR = [4, 5, 3, 4, 4, 4, 3, 4, 5, 4, 3, 5, 4, 3, 4, 4, 5, 4];
const APHRODITE_PAR = [4, 4, 5, 4, 3, 5, 3, 4, 4, 5, 4, 3, 4, 4, 3, 4, 3, 5];
const MINTHIS_WHITE_PAR = [4, 3, 5, 4, 4, 4, 4, 3, 4, 5, 5, 4, 3, 4, 3, 4, 5, 4];
const MINTHIS_YELLOW_PAR = [4, 3, 5, 4, 4, 4, 4, 3, 4, 4, 5, 4, 3, 4, 3, 4, 5, 4];
const MINTHIS_BLUE_PAR = [4, 3, 5, 4, 4, 5, 4, 3, 4, 5, 5, 5, 3, 4, 3, 4, 5, 4];
const MINTHIS_RED_PAR = [4, 3, 5, 4, 4, 5, 4, 3, 4, 4, 5, 5, 3, 4, 3, 4, 5, 4];

export const PAPHOS_COURSES = [
  buildCourse({
    id: 'secret-valley',
    name: 'Secret Valley Golf Club',
    location: 'Kouklia, Paphos, Cyprus',
    aliases: ['Secret Valley', 'Secret Valley Golf'],
    holes: 18,
    par: 71,
    distance_unit: 'metres',
    par_by_hole: SECRET_VALLEY_PAR,
    mens_stroke_index: [17, 5, 13, 9, 3, 15, 11, 7, 1, 14, 2, 8, 6, 18, 12, 16, 4, 10],
    ladies_stroke_index: [17, 3, 9, 13, 5, 15, 11, 7, 1, 14, 6, 10, 2, 18, 12, 16, 4, 8],
    tees: [
      { tee: 'Black (Men)', gender: 'Men', par: 71, course_rating: 70.6, slope_rating: 138, length: 5714, unit: 'metres', hole_lengths: [284, 508, 327, 171, 328, 160, 304, 345, 503, 165, 407, 277, 503, 145, 338, 140, 349, 460] },
      { tee: 'White (Men)', gender: 'Men', par: 71, course_rating: 68.9, slope_rating: 134, length: 5414, unit: 'metres', hole_lengths: [266, 470, 301, 151, 324, 147, 299, 338, 479, 160, 368, 271, 467, 134, 330, 136, 318, 455] },
      { tee: 'Yellow (Men)', gender: 'Men', par: 71, course_rating: 67.1, slope_rating: 126, length: 5050, unit: 'metres', hole_lengths: [245, 442, 278, 145, 308, 117, 284, 310, 451, 154, 337, 251, 436, 134, 322, 123, 289, 424] },
      { tee: 'Yellow (Women)', gender: 'Women', par: 71, course_rating: 71.3, slope_rating: 129, length: 5050, unit: 'metres', hole_lengths: [245, 442, 278, 145, 308, 117, 284, 310, 451, 154, 337, 251, 436, 134, 322, 123, 289, 424] },
      { tee: 'Blue (Women)', gender: 'Women', par: 71, course_rating: 69.8, slope_rating: 126, length: 4637, unit: 'metres', hole_lengths: [227, 410, 263, 120, 285, 111, 252, 283, 421, 140, 315, 235, 417, 115, 293, 102, 263, 385] },
      { tee: 'Red (Women)', gender: 'Women', par: 71, course_rating: 67.7, slope_rating: 120, length: 4305, unit: 'metres', hole_lengths: [203, 400, 235, 108, 257, 97, 248, 262, 405, 127, 284, 198, 404, 108, 275, 98, 240, 356] },
    ],
  }),
  buildCourse({
    id: 'elea-estate',
    name: 'Elea Estate Golf Club',
    location: 'Geroskipou, Paphos, Cyprus',
    aliases: ['Elea', 'Elea Estate', 'Elea Golf'],
    holes: 18,
    par: 71,
    distance_unit: 'yards',
    par_by_hole: ELEA_MEN_PAR,
    ladies_yellow_par_by_hole: ELEA_LADIES_YELLOW_PAR,
    ladies_red_par_by_hole: ELEA_LADIES_RED_PAR,
    mens_stroke_index: [12, 6, 16, 2, 4, 10, 14, 8, 18, 17, 13, 1, 9, 15, 3, 11, 5, 7],
    ladies_stroke_index: [14, 4, 16, 2, 8, 10, 18, 12, 6, 13, 15, 1, 9, 17, 3, 7, 5, 11],
    tees: [
      { tee: 'Black (Men)', gender: 'Men', par: 71, course_rating: 73.6, slope_rating: 142, length: 6775, unit: 'yards', hole_lengths: [420, 554, 148, 433, 450, 365, 196, 370, 509, 314, 162, 614, 389, 150, 378, 378, 481, 464] },
      { tee: 'White (Men)', gender: 'Men', par: 71, course_rating: 71.3, slope_rating: 138, length: 6313, unit: 'yards', hole_lengths: [391, 533, 126, 395, 429, 337, 171, 348, 481, 293, 137, 577, 357, 130, 351, 357, 455, 445] },
      { tee: 'Yellow (Men)', gender: 'Men', par: 71, course_rating: 68.5, slope_rating: 129, length: 5734, unit: 'yards', hole_lengths: [361, 472, 104, 371, 410, 298, 148, 322, 453, 243, 119, 542, 323, 105, 307, 327, 415, 414] },
      { tee: 'Yellow (Women)', gender: 'Women', par: 74, course_rating: 74.0, slope_rating: 134, length: 5734, unit: 'yards', hole_lengths: [361, 472, 104, 371, 410, 298, 148, 322, 453, 243, 119, 542, 323, 105, 307, 327, 415, 414], par_by_hole: ELEA_LADIES_YELLOW_PAR },
      { tee: 'Red (Women)', gender: 'Women', par: 72, course_rating: 70.6, slope_rating: 127, length: 5152, unit: 'yards', hole_lengths: [320, 440, 84, 333, 369, 270, 117, 298, 420, 243, 101, 490, 288, 82, 262, 289, 384, 362], par_by_hole: ELEA_LADIES_RED_PAR },
    ],
  }),
  buildCourse({
    id: 'aphrodite-hills',
    name: 'Aphrodite Hills Golf',
    location: 'Kouklia, Paphos, Cyprus',
    aliases: ['Aphrodite Hills', 'PGA National Cyprus', 'Aphrodite Hills Golf Club'],
    holes: 18,
    par: 71,
    distance_unit: 'metres',
    par_by_hole: APHRODITE_PAR,
    mens_stroke_index: [4, 10, 8, 2, 14, 6, 18, 16, 12, 11, 1, 15, 5, 13, 9, 7, 17, 3],
    ladies_stroke_index: [8, 10, 4, 6, 16, 2, 18, 12, 14, 7, 3, 15, 1, 11, 13, 9, 17, 5],
    tees: [
      { tee: 'Black (Men)', gender: 'Men', par: 71, course_rating: 73.9, slope_rating: 142, length: 6289, unit: 'metres', hole_lengths: [394, 367, 573, 405, 154, 500, 210, 323, 352, 508, 390, 188, 337, 331, 209, 399, 165, 484] },
      { tee: 'White (Men)', gender: 'Men', par: 71, course_rating: 70.7, slope_rating: 135, length: 5763, unit: 'metres', hole_lengths: [371, 341, 419, 380, 139, 480, 156, 310, 328, 487, 366, 177, 323, 311, 194, 374, 145, 462] },
      { tee: 'Yellow (Men)', gender: 'Men', par: 71, course_rating: 68.4, slope_rating: 134, length: 5406, unit: 'metres', hole_lengths: [359, 316, 408, 367, 127, 443, 128, 290, 318, 468, 345, 156, 311, 284, 172, 351, 117, 446] },
      { tee: 'Yellow (Women)', gender: 'Women', par: 71, course_rating: 74.3, slope_rating: 141, length: 5406, unit: 'metres', hole_lengths: [359, 316, 408, 367, 127, 443, 128, 290, 318, 468, 345, 156, 311, 284, 172, 351, 117, 446] },
      { tee: 'Blue (Women)', gender: 'Women', par: 71, course_rating: 70.6, slope_rating: 130, length: 4948, unit: 'metres', hole_lengths: [333, 309, 373, 337, 121, 436, 94, 278, 302, 428, 317, 117, 266, 250, 125, 323, 111, 428] },
      { tee: 'Red (Women)', gender: 'Women', par: 71, course_rating: 68.6, slope_rating: 126, length: 4575, unit: 'metres', hole_lengths: [303, 293, 358, 305, 111, 413, 75, 254, 262, 418, 276, 106, 253, 241, 112, 316, 82, 397] },
    ],
  }),
  buildCourse({
    id: 'minthis',
    name: 'Minthis Golf Club (Minthis Hills)',
    location: 'Tsada, Paphos, Cyprus',
    aliases: ['Minthis', 'Minthis Hills', 'Minthis Golf Club', 'Minthis Hills Golf'],
    holes: 18,
    par: 72,
    distance_unit: 'metres',
    par_by_hole: MINTHIS_WHITE_PAR,
    mens_stroke_index: [14, 18, 12, 10, 6, 2, 4, 16, 8, 5, 9, 1, 17, 15, 13, 3, 7, 11],
    ladies_stroke_index: [10, 18, 6, 14, 2, 8, 4, 16, 12, 1, 7, 11, 17, 13, 15, 3, 5, 9],
    tees: [
      { tee: 'White (Men)', gender: 'Men', par: 72, course_rating: 72.1, slope_rating: 134, length: 5902, unit: 'metres', hole_lengths: [284, 131, 452, 287, 336, 392, 359, 162, 352, 413, 502, 411, 119, 293, 150, 364, 524, 371], par_by_hole: MINTHIS_WHITE_PAR },
      { tee: 'Yellow (Men)', gender: 'Men', par: 71, course_rating: 69.8, slope_rating: 131, length: 5486, unit: 'metres', hole_lengths: [276, 124, 441, 241, 314, 385, 333, 146, 339, 390, 447, 386, 111, 258, 118, 345, 476, 356], par_by_hole: MINTHIS_YELLOW_PAR },
      { tee: 'Blue (Women)', gender: 'Women', par: 74, course_rating: 75.2, slope_rating: 139, length: 5444, unit: 'metres', hole_lengths: [276, 124, 441, 241, 314, 385, 333, 146, 339, 377, 447, 386, 111, 258, 102, 332, 476, 356], par_by_hole: MINTHIS_BLUE_PAR },
      { tee: 'Red (Women)', gender: 'Women', par: 73, course_rating: 71.5, slope_rating: 129, length: 4903, unit: 'metres', hole_lengths: [247, 110, 399, 201, 302, 358, 323, 139, 315, 303, 407, 349, 99, 224, 75, 313, 434, 305], par_by_hole: MINTHIS_RED_PAR },
    ],
  }),
];
