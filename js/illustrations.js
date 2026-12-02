const POSES = {
  standing: {
    animClass: 'anim-breathe',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="60" cy="26" r="13"/>
      <path class="ill-part" d="M60 39 L60 96"/>
      <path class="ill-part" d="M60 52 L32 78"/>
      <path class="ill-part" d="M60 52 L88 78"/>
      <path class="ill-part" d="M60 96 L42 150"/>
      <path class="ill-part" d="M60 96 L78 150"/>
    </svg>`,
  },
  squat: {
    animClass: 'anim-bob',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="60" cy="36" r="13"/>
      <path class="ill-part" d="M60 49 L60 96"/>
      <path class="ill-part" d="M60 58 L22 70"/>
      <path class="ill-part" d="M60 58 L98 70"/>
      <path class="ill-part" d="M60 96 L42 122 L46 150"/>
      <path class="ill-part" d="M60 96 L78 122 L74 150"/>
    </svg>`,
  },
  lunge: {
    animClass: 'anim-bob-small',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="58" cy="30" r="13"/>
      <path class="ill-part" d="M58 43 L62 92"/>
      <path class="ill-part" d="M58 52 L34 68"/>
      <path class="ill-part" d="M58 52 L86 62"/>
      <path class="ill-part" d="M62 92 L84 112 L88 150"/>
      <path class="ill-part" d="M62 92 L40 118 L34 150"/>
    </svg>`,
  },
  pushup: {
    animClass: 'anim-bob-small',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="26" cy="112" r="12"/>
      <path class="ill-part" d="M26 122 L58 96 L100 58"/>
      <path class="ill-part" d="M40 108 L38 128 L26 138"/>
      <path class="ill-part" d="M100 58 L112 42"/>
    </svg>`,
  },
  dip: {
    animClass: 'anim-bob-small',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="52" cy="34" r="13"/>
      <path class="ill-part" d="M52 47 L58 88"/>
      <path class="ill-part" d="M52 58 L78 66 L82 96"/>
      <path class="ill-part" d="M58 88 L46 118 L50 150"/>
      <path class="ill-part" d="M58 88 L76 116 L72 150"/>
    </svg>`,
  },
  bridge: {
    animClass: 'anim-lift',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="24" cy="108" r="12"/>
      <path class="ill-part" d="M24 118 L56 118 L92 88"/>
      <path class="ill-part" d="M56 118 L58 150"/>
      <path class="ill-part" d="M92 88 L96 122 L82 150"/>
    </svg>`,
  },
  crunch: {
    animClass: 'anim-curl',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="34" cy="96" r="12"/>
      <path class="ill-part" d="M34 106 L64 112"/>
      <path class="ill-part" d="M64 112 L64 140 L48 150"/>
      <path class="ill-part" d="M64 112 L88 118 L94 150"/>
      <path class="ill-part" d="M40 90 L54 78"/>
    </svg>`,
  },
  prone: {
    animClass: 'anim-lift-small',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="22" cy="98" r="12"/>
      <path class="ill-part" d="M22 108 L92 96"/>
      <path class="ill-part" d="M40 100 L18 78"/>
      <path class="ill-part" d="M92 96 L112 106"/>
      <path class="ill-part" d="M92 96 L108 128"/>
    </svg>`,
  },
  row: {
    animClass: 'anim-pull',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="80" cy="34" r="13"/>
      <path class="ill-part" d="M80 47 L64 92"/>
      <path class="ill-part" d="M80 58 L44 66"/>
      <path class="ill-part" d="M64 92 L48 122 L52 150"/>
      <path class="ill-part" d="M64 92 L78 122 L74 150"/>
    </svg>`,
  },
  jack: {
    animClass: 'anim-pulse',
    svg: `<svg viewBox="0 0 120 160" class="ill-figure">
      <circle class="ill-part" cx="60" cy="26" r="13"/>
      <path class="ill-part" d="M60 39 L60 96"/>
      <path class="ill-part" d="M60 48 L18 30"/>
      <path class="ill-part" d="M60 48 L102 30"/>
      <path class="ill-part" d="M60 96 L28 148"/>
      <path class="ill-part" d="M60 96 L92 148"/>
    </svg>`,
  },
};

const PHOTO_EXERCISES = new Set([
  'pompes', 'dips-chaise', 'extension-triceps', 'elevations-laterales', 'squat', 'fentes',
  'pont-fessier', 'crunch', 'superman', 'curl-biceps', 'mountain-climbers', 'squat-jump', 'planche',
  'pike-pushup', 'mollets', 'rowing-serviette', 'tirage-elastique', 'star-jump', 'gainage-dorsal', 'burpees',
  // Échauffements et étirements dont l'image correspond exactement à la consigne affichée.
  'rotations-bras', 'etirement-epaules', 'posture-enfant',
]);

// Le gainage dorsal est la position « superman » tenue : mêmes photos.
const PHOTO_ALIAS = { 'gainage-dorsal': 'superman' };

// Nombre d'images par exercice (2 par défaut : départ et arrivée).
const PHOTO_FRAMES = { burpees: 4 };

// Crédits des images qui ne sont pas dans le domaine public (CC BY-SA : auteur, licence et modifications obligatoires).
const PHOTO_CREDITS = {
  burpees:
    'Photos : <a href="https://commons.wikimedia.org/wiki/Category:Burpee" target="_blank" rel="noopener">Taco Fleur, Wikimedia Commons</a>, ' +
    '<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" target="_blank" rel="noopener">CC BY-SA 4.0</a>, redimensionnées.',
};
const DEFAULT_PHOTO_CREDIT = 'Images : free-exercise-db (domaine public)';

// ── Illustrations dessinées pour l'application (aucune photo, aucun droit d'auteur tiers) ──
// Exercices d'échauffement et d'étirement sans photo libre correspondant à la consigne affichée : chacun est dessiné en DEUX positions
// (comme les photos, elles alternent), d'après sa consigne. Chaque dessin est une figure en traits (couleur de l'application) avec, si
// besoin, un accessoire (sol, mur) en gris. Texte alternatif décrivant les deux positions.
const DRAW_FLOOR = '<path class="dr-prop" d="M12 168 H228"/>';
const DRAW_WALL = '<path class="dr-prop dr-wall" d="M44 12 V168"/><path class="dr-prop dr-hatch" d="M44 30 L30 44 M44 62 L30 76 M44 94 L30 108 M44 126 L30 140"/>';
function drawSvg(head, paths, props = DRAW_FLOOR) {
  const lines = paths.map((d) => `<path class="dr-body" d="${d}"/>`).join('');
  return `<svg viewBox="0 0 240 180" aria-hidden="true" focusable="false">${props}<circle class="dr-head" cx="${head[0]}" cy="${head[1]}" r="12"/>${lines}</svg>`;
}
// Cercle pointillé autour du bassin (flèche à droite) : le bassin dessine un grand cercle.
const DRAW_HIP_ARROW = (cx) => `<ellipse class="dr-prop dr-dash" cx="${cx}" cy="100" rx="46" ry="14"/><path class="dr-prop" d="M${cx + 38} 92 L${cx + 46} 100 L${cx + 36} 106"/>`;

// Chaise stable (dossier à gauche) : appui des exercices d'équilibre.
const DRAW_CHAIR = '<path class="dr-prop" d="M40 70 V168 M40 128 H86 M86 128 V168"/>';
const DRAWN_EXERCISES = {
  'genoux-hauts': {
    label: 'Montées de genoux : à gauche, un genou monté à hauteur de hanche, bras opposé vers l’avant ; à droite, le pied revient au sol et les bras s’inversent.',
    frames: [
      drawSvg([120, 26], ['M120 40 L120 96', 'M120 96 L118 166', 'M120 96 L156 98 L152 138', 'M120 54 L144 70 L160 56', 'M120 54 L100 72 L92 92']),
      drawSvg([120, 26], ['M120 40 L120 96', 'M120 96 L112 166', 'M120 96 L134 160', 'M120 54 L100 70 L90 54', 'M120 54 L142 74 L152 94']),
    ],
  },
  'jumping-jacks': {
    label: 'Jumping jacks : à gauche, debout pieds joints et bras le long du corps ; à droite, saut en écartant les jambes et en levant les bras.',
    frames: [
      drawSvg([120, 28], ['M120 42 L120 96', 'M120 96 L112 166', 'M120 96 L128 166', 'M120 56 L102 98', 'M120 56 L138 98']),
      drawSvg([120, 20], ['M120 34 L120 88', 'M120 88 L84 156', 'M120 88 L156 156', 'M120 48 L82 12', 'M120 48 L158 12']),
    ],
  },
  'appui-une-jambe': {
    label: 'Appui sur une jambe : debout à côté d’une chaise stable, une main sur le dossier ; à gauche, les deux pieds au sol ; à droite, un pied est levé de quelques centimètres et tout le poids repose sur l’autre jambe.',
    frames: [
      drawSvg([110, 28], ['M110 42 L110 96', 'M110 96 L98 166', 'M110 96 L122 166', 'M110 56 L76 66 L42 72', 'M110 56 L130 84'], DRAW_FLOOR + DRAW_CHAIR),
      drawSvg([110, 28], ['M110 42 L110 96', 'M110 96 L106 166', 'M110 96 L114 130 L120 152', 'M110 56 L76 66 L42 72', 'M110 56 L130 84'], DRAW_FLOOR + DRAW_CHAIR),
    ],
  },
  'marche-talon-pointe': {
    label: 'Marche talon-pointe : de profil, près d’un mur, une main appuyée dessus ; on marche lentement en posant le talon du pied avant juste contre la pointe du pied arrière, puis le pied arrière passe devant.',
    frames: [
      drawSvg([124, 26], ['M124 40 L124 96', 'M124 96 L110 160 L130 166', 'M124 96 L140 160 L168 166', 'M124 54 L84 62 L46 62', 'M124 54 L146 84'], DRAW_FLOOR + DRAW_WALL),
      drawSvg([140, 26], ['M140 40 L140 96', 'M140 96 L126 160 L166 166', 'M140 96 L156 160 L184 166', 'M140 54 L96 62 L46 62', 'M140 54 L162 84'], DRAW_FLOOR + DRAW_WALL),
    ],
  },
  'transfert-poids': {
    label: 'Transfert de poids : debout, pieds écartés, une main sur le dossier d’une chaise stable ; le poids du corps passe doucement sur la jambe gauche, puis sur la jambe droite, sans lever les pieds.',
    frames: [
      drawSvg([114, 28], ['M114 42 L108 96', 'M108 96 L96 166', 'M108 96 L144 166', 'M112 56 L78 66 L42 72', 'M112 56 L130 86'], DRAW_FLOOR + DRAW_CHAIR),
      drawSvg([126, 28], ['M126 42 L132 96', 'M132 96 L96 166', 'M132 96 L146 166', 'M128 56 L82 66 L42 72', 'M128 56 L146 86'], DRAW_FLOOR + DRAW_CHAIR),
    ],
  },
  'leve-genou-appui': {
    label: 'Lever de genou en appui : debout, une main sur le dossier d’une chaise stable ; à gauche, les deux pieds au sol ; à droite, un genou est levé lentement jusqu’à hauteur de hanche, le buste reste droit.',
    frames: [
      drawSvg([110, 28], ['M110 42 L110 96', 'M110 96 L100 166', 'M110 96 L120 166', 'M110 56 L76 66 L42 72', 'M110 56 L130 84'], DRAW_FLOOR + DRAW_CHAIR),
      drawSvg([110, 28], ['M110 42 L110 96', 'M110 96 L106 166', 'M110 96 L148 108 L146 146', 'M110 56 L76 66 L42 72', 'M110 56 L130 84'], DRAW_FLOOR + DRAW_CHAIR),
    ],
  },
  'assis-debout-lent': {
    label: 'Assis-debout lent : à gauche, assis au bord d’une chaise stable, pieds à plat, buste légèrement penché en avant ; à droite, debout, bras en avant pour l’équilibre, avant de se rasseoir lentement.',
    frames: [
      drawSvg([108, 40], ['M108 54 L108 106', 'M108 106 L148 108 L150 164', 'M108 66 L138 84'], DRAW_FLOOR + '<path class="dr-prop" d="M96 112 H164 M164 70 V168 M96 112 V168"/>'),
      drawSvg([126, 26], ['M126 40 L126 96', 'M126 96 L122 166', 'M126 96 L136 166', 'M126 52 L158 62'], DRAW_FLOOR + '<path class="dr-prop" d="M96 112 H164 M164 70 V168 M96 112 V168"/>'),
    ],
  },
  'rotations-hanches': {
    label: 'Rotations des hanches : pieds largeur des épaules, mains sur les hanches ; le bassin dessine un grand cercle, ici poussé vers la gauche puis vers la droite.',
    frames: [
      // Bassin à gauche, buste du côté opposé ; mains sur les hanches (coudes écartés).
      drawSvg([126, 28], ['M124 42 L112 96', 'M112 96 L92 166', 'M112 96 L148 166', 'M124 56 L92 72 L100 96', 'M124 56 L156 72 L124 96'], DRAW_FLOOR + DRAW_HIP_ARROW(112)),
      drawSvg([114, 28], ['M116 42 L128 96', 'M128 96 L92 166', 'M128 96 L148 166', 'M116 56 L84 72 L116 96', 'M116 56 L148 72 L140 96'], DRAW_FLOOR + DRAW_HIP_ARROW(128)),
    ],
  },
  'etirement-quadriceps': {
    label: 'Étirement des cuisses : debout, une main appuyée au mur, l’autre attrape la cheville ; le talon se rapproche de la fesse, genoux proches.',
    frames: [
      drawSvg([132, 26], ['M132 40 L132 96', 'M132 96 L130 132 L128 166', 'M132 96 L136 134 L164 116', 'M132 54 L154 82 L164 116', 'M132 54 L88 58 L48 58'], DRAW_FLOOR + DRAW_WALL),
      drawSvg([132, 26], ['M132 40 L132 96', 'M132 96 L130 132 L128 166', 'M132 96 L136 134 L152 104', 'M132 54 L148 80 L152 104', 'M132 54 L88 58 L48 58'], DRAW_FLOOR + DRAW_WALL),
    ],
  },
  'etirement-ischios': {
    label: 'Étirement arrière de cuisse : debout, un talon posé devant, jambe tendue ; le buste se penche en avant, dos droit, les mains descendent vers la jambe.',
    frames: [
      drawSvg([140, 50], ['M100 100 L128 62', 'M100 100 L94 132 L92 166', 'M100 100 L172 162 L186 158', 'M126 66 L150 108 L158 142']),
      drawSvg([150, 66], ['M100 100 L134 74', 'M100 100 L94 132 L92 166', 'M100 100 L172 162 L186 158', 'M132 78 L156 118 L164 152']),
    ],
  },
  'etirement-pectoraux': {
    label: 'Étirement des pectoraux : l’avant-bras est posé contre un mur, le bras à hauteur d’épaule ; le buste tourne doucement à l’opposé du mur.',
    frames: [
      drawSvg([104, 26], ['M104 40 L104 96', 'M104 96 L90 166', 'M104 96 L118 166', 'M104 54 L58 54 L58 24', 'M104 54 L122 80 L120 102'], DRAW_FLOOR + DRAW_WALL),
      drawSvg([120, 26], ['M120 40 L110 96', 'M110 96 L92 166', 'M110 96 L124 166', 'M118 54 L58 54 L58 24', 'M118 54 L150 62 L176 56'], DRAW_FLOOR + DRAW_WALL),
    ],
  },
};

// Deux positions en alternance (comme les photos). Sans animation, les deux sont côte à côte (voir la feuille de style).
function renderDrawnMedia(id) {
  const d = DRAWN_EXERCISES[id];
  return `<div class="exo-drawn" role="img" aria-label="${d.label}"><div class="frame">${d.frames[0]}</div><div class="frame alt">${d.frames[1]}</div></div>`;
}
function renderDrawnThumb(id) {
  return `<div class="lib-thumb-drawn" aria-hidden="true">${DRAWN_EXERCISES[id].frames[0]}</div>`;
}

function photoCredit(ex) {
  if (!PHOTO_EXERCISES.has(ex.id)) return '';
  return PHOTO_CREDITS[ex.id] || DEFAULT_PHOTO_CREDIT;
}

function renderExerciseMedia(ex) {
  if (DRAWN_EXERCISES[ex.id]) return renderDrawnMedia(ex.id);
  if (!PHOTO_EXERCISES.has(ex.id)) return renderIllustration(ex.pose);
  const photo = PHOTO_ALIAS[ex.id] || ex.id;
  const frames = PHOTO_FRAMES[ex.id] || 2;
  if (frames === 2) {
    return `<div class="exo-photo">
    <img src="images/exercises/${photo}-0.jpg" alt="${ex.name} : position de départ" />
    <img class="alt" src="images/exercises/${photo}-1.jpg" alt="${ex.name} : position d’arrivée" />
  </div>`;
  }
  const imgs = Array.from(
    { length: frames },
    (_, i) => `<img style="--i:${i}" src="images/exercises/${photo}-${i}.jpg" alt="${ex.name} : étape ${i + 1} sur ${frames}" />`
  ).join('');
  return `<div class="exo-photo multi" style="--n:${frames}">${imgs}</div>`;
}

function getPose(key) {
  return POSES[key] || POSES.standing;
}

function renderIllustration(poseKey, extraClass = '') {
  const pose = getPose(poseKey);
  return `<div class="illustration ${pose.animClass} ${extraClass}">${pose.svg}</div>`;
}
